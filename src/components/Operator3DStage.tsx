import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bone,
  Box,
  Cpu,
  Footprints,
  Pause,
  RotateCcw,
  Sparkles,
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
  onDisplayModeChange?: (d: StageDisplayMode) => void;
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
  onDisplayModeChange,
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
  const [internalDisplay, setInternalDisplay] = useState<StageDisplayMode>('standard');
  const [showBones, setShowBones] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [info, setInfo] = useState<ActorMotionInfo | null>(null);

  const motion = controlledMotion ?? internalMotion;
  const displayMode = controlledDisplayMode ?? internalDisplay;

  const motionRef = useRef(motion);
  motionRef.current = motion;
  const displayModeRef = useRef(displayMode);
  displayModeRef.current = displayMode;

  const setMotionValue = (m: StageMotionMode) => {
    if (onMotionChange) onMotionChange(m);
    else setInternalMotion(m);
  };

  const setDisplayValue = (d: StageDisplayMode) => {
    if (onDisplayModeChange) onDisplayModeChange(d);
    else setInternalDisplay(d);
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

  // Sync skeleton toggle
  useEffect(() => {
    stageRef.current?.showSkeleton(showBones);
  }, [showBones]);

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
      className={`relative overflow-hidden bg-[radial-gradient(ellipse_at_50%_40%,#111c2d_0%,#090e17_60%,#05070c_100%)] select-none ${className}`}
    >
      {/* Subtle tactical grid & accent glow */}
      <div
        className="absolute inset-0 pointer-events-none opacity-35"
        style={{
          background: `radial-gradient(circle at 50% 62%, ${resolvedAccent}26, transparent 64%)`,
        }}
      />
      <div className="absolute inset-0 prts-scanlines pointer-events-none opacity-60" />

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
              className="h-36 sm:h-44 object-contain drop-shadow-[0_0_20px_rgba(0,229,255,0.35)] opacity-90"
            />
            {loading && (
              <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex flex-col items-center">
                <div className="px-2.5 py-1 rounded bg-[#080d16]/90 border border-[#00e5ff]/50 text-[10px] font-mono text-[#00e5ff] flex items-center gap-1.5 shadow-lg">
                  <Cpu size={12} className="animate-spin" />
                  <span>PRTS 3D 模型重构中...</span>
                </div>
              </div>
            )}
          </div>
          {loadError && (
            <div className="mt-2 px-2.5 py-1 rounded bg-amber-950/80 border border-amber-500/40 text-[10px] font-mono text-amber-200 text-center">
              {loadError}
            </div>
          )}
        </div>
      )}

      {/* Top-left subtle 3D Hologram Telemetry Badge */}
      <div className="absolute top-2.5 left-2.5 pointer-events-none flex items-center gap-1.5">
        <span
          className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold tracking-wider border backdrop-blur-sm flex items-center gap-1"
          style={{
            backgroundColor: 'rgba(8, 13, 22, 0.72)',
            borderColor: `${resolvedAccent}66`,
            color: resolvedAccent,
          }}
        >
          <Box size={10} />
          3D HOLO
        </span>
        {record.alt && (
          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-400/50 backdrop-blur-sm">
            异格 ALTER
          </span>
        )}
      </div>

      {/* Bottom-left drag hint (cinema or compact top-right when controls docked at bottom) */}
      {!loading && !loadError && variant !== 'cinema' && (
        <div className="absolute top-2.5 right-2.5 pointer-events-none text-[9px] font-mono text-slate-400/85 bg-[#080d16]/70 px-1.5 py-0.5 rounded border border-slate-800/80">
          拖拽 360° · 滚轮缩放
        </div>
      )}

      {/* HUD Controls: bottom-center dock on mobile/compact modals, top-right on desktop cinema */}
      {showControls && (
        <div
          className={`absolute z-10 flex flex-wrap gap-1 ${
            variant === 'cinema'
              ? 'bottom-2 left-2 right-2 justify-center md:top-2.5 md:bottom-auto md:left-auto md:right-2.5 md:justify-end'
              : 'bottom-2 left-2 right-2 justify-center'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              setMotionValue('idle');
            }}
            className={`px-2 py-1 rounded text-[10px] font-mono border backdrop-blur-sm transition-all flex items-center gap-1 ${
              motion === 'idle'
                ? 'bg-[#00e5ff] text-slate-950 border-[#00e5ff] font-bold'
                : 'bg-[#080d16]/75 text-slate-300 border-slate-700 hover:border-[#00e5ff]/60'
            }`}
            title="待机动作 (Idle)"
          >
            <Pause size={10} />
            <span>待机</span>
          </button>

          <button
            type="button"
            disabled={!info?.run}
            onClick={() => {
              prtsAudio.playClick();
              setMotionValue('run');
            }}
            className={`px-2 py-1 rounded text-[10px] font-mono border backdrop-blur-sm transition-all flex items-center gap-1 disabled:opacity-35 disabled:cursor-not-allowed ${
              motion === 'run'
                ? 'bg-[#00e5ff] text-slate-950 border-[#00e5ff] font-bold'
                : 'bg-[#080d16]/75 text-slate-300 border-slate-700 hover:border-[#00e5ff]/60'
            }`}
            title={info?.run ? `跑动 (${info.run})` : '该模型不支持跑动'}
          >
            <Footprints size={10} />
            <span>跑动</span>
          </button>

          <button
            type="button"
            disabled={!info?.rig}
            onClick={() => {
              prtsAudio.playClick();
              setMotionValue('rig');
            }}
            className={`px-2 py-1 rounded text-[10px] font-mono border backdrop-blur-sm transition-all flex items-center gap-1 disabled:opacity-35 disabled:cursor-not-allowed ${
              motion === 'rig'
                ? 'bg-[#ffde00] text-slate-950 border-[#ffde00] font-bold'
                : 'bg-[#080d16]/75 text-slate-300 border-slate-700 hover:border-[#ffde00]/60'
            }`}
            title={info?.rig ? '测试动作 (Rig_Test)' : '无内置 Rig_Test 动作'}
          >
            <Activity size={10} />
            <span>动作</span>
          </button>

          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              setDisplayValue(displayMode === 'hologram' ? 'standard' : 'hologram');
            }}
            className={`px-2 py-1 rounded text-[10px] font-mono border backdrop-blur-sm transition-all flex items-center gap-1 ${
              displayMode === 'hologram'
                ? 'bg-cyan-400 text-slate-950 border-cyan-300 font-bold shadow-[0_0_10px_rgba(0,229,255,0.5)]'
                : 'bg-[#080d16]/75 text-cyan-300 border-cyan-800/70 hover:border-cyan-400'
            }`}
            title="切换 PRTS 全息扫描投影模式"
          >
            <Sparkles size={10} />
            <span>全息</span>
          </button>

          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              setShowBones((b) => !b);
            }}
            className={`px-2 py-1 rounded text-[10px] font-mono border backdrop-blur-sm transition-all flex items-center gap-1 ${
              showBones
                ? 'bg-amber-400 text-slate-950 border-amber-300 font-bold'
                : 'bg-[#080d16]/75 text-slate-300 border-slate-700 hover:border-amber-400/60'
            }`}
            title="显示骨骼与关节点"
          >
            <Bone size={10} />
            <span>骨骼</span>
          </button>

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
            className="p-1 rounded text-[10px] font-mono border backdrop-blur-sm bg-[#080d16]/75 text-slate-300 border-slate-700 hover:border-[#00e5ff]/60"
            title={autoRotate ? '暂停自动旋转并重置视角' : '恢复自动旋转并重置视角'}
          >
            <RotateCcw size={11} />
          </button>
        </div>
      )}
    </div>
  );
};

export default Operator3DStage;
