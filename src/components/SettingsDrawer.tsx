import React, { useState } from 'react';
import {
  Activity,
  Compass,
  ExternalLink,
  Globe,
  LocateFixed,
  Radio,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { DoctorProfile, QueueState, RadarFilter, ServerRegion } from '../types';
import { prtsAudio } from '../utils/audio';

interface SettingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  myProfile: DoctorProfile;
  locationName: string;
  onRelocate: () => void;
  onToggleCamouflage: () => void;
  onSetOffsetRadius: (meters: number) => void;
  onRegenerateOffset: () => void;
  filter: RadarFilter;
  setFilter: React.Dispatch<React.SetStateAction<RadarFilter>>;
  beaconActive: boolean;
  onPlaceBeacon: (message: string) => Promise<boolean>;
  onRemoveBeacon: () => Promise<boolean>;
  drillMode: boolean;
  onToggleDrillMode: () => void;
  onOpenFriendLinks: () => void;
  onOpenPrivacy: () => void;
  wsConnected?: boolean;
  serverStats?: { online: number; capacity: number } | null;
  queueState?: QueueState | null;
}

const SERVER_OPTIONS: Array<{ id: ServerRegion | 'ALL'; label: string }> = [
  { id: 'ALL', label: '全部区服' },
  { id: 'CN_OFFICIAL', label: '官服' },
  { id: 'CN_BILIBILI', label: 'B服' },
  { id: 'GLOBAL', label: '国际服' },
  { id: 'JP', label: '日服' },
  { id: 'TW', label: '繁中服' },
];

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  isOpen,
  onClose,
  myProfile,
  locationName,
  onRelocate,
  onToggleCamouflage,
  onSetOffsetRadius,
  onRegenerateOffset,
  filter,
  setFilter,
  beaconActive,
  onPlaceBeacon,
  onRemoveBeacon,
  drillMode,
  onToggleDrillMode,
  onOpenFriendLinks,
  onOpenPrivacy,
  wsConnected = false,
  serverStats = null,
  queueState = null,
}) => {
  const [beaconMsg, setBeaconMsg] = useState('');
  const [beaconBusy, setBeaconBusy] = useState(false);

  if (!isOpen) return null;

  const offsetRadius = myProfile.offsetRadiusMeters || 300;

  const handlePlaceBeacon = async () => {
    if (beaconBusy) return;
    setBeaconBusy(true);
    prtsAudio.playClick();
    await onPlaceBeacon(beaconMsg.trim());
    setBeaconBusy(false);
  };

  const handleRemoveBeacon = async () => {
    if (beaconBusy) return;
    setBeaconBusy(true);
    prtsAudio.playClick();
    await onRemoveBeacon();
    setBeaconBusy(false);
  };

  return (
    <div
      className="fixed inset-0 z-[520] flex justify-end bg-black/55 backdrop-blur-xs animate-in fade-in"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-[360px] h-full bg-[#0b1019]/96 backdrop-blur-2xl border-l border-white/[0.08] shadow-2xl flex flex-col text-slate-200 select-none animate-in slide-in-from-right duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-white">雷达与隐私设置</h2>
            <p className="text-[11px] text-slate-400 mt-0.5">控制位置模糊、扫描筛选与离线信标</p>
          </div>
          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              onClose();
            }}
            className="w-8 h-8 rounded-full bg-white/[0.05] hover:bg-white/[0.1] text-slate-400 hover:text-white flex items-center justify-center transition-colors"
            aria-label="关闭设置"
          >
            <X size={16} />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* 0. Live Channel & Free-Tier Protection Status */}
          <section className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-medium flex items-center gap-1.5">
                <Activity size={13} className={wsConnected ? 'text-emerald-400' : 'text-slate-400'} />
                <span>实时通道状态</span>
              </span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                  queueState
                    ? 'bg-[#ffde00]/16 text-[#ffde00]'
                    : wsConnected
                    ? 'bg-emerald-500/16 text-emerald-300'
                    : 'bg-white/[0.06] text-slate-400'
                }`}
              >
                {queueState
                  ? queueState.mode === 'full'
                    ? '通道暂满'
                    : `排队第 ${queueState.position ?? 1} 位`
                  : wsConnected
                  ? 'WS 省流直连'
                  : '本地演示模式'}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 flex items-center justify-between">
              <span>已启用 WS 互动复用、零轮询与公平排队限流</span>
              {serverStats && (
                <span className="font-mono text-[#00e5ff] shrink-0 ml-2">
                  {serverStats.online}/{serverStats.capacity}
                </span>
              )}
            </div>
          </section>
          {/* 1. Location & Privacy Camouflage */}
          <section className="space-y-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <ShieldCheck size={13} className="text-emerald-400" />
              <span>定位与位置模糊</span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400">当前坐标</div>
                  <div className="text-xs text-slate-100 truncate mt-0.5">{locationName}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    prtsAudio.playClick();
                    onRelocate();
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs text-[#00e5ff] flex items-center gap-1 shrink-0 transition-colors"
                >
                  <LocateFixed size={13} />
                  <span>重定位</span>
                </button>
              </div>

              <div className="h-px bg-white/[0.06]" />

              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-white">战术迷彩（模糊坐标）</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    对外隐藏真实位置，随机偏移 ±{offsetRadius}m
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={myProfile.isCamouflaged}
                  onClick={() => {
                    prtsAudio.playClick();
                    onToggleCamouflage();
                  }}
                  className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                    myProfile.isCamouflaged ? 'bg-emerald-500' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      myProfile.isCamouflaged ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {myProfile.isCamouflaged && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">模糊半径</span>
                    <span className="text-emerald-400 font-medium">±{offsetRadius} m</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={2000}
                    step={50}
                    value={offsetRadius}
                    onChange={(e) => onSetOffsetRadius(Number(e.target.value))}
                    className="w-full accent-emerald-400 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={onRegenerateOffset}
                    className="w-full py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-[11px] text-slate-300 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <RefreshCw size={12} />
                    <span>重新随机偏移方位</span>
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* 2. Radar Scope & Filters */}
          <section className="space-y-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Compass size={13} className="text-[#00e5ff]" />
              <span>雷达探测筛选</span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-white">全域扫描</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {filter.scanGlobal ? '发现全部在线博士与信标' : `仅探测 ${filter.radiusKm} km 内`}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={filter.scanGlobal}
                  onClick={() => {
                    prtsAudio.playClick();
                    setFilter((prev) => ({ ...prev, scanGlobal: !prev.scanGlobal }));
                  }}
                  className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                    filter.scanGlobal ? 'bg-[#00e5ff]' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      filter.scanGlobal ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {!filter.scanGlobal && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">探测半径</span>
                    <span className="text-[#00e5ff] font-medium">{filter.radiusKm} km</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={50}
                    step={1}
                    value={filter.radiusKm}
                    onChange={(e) =>
                      setFilter((prev) => ({ ...prev, radiusKm: Number(e.target.value) }))
                    }
                    className="w-full accent-[#00e5ff] cursor-pointer"
                  />
                </div>
              )}

              <div className="h-px bg-white/[0.06]" />

              <div className="space-y-2">
                <div className="text-[11px] text-slate-400">区服筛选</div>
                <div className="flex flex-wrap gap-1.5">
                  {SERVER_OPTIONS.map((opt) => {
                    const active = filter.server === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          prtsAudio.playClick();
                          setFilter((prev) => ({ ...prev, server: opt.id }));
                        }}
                        className={`px-2.5 py-1 rounded-full text-[11px] border transition-colors ${
                          active
                            ? 'bg-[#00e5ff]/16 text-[#00e5ff] border-[#00e5ff]/45 font-medium'
                            : 'bg-white/[0.03] text-slate-400 border-white/[0.07] hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-xs text-slate-300">仅显示当前在线博士</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={filter.onlyOnline}
                  onClick={() => {
                    prtsAudio.playClick();
                    setFilter((prev) => ({ ...prev, onlyOnline: !prev.onlyOnline }));
                  }}
                  className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                    filter.onlyOnline ? 'bg-[#00e5ff]' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      filter.onlyOnline ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          </section>

          {/* 3. Persistent Offline Beacon */}
          <section className="space-y-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Radio size={13} className="text-[#ffde00]" />
              <span>离线常驻信标</span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-200 font-medium">离线后保留雷达坐标（24h）</span>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full ${
                    beaconActive
                      ? 'bg-[#ffde00]/16 text-[#ffde00]'
                      : 'bg-white/[0.06] text-slate-400'
                  }`}
                >
                  {beaconActive ? '已部署' : '未部署'}
                </span>
              </div>
              <input
                type="text"
                value={beaconMsg}
                onChange={(e) => setBeaconMsg(e.target.value)}
                maxLength={120}
                placeholder="给路过博士留一句话（可选）"
                className="w-full bg-black/30 border border-white/[0.08] focus:border-[#ffde00]/50 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={beaconBusy}
                  onClick={handlePlaceBeacon}
                  className="flex-1 py-2 rounded-xl bg-[#ffde00] hover:bg-[#ffe74c] text-slate-950 font-semibold text-xs transition-colors disabled:opacity-50"
                >
                  {beaconBusy ? '处理中...' : beaconActive ? '更新信标' : '部署信标'}
                </button>
                {beaconActive && (
                  <button
                    type="button"
                    disabled={beaconBusy}
                    onClick={handleRemoveBeacon}
                    className="px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 text-xs transition-colors"
                  >
                    撤收
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* 4. Patrol Demo Toggle */}
          <section className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-white flex items-center gap-1.5">
                <Sparkles size={13} className="text-[#ffde00]" />
                <span>周边演示博士巡逻</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                周边暂无真人时展示 5 位演示博士以便体验互动
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={drillMode}
              onClick={() => {
                prtsAudio.playClick();
                onToggleDrillMode();
              }}
              className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                drillMode ? 'bg-[#ffde00]' : 'bg-slate-700'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  drillMode ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </section>

          {/* 5. About & Open Source Attribution */}
          <section className="pt-2 border-t border-white/[0.07] space-y-2.5 text-[11px] text-slate-400">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  prtsAudio.playClick();
                  onClose();
                  onOpenFriendLinks();
                }}
                className="px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] text-slate-300 flex items-center gap-1.5 transition-colors"
              >
                <Globe size={12} className="text-[#00e5ff]" />
                <span>友情链接</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  prtsAudio.playClick();
                  onClose();
                  onOpenPrivacy();
                }}
                className="px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] text-slate-300 flex items-center gap-1.5 transition-colors"
              >
                <Shield size={12} className="text-emerald-400" />
                <span>隐私政策</span>
              </button>
              <a
                href="https://github.com/Pomran/prts-tactical-radar"
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] text-slate-300 flex items-center gap-1.5 transition-colors"
              >
                <span>开源仓库</span>
                <ExternalLink size={11} />
              </a>
            </div>
            <p className="text-[10px] leading-relaxed text-slate-500">
              3D 干员模型与渲染立绘来自{' '}
              <a
                href="https://github.com/Douglath/arknights-character-console"
                target="_blank"
                rel="noopener noreferrer"
                className="text-slate-400 hover:text-[#ffde00] underline underline-offset-2"
              >
                Douglath / arknights-character-console
              </a>{' '}
              (CC BY-NC 4.0)。明日方舟相关 IP 归鹰角网络 / Yostar 所有，本项目为非商业同人作品。
            </p>
          </section>
        </div>
      </aside>
    </div>
  );
};
