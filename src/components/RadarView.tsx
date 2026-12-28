import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Box,
  Compass,
  Dices,
  Filter,
  LocateFixed,
  Radar,
  RotateCw,
  Scan,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { DoctorProfile, RadarFilter, ServerRegion } from '../types';
import { prtsAudio } from '../utils/audio';
import { esc, safeColor } from '../utils/html';

const TacticalMap3DLayer = lazy(() => import('./TacticalMap3DLayer'));

interface RadarViewProps {
  myProfile: DoctorProfile;
  nearbyDoctors: DoctorProfile[];
  locationName?: string;
  onSelectDoctor: (doc: DoctorProfile) => void;
  onSendSanity: (doc: DoctorProfile) => void;
  onSendInvite: (doc: DoctorProfile) => void;
  onExchangeClue: (doc: DoctorProfile) => void;
  onSendGreet?: (doc: DoctorProfile, msg: string) => void;
  onSyncWalkedPosition?: (lat: number, lng: number) => void;
  onGainSanity?: (amount: number, reason: string) => void;
  onNotify?: (msg: string, tone?: 'cyan' | 'gold' | 'emerald' | 'rose') => void;
  onRefreshScan: () => void;
  filter: RadarFilter;
  setFilter: React.Dispatch<React.SetStateAction<RadarFilter>>;
  isScanning: boolean;
  isLocating: boolean;
  onToggleLocationOffset: () => void;
  onRegenerateOffset: () => void;
  onSetOffsetRadius: (radiusMeters: number) => void;
  onSetBeaconBroadcastRadius: (radiusKm: number) => void;
  onSetBroadcastVisibility: (vis: 'all' | 'radius') => void;
  drillMode?: boolean;
  onToggleDrillMode?: () => void;
}

export const RadarView: React.FC<RadarViewProps> = ({
  myProfile,
  nearbyDoctors,
  locationName = '罗德岛战术区',
  onSelectDoctor,
  onSendSanity,
  onSendInvite,
  onSendGreet,
  onSyncWalkedPosition,
  onGainSanity,
  onNotify,
  onRefreshScan,
  filter,
  setFilter,
  isScanning,
  isLocating,
  onToggleLocationOffset,
  onRegenerateOffset,
  onSetOffsetRadius,
  onSetBeaconBroadcastRadius,
  onSetBroadcastVisibility,
  drillMode = false,
  onToggleDrillMode,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const [mapInstance, setMapInstance] = useState<L.Map | null>(null);
  const markersGroupRef = useRef<L.LayerGroup | null>(null);
  const radarCircleRef = useRef<L.Circle | null>(null);
  const offsetSecurityCircleRef = useRef<L.Circle | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);
  const broadcastCircleRef = useRef<L.Circle | null>(null);

  // Unified responsive tactical control sheet (replaces 4 overlapping legacy dropdowns!)
  const [controlDrawerOpen, setControlDrawerOpen] = useState(false);
  const [controlTab, setControlTab] = useState<'scan' | 'privacy'>('scan');
  const [activeSonarAnimation, setActiveSonarAnimation] = useState(true);
  const [enable3DMap, setEnable3DMap] = useState(true);
  const [active3DIds, setActive3DIds] = useState<string[]>([]);
  const [offsetToast, setOffsetToast] = useState<string | null>(null);

  const activeRadius = myProfile.offsetRadiusMeters || 300;
  const broadcastRadiusKm = myProfile.beaconBroadcastRadiusKm || 5;

  // Initialize Leaflet Map
  useEffect(() => {
    if (!mapContainerRef.current) return;

    if (!mapInstanceRef.current) {
      const centerLat = myProfile.isCamouflaged && myProfile.jitterLat ? myProfile.jitterLat : myProfile.lat;
      const centerLng = myProfile.isCamouflaged && myProfile.jitterLng ? myProfile.jitterLng : myProfile.lng;

      const safeLat = Number.isFinite(centerLat) ? centerLat : 31.1925;
      const safeLng = Number.isFinite(centerLng) ? centerLng : 121.3039;

      const map = L.map(mapContainerRef.current, {
        center: [safeLat, safeLng],
        zoom: 15,
        zoomControl: false,
        attributionControl: false,
      });

      L.tileLayer(
        'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=7&x={x}&y={y}&z={z}',
        {
          maxZoom: 18,
          subdomains: '1234',
          attribution: '',
        },
      ).addTo(map);

      const markersGroup = L.layerGroup().addTo(map);
      markersGroupRef.current = markersGroup;
      mapInstanceRef.current = map;
      setMapInstance(map);

      const onResize = () => map.invalidateSize();
      setTimeout(onResize, 120);
      window.addEventListener('resize', onResize);
      return () => {
        window.removeEventListener('resize', onResize);
      };
    }
  }, []);

  // Update circles and 2D markers (automatically skips units currently rendered live in 3D!)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const myLat = myProfile.isCamouflaged && myProfile.jitterLat ? myProfile.jitterLat : myProfile.lat;
    const myLng = myProfile.isCamouflaged && myProfile.jitterLng ? myProfile.jitterLng : myProfile.lng;
    if (!Number.isFinite(myLat) || !Number.isFinite(myLng)) return;

    const renderedIn3D = new Set(enable3DMap ? active3DIds : []);

    // Range circle
    if (radarCircleRef.current) {
      radarCircleRef.current.remove();
      radarCircleRef.current = null;
    }
    if (!filter.scanGlobal) {
      radarCircleRef.current = L.circle([myLat, myLng], {
        radius: filter.radiusKm * 1000,
        color: '#00e5ff',
        weight: 1.5,
        opacity: 0.6,
        fillColor: '#00e5ff',
        fillOpacity: 0.03,
        dashArray: '6, 6',
      }).addTo(map);
    }

    // Broadcast range circle
    if (broadcastCircleRef.current) broadcastCircleRef.current.remove();
    broadcastCircleRef.current = L.circle([myLat, myLng], {
      radius: broadcastRadiusKm * 1000,
      color: '#ffde00',
      weight: 1.1,
      opacity: 0.42,
      fillColor: '#ffde00',
      fillOpacity: 0.015,
      dashArray: '3, 6',
    }).addTo(map);

    // Privacy obfuscation circle
    if (offsetSecurityCircleRef.current) {
      offsetSecurityCircleRef.current.remove();
      offsetSecurityCircleRef.current = null;
    }
    if (myProfile.isCamouflaged) {
      offsetSecurityCircleRef.current = L.circle([myProfile.lat, myProfile.lng], {
        radius: activeRadius,
        color: '#10b981',
        weight: 1.2,
        opacity: 0.75,
        fillColor: '#10b981',
        fillOpacity: 0.07,
        dashArray: '4, 4',
      }).addTo(map);
    }

    // GPS accuracy circle
    if (accuracyCircleRef.current) {
      accuracyCircleRef.current.remove();
      accuracyCircleRef.current = null;
    }
    if (!myProfile.isCamouflaged && myProfile.accuracy && myProfile.accuracy > 0 && myProfile.accuracy < 5000) {
      accuracyCircleRef.current = L.circle([myProfile.lat, myProfile.lng], {
        radius: myProfile.accuracy,
        color: '#94a3b8',
        weight: 1,
        opacity: 0.45,
        fillColor: '#94a3b8',
        fillOpacity: 0.05,
      }).addTo(map);
    }

    // Rebuild 2D Leaflet Markers (only for units NOT currently rendered in 3D)
    if (markersGroupRef.current) {
      markersGroupRef.current.clearLayers();

      // 1. Self 2D Marker (only when 3D map mode is off or assistant lacks 3D model)
      if (!renderedIn3D.has(myProfile.id)) {
        const selfIconHtml = `
          <div class="relative flex flex-col items-center group cursor-pointer tactical-marker-card">
            <div class="absolute -inset-2 rounded-full border border-[#ffde00]/70 animate-beacon-ping pointer-events-none"></div>
            <div class="w-12 h-12 rounded-full border-2 border-[#ffde00] bg-[#0c121d] p-0.5 overflow-hidden relative z-10 transition-transform group-hover:scale-105 duration-150">
              <img src="${esc(myProfile.assistant.avatar)}" class="w-full h-full object-cover object-top rounded-full" />
            </div>
            <div class="mt-1 px-2 py-0.5 bg-[#090e17] border border-[#ffde00]/90 text-[10px] text-[#ffde00] tracking-wider font-mono font-bold rounded shadow-lg whitespace-nowrap z-10 flex items-center gap-1">
              <span class="w-1.5 h-1.5 rounded-full bg-[#ffde00] animate-pulse"></span>
              <span>YOU</span>
            </div>
          </div>
        `;
        const selfIcon = L.divIcon({
          className: 'custom-self-marker',
          html: selfIconHtml,
          iconSize: [52, 66],
          iconAnchor: [26, 33],
        });
        const selfMarker = L.marker([myLat, myLng], { icon: selfIcon, zIndexOffset: 1000 });
        selfMarker.on('click', () => {
          prtsAudio.playClick();
          onSelectDoctor(myProfile);
        });
        markersGroupRef.current.addLayer(selfMarker);
      }

      // 2. Nearby Doctors 2D Markers (fallback for 2D mode or doctors beyond top-7 3D budget)
      nearbyDoctors.forEach((doc) => {
        if (renderedIn3D.has(doc.id)) return;
        const docLat = doc.isCamouflaged && doc.jitterLat ? doc.jitterLat : doc.lat;
        const docLng = doc.isCamouflaged && doc.jitterLng ? doc.jitterLng : doc.lng;
        const accentColor = safeColor(doc.assistant.color);

        const doctorIconHtml = `
          <div class="relative flex flex-col items-center group cursor-pointer tactical-marker-card">
            <div class="w-10 h-10 rounded-full border-2 bg-[#0c121d] p-0.5 relative z-10 transition-transform group-hover:scale-110 duration-150" style="border-color: ${accentColor};">
              <img src="${esc(doc.assistant.avatar)}" class="w-full h-full object-cover object-top rounded-full" />
              ${doc.assistant.has3DModel ? '<span class="absolute -top-1 -left-1 px-1 text-[7px] font-black rounded bg-[#080d16] text-[#00e5ff] border border-[#00e5ff]/60 leading-tight">3D</span>' : ''}
              ${doc.isOnline ? '<span class="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border border-[#0c121d]"></span>' : doc.isBeacon ? '<span class="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#ffde00] border border-[#0c121d] animate-pulse"></span>' : ''}
            </div>
            <div class="mt-1 px-2 py-0.5 bg-[#090e17] border border-slate-700/80 text-[10px] text-slate-200 font-mono rounded shadow-lg whitespace-nowrap z-10 flex items-center gap-1">
              <span class="w-1.5 h-1.5 rounded-full shrink-0" style="background-color: ${accentColor};"></span>
              <span class="max-w-[68px] truncate font-medium text-slate-100">${esc(doc.name)}</span>
              <span class="text-[9px] text-[#00e5ff]">${doc.distance ? (doc.distance < 1000 ? `${doc.distance}m` : `${(doc.distance / 1000).toFixed(1)}km`) : '附近'}</span>
            </div>
          </div>
        `;
        const doctorIcon = L.divIcon({
          className: 'custom-doctor-marker',
          html: doctorIconHtml,
          iconSize: [48, 62],
          iconAnchor: [24, 31],
        });
        const docMarker = L.marker([docLat, docLng], { icon: doctorIcon });
        docMarker.on('click', () => {
          prtsAudio.playTargetDetected();
          onSelectDoctor(doc);
        });
        markersGroupRef.current?.addLayer(docMarker);
      });
    }
  }, [
    nearbyDoctors,
    myProfile,
    filter.radiusKm,
    filter.scanGlobal,
    activeRadius,
    broadcastRadiusKm,
    enable3DMap,
    active3DIds,
  ]);

  // Recenter smoothly when player's real lat/lng updates initially
  const prevCenterRef = useRef<{ lat: number; lng: number } | null>(null);
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const myLat = myProfile.isCamouflaged && myProfile.jitterLat ? myProfile.jitterLat : myProfile.lat;
    const myLng = myProfile.isCamouflaged && myProfile.jitterLng ? myProfile.jitterLng : myProfile.lng;
    if (!Number.isFinite(myLat) || !Number.isFinite(myLng)) return;
    if (
      !prevCenterRef.current ||
      Math.abs(prevCenterRef.current.lat - myLat) > 0.002 ||
      Math.abs(prevCenterRef.current.lng - myLng) > 0.002
    ) {
      prevCenterRef.current = { lat: myLat, lng: myLng };
      map.setView([myLat, myLng], map.getZoom(), { animate: true });
    }
  }, [myProfile.lat, myProfile.lng, myProfile.jitterLat, myProfile.jitterLng, myProfile.isCamouflaged]);

  const handleLocateSelf = () => {
    prtsAudio.playClick();
    const map = mapInstanceRef.current;
    if (!map) return;
    const myLat = myProfile.isCamouflaged && myProfile.jitterLat ? myProfile.jitterLat : myProfile.lat;
    const myLng = myProfile.isCamouflaged && myProfile.jitterLng ? myProfile.jitterLng : myProfile.lng;
    map.flyTo([myLat, myLng], 15, { duration: 0.8 });
  };

  const showToast = (msg: string) => {
    setOffsetToast(msg);
    setTimeout(() => setOffsetToast(null), 2400);
  };

  const hasCustomFilter = filter.server !== 'ALL' || filter.onlyOnline || filter.hasSupport || !filter.scanGlobal;

  return (
    <div className="relative w-full flex-1 min-h-0 bg-[#080a0e] overflow-hidden flex flex-col">
      {/* Top Floating Tactical HUD — Clean, Minimal, Multi-Device Ready */}
      <div className="absolute top-2.5 left-2.5 right-2.5 z-[400] flex items-center justify-between gap-2 pointer-events-none">
        {/* Left: Compact Sonar Telemetry Pill */}
        <div className="pointer-events-auto prts-bracket bg-[#0b1220]/90 px-2.5 py-1.5 rounded-lg backdrop-blur-md text-white shadow-xl flex items-center gap-2 min-w-0">
          <span className="w-2 h-2 rounded-full bg-[#00e5ff] animate-ping shrink-0" />
          <div className="font-mono leading-tight min-w-0">
            <div className="text-[9px] text-slate-400 hidden sm:block">PRTS SONAR RADAR</div>
            <div className="text-[11px] sm:text-xs font-bold text-white flex items-center gap-1.5 whitespace-nowrap">
              <span className="text-[#00e5ff]">{filter.scanGlobal ? '全域' : `${filter.radiusKm}km`}</span>
              <span className="text-slate-600">·</span>
              <span className="text-[#ffde00]">{nearbyDoctors.length} 博士</span>
            </div>
          </div>

          <button
            onClick={() => {
              onRefreshScan();
              prtsAudio.playRadarPing();
            }}
            disabled={isScanning}
            className="p-1.5 bg-[#00e5ff]/15 hover:bg-[#00e5ff]/30 text-[#00e5ff] border border-[#00e5ff]/50 rounded transition-all disabled:opacity-50 shrink-0"
            title="重新声呐扫描"
          >
            <RotateCw size={13} className={isScanning ? 'animate-spin' : ''} />
          </button>
        </div>

        {/* Right: Clean 3-Button Tactical Rail (never wraps or collides on mobile!) */}
        <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
          {/* 3D Map Interactive Control Toggle */}
          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              setEnable3DMap((v) => !v);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold border backdrop-blur-md transition-all shadow-lg flex items-center gap-1 ${
              enable3DMap
                ? 'bg-[#00e5ff]/25 text-[#00e5ff] border-[#00e5ff] shadow-[0_0_12px_rgba(0,229,255,0.3)]'
                : 'bg-[#0b1220]/90 text-slate-300 border-slate-700 hover:border-slate-500'
            }`}
            title="开启/关闭 地图实景 3D 干员操控互动模式"
          >
            <Box size={13} />
            <span className="hidden sm:inline">3D 地图操控</span>
            <span className="sm:hidden">3D</span>
          </button>

          {/* Tactical Drill Targets Toggle */}
          {onToggleDrillMode && (
            <button
              type="button"
              onClick={() => {
                prtsAudio.playClick();
                onToggleDrillMode();
              }}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold border backdrop-blur-md transition-all shadow-lg flex items-center gap-1 ${
                drillMode
                  ? 'bg-amber-400/25 text-amber-300 border-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.25)]'
                  : 'bg-[#0b1220]/90 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
              title="开启/关闭 5 位本地演习模拟博士，便于体验 3D 地图互动"
            >
              <Sparkles size={13} />
              <span>{drillMode ? '演习 ON' : '演习'}</span>
            </button>
          )}

          {/* Unified Tactical Control Center Drawer Button */}
          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              setControlDrawerOpen((o) => !o);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold border backdrop-blur-md transition-all shadow-lg flex items-center gap-1 ${
              controlDrawerOpen
                ? 'bg-[#ffde00]/25 text-[#ffde00] border-[#ffde00]'
                : 'bg-[#0b1220]/90 text-slate-200 border-slate-700 hover:border-[#00e5ff]/60'
            }`}
            title="雷达扫描、信标广播与迷彩隐私控制中心"
          >
            <SlidersHorizontal size={13} />
            <span className="hidden sm:inline">战术控制</span>
            {hasCustomFilter && <span className="w-1.5 h-1.5 rounded-full bg-[#ffde00]" />}
          </button>
        </div>
      </div>

      {/* Floating Status Toast */}
      {offsetToast && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-[450] px-3.5 py-1.5 bg-[#09101a]/95 border border-emerald-500/80 text-emerald-300 text-xs font-mono rounded-full shadow-xl backdrop-blur-md flex items-center gap-1.5 pointer-events-none whitespace-nowrap">
          <ShieldCheck size={13} className="text-emerald-400" />
          <span>{offsetToast}</span>
        </div>
      )}

      {/* GPS Locating Pill (compact, subtle at top-left under telemetry so it never collides with markers) */}
      {isLocating && (
        <div className="absolute top-14 left-2.5 z-[380] px-2.5 py-1 bg-[#080d14]/85 border border-[#00e5ff]/30 text-[#00e5ff] text-[10px] font-mono rounded-full backdrop-blur-md flex items-center gap-1.5 pointer-events-none">
          <Compass size={11} className="animate-spin" style={{ animationDuration: '2.5s' }} />
          <span>定位校准中…</span>
        </div>
      )}

      {/* Unified Multi-Device Tactical Control Drawer:
          - Mobile (<md): Smooth Bottom Sheet
          - Desktop (md+): Sleek Floating Right Panel */}
      {controlDrawerOpen && (
        <div className="fixed inset-0 md:inset-auto md:top-[68px] md:right-3 z-[460] flex items-end md:items-start justify-center md:justify-end">
          {/* Mobile backdrop */}
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-[2px] md:hidden"
            onClick={() => setControlDrawerOpen(false)}
          />
          <div className="relative w-full md:w-80 max-h-[82vh] md:max-h-[calc(100vh-140px)] bg-[#0c1422]/98 border-t md:border border-[#00e5ff]/45 rounded-t-2xl md:rounded-xl shadow-2xl backdrop-blur-xl font-mono text-xs text-slate-200 flex flex-col overflow-hidden z-10 pb-safe">
            {/* Sheet grab handle on mobile */}
            <div className="md:hidden w-10 h-1 bg-slate-600/80 rounded-full mx-auto mt-2 mb-1" />

            {/* Drawer Header + Subtabs */}
            <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between">
              <span className="font-bold text-[#00e5ff] flex items-center gap-1.5">
                <Filter size={13} /> PRTS 战术控制中枢
              </span>
              <button
                type="button"
                onClick={() => setControlDrawerOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 border-b border-slate-800 bg-[#080e19] text-[11px] font-bold">
              <button
                type="button"
                onClick={() => {
                  prtsAudio.playClick();
                  setControlTab('scan');
                }}
                className={`py-2.5 border-b-2 transition-colors ${
                  controlTab === 'scan'
                    ? 'border-[#00e5ff] text-[#00e5ff] bg-[#00e5ff]/5'
                    : 'border-transparent text-slate-400'
                }`}
              >
                探测范围与筛选
              </button>
              <button
                type="button"
                onClick={() => {
                  prtsAudio.playClick();
                  setControlTab('privacy');
                }}
                className={`py-2.5 border-b-2 transition-colors ${
                  controlTab === 'privacy'
                    ? 'border-emerald-400 text-emerald-300 bg-emerald-400/5'
                    : 'border-transparent text-slate-400'
                }`}
              >
                广播与迷彩隐私
              </button>
            </div>

            {/* Scrollable Drawer Body */}
            <div className="p-4 overflow-y-auto space-y-4">
              {controlTab === 'scan' ? (
                <>
                  {/* Scan Radius */}
                  <div className="bg-[#101929] p-3 rounded-lg border border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-200 font-bold">探测扫描范围</span>
                      <span className="text-[#00e5ff] font-bold px-2 py-0.5 rounded bg-[#080d16] border border-[#00e5ff]/40">
                        {filter.scanGlobal ? '全域扫描' : `${filter.radiusKm} km`}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          prtsAudio.playClick();
                          setFilter((p) => ({ ...p, scanGlobal: true }));
                        }}
                        className={`py-2 rounded text-[11px] font-bold border ${
                          filter.scanGlobal
                            ? 'bg-[#00e5ff]/20 text-[#00e5ff] border-[#00e5ff]'
                            : 'bg-slate-900 text-slate-400 border-slate-700'
                        }`}
                      >
                        全域 (默认)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          prtsAudio.playClick();
                          setFilter((p) => ({ ...p, scanGlobal: false }));
                        }}
                        className={`py-2 rounded text-[11px] font-bold border ${
                          !filter.scanGlobal
                            ? 'bg-[#ffde00]/20 text-[#ffde00] border-[#ffde00]'
                            : 'bg-slate-900 text-slate-400 border-slate-700'
                        }`}
                      >
                        按公里半径
                      </button>
                    </div>
                    {!filter.scanGlobal && (
                      <input
                        type="range"
                        min={0.5}
                        max={30}
                        step={0.5}
                        value={filter.radiusKm}
                        onChange={(e) => setFilter((p) => ({ ...p, radiusKm: Number(e.target.value) }))}
                        className="w-full accent-[#00e5ff]"
                      />
                    )}
                  </div>

                  {/* Server Filter */}
                  <div className="space-y-2">
                    <span className="text-slate-400 text-[11px] font-bold block">游戏区服筛选</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['ALL', 'CN_OFFICIAL', 'CN_BILIBILI', 'GLOBAL', 'JP', 'TW'] as (ServerRegion | 'ALL')[]).map(
                        (srv) => (
                          <button
                            key={srv}
                            type="button"
                            onClick={() => {
                              prtsAudio.playClick();
                              setFilter((p) => ({ ...p, server: srv }));
                            }}
                            className={`py-2 rounded text-[10px] border font-bold transition-colors ${
                              filter.server === srv
                                ? 'bg-[#ffde00]/20 text-[#ffde00] border-[#ffde00]'
                                : 'bg-slate-900 text-slate-400 border-slate-700'
                            }`}
                          >
                            {srv === 'ALL' ? '全部' : srv.replace('CN_', '')}
                          </button>
                        ),
                      )}
                    </div>
                  </div>

                  {/* Visual & Filter Toggles */}
                  <div className="bg-[#101929] p-3 rounded-lg border border-slate-800 space-y-2.5">
                    <label className="flex items-center justify-between cursor-pointer">
                      <span className="flex items-center gap-1.5 text-slate-200">
                        <Scan size={13} className="text-[#00e5ff]" /> 声呐扫描光束动效
                      </span>
                      <input
                        type="checkbox"
                        checked={activeSonarAnimation}
                        onChange={(e) => setActiveSonarAnimation(e.target.checked)}
                        className="w-4 h-4 accent-[#00e5ff]"
                      />
                    </label>
                    <label className="flex items-center justify-between cursor-pointer">
                      <span className="text-slate-200">仅显示当前在线博士</span>
                      <input
                        type="checkbox"
                        checked={filter.onlyOnline}
                        onChange={(e) => setFilter((p) => ({ ...p, onlyOnline: e.target.checked }))}
                        className="w-4 h-4 accent-[#00e5ff]"
                      />
                    </label>
                    <label className="flex items-center justify-between cursor-pointer">
                      <span className="text-slate-200">仅显示配置助战干员</span>
                      <input
                        type="checkbox"
                        checked={filter.hasSupport}
                        onChange={(e) => setFilter((p) => ({ ...p, hasSupport: e.target.checked }))}
                        className="w-4 h-4 accent-[#00e5ff]"
                      />
                    </label>
                  </div>
                </>
              ) : (
                <>
                  {/* Broadcast visibility */}
                  <div className="bg-[#101929] p-3 rounded-lg border border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#ffde00] flex items-center gap-1.5">
                        <Radar size={13} /> 本人信标可见范围
                      </span>
                      <span className="text-[11px] font-bold text-[#ffde00]">
                        {myProfile.broadcastVisibility === 'all' ? '全域可见' : `${broadcastRadiusKm} km`}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSetBroadcastVisibility('all')}
                        className={`py-2 rounded text-[11px] font-bold border ${
                          myProfile.broadcastVisibility !== 'radius'
                            ? 'bg-[#ffde00]/20 text-[#ffde00] border-[#ffde00]'
                            : 'bg-slate-900 text-slate-400 border-slate-700'
                        }`}
                      >
                        所有人可见
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetBroadcastVisibility('radius')}
                        className={`py-2 rounded text-[11px] font-bold border ${
                          myProfile.broadcastVisibility === 'radius'
                            ? 'bg-[#00e5ff]/20 text-[#00e5ff] border-[#00e5ff]'
                            : 'bg-slate-900 text-slate-400 border-slate-700'
                        }`}
                      >
                        仅广播半径内
                      </button>
                    </div>
                    {myProfile.broadcastVisibility === 'radius' && (
                      <input
                        type="range"
                        min={0.5}
                        max={50}
                        step={0.5}
                        value={broadcastRadiusKm}
                        onChange={(e) => onSetBeaconBroadcastRadius(Number(e.target.value))}
                        className="w-full accent-[#ffde00]"
                      />
                    )}
                  </div>

                  {/* Camouflage offset */}
                  <div className="bg-[#101929] p-3 rounded-lg border border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                        {myProfile.isCamouflaged ? <ShieldCheck size={14} /> : <ShieldAlert size={14} className="text-amber-400" />}
                        战术迷彩位置偏移
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onToggleLocationOffset();
                          showToast(myProfile.isCamouflaged ? '迷彩已关闭' : `战术迷彩已开启 (±${activeRadius}m)`);
                        }}
                        className={`px-2.5 py-1 rounded text-[10px] font-bold border ${
                          myProfile.isCamouflaged
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400'
                            : 'bg-amber-500/20 text-amber-300 border-amber-400'
                        }`}
                      >
                        {myProfile.isCamouflaged ? '已开启' : '已关闭'}
                      </button>
                    </div>

                    {myProfile.isCamouflaged && (
                      <>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">随机扰动半径</span>
                          <span className="text-emerald-300 font-bold">±{activeRadius} m</span>
                        </div>
                        <input
                          type="range"
                          min={50}
                          max={2000}
                          step={50}
                          value={activeRadius}
                          onChange={(e) => onSetOffsetRadius(Number(e.target.value))}
                          className="w-full accent-emerald-400"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            onRegenerateOffset();
                            showToast('已重新生成迷彩偏移方位');
                          }}
                          className="w-full py-2 bg-[#162336] hover:bg-[#1c2d45] border border-emerald-500/40 text-emerald-200 rounded font-bold flex items-center justify-center gap-1.5"
                        >
                          <Dices size={13} /> 重新随机生成迷彩方位
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Rotating Sonar Beam Layer */}
      {activeSonarAnimation && (
        <div className="absolute inset-0 pointer-events-none z-[300] flex items-center justify-center overflow-hidden">
          <div className="relative w-[min(680px,92vw)] aspect-square rounded-full border border-[#00e5ff]/10">
            <div className="absolute inset-[15%] rounded-full border border-[#00e5ff]/15" />
            <div className="absolute inset-[30%] rounded-full border border-[#00e5ff]/20" />
            <div className="absolute inset-[45%] rounded-full border border-[#00e5ff]/25" />
            <div className="absolute top-0 bottom-0 left-1/2 w-[1px] bg-[#00e5ff]/15 -translate-x-1/2" />
            <div className="absolute left-0 right-0 top-1/2 h-[1px] bg-[#00e5ff]/15 -translate-y-1/2" />
            <div className="w-full h-full rounded-full animate-radar-sweep bg-[conic-gradient(from_0deg,transparent_0deg,transparent_280deg,rgba(0,229,255,0.02)_320deg,rgba(0,229,255,0.2)_360deg)]" />
          </div>
        </div>
      )}

      {/* Main Leaflet Map Canvas */}
      <div ref={mapContainerRef} className="w-full flex-1 min-h-0 z-0 prts-scanlines" />

      {/* Live Single-Canvas 3D Tactical Map Overlay (3-Operator Squad, Crates, Sonar Wave, Beams, Posters) */}
      {enable3DMap && mapInstance && (
        <Suspense fallback={null}>
          <TacticalMap3DLayer
            map={mapInstance}
            myProfile={myProfile}
            nearbyDoctors={nearbyDoctors}
            locationName={locationName}
            enabled={enable3DMap}
            onSyncWalkedPosition={onSyncWalkedPosition}
            onSelectDoctor={onSelectDoctor}
            onSendSanity={onSendSanity}
            onSendInvite={onSendInvite}
            onSendGreet={onSendGreet}
            onGainSanity={onGainSanity}
            onNotify={onNotify}
            onActive3DIdsChange={setActive3DIds}
          />
        </Suspense>
      )}

      {/* Bottom Floating Bar: 2D Carousel only in 2D mode; Locate button always pinned bottom-right */}
      <div className="absolute bottom-3 left-2.5 right-2.5 z-[400] pointer-events-none flex items-end justify-between gap-2">
        {!enable3DMap ? (
          <div className="pointer-events-auto flex items-center gap-2 overflow-x-auto py-0.5 pr-12 scrollbar-none flex-1 min-w-0">
            {nearbyDoctors.slice(0, 6).map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => {
                  onSelectDoctor(doc);
                  prtsAudio.playClick();
                }}
                className="bg-[#0c1422]/92 border border-[#00e5ff]/30 hover:border-[#00e5ff] rounded-lg px-2.5 py-1.5 backdrop-blur-md transition-all flex items-center gap-2 min-w-[156px] shadow-lg group shrink-0 text-left"
              >
                <div
                  className="relative w-8 h-8 rounded-full overflow-hidden border shrink-0 bg-[#080d16]"
                  style={{ borderColor: doc.assistant.color }}
                >
                  <img
                    src={doc.assistant.avatar}
                    alt={doc.assistant.cnName}
                    className="w-full h-full object-cover object-top"
                  />
                </div>
                <div className="font-mono text-[11px] leading-tight min-w-0">
                  <div className="text-white font-bold truncate max-w-[88px] group-hover:text-[#00e5ff]">
                    {doc.name}
                  </div>
                  <div className="text-[9px] text-slate-400 flex items-center gap-1">
                    <span className="text-[#00e5ff]">{doc.assistant.cnName}</span>
                    <span>·</span>
                    <span className="text-[#ffde00]">
                      {doc.distance
                        ? doc.distance < 1000
                          ? `${doc.distance}m`
                          : `${(doc.distance / 1000).toFixed(1)}k`
                        : ''}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div />
        )}

        {/* Floating Locate Me Button (elevated above bottom Skill Dock on narrow mobile screens) */}
        <button
          type="button"
          onClick={handleLocateSelf}
          className={`pointer-events-auto shrink-0 w-10 h-10 rounded-full bg-[#0c1422]/95 hover:bg-[#132036] border border-[#00e5ff]/60 text-[#00e5ff] shadow-[0_0_18px_rgba(0,229,255,0.28)] backdrop-blur-md flex items-center justify-center active:scale-95 transition-transform ${
            enable3DMap ? 'mb-14 sm:mb-0' : ''
          }`}
          title="回到我的坐标"
        >
          <LocateFixed size={18} />
        </button>
      </div>
    </div>
  );
};
