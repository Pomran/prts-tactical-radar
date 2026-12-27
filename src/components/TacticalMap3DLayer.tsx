import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type L from 'leaflet';
import confetti from 'canvas-confetti';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Box,
  Compass,
  Crosshair,
  Hand,
  Radio,
  Sparkles,
  Swords,
  Zap,
} from 'lucide-react';
import type { DoctorProfile, StageDisplayMode, StageMotionMode } from '../types';
import { getConsoleRecordForOperator } from '../data/consoleCatalog';
import { TacticalMapScene, type MapUnitDescriptor } from '../three/tacticalMapScene';
import { calculateDistance } from '../utils/geoutils';
import { prtsAudio } from '../utils/audio';

export interface TacticalMap3DLayerProps {
  map: L.Map | null;
  myProfile: DoctorProfile;
  nearbyDoctors: DoctorProfile[];
  enabled: boolean;
  /** Called when the user commits their walked tactical coordinates to their profile */
  onSyncWalkedPosition?: (lat: number, lng: number) => void;
  onSelectDoctor: (doc: DoctorProfile) => void;
  onSendSanity: (doc: DoctorProfile) => void;
  onSendInvite: (doc: DoctorProfile) => void;
  onSendGreet?: (doc: DoctorProfile, msg: string) => void;
  /** Reports which doctor IDs are currently rendered in 3D so Leaflet hides duplicate circular avatars */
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
  sub: string;
  x: number;
  y: number;
  accent: string;
  isSelf: boolean;
  isSelected: boolean;
  distance?: number;
  bubble?: string;
}

const MAX_3D_DOCTORS = 7; // +1 self = max 8 live 3D characters on 1 shared WebGL context
const PROXIMITY_METERS = 350;

export const TacticalMap3DLayer: React.FC<TacticalMap3DLayerProps> = ({
  map,
  myProfile,
  nearbyDoctors,
  enabled,
  onSyncWalkedPosition,
  onSelectDoctor,
  onSendSanity,
  onSendInvite,
  onSendGreet,
  onActive3DIdsChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<TacticalMapScene | null>(null);

  // Player's live on-map controllable coordinates (starts at real/camouflaged radar position)
  const baseLat = myProfile.isCamouflaged && myProfile.jitterLat ? myProfile.jitterLat : myProfile.lat;
  const baseLng = myProfile.isCamouflaged && myProfile.jitterLng ? myProfile.jitterLng : myProfile.lng;

  const avatarPosRef = useRef<{ lat: number; lng: number }>({
    lat: Number.isFinite(baseLat) ? baseLat : 31.1925,
    lng: Number.isFinite(baseLng) ? baseLng : 121.3039,
  });
  const headingRef = useRef<number>(0); // 0 = facing camera/south, PI = north, +PI/2 = east, -PI/2 = west
  const waypointRef = useRef<{ lat: number; lng: number; targetDocId?: string } | null>(null);
  const keysRef = useRef<{ up: boolean; down: boolean; left: boolean; right: boolean }>({
    up: false,
    down: false,
    left: false,
    right: false,
  });

  const [displayMode, setDisplayMode] = useState<StageDisplayMode>('standard');
  const [stance, setStance] = useState<'auto' | StageMotionMode>('auto');
  const [followCamera, setFollowCamera] = useState(false);
  const [showDpad, setShowDpad] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true,
  );
  const [lockedDoctorId, setLockedDoctorId] = useState<string | null>(null);
  const [nearbyPromptDocId, setNearbyPromptDocId] = useState<string | null>(null);
  const [walkOffsetMeters, setWalkOffsetMeters] = useState(0);
  const [badges, setBadges] = useState<ScreenBadge[]>([]);
  const [bubbles, setBubbles] = useState<FloatingBubble[]>([]);

  const bubblesRef = useRef<FloatingBubble[]>([]);
  bubblesRef.current = bubbles;

  // Keep latest props in refs for 60fps animation loop
  const myProfileRef = useRef(myProfile);
  myProfileRef.current = myProfile;
  const nearbyRef = useRef(nearbyDoctors);
  nearbyRef.current = nearbyDoctors;
  const lockedRef = useRef(lockedDoctorId);
  lockedRef.current = lockedDoctorId;
  const stanceRef = useRef(stance);
  stanceRef.current = stance;
  const followRef = useRef(followCamera);
  followRef.current = followCamera;

  // When base profile GPS updates substantially (and user hasn't manually walked away), re-anchor
  const lastBaseRef = useRef({ lat: baseLat, lng: baseLng });
  useEffect(() => {
    if (!Number.isFinite(baseLat) || !Number.isFinite(baseLng)) return;
    const moved = calculateDistance(lastBaseRef.current.lat, lastBaseRef.current.lng, baseLat, baseLng);
    if (moved > 30) {
      lastBaseRef.current = { lat: baseLat, lng: baseLng };
      avatarPosRef.current = { lat: baseLat, lng: baseLng };
      waypointRef.current = null;
      setWalkOffsetMeters(0);
    }
  }, [baseLat, baseLng]);

  // Select up to 7 closest nearby doctors who have 3D GLB models
  const active3DDoctors = useMemo(() => {
    if (!enabled) return [];
    const withModels = nearbyDoctors.filter((d) => Boolean(getConsoleRecordForOperator(d.assistant)));
    return withModels.slice(0, MAX_3D_DOCTORS);
  }, [enabled, nearbyDoctors]);

  const active3DDoctorsRef = useRef(active3DDoctors);
  active3DDoctorsRef.current = active3DDoctors;

  useEffect(() => {
    if (!onActive3DIdsChange) return;
    if (!enabled) {
      onActive3DIdsChange([]);
      return;
    }
    const ids = active3DDoctors.map((d) => d.id);
    if (getConsoleRecordForOperator(myProfile.assistant)) {
      ids.push(myProfile.id);
    }
    onActive3DIdsChange(ids);
  }, [enabled, active3DDoctors, myProfile.id, myProfile.assistant, onActive3DIdsChange]);

  const pushBubble = useCallback((unitId: string, text: string, accent = '#00e5ff', ttlMs = 3400) => {
    const expiresAt = Date.now() + ttlMs;
    setBubbles((prev) => [...prev.filter((b) => b.unitId !== unitId && b.expiresAt > Date.now()), { unitId, text, accent, expiresAt }]);
  }, []);

  // Clean expired bubbles periodically
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setBubbles((prev) => (prev.some((b) => b.expiresAt <= now) ? prev.filter((b) => b.expiresAt > now) : prev));
    }, 800);
    return () => clearInterval(timer);
  }, []);

  // Keyboard WASD + Arrow controls
  useEffect(() => {
    if (!enabled) return;
    const isTyping = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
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
    const onBlur = () => {
      keysRef.current = { up: false, down: false, left: false, right: false };
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [enabled]);

  // Leaflet map click handler: click a 3D Doctor to lock/interact, or click open ground to walk there!
  useEffect(() => {
    if (!map || !enabled) return;
    const onMapClick = (e: L.LeafletMouseEvent) => {
      const clickPt = e.containerPoint;
      // Check if user clicked on any 3D Doctor's footprint (~36px radius)
      for (const doc of active3DDoctorsRef.current) {
        const dLat = doc.isCamouflaged && doc.jitterLat ? doc.jitterLat : doc.lat;
        const dLng = doc.isCamouflaged && doc.jitterLng ? doc.jitterLng : doc.lng;
        const pt = map.latLngToContainerPoint([dLat, dLng]);
        const dx = clickPt.x - pt.x;
        const dy = clickPt.y - (pt.y - 26); // center of character body
        if (Math.hypot(dx, dy) < 42) {
          prtsAudio.playTargetDetected();
          setLockedDoctorId(doc.id);
          return;
        }
      }

      // Check if clicked on self
      const selfPt = map.latLngToContainerPoint([avatarPosRef.current.lat, avatarPosRef.current.lng]);
      if (Math.hypot(clickPt.x - selfPt.x, clickPt.y - (selfPt.y - 26)) < 40) {
        prtsAudio.playClick();
        setLockedDoctorId(null);
        sceneRef.current?.triggerUnitCelebrate(myProfileRef.current.id, 1.8);
        pushBubble(myProfileRef.current.id, myProfileRef.current.assistant.quote.slice(0, 26), '#ffde00', 2600);
        return;
      }

      // Otherwise set Click-to-Move tactical waypoint!
      prtsAudio.playClick();
      waypointRef.current = { lat: e.latlng.lat, lng: e.latlng.lng };
    };

    map.on('click', onMapClick);
    return () => {
      map.off('click', onMapClick);
    };
  }, [map, enabled, pushBubble]);

  // Main WebGL 2.5D Tactical Scene + 60fps Movement & Projection Sync Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !map || !enabled) return;

    let scene: TacticalMapScene;
    try {
      scene = new TacticalMapScene(canvas);
    } catch (err) {
      console.warn('[PRTS 3D Map] WebGL init failed:', err);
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
      // Speed scales smoothly with map zoom so running feels crisp at street & district level
      const degPerSec = 0.00055 * Math.pow(2, Math.max(0, 15.5 - zoom));
      const scalePx = Math.max(9.5, Math.min(16.5, 11.5 + (zoom - 13.5) * 1.15));

      // 1. Movement physics (WASD / D-pad or Click-to-Move waypoint)
      let vx = (keysRef.current.right ? 1 : 0) - (keysRef.current.left ? 1 : 0);
      let vy = (keysRef.current.up ? 1 : 0) - (keysRef.current.down ? 1 : 0);
      let isMoving = false;

      if (vx !== 0 || vy !== 0) {
        const len = Math.hypot(vx, vy);
        vx /= len;
        vy /= len;
        avatarPosRef.current.lat += vy * degPerSec * dt;
        avatarPosRef.current.lng += (vx * degPerSec * dt) / Math.max(0.35, Math.cos((avatarPosRef.current.lat * Math.PI) / 180));
        // Yaw: 0 = south (+Z toward camera), PI = north, +PI/2 = east, -PI/2 = west
        headingRef.current = Math.atan2(vx, -vy);
        isMoving = true;
      } else if (waypointRef.current) {
        const wp = waypointRef.current;
        const dLat = wp.lat - avatarPosRef.current.lat;
        const dLng = wp.lng - avatarPosRef.current.lng;
        const cosLat = Math.max(0.35, Math.cos((avatarPosRef.current.lat * Math.PI) / 180));
        const distDeg = Math.hypot(dLat, dLng * cosLat);
        const step = degPerSec * 1.25 * dt;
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

      if (isMoving && followRef.current) {
        map.panTo([avatarPosRef.current.lat, avatarPosRef.current.lng], { animate: false });
      }

      // 2. Build 3D unit descriptors locked to Leaflet container coordinates
      const selfProfile = myProfileRef.current;
      const selfPt = map.latLngToContainerPoint([avatarPosRef.current.lat, avatarPosRef.current.lng]);
      const descriptors: MapUnitDescriptor[] = [];
      const nextBadges: ScreenBadge[] = [];

      const selfRec = getConsoleRecordForOperator(selfProfile.assistant);
      const activeBubbles = bubblesRef.current;
      const bubbleFor = (id: string) => activeBubbles.find((b) => b.unitId === id && b.expiresAt > Date.now())?.text;

      // Determine nearest / locked doctor for auto-facing & proximity link
      let closestDoc: DoctorProfile | null = null;
      let closestDistM = Infinity;
      let lockedDocObj: DoctorProfile | null = null;

      for (const doc of active3DDoctorsRef.current) {
        const dLat = doc.isCamouflaged && doc.jitterLat ? doc.jitterLat : doc.lat;
        const dLng = doc.isCamouflaged && doc.jitterLng ? doc.jitterLng : doc.lng;
        const distM = calculateDistance(avatarPosRef.current.lat, avatarPosRef.current.lng, dLat, dLng);
        if (distM < closestDistM) {
          closestDistM = distM;
          closestDoc = doc;
        }
        if (doc.id === lockedRef.current) lockedDocObj = doc;
      }

      const focusDoc = lockedDocObj || (closestDistM <= PROXIMITY_METERS ? closestDoc : null);
      let focusPt: { x: number; y: number } | null = null;

      if (selfRec) {
        const selfMotion: StageMotionMode =
          isMoving ? 'run' : stanceRef.current === 'auto' ? 'idle' : stanceRef.current;
        descriptors.push({
          id: selfProfile.id,
          glb: selfRec.glb,
          accentColor: '#ffde00',
          isSelf: true,
          screenX: selfPt.x,
          screenY: selfPt.y,
          headingYaw: headingRef.current,
          motion: selfMotion,
          selected: true,
          scalePx: scalePx * 1.06,
        });
        nextBadges.push({
          id: selfProfile.id,
          name: `${selfProfile.name}`,
          sub: selfProfile.assistant.cnName,
          x: selfPt.x,
          y: selfPt.y,
          accent: '#ffde00',
          isSelf: true,
          isSelected: false,
          bubble: bubbleFor(selfProfile.id),
        });
      }

      for (const doc of active3DDoctorsRef.current) {
        const rec = getConsoleRecordForOperator(doc.assistant);
        if (!rec) continue;
        const dLat = doc.isCamouflaged && doc.jitterLat ? doc.jitterLat : doc.lat;
        const dLng = doc.isCamouflaged && doc.jitterLng ? doc.jitterLng : doc.lng;
        const pt = map.latLngToContainerPoint([dLat, dLng]);
        const distM = Math.round(
          calculateDistance(avatarPosRef.current.lat, avatarPosRef.current.lng, dLat, dLng),
        );
        const isFocused = focusDoc?.id === doc.id;
        if (isFocused) focusPt = { x: pt.x, y: pt.y };

        // Make nearby/locked Doctor gently turn to face player!
        const faceYaw =
          isFocused || distM <= PROXIMITY_METERS * 1.5
            ? Math.atan2(selfPt.x - pt.x, selfPt.y - pt.y)
            : -0.25;

        descriptors.push({
          id: doc.id,
          glb: rec.glb,
          accentColor: doc.assistant.color || '#00e5ff',
          isSelf: false,
          screenX: pt.x,
          screenY: pt.y,
          headingYaw: faceYaw,
          motion: 'idle',
          selected: isFocused,
          scalePx,
        });
        nextBadges.push({
          id: doc.id,
          name: doc.name,
          sub: doc.assistant.cnName,
          x: pt.x,
          y: pt.y,
          accent: doc.assistant.color || '#00e5ff',
          isSelf: false,
          isSelected: isFocused,
          distance: distM,
          bubble: bubbleFor(doc.id),
        });
      }

      scene.syncUnits(descriptors, nowSec);

      // Waypoint FX
      if (waypointRef.current) {
        const wpPt = map.latLngToContainerPoint([waypointRef.current.lat, waypointRef.current.lng]);
        scene.setWaypoint({ x: selfPt.x, y: selfPt.y }, { x: wpPt.x, y: wpPt.y }, scalePx);
      } else {
        scene.setWaypoint(null, null);
      }

      // Proximity / Target Link Line
      if (focusPt && focusDoc) {
        scene.setProximityLink(
          { x: selfPt.x, y: selfPt.y },
          focusPt,
          lockedRef.current === focusDoc.id ? '#00e5ff' : '#ffde00',
        );
      } else {
        scene.setProximityLink(null, null);
      }

      scene.render(t);

      // Throttle React DOM overlay sync to ~30fps so DOM badges & proximity bar stay silky smooth
      if (nowMs - lastUiSync > 32) {
        lastUiSync = nowMs;
        setBadges(nextBadges);
        const walkedM = Math.round(
          calculateDistance(baseLat, baseLng, avatarPosRef.current.lat, avatarPosRef.current.lng),
        );
        setWalkOffsetMeters(walkedM);
        const autoProxId = closestDistM <= PROXIMITY_METERS && closestDoc ? closestDoc.id : null;
        setNearbyPromptDocId((prev) => (prev === autoProxId ? prev : autoProxId));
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
  }, [map, enabled, baseLat, baseLng]);

  // Sync hologram shader toggle
  useEffect(() => {
    sceneRef.current?.setDisplayMode(displayMode);
  }, [displayMode]);

  // Helper to fire 3D energy beam + celebration animations + speech bubbles
  const fireInteraction = (doc: DoctorProfile, kind: 'sanity' | 'invite' | 'greet') => {
    if (!map || !sceneRef.current) return;
    const dLat = doc.isCamouflaged && doc.jitterLat ? doc.jitterLat : doc.lat;
    const dLng = doc.isCamouflaged && doc.jitterLng ? doc.jitterLng : doc.lng;
    const fromPt = map.latLngToContainerPoint([avatarPosRef.current.lat, avatarPosRef.current.lng]);
    const toPt = map.latLngToContainerPoint([dLat, dLng]);

    // Turn self toward target
    headingRef.current = Math.atan2(toPt.x - fromPt.x, toPt.y - fromPt.y);

    if (kind === 'sanity') {
      prtsAudio.playSanityChime();
      sceneRef.current.fireBeam({ x: fromPt.x, y: fromPt.y }, { x: toPt.x, y: toPt.y }, '#ffde00');
      sceneRef.current.triggerUnitCelebrate(myProfile.id, 2.2);
      sceneRef.current.triggerUnitCelebrate(doc.id, 2.6);
      pushBubble(myProfile.id, `⚡ 投递理智顶剂 → ${doc.name}`, '#ffde00');
      setTimeout(() => pushBubble(doc.id, `收到！理智 +10，感谢博士！`, '#ffde00'), 550);
      confetti({
        particleCount: 36,
        spread: 55,
        origin: { y: 0.6 },
        colors: ['#ffde00', '#00e5ff', '#ffffff'],
      });
      onSendSanity(doc);
    } else if (kind === 'invite') {
      prtsAudio.playCombatAlert();
      sceneRef.current.fireBeam({ x: fromPt.x, y: fromPt.y }, { x: toPt.x, y: toPt.y }, '#ff334b');
      sceneRef.current.triggerUnitCelebrate(myProfile.id, 2.4);
      sceneRef.current.triggerUnitCelebrate(doc.id, 2.6);
      pushBubble(myProfile.id, `⚔️ 发起联合突袭演习！`, '#ff334b');
      setTimeout(() => pushBubble(doc.id, `作战讯号已锁定，随时出击！`, '#ff334b'), 550);
      onSendInvite(doc);
    } else {
      // Walk right beside the doctor and greet with operator quote!
      prtsAudio.playClick();
      const approachLat = dLat - 0.00055;
      const approachLng = dLng - 0.00055;
      waypointRef.current = { lat: approachLat, lng: approachLng, targetDocId: doc.id };
      sceneRef.current.fireBeam({ x: fromPt.x, y: fromPt.y }, { x: toPt.x, y: toPt.y }, '#00e5ff');
      sceneRef.current.triggerUnitCelebrate(doc.id, 2.2);
      const quote = myProfile.assistant.quote || '博士，附近发现罗德岛友方干员！';
      pushBubble(myProfile.id, `👋 ${quote.slice(0, 22)}`, '#00e5ff', 3600);
      setTimeout(
        () => pushBubble(doc.id, `✨ ${(doc.assistant.quote || '收到问候！').slice(0, 22)}`, doc.assistant.color, 3600),
        650,
      );
      onSendGreet?.(doc, `在战术地图上向你打了个招呼！（${myProfile.assistant.cnName}）`);
    }
  };

  if (!enabled) return null;

  const focusedDoctor =
    active3DDoctors.find((d) => d.id === lockedDoctorId) ||
    active3DDoctors.find((d) => d.id === nearbyPromptDocId) ||
    null;

  const focusedBadge = focusedDoctor ? badges.find((b) => b.id === focusedDoctor.id) : null;

  // Holdable D-pad button bindings (works smoothly on both touch & mouse!)
  const bindHold = (dir: keyof typeof keysRef.current) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      waypointRef.current = null;
      keysRef.current[dir] = true;
    },
    onPointerUp: () => {
      keysRef.current[dir] = false;
    },
    onPointerLeave: () => {
      keysRef.current[dir] = false;
    },
    onPointerCancel: () => {
      keysRef.current[dir] = false;
    },
  });

  return (
    <>
      {/* 1. Single Shared Transparent Three.js WebGL Overlay (pointer-events-none so Leaflet pan/zoom works natively) */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none z-[340]"
      />

      {/* 2. Synchronized Floating PRTS Nameplates & Speech Bubbles */}
      <div className="absolute inset-0 pointer-events-none z-[355] overflow-hidden">
        {badges.map((b) => (
          <div
            key={b.id}
            style={{
              transform: `translate3d(${Math.round(b.x)}px, ${Math.round(b.y)}px, 0)`,
            }}
            className="absolute top-0 left-0 will-change-transform"
          >
            {/* Floating Speech Bubble above head */}
            {b.bubble && (
              <div
                className="absolute -translate-x-1/2 -top-[104px] px-2.5 py-1 rounded-md bg-[#09111f]/95 border text-[10px] font-mono text-white whitespace-nowrap shadow-[0_4px_18px_rgba(0,0,0,0.75)] backdrop-blur-md animate-in fade-in zoom-in-95"
                style={{ borderColor: b.accent }}
              >
                {b.bubble}
              </div>
            )}

            {/* Compact Ground Nameplate Pill under pedestal */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (b.isSelf) {
                  prtsAudio.playClick();
                  onSelectDoctor(myProfile);
                } else {
                  const doc = active3DDoctors.find((d) => d.id === b.id);
                  if (doc) {
                    prtsAudio.playTargetDetected();
                    setLockedDoctorId(doc.id);
                  }
                }
              }}
              className={`pointer-events-auto absolute -translate-x-1/2 top-2 px-2 py-0.5 rounded bg-[#080d16]/90 border text-[10px] font-mono whitespace-nowrap flex items-center gap-1 shadow-lg transition-all hover:scale-105 ${
                b.isSelf
                  ? 'border-[#ffde00]/80 text-[#ffde00] font-bold'
                  : b.isSelected
                  ? 'border-[#00e5ff] text-white shadow-[0_0_12px_rgba(0,229,255,0.4)] font-bold'
                  : 'border-slate-700/90 text-slate-200 hover:border-[#00e5ff]/70'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: b.accent }} />
              <span className="max-w-[78px] truncate">{b.isSelf ? `YOU · ${b.sub}` : b.name}</span>
              {!b.isSelf && b.distance !== undefined && (
                <span className="text-[9px] text-[#00e5ff]">
                  {b.distance < 1000 ? `${b.distance}m` : `${(b.distance / 1000).toFixed(1)}k`}
                </span>
              )}
            </button>
          </div>
        ))}
      </div>

      {/* 3. Direct On-Map Target Interaction Action Bar (appears when locked or near another 3D Doctor!) */}
      {focusedDoctor && focusedBadge && (
        <div
          className="absolute z-[390] pointer-events-auto left-1/2 -translate-x-1/2 top-16 sm:top-16 max-w-[calc(100vw-1.5rem)] animate-in fade-in slide-in-from-top-2"
        >
          <div className="bg-[#0b1322]/95 border border-[#00e5ff]/60 rounded-lg px-2.5 py-2 shadow-[0_0_25px_rgba(0,229,255,0.28)] backdrop-blur-md flex flex-wrap items-center justify-center gap-1.5 font-mono text-xs">
            <div className="flex items-center gap-1.5 pr-2 border-r border-slate-700/80">
              <span
                className="w-2 h-2 rounded-full animate-pulse"
                style={{ backgroundColor: focusedDoctor.assistant.color }}
              />
              <span className="font-bold text-white text-[11px]">{focusedDoctor.name}</span>
              <span className="text-[10px] text-[#00e5ff]">({focusedDoctor.assistant.cnName})</span>
              {focusedBadge.distance !== undefined && (
                <span className="text-[10px] text-[#ffde00] font-bold">
                  {focusedBadge.distance < 1000
                    ? `${focusedBadge.distance}m`
                    : `${(focusedBadge.distance / 1000).toFixed(1)}km`}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => fireInteraction(focusedDoctor, 'sanity')}
              className="px-2.5 py-1 rounded bg-[#ffde00]/20 hover:bg-[#ffde00]/35 text-[#ffde00] border border-[#ffde00]/60 text-[11px] font-bold flex items-center gap-1 transition-all active:scale-95"
            >
              <Zap size={12} /> <span>理智光束</span>
            </button>

            <button
              type="button"
              onClick={() => fireInteraction(focusedDoctor, 'invite')}
              className="px-2.5 py-1 rounded bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 border border-rose-500/50 text-[11px] font-bold flex items-center gap-1 transition-all active:scale-95"
            >
              <Swords size={12} /> <span>演习</span>
            </button>

            <button
              type="button"
              onClick={() => fireInteraction(focusedDoctor, 'greet')}
              className="px-2.5 py-1 rounded bg-[#00e5ff]/20 hover:bg-[#00e5ff]/35 text-[#00e5ff] border border-[#00e5ff]/50 text-[11px] font-bold flex items-center gap-1 transition-all active:scale-95"
            >
              <Hand size={12} /> <span>贴贴问候</span>
            </button>

            <button
              type="button"
              onClick={() => {
                prtsAudio.playClick();
                onSelectDoctor(focusedDoctor);
              }}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 text-[11px] font-bold flex items-center gap-1 transition-all"
            >
              <Box size={12} className="text-[#00e5ff]" /> <span>完整档案</span>
            </button>

            <button
              type="button"
              onClick={() => setLockedDoctorId(null)}
              className="px-1.5 py-1 text-slate-400 hover:text-white text-[11px]"
              title="取消锁定"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* 4. On-Map 3D Controller Dock (Bottom-Left on Desktop, Compact Collapsible Touch Pad on Mobile) */}
      <div className="absolute left-3 bottom-[76px] sm:bottom-[82px] z-[395] pointer-events-auto flex flex-col items-start gap-1.5 font-mono select-none">
        {showDpad ? (
          <div className="bg-[#0b1322]/92 border border-[#00e5ff]/45 rounded-xl p-2.5 shadow-[0_8px_28px_rgba(0,0,0,0.75)] backdrop-blur-md flex items-center gap-3">
            {/* Touch & Mouse Holdable Tactical D-Pad */}
            <div className="grid grid-cols-3 gap-1 w-[98px] h-[98px] touch-none">
              <div />
              <button
                type="button"
                {...bindHold('up')}
                className="rounded bg-[#132036] active:bg-[#00e5ff] active:text-slate-950 border border-[#00e5ff]/40 text-[#00e5ff] flex items-center justify-center shadow touch-none"
                title="向北移动 (W / ↑)"
              >
                <ArrowUp size={15} />
              </button>
              <div />

              <button
                type="button"
                {...bindHold('left')}
                className="rounded bg-[#132036] active:bg-[#00e5ff] active:text-slate-950 border border-[#00e5ff]/40 text-[#00e5ff] flex items-center justify-center shadow touch-none"
                title="向西移动 (A / ←)"
              >
                <ArrowLeft size={15} />
              </button>
              <button
                type="button"
                onClick={() => {
                  prtsAudio.playClick();
                  sceneRef.current?.triggerUnitCelebrate(myProfile.id, 2.2);
                  pushBubble(myProfile.id, myProfile.assistant.quote.slice(0, 24), '#ffde00');
                }}
                className="rounded bg-[#ffde00]/20 hover:bg-[#ffde00]/35 border border-[#ffde00]/60 text-[#ffde00] flex items-center justify-center text-[9px] font-black"
                title="干员互动动作"
              >
                ACT
              </button>
              <button
                type="button"
                {...bindHold('right')}
                className="rounded bg-[#132036] active:bg-[#00e5ff] active:text-slate-950 border border-[#00e5ff]/40 text-[#00e5ff] flex items-center justify-center shadow touch-none"
                title="向东移动 (D / →)"
              >
                <ArrowRight size={15} />
              </button>

              <div />
              <button
                type="button"
                {...bindHold('down')}
                className="rounded bg-[#132036] active:bg-[#00e5ff] active:text-slate-950 border border-[#00e5ff]/40 text-[#00e5ff] flex items-center justify-center shadow touch-none"
                title="向南移动 (S / ↓)"
              >
                <ArrowDown size={15} />
              </button>
              <div />
            </div>

            {/* Tactical Quick Toggles */}
            <div className="flex flex-col gap-1.5 min-w-[152px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold text-[#00e5ff] flex items-center gap-1 whitespace-nowrap">
                  <Crosshair size={11} /> 3D 地图操控
                </span>
                <button
                  type="button"
                  onClick={() => setShowDpad(false)}
                  className="text-[10px] text-slate-400 hover:text-white px-1"
                  title="收起摇杆面板"
                >
                  —
                </button>
              </div>
              <div className="text-[9px] text-slate-400 leading-tight whitespace-nowrap">
                点击地图寻路 · WASD 奔跑
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    prtsAudio.playClick();
                    setDisplayMode((m) => (m === 'hologram' ? 'standard' : 'hologram'));
                  }}
                  className={`flex-1 py-1 px-1.5 rounded text-[10px] border font-bold flex items-center justify-center gap-1 whitespace-nowrap ${
                    displayMode === 'hologram'
                      ? 'bg-[#00e5ff] text-slate-950 border-[#00e5ff]'
                      : 'bg-slate-900 text-cyan-300 border-slate-700 hover:border-cyan-500'
                  }`}
                >
                  <Sparkles size={10} className="shrink-0" /> 全息
                </button>
                <button
                  type="button"
                  onClick={() => {
                    prtsAudio.playClick();
                    setFollowCamera((f) => !f);
                  }}
                  className={`flex-1 py-1 px-1.5 rounded text-[10px] border font-bold whitespace-nowrap ${
                    followCamera
                      ? 'bg-[#ffde00]/25 text-[#ffde00] border-[#ffde00]'
                      : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
                  }`}
                >
                  跟随
                </button>
                <button
                  type="button"
                  onClick={() => {
                    prtsAudio.playClick();
                    setStance((s) => (s === 'auto' ? 'run' : s === 'run' ? 'rig' : 'auto'));
                  }}
                  className="py-1 px-1.5 rounded text-[10px] border bg-slate-900 text-slate-300 border-slate-700 hover:border-[#00e5ff] whitespace-nowrap"
                  title="切换常驻姿态"
                >
                  {stance === 'auto' ? '自动' : stance === 'run' ? '奔跑' : '动作'}
                </button>
              </div>

              {walkOffsetMeters > 15 && (
                <div className="flex items-center gap-1 pt-0.5">
                  {onSyncWalkedPosition && (
                    <button
                      type="button"
                      onClick={() => {
                        prtsAudio.playPRTSBoot();
                        onSyncWalkedPosition(avatarPosRef.current.lat, avatarPosRef.current.lng);
                        pushBubble(myProfile.id, '📡 已将新坐标广播至雷达', '#00e5ff');
                      }}
                      className="flex-1 py-1 px-1.5 rounded bg-[#00e5ff]/20 hover:bg-[#00e5ff]/35 text-[#00e5ff] border border-[#00e5ff]/50 text-[9px] font-bold flex items-center justify-center gap-1"
                    >
                      <Radio size={9} /> 同步信标
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      prtsAudio.playClick();
                      avatarPosRef.current = { lat: baseLat, lng: baseLng };
                      waypointRef.current = null;
                      setWalkOffsetMeters(0);
                      map?.flyTo([baseLat, baseLng], map.getZoom(), { duration: 0.6 });
                    }}
                    className="py-1 px-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[9px] flex items-center gap-0.5"
                    title="返回真实 GPS 位置"
                  >
                    <Compass size={9} /> 归位
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              setShowDpad(true);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[#0b1322]/92 border border-[#00e5ff]/50 text-[#00e5ff] text-[11px] font-bold shadow-lg backdrop-blur-md flex items-center gap-1.5"
          >
            <Crosshair size={13} /> 展开 3D 摇杆
          </button>
        )}
      </div>
    </>
  );
};

export default TacticalMap3DLayer;
