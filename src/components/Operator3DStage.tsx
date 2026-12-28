import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Cpu,
  Footprints,
  Pause,
  RotateCcw,
} from 'lucide-react';
import type { ConsoleModelRecord, Operator, StageDisplayMode, StageMotionMode } from '../types';
import {
  CHAPTER_STYLE,
  getConsoleRecordForOperator,
  getPortraitUrl,
} from '../data/consoleCatalog';
import {
  THREE,
  ModelStage,
  instantiate,
  motionInfo,
  setMotion,
  type ActorInstance,
  type ActorMotionInfo,
} from '../three/operatorStage';
import { prtsAudio } from '../utils/audio';

export interface Operator3DStageProps {
  operator?: Operator | null;
  record?: ConsoleModelRecord | null;
  accentColor?: string;
  /** Layout preset: compact (modals), sidebar (profile preview), cinema (full archive) */
  variant?: 'compact' | 'sidebar' | 'cinema';
  /** External motion control (optional) */
  motion?: StageMotionMode;
  onMotionChange?: (m: StageMotionMode) => void;
  /** External display mode control (optional) */
  displayMode?: StageDisplayMode;
  /** Increment this counter to trigger a 2.8s celebratory run/rig burst + radar pulse */
  pulseTrigger?: number;
  /** Show inline HUD control bar */
  showControls?: boolean;
  /** Horizontal camera target offset (used in cinema mode so text stays readable) */
  wideTargetOffsetX?: number;
  onMotionInfo?: (info: ActorMotionInfo | null) => void;
  className?: string;
}

export const Operator3DStage: React.FC<Operator3DStageProps> = ({
  operator,
  record: explicitRecord,
  accentColor,
  variant = 'compact',
  motion: controlledMotion,
  onMotionChange,
  displayMode: controlledDisplayMode,
  pulseTrigger = 0,
  showControls = true,
  wideTargetOffsetX = 0,
  onMotionInfo,
  className = '',
}) => {
  const record = explicitRecord ?? getConsoleRecordForOperator(operator);
  const resolvedAccent =
    accentColor ||
    (record ? CHAPTER_STYLE[record.chapter]?.accent : undefined) ||
    operator?.color ||
    '#00e5ff';

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<ModelStage | null>(null);
  const actorRef = useRef<ActorInstance | null>(null);
  const loadTokenRef = useRef(0);
  const lastInputRef = useRef(-99);
  const pulseEndRef = useRef(0);
  const autoRotateRef = useRef(true);
  const wideOffsetRef = useRef(wideTargetOffsetX);
  wideOffsetRef.current = wideTargetOffsetX;

  const [internalMotion, setInternalMotion] = useState<StageMotionMode>('idle');
  const [autoRotate, setAutoRotate] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [info, setInfo] = useState<ActorMotionInfo | null>(null);

  const motion = controlledMotion ?? internalMotion;
  const displayMode: StageDisplayMode = controlledDisplayMode ?? 'standard';

  const motionRef = useRef(motion);
  motionRef.current = motion;
  const displayModeRef = useRef(displayMode);
  displayModeRef.current = displayMode;

  const setMotionValue = (m: StageMotionMode) => {
    if (onMotionChange) onMotionChange(m);
    else setInternalMotion(m);
  };

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  // Initialize WebGL Stage + Animation Loop (single WebGLRenderer per mounted stage)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !record) return;

    let stage: ModelStage;
    try {
      stage = new ModelStage(canvas);
    } catch (e: any) {
      setLoadError('WebGL2 不可用，已切换至全息静态立绘');
      return;
    }
    stageRef.current = stage;
    stage.setRimColor(resolvedAccent);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        stage.resize(rect.width, rect.height);
      }
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    // Orbit pointer, two-finger pinch-to-zoom, and wheel interaction
    const activePointers = new Map<number, { x: number; y: number }>();
    let drag: { x: number; y: number; yaw: number; pitch: number } | null = null;
    let pinchStartDist = 0;
    let pinchStartZoom = 1;

    const getPinchDist = () => {
      const pts = Array.from(activePointers.values());
      if (pts.length < 2) return 0;
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    };

    const onPointerDown = (e: PointerEvent) => {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      if (activePointers.size === 1) {
        drag = {
          x: e.clientX,
          y: e.clientY,
          yaw: stage.orbit.yaw,
          pitch: stage.orbit.pitch,
        };
      } else if (activePointers.size === 2) {
        drag = null;
        pinchStartDist = getPinchDist();
        pinchStartZoom = stage.orbit.zoom;
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (activePointers.size === 2 && pinchStartDist > 0) {
        const curDist = getPinchDist();
        if (curDist > 0) {
          const ratio = pinchStartDist / curDist;
          stage.orbit.zoom = Math.max(0.55, Math.min(1.65, pinchStartZoom * ratio));
          lastInputRef.current = performance.now() / 1000;
        }
        return;
      }
      if (!drag) return;
      stage.orbit.yaw = drag.yaw - (e.clientX - drag.x) * 0.008;
      stage.orbit.pitch = Math.max(-0.22, Math.min(0.82, drag.pitch + (e.clientY - drag.y) * 0.005));
      lastInputRef.current = performance.now() / 1000;
    };
    const onPointerUp = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) pinchStartDist = 0;
      if (activePointers.size === 0) drag = null;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      stage.orbit.zoom = Math.max(0.55, Math.min(1.65, stage.orbit.zoom * (1 + e.deltaY * 0.001)));
    };
    const onDblClick = () => {
      stage.orbit.yaw = -0.35;
      stage.orbit.pitch = 0.08;
      stage.orbit.zoom = 1;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('dblclick', onDblClick);

    let rafId = 0;
    const t0 = performance.now();
    const loop = () => {
      const t = (performance.now() - t0) / 1000;
      const nowSec = performance.now() / 1000;

      // Auto-turntable rotation when idle
      if (autoRotateRef.current && !drag && nowSec - lastInputRef.current > 2.2) {
        stage.orbit.yaw += variant === 'cinema' ? 0.003 : 0.0045;
      }

      // Pulse overdrive decay after interaction celebration
      const pulseRemaining = Math.max(0, pulseEndRef.current - nowSec);
      stage.setPulse(Math.min(1, pulseRemaining / 1.2));

      const wide = canvas.clientWidth > canvas.clientHeight * 0.95;
      const baseDist = variant === 'cinema' ? (wide ? 19.5 : 22) : variant === 'sidebar' ? 16.5 : 15.8;
      const targetX = wide ? wideOffsetRef.current : 0;
      const targetY = variant === 'cinema' ? (wide ? 2.6 : 3.2) : 2.55;
      stage.frame({
        distance: baseDist,
        target: new THREE.Vector3(targetX, targetY, 0),
      });
      stage.render(t);
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('dblclick', onDblClick);
      actorRef.current = null;
      stage.dispose();
      stageRef.current = null;
    };
  }, [Boolean(record), variant]);

  // Load GLB model whenever the target record changes
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !record) return;

    const token = ++loadTokenRef.current;
    setLoading(true);
    setLoadError(null);
    stage.setRimColor(resolvedAccent);

    instantiate(record.glb)
      .then((inst) => {
        if (token !== loadTokenRef.current || !stageRef.current) return;
        stage.clear();
        setMotion(inst, motionRef.current);
        stage.add(inst, { yaw: 0, height: 5 });
        stage.setDisplayMode(displayModeRef.current);
        stage.orbit.yaw = -0.35;
        stage.orbit.pitch = 0.08;
        stage.orbit.zoom = 1;
        actorRef.current = inst;
        const mi = motionInfo(inst);
        setInfo(mi);
        onMotionInfo?.(mi);
        setLoading(false);
      })
      .catch((err) => {
        if (token !== loadTokenRef.current) return;
        console.warn('[PRTS 3D] Model load error:', err);
        setLoadError('3D 模型资源暂未就绪，已展示高清渲染立绘');
        setInfo(null);
        onMotionInfo?.(null);
        setLoading(false);
      });
  }, [record?.asset, record?.glb, resolvedAccent]);

  // Sync motion mode changes
  useEffect(() => {
    const actor = actorRef.current;
    if (!actor) return;
    setMotion(actor, motion);
    const mi = motionInfo(actor);
    setInfo(mi);
    onMotionInfo?.(mi);
  }, [motion]);

  // Sync display mode (standard vs hologram)
  useEffect(() => {
    stageRef.current?.setDisplayMode(displayMode);
  }, [displayMode]);

  // Sync rim/floor accent color
  useEffect(() => {
    stageRef.current?.setRimColor(resolvedAccent);
  }, [resolvedAccent]);

  // Celebratory pulse trigger (e.g. when sending Sanity Potion or Invite)
  useEffect(() => {
    if (!pulseTrigger) return;
    pulseEndRef.current = performance.now() / 1000 + 2.8;
    const actor = actorRef.current;
    if (!actor) return;
    const prevMode = motionRef.current;
    const mi = motionInfo(actor);
    const celebrateMode: StageMotionMode = mi.rig ? 'rig' : mi.run ? 'run' : prevMode;
    if (celebrateMode !== prevMode) {
      setMotion(actor, celebrateMode);
      const timer = setTimeout(() => {
        if (actorRef.current === actor) {
          setMotion(actor, motionRef.current);
        }
      }, 2600);
      return () => clearTimeout(timer);
    }
  }, [pulseTrigger]);

  // Fallback for special/collab operators without a 3D GLB model
  if (!record) {
    const fallbackSrc = operator?.avatar || operator?.fallbackAvatar || '';
    return (
      <div
        className={`relative overflow-hidden bg-gradient-to-b from-[#0a1220] via-[#090f19] to-[#06090f] flex flex-col items-center justify-center p-4 select-none ${className}`}
      >
        <div
          className="absolute inset-0 opacity-20 pointer-events-none"
          style={{
            background: `radial-gradient(circle at 50% 45%, ${resolvedAccent}55, transparent 68%)`,
          }}
        />
        <div
          className="relative w-24 h-24 rounded-full border-2 p-1 shadow-[0_0_24px_rgba(0,229,255,0.28)] bg-[#080d16]"
          style={{ borderColor: resolvedAccent }}
        >
          {fallbackSrc && (
            <img
              src={fallbackSrc}
              alt={operator?.cnName || 'Operator'}
              className="w-full h-full object-cover rounded-full"
            />
          )}
        </div>
        <div className="mt-3 text-center">
          <div className="text-xs font-bold text-white">{operator?.cnName || '未知干员'}</div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            特殊/联动档案 · 当前仅提供 2D 战术头像
          </div>
        </div>
      </div>
    );
  }

  const portraitUrl = getPortraitUrl(record.asset);

  return (
    <div
      className={`relative overflow-hidden bg-[radial-gradient(ellipse_at_50%_42%,#131e30_0%,#0a0f18_62%,#070a11_100%)] select-none ${className}`}
    >
      {/* Subtle studio accent glow */}
      <div
        className="absolute inset-0 pointer-events-none opacity-30"
        style={{
          background: `radial-gradient(circle at 50% 64%, ${resolvedAccent}26, transparent 62%)`,
        }}
      />

      {/* Live WebGL Canvas */}
      <canvas
        ref={canvasRef}
        className={`w-full h-full block touch-none cursor-grab active:cursor-grabbing transition-opacity duration-300 ${
          loading || loadError ? 'opacity-15' : 'opacity-100'
        }`}
      />

      {/* Smooth portrait placeholder during GLB streaming or fallback */}
      {(loading || loadError) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none p-4">
          <div className="relative">
            <img
              src={portraitUrl}
              alt={record.name}
              className="h-36 sm:h-44 object-contain drop-shadow-[0_10px_28px_rgba(0,0,0,0.55)] opacity-90"
            />
            {loading && (
              <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex flex-col items-center">
                <div className="px-3 py-1 rounded-full bg-[#0c111a]/88 border border-white/[0.12] backdrop-blur-md text-[11px] text-slate-200 flex items-center gap-1.5 shadow-lg">
                  <Cpu size={12} className="animate-spin text-[#00e5ff]" />
                  <span>加载 3D 模型...</span>
                </div>
              </div>
            )}
          </div>
          {loadError && (
            <div className="mt-2 px-3 py-1 rounded-full bg-amber-950/80 border border-amber-500/30 text-[10px] text-amber-200 text-center">
              {loadError}
            </div>
          )}
        </div>
      )}

      {/* Subtle Alter pill only when applicable */}
      {record.alt && (
        <div className="absolute top-3 left-3 pointer-events-none">
          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#ffde00]/16 text-[#ffde00] border border-[#ffde00]/35 backdrop-blur-md">
            异格
          </span>
        </div>
      )}

      {/* Minimal Floating Motion Pill */}
      {showControls && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1 p-1 rounded-full bg-[#0c111a]/78 border border-white/[0.1] backdrop-blur-xl shadow-lg whitespace-nowrap">
          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              setMotionValue('idle');
            }}
            className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 ${
              motion === 'idle'
                ? 'bg-white/[0.15] text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title="待机"
          >
            <Pause size={11} className="shrink-0" />
            <span>待机</span>
          </button>

          {info?.run && (
            <button
              type="button"
              onClick={() => {
                prtsAudio.playClick();
                setMotionValue('run');
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 ${
                motion === 'run'
                  ? 'bg-[#00e5ff]/20 text-[#00e5ff]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="跑动"
            >
              <Footprints size={11} className="shrink-0" />
              <span>跑动</span>
            </button>
          )}

          {info?.rig && (
            <button
              type="button"
              onClick={() => {
                prtsAudio.playClick();
                setMotionValue('rig');
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 ${
                motion === 'rig'
                  ? 'bg-[#ffde00]/20 text-[#ffde00]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="动作展示"
            >
              <Activity size={11} className="shrink-0" />
              <span>动作</span>
            </button>
          )}

          <span className="w-px h-3.5 bg-white/[0.1] mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              setAutoRotate((r) => !r);
              if (stageRef.current) {
                stageRef.current.orbit.yaw = -0.35;
                stageRef.current.orbit.pitch = 0.08;
                stageRef.current.orbit.zoom = 1;
              }
            }}
            className="w-6 h-6 rounded-full text-slate-400 hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors shrink-0"
            title={autoRotate ? '暂停旋转并重置视角' : '恢复旋转并重置视角'}
            aria-label="重置视角"
          >
            <RotateCcw size={12} />
          </button>
        </div>
      )}
    </div>
  );
};

export default Operator3DStage;
