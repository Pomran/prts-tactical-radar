import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Save,
  Search,
  Sparkles,
  UserCheck,
  UserRound,
  X,
} from 'lucide-react';
import type { ConsoleModelRecord, ConsoleProfCode, DoctorProfile, Operator, ServerRegion } from '../types';
import {
  CHAPTER_STYLE,
  CONSOLE_BY_ASSET,
  CONSOLE_RECORDS,
  PROF_META,
  PROF_ORDER,
  RARITY_COLOR,
  getOperatorForConsoleRecord,
  getPortraitUrl,
  getRelatedConsoleRecords,
} from '../data/consoleCatalog';
import { prtsAudio } from '../utils/audio';

const Operator3DStage = lazy(() => import('./Operator3DStage'));

export type ProfileConsolePanel = 'profile' | 'dossier';

interface OperatorConsoleViewProps {
  profile: DoctorProfile;
  initialAsset?: string | null;
  initialPanel?: ProfileConsolePanel;
  onSelectAsAssistant: (op: Operator) => void;
  onSaveProfile: (updated: DoctorProfile) => void;
}

const PROF_IDX = Object.fromEntries(PROF_ORDER.map((p, i) => [p, i]));

interface IndexedRecord extends ConsoleModelRecord {
  _hay: string;
}

const ALL_RECORDS: IndexedRecord[] = [...CONSOLE_RECORDS]
  .sort(
    (a, b) =>
      b.rarity - a.rarity ||
      (PROF_IDX[a.prof] ?? 99) - (PROF_IDX[b.prof] ?? 99) ||
      (a.code || '~').localeCompare(b.code || '~'),
  )
  .map((r) => ({
    ...r,
    _hay: [
      r.name,
      r.nameEn,
      r.personName,
      r.code,
      r.profZh,
      ...r.factions,
      r.ip,
      r.alt ? '异格 alter' : '',
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase(),
  }));

type QuickRarity = 'ALL' | 'ALTER' | 6 | 5 | 4;

export const OperatorConsoleView: React.FC<OperatorConsoleViewProps> = ({
  profile,
  initialAsset,
  initialPanel = 'profile',
  onSelectAsAssistant,
  onSaveProfile,
}) => {
  const [query, setQuery] = useState('');
  const [selectedProf, setSelectedProf] = useState<ConsoleProfCode | 'ALL'>('ALL');
  const [selectedRarity, setSelectedRarity] = useState<QuickRarity>('ALL');
  const [panel, setPanel] = useState<ProfileConsolePanel>(initialPanel);

  // Editable Doctor Profile state (merged cleanly here — zero separate profile modal!)
  const [name, setName] = useState(profile.name);
  const [uid, setUid] = useState(profile.uid);
  const [server, setServer] = useState<ServerRegion>(profile.server);
  const [level, setLevel] = useState(profile.level);
  const [motto, setMotto] = useState(profile.motto);

  useEffect(() => {
    setName(profile.name);
    setUid(profile.uid);
    setServer(profile.server);
    setLevel(profile.level);
    setMotto(profile.motto);
  }, [profile.name, profile.uid, profile.server, profile.level, profile.motto]);

  const [selectedAsset, setSelectedAsset] = useState<string>(() => {
    if (initialAsset && CONSOLE_BY_ASSET.has(initialAsset)) return initialAsset;
    if (profile.assistant.modelAsset && CONSOLE_BY_ASSET.has(profile.assistant.modelAsset)) {
      return profile.assistant.modelAsset;
    }
    return ALL_RECORDS[0]?.asset || '';
  });

  const railRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setPanel(initialPanel);
  }, [initialPanel]);

  useEffect(() => {
    if (initialAsset && CONSOLE_BY_ASSET.has(initialAsset)) {
      setSelectedAsset(initialAsset);
    }
  }, [initialAsset]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ALL_RECORDS.filter((r) => {
      if (selectedProf !== 'ALL' && r.prof !== selectedProf) return false;
      if (selectedRarity === 'ALTER' && !r.alt) return false;
      if (typeof selectedRarity === 'number' && r.rarity !== selectedRarity) return false;
      if (q && !r._hay.includes(q)) return false;
      return true;
    });
  }, [query, selectedProf, selectedRarity]);

  const activeIndex = useMemo(() => {
    const idx = filtered.findIndex((r) => r.asset === selectedAsset);
    return idx >= 0 ? idx : 0;
  }, [filtered, selectedAsset]);

  const activeRecord: ConsoleModelRecord | null =
    filtered[activeIndex] ?? CONSOLE_BY_ASSET.get(selectedAsset) ?? ALL_RECORDS[0] ?? null;

  const activeOperator = useMemo(
    () => (activeRecord ? getOperatorForConsoleRecord(activeRecord) : null),
    [activeRecord],
  );

  const relatedForms = useMemo(
    () => (activeRecord ? getRelatedConsoleRecords(activeRecord.person) : []),
    [activeRecord],
  );

  const isCurrentAssistant =
    !!activeRecord &&
    (profile.assistant.modelAsset === activeRecord.asset ||
      profile.assistant.cnName === activeRecord.name);

  const isProfileDirty =
    name.trim() !== profile.name ||
    uid.trim() !== profile.uid ||
    server !== profile.server ||
    level !== profile.level ||
    motto !== profile.motto;

  // Keyboard left/right browsing
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        filtered.length <= 1
      ) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const nextIdx = (activeIndex - 1 + filtered.length) % filtered.length;
        setSelectedAsset(filtered[nextIdx].asset);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const nextIdx = (activeIndex + 1) % filtered.length;
        setSelectedAsset(filtered[nextIdx].asset);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filtered, activeIndex]);

  // Keep active portrait centered in bottom rail
  useEffect(() => {
    const container = railRef.current;
    if (!container || !activeRecord) return;
    const btn = container.querySelector<HTMLElement>(`[data-asset="${activeRecord.asset}"]`);
    if (btn) {
      btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [activeRecord?.asset]);

  const stepSelection = (delta: number) => {
    if (filtered.length <= 1) return;
    prtsAudio.playClick();
    const nextIdx = (activeIndex + delta + filtered.length) % filtered.length;
    setSelectedAsset(filtered[nextIdx].asset);
  };

  const handleSetAssistant = () => {
    if (!activeOperator) return;
    prtsAudio.playPRTSBoot();
    onSelectAsAssistant(activeOperator);
  };

  const handleProfileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    prtsAudio.playPRTSBoot();
    onSaveProfile({
      ...profile,
      name: name.trim() || profile.name,
      uid: uid.trim() || profile.uid,
      server,
      level: Math.max(1, Math.min(120, Number(level) || profile.level)),
      motto,
      assistant: activeOperator ?? profile.assistant,
    });
  };

  const accent =
    (activeRecord ? CHAPTER_STYLE[activeRecord.chapter]?.accent : undefined) || '#00e5ff';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#080c14] text-slate-100 overflow-hidden select-none">
      {/* Top Minimal Filter Strip for 426 3D Operators */}
      <div className="shrink-0 px-3 md:px-6 py-2.5 bg-[#0b1019]/90 border-b border-white/[0.07] flex flex-col md:flex-row md:items-center gap-2.5">
        <div className="relative w-full md:w-64 shrink-0">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`搜索 ${ALL_RECORDS.length} 位 3D 助理干员...`}
            className="w-full bg-white/[0.04] border border-white/[0.08] focus:border-[#00e5ff]/50 rounded-full pl-8 pr-8 py-1.5 text-xs text-slate-100 placeholder-slate-500 outline-none transition-colors"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              aria-label="清空搜索"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none flex-1">
          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              setSelectedProf('ALL');
            }}
            className={`px-3 py-1 rounded-full text-xs whitespace-nowrap border transition-colors ${
              selectedProf === 'ALL'
                ? 'bg-white/[0.14] text-white border-white/20 font-medium'
                : 'bg-transparent text-slate-400 border-white/[0.06] hover:text-slate-200'
            }`}
          >
            全部职业
          </button>
          {PROF_ORDER.map((prof) => {
            const active = selectedProf === prof;
            return (
              <button
                key={prof}
                type="button"
                onClick={() => {
                  prtsAudio.playClick();
                  setSelectedProf(active ? 'ALL' : prof);
                }}
                className={`px-2.5 py-1 rounded-full text-xs whitespace-nowrap border transition-colors ${
                  active
                    ? 'bg-[#00e5ff]/18 text-[#00e5ff] border-[#00e5ff]/45 font-medium'
                    : 'bg-transparent text-slate-400 border-white/[0.06] hover:text-slate-200'
                }`}
              >
                {PROF_META[prof]?.zh || prof}
              </button>
            );
          })}

          <span className="w-px h-4 bg-white/[0.08] mx-1 shrink-0" />

          {(
            [
              ['ALL', '全部'],
              [6, '6★'],
              [5, '5★'],
              ['ALTER', '异格'],
            ] as const
          ).map(([val, label]) => {
            const active = selectedRarity === val;
            return (
              <button
                key={String(val)}
                type="button"
                onClick={() => {
                  prtsAudio.playClick();
                  setSelectedRarity(val);
                }}
                className={`px-2.5 py-1 rounded-full text-xs whitespace-nowrap border transition-colors ${
                  active
                    ? 'bg-[#ffde00]/18 text-[#ffde00] border-[#ffde00]/45 font-medium'
                    : 'bg-transparent text-slate-400 border-white/[0.06] hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="hidden lg:block text-[11px] text-slate-500 shrink-0 font-mono">
          {filtered.length} / {ALL_RECORDS.length}
        </div>
      </div>

      {/* Main Split Workspace: Live 3D Showcase + Unified Profile / Dossier Sidebar */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
        {/* Left: Live 3D Operator Stage */}
        <div className="relative flex-1 min-h-[280px] sm:min-h-[340px] lg:min-h-0">
          {activeRecord ? (
            <Suspense
              fallback={
                <div className="w-full h-full flex items-center justify-center bg-[#080c14] text-slate-400 text-xs">
                  正在加载 3D 舞台...
                </div>
              }
            >
              <Operator3DStage
                operator={activeOperator}
                record={activeRecord}
                variant="cinema"
                className="w-full h-full"
              />
            </Suspense>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 text-xs gap-2">
              <span>未找到匹配的干员</span>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSelectedProf('ALL');
                  setSelectedRarity('ALL');
                }}
                className="px-3 py-1 rounded-full bg-white/[0.08] text-slate-200"
              >
                重置筛选
              </button>
            </div>
          )}

          {/* Floating Selected Operator Nameplate on Top-Right of 3D Stage */}
          {activeRecord && (
            <div className="absolute top-3 right-3 pointer-events-none flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0c111a]/75 border border-white/[0.1] backdrop-blur-md">
              <span
                className="text-[11px] font-bold"
                style={{ color: RARITY_COLOR[activeRecord.rarity] || '#ffde00' }}
              >
                {activeRecord.rarity}★
              </span>
              <span className="text-xs font-semibold text-white">{activeRecord.name}</span>
              <span className="text-[11px] text-slate-400">{activeRecord.profZh}</span>
            </div>
          )}

          {/* Prev / Next Chevrons */}
          {filtered.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => stepSelection(-1)}
                className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#0c111a]/75 hover:bg-[#0c111a]/95 border border-white/[0.1] backdrop-blur-md text-slate-200 flex items-center justify-center transition-all active:scale-95"
                aria-label="上一位干员"
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                onClick={() => stepSelection(1)}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#0c111a]/75 hover:bg-[#0c111a]/95 border border-white/[0.1] backdrop-blur-md text-slate-200 flex items-center justify-center transition-all active:scale-95"
                aria-label="下一位干员"
              >
                <ChevronRight size={18} />
              </button>
            </>
          )}
        </div>

        {/* Right: Unified Doctor Card + Operator Dossier Sidebar */}
        <aside className="w-full lg:w-[376px] shrink-0 bg-[#0b1019]/92 border-t lg:border-t-0 lg:border-l border-white/[0.07] p-5 flex flex-col gap-4 lg:overflow-y-auto">
          {/* Clean 2-Mode Switcher */}
          <div className="grid grid-cols-2 p-1 rounded-full bg-white/[0.04] border border-white/[0.07] shrink-0">
            <button
              type="button"
              onClick={() => {
                prtsAudio.playClick();
                setPanel('profile');
              }}
              className={`py-1.5 rounded-full text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                panel === 'profile'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <UserRound size={13} />
              <span>我的名片</span>
            </button>
            <button
              type="button"
              onClick={() => {
                prtsAudio.playClick();
                setPanel('dossier');
              }}
              className={`py-1.5 rounded-full text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                panel === 'dossier'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sparkles size={13} />
              <span>干员详情</span>
            </button>
          </div>

          {/* Always-Accessible Assistant Sync Button when browsing a new operator */}
          {activeRecord && activeOperator && (
            <button
              type="button"
              onClick={handleSetAssistant}
              className={`w-full py-2.5 rounded-2xl text-xs font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.98] shrink-0 ${
                isCurrentAssistant
                  ? 'bg-emerald-500/14 text-emerald-300 border border-emerald-400/35'
                  : 'bg-[#ffde00] hover:bg-[#ffe74c] text-slate-950 shadow-[0_8px_22px_rgba(255,222,0,0.2)]'
              }`}
            >
              {isCurrentAssistant ? (
                <>
                  <Check size={15} />
                  <span>当前地图助理 · {activeRecord.name}</span>
                </>
              ) : (
                <>
                  <UserCheck size={15} />
                  <span>将「{activeRecord.name}」设为我的地图助理</span>
                </>
              )}
            </button>
          )}

          {/* Panel A: Doctor Profile Card Form */}
          {panel === 'profile' && (
            <form onSubmit={handleProfileSubmit} className="space-y-3 flex-1 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">博士昵称</span>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      className="w-full bg-white/[0.04] border border-white/[0.08] focus:border-[#00e5ff]/50 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">等级</span>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={level}
                      onChange={(e) => setLevel(Number(e.target.value))}
                      className="w-full bg-white/[0.04] border border-white/[0.08] focus:border-[#00e5ff]/50 rounded-xl px-3 py-2 text-xs text-slate-100 font-mono outline-none"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">游戏 UID</span>
                    <input
                      type="text"
                      value={uid}
                      onChange={(e) => setUid(e.target.value)}
                      required
                      className="w-full bg-white/[0.04] border border-white/[0.08] focus:border-[#00e5ff]/50 rounded-xl px-3 py-2 text-xs text-slate-100 font-mono outline-none"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">游戏区服</span>
                    <select
                      value={server}
                      onChange={(e) => setServer(e.target.value as ServerRegion)}
                      className="w-full bg-[#101724] border border-white/[0.08] focus:border-[#00e5ff]/50 rounded-xl px-2.5 py-2 text-xs text-slate-100 outline-none"
                    >
                      <option value="CN_OFFICIAL">官服</option>
                      <option value="CN_BILIBILI">B服</option>
                      <option value="GLOBAL">国际服</option>
                      <option value="JP">日服</option>
                      <option value="KR">韩服</option>
                      <option value="TW">繁中服</option>
                    </select>
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">个性签名（展示在雷达社交卡片中）</span>
                  <input
                    type="text"
                    value={motto}
                    onChange={(e) => setMotto(e.target.value)}
                    placeholder="写一句给路过博士的话..."
                    className="w-full bg-white/[0.04] border border-white/[0.08] focus:border-[#00e5ff]/50 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none"
                  />
                </label>
              </div>

              <div className="space-y-2.5 pt-2">
                <button
                  type="submit"
                  className={`w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    isProfileDirty
                      ? 'bg-[#00e5ff] hover:bg-[#38ecff] text-slate-950 shadow-[0_8px_20px_rgba(0,229,255,0.22)]'
                      : 'bg-white/[0.08] hover:bg-white/[0.14] text-slate-200'
                  }`}
                >
                  <Save size={14} />
                  <span>{isProfileDirty ? '保存名片修改' : '保存名片'}</span>
                </button>
                <p className="text-[10px] text-center text-slate-500 leading-relaxed">
                  模型来源{' '}
                  <a
                    href="https://github.com/Douglath/arknights-character-console"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-slate-400 hover:text-[#ffde00] underline underline-offset-2"
                  >
                    Douglath / arknights-character-console
                  </a>{' '}
                  ·{' '}
                  <a
                    href="https://creativecommons.org/licenses/by-nc/4.0/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-slate-400 hover:text-[#00e5ff] underline underline-offset-2"
                  >
                    CC BY-NC 4.0
                  </a>
                </p>
              </div>
            </form>
          )}

          {/* Panel B: Operator 3D Dossier & Alter Forms */}
          {panel === 'dossier' && activeRecord && activeOperator && (
            <div className="space-y-4 flex-1 flex flex-col justify-between">
              <div className="space-y-3.5">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span
                      className="text-xs font-bold tracking-wider"
                      style={{ color: RARITY_COLOR[activeRecord.rarity] || '#ffde00' }}
                    >
                      {'★'.repeat(activeRecord.rarity)}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] bg-white/[0.06] text-slate-300 border border-white/[0.08]">
                      {activeRecord.profZh}
                    </span>
                    {activeRecord.code && (
                      <span className="text-[11px] text-slate-500 font-mono">{activeRecord.code}</span>
                    )}
                  </div>
                  <h2 className="text-xl font-bold text-white tracking-tight">
                    {activeRecord.name}
                  </h2>
                  <div className="text-xs text-slate-400 mt-0.5 font-mono">
                    {activeRecord.nameEn}
                  </div>
                </div>

                {activeRecord.factions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {activeRecord.factions.slice(0, 4).map((f) => (
                      <span
                        key={f}
                        className="px-2.5 py-0.5 rounded-full text-[11px] bg-white/[0.04] text-slate-300 border border-white/[0.07]"
                      >
                        {f}
                      </span>
                    ))}
                  </div>
                )}

                <div
                  className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.06] text-xs text-slate-300 leading-relaxed"
                  style={{ borderLeftColor: accent, borderLeftWidth: 2 }}
                >
                  {activeOperator.quote}
                </div>

                {relatedForms.length > 1 && (
                  <div className="space-y-2">
                    <div className="text-[11px] text-slate-400 flex items-center gap-1">
                      <Sparkles size={12} className="text-[#ffde00]" />
                      <span>同干员其他形态</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {relatedForms.map((rel) => {
                        const active = rel.asset === activeRecord.asset;
                        return (
                          <button
                            key={rel.asset}
                            type="button"
                            onClick={() => {
                              prtsAudio.playClick();
                              setSelectedAsset(rel.asset);
                            }}
                            className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                              active
                                ? 'bg-[#ffde00]/18 text-[#ffde00] border-[#ffde00]/45 font-medium'
                                : 'bg-white/[0.04] text-slate-300 border-white/[0.08] hover:border-white/20'
                            }`}
                          >
                            {rel.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2 space-y-1 text-[10px] text-center text-slate-500 leading-relaxed">
                <div className="font-mono text-slate-600">
                  {activeRecord.form} · {activeRecord.asset.slice(0, 12)}
                </div>
                <p>
                  同人模型资源：{' '}
                  <a
                    href="https://github.com/Douglath/arknights-character-console"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-slate-400 hover:text-[#ffde00] underline underline-offset-2"
                  >
                    Douglath / arknights-character-console
                  </a>{' '}
                  ·{' '}
                  <a
                    href="https://creativecommons.org/licenses/by-nc/4.0/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-slate-400 hover:text-[#00e5ff] underline underline-offset-2"
                  >
                    CC BY-NC 4.0
                  </a>{' '}
                  （未修改 · 角色版权归鹰角网络及各自版权方）
                </p>
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Bottom Clean Scrollable Portrait Rail */}
      <div className="shrink-0 bg-[#0a0f18]/95 border-t border-white/[0.07] px-3 md:px-5 py-2.5">
        <div
          ref={railRef}
          className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-0.5"
        >
          {filtered.slice(0, 120).map((rec) => {
            const isSelected = activeRecord?.asset === rec.asset;
            const isMine = profile.assistant.modelAsset === rec.asset;
            const rarityColor = RARITY_COLOR[rec.rarity] || '#94a3b8';
            return (
              <button
                key={rec.asset}
                data-asset={rec.asset}
                type="button"
                onClick={() => {
                  prtsAudio.playClick();
                  setSelectedAsset(rec.asset);
                }}
                className={`relative shrink-0 w-16 rounded-xl p-1 border transition-all flex flex-col items-center gap-1 ${
                  isSelected
                    ? 'bg-white/[0.12] border-[#ffde00] shadow-[0_0_16px_rgba(255,222,0,0.22)]'
                    : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.07] hover:border-white/[0.16]'
                }`}
              >
                <div className="relative w-12 h-12 rounded-lg overflow-hidden bg-[#070b12]">
                  <img
                    src={getPortraitUrl(rec.asset)}
                    loading="lazy"
                    alt={rec.name}
                    className="w-full h-full object-cover object-top"
                  />
                  <span
                    className="absolute bottom-0 inset-x-0 h-[2px]"
                    style={{ backgroundColor: rarityColor }}
                  />
                </div>
                <span className="text-[10px] text-slate-200 truncate max-w-full leading-tight">
                  {rec.name}
                </span>
                {isMine && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-400 text-slate-950 flex items-center justify-center shadow">
                    <Check size={10} strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}
          {filtered.length > 120 && (
            <div className="shrink-0 px-3 text-[11px] text-slate-500 whitespace-nowrap">
              共 {filtered.length} 位，使用搜索快速定位
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default OperatorConsoleView;
