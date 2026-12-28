import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type L from 'leaflet';
import confetti from 'canvas-confetti';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Box,
  Camera,
  Check,
  Compass,
  Copy,
  Download,
  Gamepad2,
  Hand,
  Radio,
  Radar,
  Scroll,
  Sparkles,
  Swords,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type { DoctorProfile, StageDisplayMode, StageMotionMode } from '../types';
import { getConsoleRecordForOperator } from '../data/consoleCatalog';
import {
  TacticalMapScene,
  type MapCrateDescriptor,
  type MapUnitDescriptor,
} from '../three/tacticalMapScene';
import { generateTacticalPosterDataUrl } from '../utils/posterGenerator';
import { calculateDistance } from '../utils/geoutils';
import { prtsAudio } from '../utils/audio';

export interface TacticalMap3DLayerProps {
  map: L.Map | null;
  myProfile: DoctorProfile;
  nearbyDoctors: DoctorProfile[];
  locationName: string;
  enabled: boolean;
  onSyncWalkedPosition?: (lat: number, lng: number) => void;
  onSelectDoctor: (doc: DoctorProfile) => void;
  onSendSanity: (doc: DoctorProfile) => void;
  onSendInvite: (doc: DoctorProfile) => void;
  onSendGreet?: (doc: DoctorProfile, msg: string) => void;
  onGainSanity?: (amount: number, reason: string) => void;
  onNotify?: (msg: string, tone?: 'cyan' | 'gold' | 'emerald' | 'rose') => void;
  onActive3DIdsChange?: (ids: string[]) => void;
}

interface StreetCrate {
  id: string;
  lat: number;
  lng: number;
  kind: 'sanity' | 'clue';
  clueNum?: number;
  label: string;
  color: string;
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
  isPatrol?: boolean;
  distance?: number;
  bubble?: string;
}

interface CrateScreenTag {
  id: string;
  x: number;
  y: number;
  label: string;
  color: string;
  kind: 'sanity' | 'clue';
}

const MAX_3D_DOCTORS = 5; // +3 player squad = max 8 live animated 3D characters on 1 shared WebGL context!
const PROXIMITY_METERS = 320;
const PICKUP_METERS = 80;

function spawnCratesAround(lat: number, lng: number, ownedClues: number[]): StreetCrate[] {
  const missingClues = [1, 2, 3, 4, 5, 6, 7].filter((n) => !ownedClues.includes(n));
  const offsets: Array<[number, number, 'sanity' | 'clue']> = [
    [0.0019, 0.0022, 'clue'],
    [-0.0021, 0.0018, 'sanity'],
    [0.0016, -0.0024, 'clue'],
    [-0.0018, -0.0020, 'sanity'],
  ];
  return offsets.map(([dLat, dLng, kind], idx) => {
    const clueNum =
      kind === 'clue'
        ? missingClues[idx % Math.max(1, missingClues.length)] ?? ((idx % 7) + 1)
        : undefined;
    return {
      id: `crate_${Date.now()}_${idx}`,
      lat: lat + dLat + (Math.random() - 0.5) * 0.0006,
      lng: lng + dLng + (Math.random() - 0.5) * 0.0006,
      kind,
      clueNum,
      label: kind === 'sanity' ? '⚡ 应急理智箱 +15' : `📜 线索 ${clueNum}`,
      color: kind === 'sanity' ? '#ffde00' : '#00e5ff',
    };
  });
}

export const TacticalMap3DLayer: React.FC<TacticalMap3DLayerProps> = ({
  map,
  myProfile,
  nearbyDoctors,
  locationName,
  enabled,
  onSyncWalkedPosition,
  onSelectDoctor,
  onSendSanity,
  onSendInvite,
  onSendGreet,
  onGainSanity,
  onNotify,
  onActive3DIdsChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<TacticalMapScene | null>(null);

  const baseLat = myProfile.isCamouflaged && myProfile.jitterLat ? myProfile.jitterLat : myProfile.lat;
  const baseLng = myProfile.isCamouflaged && myProfile.jitterLng ? myProfile.jitterLng : myProfile.lng;
  const safeBaseLat = Number.isFinite(baseLat) ? baseLat : 31.1925;
  const safeBaseLng = Number.isFinite(baseLng) ? baseLng : 121.3039;

  // Player leader position + trail breadcrumbs for 3-operator squad formation!
  const avatarPosRef = useRef<{ lat: number; lng: number }>({ lat: safeBaseLat, lng: safeBaseLng });
  const headingRef = useRef<number>(0);
  const trailRef = useRef<Array<{ lat: number; lng: number; yaw: number }>>([]);
  const waypointRef = useRef<{ lat: number; lng: number; targetDocId?: string; targetCrateId?: string } | null>(null);
  const keysRef = useRef({ up: false, down: false, left: false, right: false });

  // Autonomous patrol offsets for drill/patrol doctors so the streets feel alive!
  const patrolStateRef = useRef<Map<string, { lat: number; lng: number; targetLat: number; targetLng: number; yaw: number; waitUntil: number }>>(new Map());

  // Collectible 3D crates & Clue 1-7 collection progression
  const [collectedClues, setCollectedClues] = useState<number[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('prts_collected_clues') || '[]');
      return Array.isArray(saved) ? saved : [7];
    } catch {
      return [7];
    }
  });
  const collectedCluesRef = useRef(collectedClues);
  collectedCluesRef.current = collectedClues;

  const cratesRef = useRef<StreetCrate[]>(spawnCratesAround(safeBaseLat, safeBaseLng, collectedClues));
  const [crateTags, setCrateTags] = useState<CrateScreenTag[]>([]);

  // Interactive game state
  const [squadMode, setSquadMode] = useState(true);
  const [displayMode, setDisplayMode] = useState<StageDisplayMode>('standard');
  const [showDpad, setShowDpad] = useState(false);
  const [lockedDoctorId, setLockedDoctorId] = useState<string | null>(null);
  const [nearbyPromptDocId, setNearbyPromptDocId] = useState<string | null>(null);
  const [walkOffsetMeters, setWalkOffsetMeters] = useState(0);
  const [badges, setBadges] = useState<ScreenBadge[]>([]);
  const [bubbles, setBubbles] = useState<FloatingBubble[]>([]);
  const [posterUrl, setPosterUrl] = useState<string | null>(null);
  const [copiedShareText, setCopiedShareText] = useState(false);

  const bubblesRef = useRef(bubbles);
  bubblesRef.current = bubbles;
  const myProfileRef = useRef(myProfile);
  myProfileRef.current = myProfile;
  const lockedRef = useRef(lockedDoctorId);
  lockedRef.current = lockedDoctorId;
  const squadModeRef = useRef(squadMode);
  squadModeRef.current = squadMode;

  useEffect(() => {
    try {
      localStorage.setItem('prts_collected_clues', JSON.stringify(collectedClues));
    } catch { /* ignore */ }
  }, [collectedClues]);

  // Re-anchor if real GPS jumps significantly
  const lastBaseRef = useRef({ lat: safeBaseLat, lng: safeBaseLng });
  useEffect(() => {
    const moved = calculateDistance(lastBaseRef.current.lat, lastBaseRef.current.lng, safeBaseLat, safeBaseLng);
    if (moved > 80) {
      lastBaseRef.current = { lat: safeBaseLat, lng: safeBaseLng };
      avatarPosRef.current = { lat: safeBaseLat, lng: safeBaseLng };
      trailRef.current = [];
      waypointRef.current = null;
      cratesRef.current = spawnCratesAround(safeBaseLat, safeBaseLng, collectedCluesRef.current);
      setWalkOffsetMeters(0);
    }
  }, [safeBaseLat, safeBaseLng]);

  const active3DDoctors = useMemo(() => {
    if (!enabled) return [];
    return nearbyDoctors
      .filter((d) => Boolean(getConsoleRecordForOperator(d.assistant)))
      .slice(0, MAX_3D_DOCTORS);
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
    if (getConsoleRecordForOperator(myProfile.assistant)) ids.push(myProfile.id);
    onActive3DIdsChange(ids);
  }, [enabled, active3DDoctors, myProfile.id, myProfile.assistant, onActive3DIdsChange]);

  const pushBubble = useCallback((unitId: string, text: string, accent = '#00e5ff', ttlMs = 3400) => {
    const expiresAt = Date.now() + ttlMs;
    setBubbles((prev) => [
      ...prev.filter((b) => b.unitId !== unitId && b.expiresAt > Date.now()),
      { unitId, text, accent, expiresAt },
    ]);
  }, []);

  // Greet the Doctor on initial 3D drop-in!
  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => {
      pushBubble(
        myProfileRef.current.id,
        `✨ ${myProfileRef.current.assistant.cnName}空降就位！点空投或地图开跑`,
        '#ffde00',
        4200,
      );
    }, 900);
    return () => clearTimeout(timer);
  }, [enabled, myProfile.assistant.id, pushBubble]);

  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setBubbles((prev) => (prev.some((b) => b.expiresAt <= now) ? prev.filter((b) => b.expiresAt > now) : prev));
    }, 700);
    return () => clearInterval(timer);
  }, []);

  // Trigger Full-Map 3D Sonar Shockwave!
  const fireSonarPulse = useCallback(() => {
    if (!map || !sceneRef.current) return;
    prtsAudio.playRadarPing();
    const pt = map.latLngToContainerPoint([avatarPosRef.current.lat, avatarPosRef.current.lng]);
    sceneRef.current.spawnShockwave(pt.x, pt.y, '#00e5ff', 48, 1.4);
    setTimeout(() => sceneRef.current?.spawnShockwave(pt.x, pt.y, '#ffde00', 30, 1.1), 180);
    pushBubble(myProfileRef.current.id, `📡 全域声呐展开！侦测到 ${active3DDoctorsRef.current.length} 名博士与 ${cratesRef.current.length} 个空投`, '#00e5ff', 3200);
    onNotify?.(`声呐脉冲已覆盖街区 · 发现 ${cratesRef.current.length} 个可拾取空投箱`, 'cyan');
  }, [map, pushBubble, onNotify]);

  // Squad Showoff Action
  const triggerSquadShowcase = useCallback(() => {
    if (!sceneRef.current) return;
    prtsAudio.playPRTSBoot();
    const p = myProfileRef.current;
    sceneRef.current.triggerUnitCelebrate(p.id, 2.6);
    sceneRef.current.triggerUnitCelebrate(`${p.id}_sq_0`, 2.6);
    sceneRef.current.triggerUnitCelebrate(`${p.id}_sq_1`, 2.6);
    pushBubble(p.id, `「${(p.assistant.quote || '罗德岛战术小队就绪！').slice(0, 26)}」`, '#ffde00', 3400);
  }, [pushBubble]);

  // Capture Live 3D Tactical Share Poster!
  const handleCapturePoster = useCallback(() => {
    prtsAudio.playClick();
    const url = generateTacticalPosterDataUrl({
      webglCanvas: canvasRef.current,
      profile: myProfileRef.current,
      locationName,
      collectedClues: collectedCluesRef.current,
      squadMode: squadModeRef.current,
      nearbyCount: active3DDoctorsRef.current.length,
    });
    if (url) setPosterUrl(url);
  }, [locationName]);

  // Keyboard shortcuts: WASD / Arrows + 1/2/3/4 tactical hotkeys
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
      if (k === '1') fireSonarPulse();
      if (k === '2') { prtsAudio.playClick(); setSquadMode((v) => !v); }
      if (k === '3') triggerSquadShowcase();
      if (k === '4') handleCapturePoster();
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
  }, [enabled, fireSonarPulse, triggerSquadShowcase, handleCapturePoster]);

  // Direct Map Click: Click a 3D Crate -> Sprint to collect; Click a 3D Doctor -> Lock & Interact; Click ground -> Move Squad!
  useEffect(() => {
    if (!map || !enabled) return;
    const onMapClick = (e: L.LeafletMouseEvent) => {
      const clickPt = e.containerPoint;

      // 1. Check 3D Supply/Clue Crates first
      for (const crate of cratesRef.current) {
        const pt = map.latLngToContainerPoint([crate.lat, crate.lng]);
        if (Math.hypot(clickPt.x - pt.x, clickPt.y - (pt.y - 16)) < 38) {
          prtsAudio.playClick();
          waypointRef.current = { lat: crate.lat, lng: crate.lng, targetCrateId: crate.id };
          pushBubble(myProfileRef.current.id, `🏃 小队全速前往回收 ${crate.label}`, crate.color, 2200);
          return;
        }
      }

      // 2. Check nearby 3D Doctors
      for (const doc of active3DDoctorsRef.current) {
        const patrol = patrolStateRef.current.get(doc.id);
        const dLat = patrol ? patrol.lat : doc.isCamouflaged && doc.jitterLat ? doc.jitterLat : doc.lat;
        const dLng = patrol ? patrol.lng : doc.isCamouflaged && doc.jitterLng ? doc.jitterLng : doc.lng;
        const pt = map.latLngToContainerPoint([dLat, dLng]);
        if (Math.hypot(clickPt.x - pt.x, clickPt.y - (pt.y - 30)) < 46) {
          prtsAudio.playTargetDetected();
          setLockedDoctorId(doc.id);
          return;
        }
      }

      // 3. Check self
      const selfPt = map.latLngToContainerPoint([avatarPosRef.current.lat, avatarPosRef.current.lng]);
      if (Math.hypot(clickPt.x - selfPt.x, clickPt.y - (selfPt.y - 30)) < 42) {
        triggerSquadShowcase();
        return;
      }

      // 4. Open ground -> Sprint Squad to clicked coordinate!
      prtsAudio.playClick();
      waypointRef.current = { lat: e.latlng.lat, lng: e.latlng.lng };
    };

    map.on('click', onMapClick);
    return () => {
      map.off('click', onMapClick);
    };
  }, [map, enabled, pushBubble, triggerSquadShowcase]);

  // Main 60fps Game Loop: Squad Trail Physics, Crate Collection, Patrol AI, WebGL Sync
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
      const degPerSec = 0.00072 * Math.pow(2, Math.max(0, 15.5 - zoom));
      // Larger, bolder 3D characters so they truly command the battlefield!
      const scalePx = Math.max(12.5, Math.min(21, 15.2 + (zoom - 14) * 1.35));

      // 1. Player Leader Movement (WASD / D-Pad / Click-to-Move)
      let vx = (keysRef.current.right ? 1 : 0) - (keysRef.current.left ? 1 : 0);
      let vy = (keysRef.current.up ? 1 : 0) - (keysRef.current.down ? 1 : 0);
      let isMoving = false;
      const cosLat = Math.max(0.35, Math.cos((avatarPosRef.current.lat * Math.PI) / 180));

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

      // Record breadcrumb trail when leader moves (drives smooth 3-Operator Squad Follow!)
      if (isMoving) {
        const trail = trailRef.current;
        const last = trail[0];
        if (!last || Math.hypot(last.lat - avatarPosRef.current.lat, last.lng - avatarPosRef.current.lng) > 0.00008) {
          trail.unshift({
            lat: avatarPosRef.current.lat,
            lng: avatarPosRef.current.lng,
            yaw: headingRef.current,
          });
          if (trail.length > 48) trail.pop();
        }
      }

      // 2. Check Collectible 3D Crates Pickup!
      const selfPt = map.latLngToContainerPoint([avatarPosRef.current.lat, avatarPosRef.current.lng]);
      for (let i = cratesRef.current.length - 1; i >= 0; i--) {
        const crate = cratesRef.current[i];
        const distM = calculateDistance(avatarPosRef.current.lat, avatarPosRef.current.lng, crate.lat, crate.lng);
        if (distM <= PICKUP_METERS) {
          const cPt = map.latLngToContainerPoint([crate.lat, crate.lng]);
          scene.spawnShockwave(cPt.x, cPt.y, crate.color, 18, 0.95);
          scene.triggerUnitCelebrate(myProfileRef.current.id, 1.8);
          prtsAudio.playSanityChime();
          confetti({
            particleCount: 40,
            spread: 60,
            origin: { y: 0.6 },
            colors: [crate.color, '#ffffff', '#ffde00'],
          });

          if (crate.kind === 'sanity') {
            onGainSanity?.(15, '拾取街区应急理智空投箱');
            pushBubble(myProfileRef.current.id, '⚡ 拾取应急理智箱！理智 +15', '#ffde00', 3000);
            onNotify?.('⚡ 成功回收街区【应急理智空投箱】，理智 +15！', 'gold');
          } else if (crate.clueNum) {
            const cNum = crate.clueNum;
            const prev = collectedCluesRef.current;
            const next = prev.includes(cNum) ? prev : [...prev, cNum].sort((a, b) => a - b);
            setCollectedClues(next);
            if (next.length === 7 && prev.length < 7) {
              pushBubble(myProfileRef.current.id, '🎉 7条线索集齐！罗德岛线索交流开启！', '#ffde00', 4500);
              onNotify?.('🎉 线索 1~7 全部集齐！罗德岛会客室线索交流派对已启动！', 'gold');
              confetti({ particleCount: 110, spread: 95, origin: { y: 0.55 } });
            } else {
              pushBubble(myProfileRef.current.id, `📜 成功截获【线索 ${cNum}】(${next.length}/7)`, '#00e5ff', 3000);
              onNotify?.(`📜 回收加密信标，获得【线索 ${cNum}】(${next.length}/7)`, 'cyan');
            }
          }

          // Replace collected crate with a fresh drop slightly further away
          cratesRef.current.splice(i, 1);
          const angle = Math.random() * Math.PI * 2;
          const distDeg = 0.0022 + Math.random() * 0.0014;
          const nextMissing = [1, 2, 3, 4, 5, 6, 7].filter((n) => !collectedCluesRef.current.includes(n));
          const nextKind: 'sanity' | 'clue' = Math.random() < 0.55 && nextMissing.length > 0 ? 'clue' : 'sanity';
          const nextClue = nextKind === 'clue' ? nextMissing[Math.floor(Math.random() * nextMissing.length)] : undefined;
          cratesRef.current.push({
            id: `crate_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            lat: avatarPosRef.current.lat + Math.sin(angle) * distDeg,
            lng: avatarPosRef.current.lng + (Math.cos(angle) * distDeg) / cosLat,
            kind: nextKind,
            clueNum: nextClue,
            label: nextKind === 'sanity' ? '⚡ 应急理智箱 +15' : `📜 线索 ${nextClue}`,
            color: nextKind === 'sanity' ? '#ffde00' : '#00e5ff',
          });
        }
      }

      // 3. Build 3D Unit Descriptors (Player's 3-Operator Squad + Nearby Live/Patrol Doctors)
      const selfProfile = myProfileRef.current;
      const descriptors: MapUnitDescriptor[] = [];
      const nextBadges: ScreenBadge[] = [];
      const activeBubbles = bubblesRef.current;
      const bubbleFor = (id: string) => activeBubbles.find((b) => b.unitId === id && b.expiresAt > Date.now())?.text;

      // Leader (Assistant)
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
          scalePx: scalePx * 1.08,
        });
        nextBadges.push({
          id: selfProfile.id,
          name: selfProfile.name,
          sub: selfProfile.assistant.cnName,
          x: selfPt.x,
          y: selfPt.y,
          accent: '#ffde00',
          isSelf: true,
          isSelected: false,
          bubble: bubbleFor(selfProfile.id),
        });
      }

      // 2 Squad Wingmen (Support Operators following smoothly in tactical formation!)
      if (squadModeRef.current) {
        const flankOffsets = [
          { trailIdx: 7, sideLat: -0.00028, sideLng: -0.00052 },
          { trailIdx: 14, sideLat: -0.00028, sideLng: 0.00052 },
        ];
        selfProfile.supportOperators.slice(0, 2).forEach((sup, idx) => {
          const rec = getConsoleRecordForOperator(sup.operator);
          if (!rec) return;
          const slot = flankOffsets[idx];
          const crumb = trailRef.current[Math.min(slot.trailIdx, trailRef.current.length - 1)];
          const sLat = isMoving && crumb ? crumb.lat : avatarPosRef.current.lat + slot.sideLat;
          const sLng = isMoving && crumb ? crumb.lng : avatarPosRef.current.lng + slot.sideLng;
          const sPt = map.latLngToContainerPoint([sLat, sLng]);
          descriptors.push({
            id: `${selfProfile.id}_sq_${idx}`,
            glb: rec.glb,
            accentColor: sup.operator.color || '#00e5ff',
            isSelf: false,
            isSquadMate: true,
            screenX: sPt.x,
            screenY: sPt.y,
            headingYaw: isMoving && crumb ? crumb.yaw : headingRef.current,
            motion: isMoving ? 'run' : 'idle',
            selected: false,
            scalePx: scalePx * 0.9,
          });
        });
      }

      // Nearby Doctors (with gentle street patrol AI for drill/patrol operators!)
      let closestDoc: DoctorProfile | null = null;
      let closestDistM = Infinity;
      let lockedDocObj: DoctorProfile | null = null;
      let focusPt: { x: number; y: number } | null = null;

      for (const doc of active3DDoctorsRef.current) {
        const rec = getConsoleRecordForOperator(doc.assistant);
        if (!rec) continue;
        const anchorLat = doc.isCamouflaged && doc.jitterLat ? doc.jitterLat : doc.lat;
        const anchorLng = doc.isCamouflaged && doc.jitterLng ? doc.jitterLng : doc.lng;

        let dLat = anchorLat;
        let dLng = anchorLng;
        let docMotion: StageMotionMode = 'idle';
        let docYaw = -0.25;

        // Gentle autonomous patrol for drill doctors when not locked/interacting
        if (doc.isDrillTarget && !doc.isBeacon) {
          let ps = patrolStateRef.current.get(doc.id);
          if (!ps) {
            ps = {
              lat: anchorLat,
              lng: anchorLng,
              targetLat: anchorLat + (Math.random() - 0.5) * 0.0014,
              targetLng: anchorLng + (Math.random() - 0.5) * 0.0014,
              yaw: 0,
              waitUntil: nowSec + 1.5 + Math.random() * 2.5,
            };
            patrolStateRef.current.set(doc.id, ps);
          }
          const nearPlayer = calculateDistance(avatarPosRef.current.lat, avatarPosRef.current.lng, ps.lat, ps.lng) < PROXIMITY_METERS;
          if (lockedRef.current !== doc.id && !nearPlayer) {
            if (nowSec > ps.waitUntil) {
              const pDLat = ps.targetLat - ps.lat;
              const pDLng = ps.targetLng - ps.lng;
              const pDist = Math.hypot(pDLat, pDLng * cosLat);
              const pStep = degPerSec * 0.28 * dt;
              if (pDist <= pStep * 1.5) {
                ps.waitUntil = nowSec + 2.5 + Math.random() * 3.5;
                ps.targetLat = anchorLat + (Math.random() - 0.5) * 0.0018;
                ps.targetLng = anchorLng + (Math.random() - 0.5) * 0.0018;
              } else {
                ps.lat += (pDLat / pDist) * pStep;
                ps.lng += ((pDLng * cosLat) / pDist) * (pStep / cosLat);
                ps.yaw = Math.atan2((pDLng * cosLat) / pDist, -(pDLat / pDist));
                docMotion = 'run';
              }
            }
          }
          dLat = ps.lat;
          dLng = ps.lng;
          docYaw = ps.yaw;
        }

        const distM = Math.round(calculateDistance(avatarPosRef.current.lat, avatarPosRef.current.lng, dLat, dLng));
        if (distM < closestDistM) {
          closestDistM = distM;
          closestDoc = doc;
        }
        if (doc.id === lockedRef.current) lockedDocObj = doc;

        const pt = map.latLngToContainerPoint([dLat, dLng]);
        const isFocused = lockedRef.current === doc.id || distM <= PROXIMITY_METERS;
        if (isFocused) {
          docYaw = Math.atan2(selfPt.x - pt.x, selfPt.y - pt.y);
          docMotion = 'idle';
          if (lockedRef.current === doc.id || (!lockedDocObj && closestDoc?.id === doc.id)) {
            focusPt = { x: pt.x, y: pt.y };
          }
        }

        descriptors.push({
          id: doc.id,
          glb: rec.glb,
          accentColor: doc.assistant.color || '#00e5ff',
          isSelf: false,
          screenX: pt.x,
          screenY: pt.y,
          headingYaw: docYaw,
          motion: docMotion,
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
          isPatrol: doc.isDrillTarget,
          distance: distM,
          bubble: bubbleFor(doc.id),
        });
      }

      // Sync 3D Crates
      const crateDescs: MapCrateDescriptor[] = [];
      const nextCrateTags: CrateScreenTag[] = [];
      for (const cr of cratesRef.current) {
        const pt = map.latLngToContainerPoint([cr.lat, cr.lng]);
        crateDescs.push({
          id: cr.id,
          screenX: pt.x,
          screenY: pt.y,
          color: cr.color,
          kind: cr.kind,
          scalePx,
        });
        nextCrateTags.push({
          id: cr.id,
          x: pt.x,
          y: pt.y,
          label: cr.label,
          color: cr.color,
          kind: cr.kind,
        });
      }

      scene.syncCrates(crateDescs);
      scene.syncUnits(descriptors, nowSec);

      if (waypointRef.current) {
        const wpPt = map.latLngToContainerPoint([waypointRef.current.lat, waypointRef.current.lng]);
        scene.setWaypoint({ x: selfPt.x, y: selfPt.y }, { x: wpPt.x, y: wpPt.y }, scalePx);
      } else {
        scene.setWaypoint(null, null);
      }

      if (focusPt) {
        scene.setProximityLink({ x: selfPt.x, y: selfPt.y }, focusPt, '#00e5ff');
      } else {
        scene.setProximityLink(null, null);
      }

      scene.render(t);

      // Throttled 30fps DOM overlay sync
      if (nowMs - lastUiSync > 32) {
        lastUiSync = nowMs;
        setBadges(nextBadges);
        setCrateTags(nextCrateTags);
        setWalkOffsetMeters(
          Math.round(calculateDistance(safeBaseLat, safeBaseLng, avatarPosRef.current.lat, avatarPosRef.current.lng)),
        );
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
  }, [map, enabled, safeBaseLat, safeBaseLng, onGainSanity, onNotify, pushBubble]);

  useEffect(() => {
    sceneRef.current?.setDisplayMode(displayMode);
  }, [displayMode]);

  const fireInteraction = (doc: DoctorProfile, kind: 'sanity' | 'invite' | 'greet') => {
    if (!map || !sceneRef.current) return;
    const patrol = patrolStateRef.current.get(doc.id);
    const dLat = patrol ? patrol.lat : doc.isCamouflaged && doc.jitterLat ? doc.jitterLat : doc.lat;
    const dLng = patrol ? patrol.lng : doc.isCamouflaged && doc.jitterLng ? doc.jitterLng : doc.lng;
    const fromPt = map.latLngToContainerPoint([avatarPosRef.current.lat, avatarPosRef.current.lng]);
    const toPt = map.latLngToContainerPoint([dLat, dLng]);

    headingRef.current = Math.atan2(toPt.x - fromPt.x, toPt.y - fromPt.y);

    if (kind === 'sanity') {
      prtsAudio.playSanityChime();
      sceneRef.current.fireBeam({ x: fromPt.x, y: fromPt.y }, { x: toPt.x, y: toPt.y }, '#ffde00');
      sceneRef.current.triggerUnitCelebrate(myProfile.id, 2.3);
      sceneRef.current.triggerUnitCelebrate(doc.id, 2.6);
      pushBubble(myProfile.id, `⚡ 投递理智顶剂 → ${doc.name}`, '#ffde00');
      setTimeout(() => pushBubble(doc.id, '收到！理智 +10，谢谢博士！', '#ffde00'), 520);
      confetti({ particleCount: 40, spread: 58, origin: { y: 0.6 }, colors: ['#ffde00', '#00e5ff', '#ffffff'] });
      onSendSanity(doc);
    } else if (kind === 'invite') {
      prtsAudio.playCombatAlert();
      sceneRef.current.fireBeam({ x: fromPt.x, y: fromPt.y }, { x: toPt.x, y: toPt.y }, '#ff334b');
      sceneRef.current.triggerUnitCelebrate(myProfile.id, 2.4);
      sceneRef.current.triggerUnitCelebrate(doc.id, 2.6);
      pushBubble(myProfile.id, '⚔️ 发起联合突袭切磋！', '#ff334b');
      setTimeout(() => pushBubble(doc.id, '作战暗号已接收，随时入队！', '#ff334b'), 520);
      onSendInvite(doc);
    } else {
      prtsAudio.playClick();
      waypointRef.current = { lat: dLat - 0.00045, lng: dLng - 0.00045, targetDocId: doc.id };
      sceneRef.current.fireBeam({ x: fromPt.x, y: fromPt.y }, { x: toPt.x, y: toPt.y }, '#00e5ff');
      sceneRef.current.triggerUnitCelebrate(doc.id, 2.2);
      pushBubble(myProfile.id, `👋 ${(myProfile.assistant.quote || '附近发现友方博士！').slice(0, 22)}`, '#00e5ff', 3500);
      setTimeout(
        () => pushBubble(doc.id, `✨ ${(doc.assistant.quote || '收到问候！').slice(0, 22)}`, doc.assistant.color, 3500),
        620,
      );
      onSendGreet?.(doc, `在战术地图上带着 3D 小队向你打了个招呼！（${myProfile.assistant.cnName}）`);
    }
  };

  if (!enabled) return null;

  const focusedDoctor =
    active3DDoctors.find((d) => d.id === lockedDoctorId) ||
    active3DDoctors.find((d) => d.id === nearbyPromptDocId) ||
    null;
  const focusedBadge = focusedDoctor ? badges.find((b) => b.id === focusedDoctor.id) : null;

  const bindHold = (dir: keyof typeof keysRef.current) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      waypointRef.current = null;
      keysRef.current[dir] = true;
    },
    onPointerUp: () => { keysRef.current[dir] = false; },
    onPointerLeave: () => { keysRef.current[dir] = false; },
    onPointerCancel: () => { keysRef.current[dir] = false; },
  });

  return (
    <>
      {/* 1. Single Shared Transparent Three.js WebGL Layer */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none z-[340]" />

      {/* 2. Synchronized Crate Labels + Operator Nameplates + Speech Bubbles */}
      <div className="absolute inset-0 pointer-events-none z-[355] overflow-hidden">
        {/* Collectible Street Crates clickable tags */}
        {crateTags.map((cr) => (
          <button
            key={cr.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const target = cratesRef.current.find((c) => c.id === cr.id);
              if (target) {
                prtsAudio.playClick();
                waypointRef.current = { lat: target.lat, lng: target.lng, targetCrateId: target.id };
                pushBubble(myProfile.id, `🏃 小队前往回收 ${target.label}`, target.color, 2200);
              }
            }}
            style={{
              transform: `translate3d(${Math.round(cr.x)}px, ${Math.round(cr.y)}px, 0)`,
              borderColor: `${cr.color}88`,
              color: cr.color,
            }}
            className="pointer-events-auto absolute top-0 left-0 -translate-x-1/2 translate-y-2 px-1.5 py-0.5 rounded bg-[#070c14]/90 border text-[9px] font-mono font-bold whitespace-nowrap shadow-lg hover:scale-110 transition-transform will-change-transform"
          >
            {cr.label}
          </button>
        ))}

        {/* Operator Nameplates & Speech Bubbles */}
        {badges.map((b) => (
          <div
            key={b.id}
            style={{ transform: `translate3d(${Math.round(b.x)}px, ${Math.round(b.y)}px, 0)` }}
            className="absolute top-0 left-0 will-change-transform"
          >
            {b.bubble && (
              <div
                className="absolute -translate-x-1/2 -top-[116px] px-2.5 py-1 rounded-md bg-[#080f1d]/95 border text-[10px] font-mono text-white whitespace-nowrap shadow-[0_6px_22px_rgba(0,0,0,0.8)] backdrop-blur-md animate-in fade-in zoom-in-95"
                style={{ borderColor: b.accent }}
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
                  const doc = active3DDoctors.find((d) => d.id === b.id);
                  if (doc) {
                    prtsAudio.playTargetDetected();
                    setLockedDoctorId(doc.id);
                  }
                }
              }}
              className={`pointer-events-auto absolute -translate-x-1/2 top-2 px-2 py-0.5 rounded bg-[#070c15]/92 border text-[10px] font-mono whitespace-nowrap flex items-center gap-1 shadow-lg transition-all hover:scale-105 ${
                b.isSelf
                  ? 'border-[#ffde00]/90 text-[#ffde00] font-bold shadow-[0_0_12px_rgba(255,222,0,0.22)]'
                  : b.isSelected
                  ? 'border-[#00e5ff] text-white shadow-[0_0_14px_rgba(0,229,255,0.45)] font-bold'
                  : 'border-slate-700/90 text-slate-200 hover:border-[#00e5ff]/70'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: b.accent }} />
              <span className="max-w-[84px] truncate">{b.isSelf ? `YOU · ${b.sub}` : b.name}</span>
              {!b.isSelf && b.distance !== undefined && (
                <span className="text-[9px] text-[#00e5ff]">
                  {b.distance < 1000 ? `${b.distance}m` : `${(b.distance / 1000).toFixed(1)}k`}
                </span>
              )}
            </button>
          </div>
        ))}
      </div>

      {/* 3. Compact Clue 1-7 Street Collection Bar (top-left under telemetry) */}
      <div className="absolute top-[54px] left-2.5 z-[375] pointer-events-auto flex items-center gap-1.5 bg-[#080e1a]/88 border border-slate-800/90 rounded-lg px-2 py-1 backdrop-blur-md shadow-lg font-mono">
        <Scroll size={11} className="text-[#ffde00] shrink-0" />
        <span className="text-[10px] text-slate-400 hidden sm:inline">线索</span>
        <div className="flex items-center gap-0.5">
          {[1, 2, 3, 4, 5, 6, 7].map((n) => {
            const owned = collectedClues.includes(n);
            return (
              <span
                key={n}
                className={`w-4 h-4 rounded text-[9px] font-bold flex items-center justify-center border transition-all ${
                  owned
                    ? 'bg-[#ffde00]/25 text-[#ffde00] border-[#ffde00]/70 shadow-[0_0_6px_rgba(255,222,0,0.3)]'
                    : 'bg-slate-900/90 text-slate-600 border-slate-800'
                }`}
              >
                {n}
              </span>
            );
          })}
        </div>
        {walkOffsetMeters > 20 && (
          <div className="flex items-center gap-1 pl-1.5 ml-1 border-l border-slate-700/80">
            {onSyncWalkedPosition && (
              <button
                type="button"
                onClick={() => {
                  prtsAudio.playPRTSBoot();
                  onSyncWalkedPosition(avatarPosRef.current.lat, avatarPosRef.current.lng);
                  onNotify?.('📡 已将 3D 小队当前坐标同步广播至雷达', 'cyan');
                }}
                className="px-1.5 py-0.5 rounded bg-[#00e5ff]/20 hover:bg-[#00e5ff]/35 text-[#00e5ff] border border-[#00e5ff]/50 text-[9px] font-bold flex items-center gap-0.5 whitespace-nowrap"
              >
                <Radio size={9} /> 同步
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                prtsAudio.playClick();
                avatarPosRef.current = { lat: safeBaseLat, lng: safeBaseLng };
                trailRef.current = [];
                waypointRef.current = null;
                setWalkOffsetMeters(0);
                map?.flyTo([safeBaseLat, safeBaseLng], map.getZoom(), { duration: 0.6 });
              }}
              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[9px] flex items-center gap-0.5 whitespace-nowrap"
              title="回到真实坐标"
            >
              <Compass size={9} /> 归位
            </button>
          </div>
        )}
      </div>

      {/* 4. On-Map Target Quick Interaction Bar (when locked or close to another Doctor) */}
      {focusedDoctor && focusedBadge && (
        <div className="absolute z-[395] pointer-events-auto left-1/2 -translate-x-1/2 top-[92px] sm:top-[58px] max-w-[calc(100vw-1rem)] animate-in fade-in slide-in-from-top-2">
          <div className="bg-[#091120]/96 border border-[#00e5ff]/65 rounded-xl px-2.5 py-1.5 shadow-[0_0_28px_rgba(0,229,255,0.3)] backdrop-blur-xl flex flex-wrap items-center justify-center gap-1.5 font-mono text-xs">
            <div className="flex items-center gap-1.5 pr-2 border-r border-slate-700/80">
              <span className="w-2 h-2 rounded-full animate-pulse" style={{ backgroundColor: focusedDoctor.assistant.color }} />
              <span className="font-bold text-white text-[11px]">{focusedDoctor.name}</span>
              <span className="text-[10px] text-[#00e5ff]">({focusedDoctor.assistant.cnName})</span>
            </div>
            <button
              type="button"
              onClick={() => fireInteraction(focusedDoctor, 'sanity')}
              className="px-2.5 py-1 rounded-md bg-[#ffde00]/20 hover:bg-[#ffde00]/35 text-[#ffde00] border border-[#ffde00]/60 text-[11px] font-bold flex items-center gap-1 active:scale-95"
            >
              <Zap size={12} /> 理智光束
            </button>
            <button
              type="button"
              onClick={() => fireInteraction(focusedDoctor, 'invite')}
              className="px-2.5 py-1 rounded-md bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 border border-rose-500/50 text-[11px] font-bold flex items-center gap-1 active:scale-95"
            >
              <Swords size={12} /> 演习
            </button>
            <button
              type="button"
              onClick={() => fireInteraction(focusedDoctor, 'greet')}
              className="px-2.5 py-1 rounded-md bg-[#00e5ff]/20 hover:bg-[#00e5ff]/35 text-[#00e5ff] border border-[#00e5ff]/50 text-[11px] font-bold flex items-center gap-1 active:scale-95"
            >
              <Hand size={12} /> 贴贴
            </button>
            <button
              type="button"
              onClick={() => {
                prtsAudio.playClick();
                onSelectDoctor(focusedDoctor);
              }}
              className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 text-[11px] font-bold flex items-center gap-1"
            >
              <Box size={12} className="text-[#00e5ff]" /> 档案
            </button>
            <button
              type="button"
              onClick={() => setLockedDoctorId(null)}
              className="px-1 text-slate-400 hover:text-white text-xs"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* 5. Optional Touch D-Pad (only visible when user toggles 🎮 摇杆) */}
      {showDpad && (
        <div className="absolute left-3 bottom-[76px] z-[392] pointer-events-auto bg-[#091120]/90 border border-[#00e5ff]/45 rounded-2xl p-2 shadow-2xl backdrop-blur-md">
          <div className="grid grid-cols-3 gap-1 w-[104px] h-[104px] touch-none">
            <div />
            <button type="button" {...bindHold('up')} className="rounded-lg bg-[#132138] active:bg-[#00e5ff] active:text-slate-950 border border-[#00e5ff]/40 text-[#00e5ff] flex items-center justify-center touch-none">
              <ArrowUp size={16} />
            </button>
            <div />
            <button type="button" {...bindHold('left')} className="rounded-lg bg-[#132138] active:bg-[#00e5ff] active:text-slate-950 border border-[#00e5ff]/40 text-[#00e5ff] flex items-center justify-center touch-none">
              <ArrowLeft size={16} />
            </button>
            <button
              type="button"
              onClick={triggerSquadShowcase}
              className="rounded-lg bg-[#ffde00]/20 border border-[#ffde00]/60 text-[#ffde00] text-[9px] font-black flex items-center justify-center"
            >
              SHOW
            </button>
            <button type="button" {...bindHold('right')} className="rounded-lg bg-[#132138] active:bg-[#00e5ff] active:text-slate-950 border border-[#00e5ff]/40 text-[#00e5ff] flex items-center justify-center touch-none">
              <ArrowRight size={16} />
            </button>
            <div />
            <button type="button" {...bindHold('down')} className="rounded-lg bg-[#132138] active:bg-[#00e5ff] active:text-slate-950 border border-[#00e5ff]/40 text-[#00e5ff] flex items-center justify-center touch-none">
              <ArrowDown size={16} />
            </button>
            <div />
          </div>
        </div>
      )}

      {/* 6. Game-Grade Floating Bottom Tactical Skill Dock (Clean, Uncluttered, Works on All Devices!) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-[405] pointer-events-auto max-w-[calc(100vw-6rem)]">
        <div className="bg-[#09101d]/92 border border-[#00e5ff]/35 rounded-2xl px-2 py-1.5 shadow-[0_8px_32px_rgba(0,0,0,0.8)] backdrop-blur-xl flex items-center gap-1 sm:gap-1.5 font-mono">
          <button
            type="button"
            onClick={fireSonarPulse}
            className="px-2.5 py-1.5 rounded-xl bg-[#00e5ff]/15 hover:bg-[#00e5ff]/30 text-[#00e5ff] border border-[#00e5ff]/50 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap active:scale-95 transition-all"
            title="释放全图 3D 声呐脉冲波 (快捷键 1)"
          >
            <Radar size={14} />
            <span>声呐波</span>
          </button>

          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              setSquadMode((v) => !v);
              onNotify?.(squadMode ? '已切换为单人潜行模式' : '已展开罗德岛 3 人编队跟随！', 'cyan');
            }}
            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border flex items-center gap-1 whitespace-nowrap active:scale-95 transition-all ${
              squadMode
                ? 'bg-[#ffde00]/20 text-[#ffde00] border-[#ffde00]/60'
                : 'bg-slate-900/90 text-slate-300 border-slate-700'
            }`}
            title="切换 3 人战术小队编队跟随 / 单人模式 (快捷键 2)"
          >
            <Users size={14} />
            <span className="hidden sm:inline">{squadMode ? '3人小队' : '单人'}</span>
          </button>

          <button
            type="button"
            onClick={triggerSquadShowcase}
            className="px-2.5 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 text-amber-300 border border-slate-700 hover:border-amber-400/60 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap active:scale-95 transition-all"
            title="全队播放干员招牌动作与台词 (快捷键 3)"
          >
            <Sparkles size={14} />
            <span className="hidden sm:inline">招牌动作</span>
          </button>

          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              setDisplayMode((m) => (m === 'hologram' ? 'standard' : 'hologram'));
            }}
            className={`px-2 py-1.5 rounded-xl text-[11px] font-bold border flex items-center gap-1 whitespace-nowrap active:scale-95 transition-all ${
              displayMode === 'hologram'
                ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                : 'bg-slate-900/90 text-cyan-300 border-slate-700'
            }`}
            title="切换 3D 全息投影着色器"
          >
            <Box size={14} />
            <span className="hidden md:inline">全息</span>
          </button>

          <button
            type="button"
            onClick={handleCapturePoster}
            className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-[#ffde00] to-amber-400 text-slate-950 font-black text-[11px] flex items-center gap-1 whitespace-nowrap shadow-[0_0_14px_rgba(255,222,0,0.35)] active:scale-95 transition-all"
            title="生成实时 3D 战术打卡战报海报 (快捷键 4)"
          >
            <Camera size={14} />
            <span>打卡海报</span>
          </button>

          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              setShowDpad((v) => !v);
            }}
            className={`p-1.5 rounded-xl border transition-all ${
              showDpad
                ? 'bg-[#00e5ff]/20 text-[#00e5ff] border-[#00e5ff]'
                : 'bg-slate-900/90 text-slate-400 border-slate-700 hover:text-white'
            }`}
            title="展开/收起屏幕方向摇杆 (也可直接点击地图寻路或按 WASD)"
          >
            <Gamepad2 size={15} />
          </button>
        </div>
      </div>

      {/* 7. Shareable 3D Tactical Poster Preview Modal */}
      {posterUrl && (
        <div className="fixed inset-0 z-[560] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in">
          <div className="w-full max-w-2xl bg-[#0b1220] border border-[#ffde00]/60 rounded-xl overflow-hidden shadow-[0_0_45px_rgba(255,222,0,0.22)] font-mono">
            <div className="px-4 py-3 bg-[#10192b] border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-[#ffde00]">
                <Camera size={14} />
                <span>PRTS // 3D 战术实景打卡海报已生成</span>
              </div>
              <button
                type="button"
                onClick={() => setPosterUrl(null)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <img
                src={posterUrl}
                alt="PRTS Tactical Share Poster"
                className="w-full rounded-lg border border-slate-700 shadow-xl"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400">
                  可直接保存高清 PNG 分享到明日方舟同好群 / 贴吧 / B站！
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const text = `【PRTS 3D 方舟雷达打卡】博士 ${myProfile.name} (Lv.${myProfile.level} · ${myProfile.server}) UID: ${myProfile.uid}，正带着 3D ${myProfile.assistant.cnName} 小队在「${locationName}」巡逻，已收集线索 ${collectedClues.length}/7！来和我连线互送理智吧！`;
                      navigator.clipboard.writeText(text).catch(() => {});
                      setCopiedShareText(true);
                      prtsAudio.playClick();
                      setTimeout(() => setCopiedShareText(false), 2000);
                    }}
                    className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-bold flex items-center gap-1.5"
                  >
                    {copiedShareText ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                    <span>{copiedShareText ? '已复制分享文案' : '复制群聊安利文案'}</span>
                  </button>
                  <a
                    href={posterUrl}
                    download={`PRTS_3D_Poster_${myProfile.uid}.png`}
                    onClick={() => prtsAudio.playSanityChime()}
                    className="px-4 py-2 rounded-lg bg-[#ffde00] hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center gap-1.5 shadow"
                  >
                    <Download size={13} /> 保存高清海报 PNG
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default TacticalMap3DLayer;
