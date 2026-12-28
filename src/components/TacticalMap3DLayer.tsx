import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type L from 'leaflet';
import confetti from 'canvas-confetti';
import {
  Check,
  Copy,
  Hand,
  LocateFixed,
  Radar,
  UserRound,
  X,
  Zap,
} from 'lucide-react';
import type { DoctorProfile, StageMotionMode } from '../types';
import { getConsoleRecordForOperator } from '../data/consoleCatalog';
import { TacticalMapScene, type MapUnitDescriptor } from '../three/tacticalMapScene';
import { calculateDistance } from '../utils/geoutils';
import { prtsAudio } from '../utils/audio';

export interface TacticalMap3DLayerProps {
  map: L.Map | null;
  myProfile: DoctorProfile;
  nearbyDoctors: DoctorProfile[];
  /** Externally selected doctor ID (e.g. from the Nearby Drawer) */
  focusedDoctorId?: string | null;
  onFocusDoctorChange?: (docId: string | null) => void;
  onSelectDoctor: (doc: DoctorProfile) => void;
  onSendSanity: (doc: DoctorProfile) => void;
  onSendGreet?: (doc: DoctorProfile, msg: string) => void;
  onRefreshScan: () => void;
  onActive3DIdsChange?: (ids: string[]) => void;
}

interface FloatingBubble {
  unitId: string;
  text: string;
  accent: string;
  expiresAt: number;
}

interface ScreenBadge {
  id: string;
  name: string;
  assistantName: string;
  x: number;
  y: number;
  accent: string;
  isSelf: boolean;
  isSelected: boolean;
  isOnline: boolean;
  distance?: number;
  bubble?: string;
}

const MAX_3D_DOCTORS = 7; // 1 self + 7 closest Doctors = max 8 crisp 3D characters on 1 WebGL context
const PROXIMITY_METERS = 280;

export const TacticalMap3DLayer: React.FC<TacticalMap3DLayerProps> = ({
  map,
  myProfile,
  nearbyDoctors,
  focusedDoctorId = null,
  onFocusDoctorChange,
  onSelectDoctor,
  onSendSanity,
  onSendGreet,
  onRefreshScan,
  onActive3DIdsChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<TacticalMapScene | null>(null);

  const baseLat = myProfile.isCamouflaged && myProfile.jitterLat ? myProfile.jitterLat : myProfile.lat;
  const baseLng = myProfile.isCamouflaged && myProfile.jitterLng ? myProfile.jitterLng : myProfile.lng;
  const safeBaseLat = Number.isFinite(baseLat) ? baseLat : 31.1925;
  const safeBaseLng = Number.isFinite(baseLng) ? baseLng : 121.3039;

  const avatarPosRef = useRef({ lat: safeBaseLat, lng: safeBaseLng });
  const headingRef = useRef(0);
  const waypointRef = useRef<{ lat: number; lng: number; targetDocId?: string } | null>(null);
  const keysRef = useRef({ up: false, down: false, left: false, right: false });
  const patrolStateRef = useRef<
    Map<string, { lat: number; lng: number; targetLat: number; targetLng: number; yaw: number; waitUntil: number }>
  >(new Map());

  const [internalLockedId, setInternalLockedId] = useState<string | null>(null);
  const lockedDoctorId = focusedDoctorId !== undefined ? focusedDoctorId : internalLockedId;
  const setLockedDoctorId = useCallback(
    (id: string | null) => {
      setInternalLockedId(id);
      onFocusDoctorChange?.(id);
    },
    [onFocusDoctorChange],
  );

  const [badges, setBadges] = useState<ScreenBadge[]>([]);
  const [bubbles, setBubbles] = useState<FloatingBubble[]>([]);
  const [copiedUid, setCopiedUid] = useState(false);

  const bubblesRef = useRef(bubbles);
  bubblesRef.current = bubbles;
  const myProfileRef = useRef(myProfile);
  myProfileRef.current = myProfile;
  const lockedRef = useRef(lockedDoctorId);
  lockedRef.current = lockedDoctorId;

  // Sync avatar position if real GPS changes significantly
  const lastBaseRef = useRef({ lat: safeBaseLat, lng: safeBaseLng });
  useEffect(() => {
    const moved = calculateDistance(lastBaseRef.current.lat, lastBaseRef.current.lng, safeBaseLat, safeBaseLng);
    if (moved > 80) {
      lastBaseRef.current = { lat: safeBaseLat, lng: safeBaseLng };
      avatarPosRef.current = { lat: safeBaseLat, lng: safeBaseLng };
      waypointRef.current = null;
    }
  }, [safeBaseLat, safeBaseLng]);

  const active3DDoctors = useMemo(
    () => nearbyDoctors.filter((d) => Boolean(getConsoleRecordForOperator(d.assistant))).slice(0, MAX_3D_DOCTORS),
    [nearbyDoctors],
  );
  const active3DDoctorsRef = useRef(active3DDoctors);
  active3DDoctorsRef.current = active3DDoctors;

  useEffect(() => {
    if (!onActive3DIdsChange) return;
    const ids = active3DDoctors.map((d) => d.id);
    if (getConsoleRecordForOperator(myProfile.assistant)) ids.push(myProfile.id);
    onActive3DIdsChange(ids);
  }, [active3DDoctors, myProfile.id, myProfile.assistant, onActive3DIdsChange]);

  const pushBubble = useCallback((unitId: string, text: string, accent = '#00e5ff', ttlMs = 3200) => {
    const expiresAt = Date.now() + ttlMs;
    setBubbles((prev) => [
      ...prev.filter((b) => b.unitId !== unitId && b.expiresAt > Date.now()),
      { unitId, text, accent, expiresAt },
    ]);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setBubbles((prev) => (prev.some((b) => b.expiresAt <= now) ? prev.filter((b) => b.expiresAt > now) : prev));
    }, 700);
    return () => clearInterval(timer);
  }, []);

  // Silent desktop WASD / Arrow roaming
  useEffect(() => {
    const isTyping = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === 'w' || e.key === 'ArrowUp') { keysRef.current.up = true; waypointRef.current = null; }
      if (k === 's' || e.key === 'ArrowDown') { keysRef.current.down = true; waypointRef.current = null; }
      if (k === 'a' || e.key === 'ArrowLeft') { keysRef.current.left = true; waypointRef.current = null; }
      if (k === 'd' || e.key === 'ArrowRight') { keysRef.current.right = true; waypointRef.current = null; }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'w' || e.key === 'ArrowUp') keysRef.current.up = false;
      if (k === 's' || e.key === 'ArrowDown') keysRef.current.down = false;
      if (k === 'a' || e.key === 'ArrowLeft') keysRef.current.left = false;
      if (k === 'd' || e.key === 'ArrowRight') keysRef.current.right = false;
    };
    const onBlur = () => { keysRef.current = { up: false, down: false, left: false, right: false }; };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Direct Map Tap/Click: tap a 3D Doctor to open Social Card, tap ground to walk smoothly there
  useEffect(() => {
    if (!map) return;
    const onMapClick = (e: L.LeafletMouseEvent) => {
      const clickPt = e.containerPoint;
      for (const doc of active3DDoctorsRef.current) {
        const ps = patrolStateRef.current.get(doc.id);
        const dLat = ps ? ps.lat : doc.isCamouflaged && doc.jitterLat ? doc.jitterLat : doc.lat;
        const dLng = ps ? ps.lng : doc.isCamouflaged && doc.jitterLng ? doc.jitterLng : doc.lng;
        const pt = map.latLngToContainerPoint([dLat, dLng]);
        if (Math.hypot(clickPt.x - pt.x, clickPt.y - (pt.y - 28)) < 46) {
          prtsAudio.playTargetDetected();
          setLockedDoctorId(doc.id);
          return;
        }
      }

      const selfPt = map.latLngToContainerPoint([avatarPosRef.current.lat, avatarPosRef.current.lng]);
      if (Math.hypot(clickPt.x - selfPt.x, clickPt.y - (selfPt.y - 28)) < 42) {
        prtsAudio.playClick();
        setLockedDoctorId(null);
        sceneRef.current?.triggerUnitCelebrate(myProfileRef.current.id, 1.8);
        pushBubble(myProfileRef.current.id, (myProfileRef.current.assistant.quote || '博士，随时出发！').slice(0, 24), '#ffde00');
        return;
      }

      // Open ground: walk smoothly there & dismiss any open Doctor card
      prtsAudio.playClick();
      setLockedDoctorId(null);
      waypointRef.current = { lat: e.latlng.lat, lng: e.latlng.lng };
    };

    map.on('click', onMapClick);
    return () => { map.off('click', onMapClick); };
  }, [map, setLockedDoctorId, pushBubble]);

  // 60fps Single-Canvas WebGL Loop (Clean 1 Operator per Doctor)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !map) return;

    let scene: TacticalMapScene;
    try {
      scene = new TacticalMapScene(canvas);
    } catch {
      return;
    }
    sceneRef.current = scene;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) scene.resize(rect.width, rect.height);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let rafId = 0;
    let lastTs = performance.now();
    let lastUiSync = 0;
    const t0 = performance.now();

    const loop = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastTs) / 1000));
      lastTs = nowMs;
      const t = (nowMs - t0) / 1000;
      const nowSec = nowMs / 1000;

      const zoom = map.getZoom();
      const degPerSec = 0.00068 * Math.pow(2, Math.max(0, 15.5 - zoom));
      const scalePx = Math.max(12.5, Math.min(20.5, 15 + (zoom - 14) * 1.3));
      const cosLat = Math.max(0.35, Math.cos((avatarPosRef.current.lat * Math.PI) / 180));

      // Movement
      let vx = (keysRef.current.right ? 1 : 0) - (keysRef.current.left ? 1 : 0);
      let vy = (keysRef.current.up ? 1 : 0) - (keysRef.current.down ? 1 : 0);
      let isMoving = false;

      if (vx !== 0 || vy !== 0) {
        const len = Math.hypot(vx, vy);
        vx /= len;
        vy /= len;
        avatarPosRef.current.lat += vy * degPerSec * dt;
        avatarPosRef.current.lng += (vx * degPerSec * dt) / cosLat;
        headingRef.current = Math.atan2(vx, -vy);
        isMoving = true;
      } else if (waypointRef.current) {
        const wp = waypointRef.current;
        const dLat = wp.lat - avatarPosRef.current.lat;
        const dLng = wp.lng - avatarPosRef.current.lng;
        const distDeg = Math.hypot(dLat, dLng * cosLat);
        const step = degPerSec * 1.35 * dt;
        if (distDeg <= step * 1.15) {
          avatarPosRef.current.lat = wp.lat;
          avatarPosRef.current.lng = wp.lng;
          const arrivedDocId = wp.targetDocId;
          waypointRef.current = null;
          if (arrivedDocId) {
            setLockedDoctorId(arrivedDocId);
            prtsAudio.playTargetDetected();
          }
        } else {
          const dirN = dLat / distDeg;
          const dirE = (dLng * cosLat) / distDeg;
          avatarPosRef.current.lat += dirN * step;
          avatarPosRef.current.lng += (dirE * step) / cosLat;
          headingRef.current = Math.atan2(dirE, -dirN);
          isMoving = true;
        }
      }

      const selfProfile = myProfileRef.current;
      const selfPt = map.latLngToContainerPoint([avatarPosRef.current.lat, avatarPosRef.current.lng]);
      const descriptors: MapUnitDescriptor[] = [];
      const nextBadges: ScreenBadge[] = [];
      const activeBubbles = bubblesRef.current;
      const bubbleFor = (id: string) => activeBubbles.find((b) => b.unitId === id && b.expiresAt > Date.now())?.text;

      // 1. Player's 3D Assistant
      const selfRec = getConsoleRecordForOperator(selfProfile.assistant);
      if (selfRec) {
        descriptors.push({
          id: selfProfile.id,
          glb: selfRec.glb,
          accentColor: '#ffde00',
          isSelf: true,
          screenX: selfPt.x,
          screenY: selfPt.y,
          headingYaw: headingRef.current,
          motion: isMoving ? 'run' : 'idle',
          selected: true,
          scalePx: scalePx * 1.06,
        });
        nextBadges.push({
          id: selfProfile.id,
          name: '我',
          assistantName: selfProfile.assistant.cnName,
          x: selfPt.x,
          y: selfPt.y,
          accent: '#ffde00',
          isSelf: true,
          isSelected: false,
          isOnline: true,
          bubble: bubbleFor(selfProfile.id),
        });
      }

      // 2. Nearby Doctors (1 crisp 3D assistant each)
      let lockedPt: { x: number; y: number } | null = null;
      for (const doc of active3DDoctorsRef.current) {
        const rec = getConsoleRecordForOperator(doc.assistant);
        if (!rec) continue;
        const anchorLat = doc.isCamouflaged && doc.jitterLat ? doc.jitterLat : doc.lat;
        const anchorLng = doc.isCamouflaged && doc.jitterLng ? doc.jitterLng : doc.lng;

        let dLat = anchorLat;
        let dLng = anchorLng;
        let docMotion: StageMotionMode = 'idle';
        let docYaw = -0.22;

        // Subtle calm stroll for demo/patrol doctors so streets feel gently alive
        if (doc.isDrillTarget && !doc.isBeacon) {
          let ps = patrolStateRef.current.get(doc.id);
          if (!ps) {
            ps = {
              lat: anchorLat,
              lng: anchorLng,
              targetLat: anchorLat + (Math.random() - 0.5) * 0.0012,
              targetLng: anchorLng + (Math.random() - 0.5) * 0.0012,
              yaw: -0.22,
              waitUntil: nowSec + 2 + Math.random() * 3,
            };
            patrolStateRef.current.set(doc.id, ps);
          }
          const nearPlayer = calculateDistance(avatarPosRef.current.lat, avatarPosRef.current.lng, ps.lat, ps.lng) < PROXIMITY_METERS;
          if (lockedRef.current !== doc.id && !nearPlayer && nowSec > ps.waitUntil) {
            const pDLat = ps.targetLat - ps.lat;
            const pDLng = ps.targetLng - ps.lng;
            const pDist = Math.hypot(pDLat, pDLng * cosLat);
            const pStep = degPerSec * 0.24 * dt;
            if (pDist <= pStep * 1.5) {
              ps.waitUntil = nowSec + 3 + Math.random() * 4;
              ps.targetLat = anchorLat + (Math.random() - 0.5) * 0.0015;
              ps.targetLng = anchorLng + (Math.random() - 0.5) * 0.0015;
            } else {
              ps.lat += (pDLat / pDist) * pStep;
              ps.lng += ((pDLng * cosLat) / pDist) * (pStep / cosLat);
              ps.yaw = Math.atan2((pDLng * cosLat) / pDist, -(pDLat / pDist));
              docMotion = 'run';
            }
          }
          dLat = ps.lat;
          dLng = ps.lng;
          docYaw = ps.yaw;
        }

        const distM = Math.round(calculateDistance(avatarPosRef.current.lat, avatarPosRef.current.lng, dLat, dLng));
        const pt = map.latLngToContainerPoint([dLat, dLng]);
        const isSelected = lockedRef.current === doc.id;

        if (isSelected || distM <= PROXIMITY_METERS) {
          docYaw = Math.atan2(selfPt.x - pt.x, selfPt.y - pt.y);
          docMotion = 'idle';
        }
        if (isSelected) lockedPt = { x: pt.x, y: pt.y };

        descriptors.push({
          id: doc.id,
          glb: rec.glb,
          accentColor: doc.assistant.color || '#00e5ff',
          isSelf: false,
          screenX: pt.x,
          screenY: pt.y,
          headingYaw: docYaw,
          motion: docMotion,
          selected: isSelected,
          scalePx,
        });
        nextBadges.push({
          id: doc.id,
          name: doc.name,
          assistantName: doc.assistant.cnName,
          x: pt.x,
          y: pt.y,
          accent: doc.assistant.color || '#00e5ff',
          isSelf: false,
          isSelected,
          isOnline: doc.isOnline,
          distance: distM,
          bubble: bubbleFor(doc.id),
        });
      }

      scene.syncUnits(descriptors, nowSec);

      if (waypointRef.current) {
        const wpPt = map.latLngToContainerPoint([waypointRef.current.lat, waypointRef.current.lng]);
        scene.setWaypoint({ x: selfPt.x, y: selfPt.y }, { x: wpPt.x, y: wpPt.y }, scalePx);
      } else {
        scene.setWaypoint(null, null);
      }

      if (lockedPt) {
        scene.setProximityLink({ x: selfPt.x, y: selfPt.y }, lockedPt, '#00e5ff');
      } else {
        scene.setProximityLink(null, null);
      }

      scene.render(t);

      if (nowMs - lastUiSync > 32) {
        lastUiSync = nowMs;
        setBadges(nextBadges);
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      scene.dispose();
      sceneRef.current = null;
    };
  }, [map, setLockedDoctorId]);

  const handleSonarScan = () => {
    if (!map || !sceneRef.current) return;
    prtsAudio.playRadarPing();
    const pt = map.latLngToContainerPoint([avatarPosRef.current.lat, avatarPosRef.current.lng]);
    sceneRef.current.spawnShockwave(pt.x, pt.y, '#00e5ff', 42, 1.3);
    onRefreshScan();
  };

  const handleRecenter = () => {
    prtsAudio.playClick();
    avatarPosRef.current = { lat: safeBaseLat, lng: safeBaseLng };
    waypointRef.current = null;
    map?.flyTo([safeBaseLat, safeBaseLng], 15, { duration: 0.7 });
  };

  const fireSocialAction = (doc: DoctorProfile, kind: 'sanity' | 'greet') => {
    if (!map || !sceneRef.current) return;
    const ps = patrolStateRef.current.get(doc.id);
    const dLat = ps ? ps.lat : doc.isCamouflaged && doc.jitterLat ? doc.jitterLat : doc.lat;
    const dLng = ps ? ps.lng : doc.isCamouflaged && doc.jitterLng ? doc.jitterLng : doc.lng;
    const fromPt = map.latLngToContainerPoint([avatarPosRef.current.lat, avatarPosRef.current.lng]);
    const toPt = map.latLngToContainerPoint([dLat, dLng]);

    headingRef.current = Math.atan2(toPt.x - fromPt.x, toPt.y - fromPt.y);

    if (kind === 'sanity') {
      prtsAudio.playSanityChime();
      sceneRef.current.fireBeam({ x: fromPt.x, y: fromPt.y }, { x: toPt.x, y: toPt.y }, '#ffde00');
      sceneRef.current.triggerUnitCelebrate(myProfile.id, 2.2);
      sceneRef.current.triggerUnitCelebrate(doc.id, 2.4);
      pushBubble(myProfile.id, `⚡ 送出一瓶理智顶剂 → ${doc.name}`, '#ffde00');
      setTimeout(() => pushBubble(doc.id, '收到！理智 +10，谢谢博士！', '#ffde00'), 520);
      confetti({ particleCount: 36, spread: 55, origin: { y: 0.65 }, colors: ['#ffde00', '#00e5ff', '#ffffff'] });
      onSendSanity(doc);
    } else {
      prtsAudio.playClick();
      waypointRef.current = { lat: dLat - 0.00042, lng: dLng - 0.00042, targetDocId: doc.id };
      sceneRef.current.fireBeam({ x: fromPt.x, y: fromPt.y }, { x: toPt.x, y: toPt.y }, '#00e5ff');
      sceneRef.current.triggerUnitCelebrate(doc.id, 2.2);
      pushBubble(myProfile.id, `👋 ${(myProfile.assistant.quote || '博士，你好呀！').slice(0, 22)}`, '#00e5ff');
      setTimeout(
        () => pushBubble(doc.id, `✨ ${(doc.assistant.quote || '很高兴见到你！').slice(0, 22)}`, doc.assistant.color),
        620,
      );
      onSendGreet?.(doc, `在地图上向你打了个招呼！（${myProfile.assistant.cnName}）`);
    }
  };

  const focusedDoctor = active3DDoctors.find((d) => d.id === lockedDoctorId) || null;
  const focusedBadge = focusedDoctor ? badges.find((b) => b.id === focusedDoctor.id) : null;

  return (
    <>
      {/* 1. Single Shared Transparent Three.js WebGL Layer */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none z-[340]" />

      {/* 2. Minimal Ground Nameplates & Speech Bubbles */}
      <div className="absolute inset-0 pointer-events-none z-[355] overflow-hidden">
        {badges.map((b) => (
          <div
            key={b.id}
            style={{ transform: `translate3d(${Math.round(b.x)}px, ${Math.round(b.y)}px, 0)` }}
            className="absolute top-0 left-0 will-change-transform"
          >
            {b.bubble && (
              <div
                className="absolute -translate-x-1/2 -top-[108px] px-3 py-1 rounded-full bg-[#0b111c]/95 border text-[11px] font-medium text-white whitespace-nowrap shadow-[0_8px_24px_rgba(0,0,0,0.65)] backdrop-blur-xl animate-in fade-in zoom-in-95"
                style={{ borderColor: `${b.accent}99` }}
              >
                {b.bubble}
              </div>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (b.isSelf) {
                  prtsAudio.playClick();
                  onSelectDoctor(myProfile);
                } else {
                  prtsAudio.playTargetDetected();
                  setLockedDoctorId(b.id);
                }
              }}
              className={`pointer-events-auto absolute -translate-x-1/2 top-2 px-2.5 py-0.5 rounded-full backdrop-blur-md text-[11px] whitespace-nowrap flex items-center gap-1.5 shadow-lg transition-all hover:scale-105 ${
                b.isSelf
                  ? 'bg-[#17150a]/90 border border-[#ffde00]/75 text-[#ffde00] font-semibold'
                  : b.isSelected
                  ? 'bg-[#091826]/95 border border-[#00e5ff] text-white font-semibold shadow-[0_0_16px_rgba(0,229,255,0.35)]'
                  : 'bg-[#0b1019]/85 border border-white/12 text-slate-200 hover:border-white/30'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${b.isOnline ? 'bg-emerald-400' : 'bg-[#ffde00]'}`}
                style={b.isSelf ? { backgroundColor: '#ffde00' } : undefined}
              />
              <span className="max-w-[88px] truncate">{b.isSelf ? b.assistantName : b.name}</span>
              {!b.isSelf && b.distance !== undefined && (
                <span className="text-[10px] text-slate-400 font-mono">
                  {b.distance < 1000 ? `${b.distance}m` : `${(b.distance / 1000).toFixed(1)}km`}
                </span>
              )}
            </button>
          </div>
        ))}
      </div>

      {/* 3. Focused Doctor Floating Social Card (Slides up cleanly at bottom ONLY when a Doctor is tapped!) */}
      {focusedDoctor && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-[410] w-[min(420px,calc(100vw-1.5rem))] pointer-events-auto animate-in fade-in slide-in-from-bottom-3">
          <div className="bg-[#0d131f]/92 border border-white/12 rounded-2xl p-3.5 shadow-[0_16px_48px_rgba(0,0,0,0.72)] backdrop-blur-2xl space-y-3">
            {/* Top row: Doctor identity + UID copy + close */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-11 h-11 rounded-full border-2 p-0.5 overflow-hidden bg-[#080c14] shrink-0"
                  style={{ borderColor: focusedDoctor.assistant.color }}
                >
                  <img
                    src={focusedDoctor.assistant.avatar}
                    alt={focusedDoctor.assistant.cnName}
                    className="w-full h-full object-cover object-top rounded-full"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white truncate">{focusedDoctor.name}</span>
                    <span className="text-[10px] font-mono text-slate-400">Lv.{focusedDoctor.level}</span>
                    {focusedBadge?.distance !== undefined && (
                      <span className="text-[10px] font-mono text-[#00e5ff]">
                        {focusedBadge.distance < 1000
                          ? `${focusedBadge.distance}m`
                          : `${(focusedBadge.distance / 1000).toFixed(1)}km`}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-400">
                    <span>助理 {focusedDoctor.assistant.cnName}</span>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(focusedDoctor.uid).catch(() => {});
                        setCopiedUid(true);
                        prtsAudio.playClick();
                        setTimeout(() => setCopiedUid(false), 1800);
                      }}
                      className="inline-flex items-center gap-1 text-slate-300 hover:text-white font-mono"
                    >
                      <span>UID {focusedDoctor.uid}</span>
                      {copiedUid ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setLockedDoctorId(null)}
                className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                aria-label="关闭"
              >
                <X size={15} />
              </button>
            </div>

            {/* Subtle Motto */}
            {focusedDoctor.motto && (
              <div className="px-3 py-1.5 rounded-lg bg-white/[0.04]">
                <p className="text-xs text-slate-300/90 truncate">{focusedDoctor.motto}</p>
              </div>
            )}

            {/* 3 Pure Core Social Actions */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => fireSocialAction(focusedDoctor, 'sanity')}
                className="py-2 px-2 rounded-xl bg-[#ffde00] hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
              >
                <Zap size={14} /> <span>赠理智</span>
              </button>

              <button
                type="button"
                onClick={() => fireSocialAction(focusedDoctor, 'greet')}
                className="py-2 px-2 rounded-xl bg-[#00e5ff]/15 hover:bg-[#00e5ff]/25 text-[#00e5ff] border border-[#00e5ff]/40 font-semibold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all"
              >
                <Hand size={14} /> <span>打招呼</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  prtsAudio.playClick();
                  onSelectDoctor(focusedDoctor);
                }}
                className="py-2 px-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-slate-100 border border-white/10 font-semibold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all"
              >
                <UserRound size={14} /> <span>主页助战</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Minimal Bottom-Right 2-Button Map Controls (Sonar Scan + Locate Me) */}
      <div
        className={`absolute right-3 z-[400] pointer-events-auto flex flex-col gap-2 transition-all ${
          focusedDoctor ? 'bottom-44 sm:bottom-4' : 'bottom-4'
        }`}
      >
        <button
          type="button"
          onClick={handleSonarScan}
          className="w-11 h-11 rounded-full bg-[#0d131f]/88 hover:bg-[#152033] border border-white/15 hover:border-[#00e5ff]/60 text-[#00e5ff] shadow-xl backdrop-blur-xl flex items-center justify-center active:scale-95 transition-all"
          title="声呐扫描附近博士"
        >
          <Radar size={18} />
        </button>

        <button
          type="button"
          onClick={handleRecenter}
          className="w-11 h-11 rounded-full bg-[#0d131f]/88 hover:bg-[#152033] border border-white/15 hover:border-white/35 text-slate-200 shadow-xl backdrop-blur-xl flex items-center justify-center active:scale-95 transition-all"
          title="回到我的位置"
        >
          <LocateFixed size={18} />
        </button>
      </div>
    </>
  );
};

export default TacticalMap3DLayer;
