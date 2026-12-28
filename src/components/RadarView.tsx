import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Check,
  ChevronRight,
  Compass,
  Copy,
  MapPin,
  Navigation,
  Search,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { DoctorProfile, RadarFilter } from '../types';
import { prtsAudio } from '../utils/audio';
import { isOutOfChina } from '../utils/geoutils';
import { esc, safeColor } from '../utils/html';

const TacticalMap3DLayer = lazy(() => import('./TacticalMap3DLayer'));

interface RadarViewProps {
  myProfile: DoctorProfile;
  nearbyDoctors: DoctorProfile[];
  locationName?: string;
  onSelectDoctor: (doc: DoctorProfile) => void;
  onSendSanity: (doc: DoctorProfile) => void;
  onSendGreet?: (doc: DoctorProfile, msg: string) => void;
  onRefreshScan: () => void;
  filter: RadarFilter;
  isLocating: boolean;
}

export const RadarView: React.FC<RadarViewProps> = ({
  myProfile,
  nearbyDoctors,
  locationName,
  onSelectDoctor,
  onSendSanity,
  onSendGreet,
  onRefreshScan,
  filter,
  isLocating,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const [mapInstance, setMapInstance] = useState<L.Map | null>(null);
  const markersGroupRef = useRef<L.LayerGroup | null>(null);
  const tileGroupRef = useRef<L.LayerGroup | null>(null);
  const tileProviderRef = useRef<'amap' | 'global' | null>(null);
  const amapFailedRef = useRef(false);
  const radarCircleRef = useRef<L.Circle | null>(null);
  const offsetCircleRef = useRef<L.Circle | null>(null);

  const [active3DIds, setActive3DIds] = useState<string[]>([]);
  const [focusedDoctorId, setFocusedDoctorId] = useState<string | null>(null);
  const [nearbyOpen, setNearbyOpen] = useState(false);
  const [nearbySearch, setNearbySearch] = useState('');
  const [copiedUid, setCopiedUid] = useState<string | null>(null);

  const activeRadius = myProfile.offsetRadiusMeters || 300;

  // Initialize Leaflet Map with dual-engine global/CN tiles + ResizeObserver + proper cleanup
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const centerLat = myProfile.isCamouflaged && myProfile.jitterLat ? myProfile.jitterLat : myProfile.lat;
    const centerLng = myProfile.isCamouflaged && myProfile.jitterLng ? myProfile.jitterLng : myProfile.lng;
    const safeLat = Number.isFinite(centerLat) ? centerLat : 31.1925;
    const safeLng = Number.isFinite(centerLng) ? centerLng : 121.3039;

    const map = L.map(container, {
      center: [safeLat, safeLng],
      zoom: 15,
      zoomControl: false,
      attributionControl: false,
    });

    const tileGroup = L.layerGroup().addTo(map);
    tileGroupRef.current = tileGroup;
    tileProviderRef.current = null;

    const applyTileProvider = (lat: number, lng: number) => {
      const want: 'amap' | 'global' =
        !amapFailedRef.current && !isOutOfChina(lat, lng) ? 'amap' : 'global';
      if (tileProviderRef.current === want) return;
      tileProviderRef.current = want;
      tileGroup.clearLayers();

      if (want === 'amap') {
        let errorCount = 0;
        const amap = L.tileLayer(
          'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=7&x={x}&y={y}&z={z}',
          {
            maxZoom: 18,
            subdomains: '1234',
            className: 'prts-amap-tile',
            attribution: '',
          },
        );
        amap.on('tileerror', () => {
          errorCount += 1;
          if (errorCount >= 3 && !amapFailedRef.current) {
            amapFailedRef.current = true;
            const c = map.getCenter();
            applyTileProvider(c.lat, c.lng);
          }
        });
        tileGroup.addLayer(amap);
      } else {
        const base = L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
          {
            maxNativeZoom: 16,
            maxZoom: 18,
            className: 'prts-dark-tile',
            attribution: '',
          },
        );
        const labels = L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
          {
            maxNativeZoom: 16,
            maxZoom: 18,
            className: 'prts-dark-tile',
            attribution: '',
          },
        );
        tileGroup.addLayer(base);
        tileGroup.addLayer(labels);
      }
    };

    applyTileProvider(safeLat, safeLng);
    map.on('moveend', () => {
      const c = map.getCenter();
      applyTileProvider(c.lat, c.lng);
    });

    markersGroupRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    setMapInstance(map);

    const invalidate = () => map.invalidateSize({ animate: false });
    const t1 = setTimeout(invalidate, 80);
    const t2 = setTimeout(invalidate, 320);
    const ro = new ResizeObserver(invalidate);
    ro.observe(container);
    window.addEventListener('resize', invalidate);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      ro.disconnect();
      window.removeEventListener('resize', invalidate);
      map.remove();
      mapInstanceRef.current = null;
      markersGroupRef.current = null;
      tileGroupRef.current = null;
      tileProviderRef.current = null;
      radarCircleRef.current = null;
      offsetCircleRef.current = null;
      setMapInstance(null);
    };
  }, []);

  // Update subtle range circles + 2D fallback markers (for units beyond 3D budget)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const myLat = myProfile.isCamouflaged && myProfile.jitterLat ? myProfile.jitterLat : myProfile.lat;
    const myLng = myProfile.isCamouflaged && myProfile.jitterLng ? myProfile.jitterLng : myProfile.lng;
    if (!Number.isFinite(myLat) || !Number.isFinite(myLng)) return;

    const renderedIn3D = new Set(active3DIds);

    if (radarCircleRef.current) {
      radarCircleRef.current.remove();
      radarCircleRef.current = null;
    }
    if (!filter.scanGlobal) {
      radarCircleRef.current = L.circle([myLat, myLng], {
        radius: filter.radiusKm * 1000,
        color: '#00e5ff',
        weight: 1,
        opacity: 0.35,
        fillColor: '#00e5ff',
        fillOpacity: 0.02,
        dashArray: '6, 6',
      }).addTo(map);
    }

    if (offsetCircleRef.current) {
      offsetCircleRef.current.remove();
      offsetCircleRef.current = null;
    }
    if (myProfile.isCamouflaged) {
      offsetCircleRef.current = L.circle([myProfile.lat, myProfile.lng], {
        radius: activeRadius,
        color: '#10b981',
        weight: 1,
        opacity: 0.45,
        fillColor: '#10b981',
        fillOpacity: 0.04,
        dashArray: '4, 4',
      }).addTo(map);
    }

    if (markersGroupRef.current) {
      markersGroupRef.current.clearLayers();

      // Fallback 2D markers ONLY for doctors not rendered in the 3D scene
      nearbyDoctors.forEach((doc) => {
        if (renderedIn3D.has(doc.id)) return;
        const docLat = doc.isCamouflaged && doc.jitterLat ? doc.jitterLat : doc.lat;
        const docLng = doc.isCamouflaged && doc.jitterLng ? doc.jitterLng : doc.lng;
        const accentColor = safeColor(doc.assistant.color);

        const icon = L.divIcon({
          className: 'custom-doctor-marker',
          html: `
            <div class="relative flex flex-col items-center cursor-pointer">
              <div class="w-9 h-9 rounded-full border-2 bg-[#0c121d] p-0.5 shadow-lg" style="border-color:${accentColor}">
                <img src="${esc(doc.assistant.avatar)}" class="w-full h-full object-cover object-top rounded-full" />
              </div>
              <div class="mt-1 px-2 py-0.5 bg-[#0b1019]/90 border border-white/15 rounded-full text-[10px] text-slate-200 whitespace-nowrap shadow">
                ${esc(doc.name)}
              </div>
            </div>
          `,
          iconSize: [44, 56],
          iconAnchor: [22, 28],
        });

        const marker = L.marker([docLat, docLng], { icon });
        marker.on('click', () => {
          prtsAudio.playTargetDetected();
          onSelectDoctor(doc);
        });
        markersGroupRef.current?.addLayer(marker);
      });
    }
  }, [nearbyDoctors, myProfile, filter.radiusKm, filter.scanGlobal, activeRadius, active3DIds, onSelectDoctor]);

  // Smooth recenter on initial GPS lock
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

  const filteredNearby = nearbyDoctors.filter((doc) => {
    const q = nearbySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      doc.name.toLowerCase().includes(q) ||
      doc.assistant.cnName.includes(q) ||
      doc.assistant.name.toLowerCase().includes(q) ||
      doc.uid.includes(q)
    );
  });

  const handleFlyToDoctor = (doc: DoctorProfile) => {
    prtsAudio.playClick();
    const lat = doc.isCamouflaged && doc.jitterLat ? doc.jitterLat : doc.lat;
    const lng = doc.isCamouflaged && doc.jitterLng ? doc.jitterLng : doc.lng;
    mapInstanceRef.current?.flyTo([lat, lng], 16, { duration: 0.7 });
    setFocusedDoctorId(doc.id);
    setNearbyOpen(false);
  };

  return (
    <div className="relative w-full flex-1 min-h-0 bg-[#080b10] overflow-hidden flex flex-col">
      {/* Ultra-Clean Top-Left Pill: Nearby Doctors Trigger (only floating pill on map!) */}
      <div className="absolute top-3.5 left-3.5 z-[400] flex items-center gap-2 pointer-events-none">
        <button
          type="button"
          onClick={() => {
            prtsAudio.playClick();
            setNearbyOpen(true);
          }}
          className="pointer-events-auto h-10 px-3.5 rounded-full bg-[#0d131f]/88 hover:bg-[#141e30] border border-white/12 hover:border-[#00e5ff]/50 shadow-[0_8px_28px_rgba(0,0,0,0.55)] backdrop-blur-xl flex items-center gap-2.5 text-xs text-slate-100 transition-all active:scale-[0.98]"
        >
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
          </span>
          <span className="font-semibold">附近 {nearbyDoctors.length} 位博士</span>
          <ChevronRight size={14} className="text-slate-400" />
        </button>

        {isLocating ? (
          <div className="h-8 px-3 rounded-full bg-[#0d131f]/80 border border-white/10 backdrop-blur-xl flex items-center gap-1.5 text-[11px] text-slate-300">
            <Compass size={12} className="text-[#00e5ff] animate-spin" style={{ animationDuration: '2.5s' }} />
            <span>定位中</span>
          </div>
        ) : locationName ? (
          <div className="hidden sm:flex h-8 px-3 rounded-full bg-[#0d131f]/78 border border-white/10 backdrop-blur-xl items-center gap-1.5 text-[11px] text-slate-300 max-w-[220px]">
            <MapPin size={12} className="text-[#00e5ff] shrink-0" />
            <span className="truncate">{locationName}</span>
          </div>
        ) : null}
      </div>

      {/* Subtle Whisper Hint when no Doctor is selected (fades quietly at top-right on desktop) */}
      {!focusedDoctorId && (
        <div className="hidden md:flex absolute top-4 right-4 z-[380] pointer-events-none px-3 py-1.5 rounded-full bg-[#0d131f]/70 border border-white/8 backdrop-blur-md text-[11px] text-slate-400">
          点击地图走动 · 点击博士发起互动
        </div>
      )}

      {/* Subtle Calm Sonar Sweep (very low opacity so map stays crisp) */}
      <div className="absolute inset-0 pointer-events-none z-[300] flex items-center justify-center overflow-hidden opacity-60">
        <div className="relative w-[min(640px,90vw)] aspect-square rounded-full border border-[#00e5ff]/[0.07]">
          <div className="absolute inset-[22%] rounded-full border border-[#00e5ff]/[0.09]" />
          <div className="absolute inset-[45%] rounded-full border border-[#00e5ff]/[0.12]" />
          <div className="w-full h-full rounded-full animate-radar-sweep bg-[conic-gradient(from_0deg,transparent_0deg,transparent_300deg,rgba(0,229,255,0.015)_330deg,rgba(0,229,255,0.14)_360deg)]" />
        </div>
      </div>

      {/* Full-Bleed Leaflet Map Canvas */}
      <div ref={mapContainerRef} className="w-full flex-1 min-h-0 z-0" />

      {/* Live Single-Canvas 3D Social Map Layer */}
      {mapInstance && (
        <Suspense fallback={null}>
          <TacticalMap3DLayer
            map={mapInstance}
            myProfile={myProfile}
            nearbyDoctors={nearbyDoctors}
            focusedDoctorId={focusedDoctorId}
            onFocusDoctorChange={setFocusedDoctorId}
            onSelectDoctor={onSelectDoctor}
            onSendSanity={onSendSanity}
            onSendGreet={onSendGreet}
            onRefreshScan={onRefreshScan}
            onActive3DIdsChange={setActive3DIds}
          />
        </Suspense>
      )}

      {/* Sleek Slide-Over Nearby Doctors Drawer (Desktop: Left Panel, Mobile: Bottom Sheet) */}
      {nearbyOpen && (
        <div className="fixed inset-0 z-[480] flex items-end md:items-stretch justify-center md:justify-start">
          <div
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
            onClick={() => setNearbyOpen(false)}
          />
          <div className="relative w-full md:w-[360px] max-h-[82dvh] md:max-h-full bg-[#0c111b]/96 border-t md:border-t-0 md:border-r border-white/10 rounded-t-2xl md:rounded-none shadow-2xl backdrop-blur-2xl flex flex-col overflow-hidden z-10 pb-safe">
            {/* Mobile grab bar */}
            <div className="md:hidden w-10 h-1 bg-white/20 rounded-full mx-auto mt-2.5 mb-1" />

            {/* Header */}
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users size={16} className="text-[#00e5ff]" />
                <span className="text-sm font-bold text-white">附近博士</span>
                <span className="text-xs font-mono text-slate-400">({nearbyDoctors.length})</span>
              </div>
              <button
                type="button"
                onClick={() => setNearbyOpen(false)}
                className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X size={16} />
              </button>
            </div>

            {/* Search */}
            <div className="px-4 py-2.5 border-b border-white/[0.06]">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={nearbySearch}
                  onChange={(e) => setNearbySearch(e.target.value)}
                  placeholder="搜索博士昵称、助理干员或 UID..."
                  className="w-full bg-white/[0.05] border border-white/10 focus:border-[#00e5ff]/60 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none"
                />
              </div>
            </div>

            {/* Doctor List */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {filteredNearby.map((doc) => (
                <div
                  key={doc.id}
                  className="p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.07] transition-all space-y-2.5"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-11 h-11 rounded-full border-2 p-0.5 overflow-hidden bg-[#080c14] shrink-0"
                      style={{ borderColor: doc.assistant.color }}
                    >
                      <img
                        src={doc.assistant.avatar}
                        onError={(e) => {
                          if (doc.assistant.fallbackAvatar) e.currentTarget.src = doc.assistant.fallbackAvatar;
                        }}
                        alt={doc.assistant.cnName}
                        className="w-full h-full object-cover object-top rounded-full"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-white truncate">{doc.name}</span>
                        <span className="text-[11px] font-mono text-[#00e5ff] shrink-0">
                          {doc.distance
                            ? doc.distance < 1000
                              ? `${doc.distance}m`
                              : `${(doc.distance / 1000).toFixed(1)}km`
                            : '附近'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                        <span>{doc.assistant.cnName}</span>
                        <span>·</span>
                        <span>Lv.{doc.level}</span>
                        <span>·</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(doc.uid).catch(() => {});
                            setCopiedUid(doc.uid);
                            prtsAudio.playClick();
                            setTimeout(() => setCopiedUid(null), 1800);
                          }}
                          className="inline-flex items-center gap-1 text-slate-300 hover:text-white font-mono"
                        >
                          <span>{doc.uid}</span>
                          {copiedUid === doc.uid ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {doc.motto && (
                    <p className="text-[11px] text-slate-400 line-clamp-1">{doc.motto}</p>
                  )}

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleFlyToDoctor(doc)}
                      className="py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 text-[11px] font-medium flex items-center justify-center gap-1"
                    >
                      <Navigation size={11} className="text-[#00e5ff]" /> 定位TA
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        prtsAudio.playSanityChime();
                        onSendSanity(doc);
                      }}
                      className="py-1.5 rounded-lg bg-[#ffde00]/15 hover:bg-[#ffde00]/25 text-[#ffde00] text-[11px] font-semibold flex items-center justify-center gap-1"
                    >
                      <Zap size={11} /> 赠理智
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        prtsAudio.playClick();
                        setNearbyOpen(false);
                        onSelectDoctor(doc);
                      }}
                      className="py-1.5 rounded-lg bg-[#00e5ff]/15 hover:bg-[#00e5ff]/25 text-[#00e5ff] text-[11px] font-semibold"
                    >
                      主页助战
                    </button>
                  </div>
                </div>
              ))}

              {filteredNearby.length === 0 && (
                <div className="py-12 text-center text-xs text-slate-500">
                  暂无匹配的附近博士
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
