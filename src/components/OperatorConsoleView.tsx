import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCode2,
  Filter,
  Grid3X3,
  Info,
  RotateCcw,
  Search,
  Sparkles,
  Table2,
  UserCheck,
  X,
} from 'lucide-react';
import type { ConsoleModelRecord, ConsoleProfCode, Operator } from '../types';
import {
  CHAPTER_STYLE,
  CONSOLE_BY_ASSET,
  CONSOLE_RECORDS,
  CONSOLE_SUMMARY,
  PROF_META,
  PROF_ORDER,
  RARITY_COLOR,
  getOperatorForConsoleRecord,
  getPortraitUrl,
  getRelatedConsoleRecords,
} from '../data/consoleCatalog';
import { downloadRawGlb, exportStandaloneHtml } from '../three/exportStandalone';
import type { ActorMotionInfo } from '../three/operatorStage';
import { prtsAudio } from '../utils/audio';

const Operator3DStage = lazy(() => import('./Operator3DStage'));

type ConsoleViewMode = 'dossier' | 'index' | 'panorama';
type SortKey = 'rarity' | 'prof' | 'code' | 'name' | 'chapter';
type GroupKey = 'chapter' | 'prof' | 'rarity' | 'region';

interface OperatorConsoleViewProps {
  currentAssistant: Operator;
  initialAsset?: string | null;
  onSelectAsAssistant: (op: Operator) => void;
}

const CHAPTERS = CONSOLE_SUMMARY.byChapter;
const CHAPTER_BY_ID = Object.fromEntries(CHAPTERS.map((c) => [c.id, c]));
const REGIONS_SET = new Set(Object.keys(CONSOLE_SUMMARY.regions || {}));
const PROF_IDX = Object.fromEntries(PROF_ORDER.map((p, i) => [p, i]));
const CHAP_IDX = Object.fromEntries(CHAPTERS.map((c, i) => [c.id, i]));

interface EnrichedRecord extends ConsoleModelRecord {
  _regions: string[];
  _orgs: string[];
  _hay: string;
}

const ENRICHED_RECORDS: EnrichedRecord[] = CONSOLE_RECORDS.map((r) => ({
  ...r,
  _regions: r.factions.filter((f) => REGIONS_SET.has(f)),
  _orgs: r.factions.filter((f) => !REGIONS_SET.has(f)),
  _hay: [
    r.name,
    r.nameEn,
    r.personName,
    r.code,
    r.appellation,
    r.model,
    ...r.factions,
    r.ip,
    r.profZh,
    PROF_META[r.prof]?.en,
    r.alt ? '异格 alter' : '原型 base',
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase(),
}));

const ALL_REGIONS = Array.from(
  ENRICHED_RECORDS.reduce((m, r) => {
    for (const rg of r._regions) m.set(rg, (m.get(rg) || 0) + 1);
    return m;
  }, new Map<string, number>()),
)
  .sort((a, b) => b[1] - a[1])
  .map((x) => x[0]);

const ALL_ORGS = Array.from(
  ENRICHED_RECORDS.reduce((m, r) => {
    for (const o of r._orgs) m.set(o, (m.get(o) || 0) + 1);
    return m;
  }, new Map<string, number>()),
)
  .sort((a, b) => b[1] - a[1])
  .map((x) => x[0]);

const ALL_IPS = Array.from(
  ENRICHED_RECORDS.reduce((m, r) => {
    if (r.ip) m.set(r.ip, (m.get(r.ip) || 0) + 1);
    return m;
  }, new Map<string, number>()),
)
  .sort((a, b) => b[1] - a[1])
  .map((x) => x[0]);

const SORTS: Record<SortKey, (a: EnrichedRecord, b: EnrichedRecord) => number> = {
  rarity: (a, b) =>
    b.rarity - a.rarity ||
    PROF_IDX[a.prof] - PROF_IDX[b.prof] ||
    (a.code || '~').localeCompare(b.code || '~'),
  prof: (a, b) => PROF_IDX[a.prof] - PROF_IDX[b.prof] || b.rarity - a.rarity,
  code: (a, b) => (a.code || '~').localeCompare(b.code || '~'),
  name: (a, b) => a.name.localeCompare(b.name, 'zh'),
  chapter: (a, b) => (CHAP_IDX[a.chapter] ?? 99) - (CHAP_IDX[b.chapter] ?? 99) || b.rarity - a.rarity,
};

function ClassGlyph({ prof, className = 'w-3.5 h-3.5' }: { prof: ConsoleProfCode; className?: string }) {
  const meta = PROF_META[prof];
  if (!meta) return null;
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d={meta.pathD} />
    </svg>
  );
}

export const OperatorConsoleView: React.FC<OperatorConsoleViewProps> = ({
  currentAssistant,
  initialAsset,
  onSelectAsAssistant,
}) => {
  const [view, setView] = useState<ConsoleViewMode>('dossier');
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('rarity');
  const [groupBy, setGroupBy] = useState<GroupKey>('chapter');

  const [selProf, setSelProf] = useState<Set<ConsoleProfCode>>(new Set());
  const [selRarity, setSelRarity] = useState<Set<number>>(new Set());
  const [selChapter, setSelChapter] = useState<Set<string>>(new Set());
  const [selRegion, setSelRegion] = useState<Set<string>>(new Set());
  const [selOrg, setSelOrg] = useState<Set<string>>(new Set());
  const [selIp, setSelIp] = useState<Set<string>>(new Set());
  const [selFormType, setSelFormType] = useState<'all' | 'base' | 'alt'>('all');

  const [selectedAsset, setSelectedAsset] = useState<string>(() => {
    if (initialAsset && CONSOLE_BY_ASSET.has(initialAsset)) return initialAsset;
    if (currentAssistant.modelAsset && CONSOLE_BY_ASSET.has(currentAssistant.modelAsset)) {
      return currentAssistant.modelAsset;
    }
    return ENRICHED_RECORDS[0]?.asset || '';
  });

  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [showLicenseModal, setShowLicenseModal] = useState(false);
  const [motionDetails, setMotionDetails] = useState<ActorMotionInfo | null>(null);
  const [busyExport, setBusyExport] = useState<'glb' | 'html' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pulseTrigger, setPulseTrigger] = useState(0);

  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialAsset && CONSOLE_BY_ASSET.has(initialAsset)) {
      setSelectedAsset(initialAsset);
      setView('dossier');
    }
  }, [initialAsset]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  };

  const toggleSet = <T,>(setter: React.Dispatch<React.SetStateAction<Set<T>>>, value: T) => {
    prtsAudio.playClick();
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  };

  const resetFilters = () => {
    prtsAudio.playClick();
    setQuery('');
    setSelProf(new Set());
    setSelRarity(new Set());
    setSelChapter(new Set());
    setSelRegion(new Set());
    setSelOrg(new Set());
    setSelIp(new Set());
    setSelFormType('all');
  };

  const matches = (r: EnrichedRecord, skip?: string): boolean => {
    if (query.trim()) {
      const words = query.trim().toLowerCase().split(/\s+/);
      if (!words.every((w) => r._hay.includes(w))) return false;
    }
    if (skip !== 'prof' && selProf.size && !selProf.has(r.prof)) return false;
    if (skip !== 'rarity' && selRarity.size && !selRarity.has(r.rarity)) return false;
    if (skip !== 'chapter' && selChapter.size && !selChapter.has(r.chapter)) return false;
    if (skip !== 'region' && selRegion.size && !r._regions.some((x) => selRegion.has(x))) return false;
    if (skip !== 'org' && selOrg.size && !r._orgs.some((x) => selOrg.has(x))) return false;
    if (skip !== 'ip' && selIp.size && (!r.ip || !selIp.has(r.ip))) return false;
    if (skip !== 'formType' && selFormType !== 'all') {
      if (selFormType === 'alt' && !r.alt) return false;
      if (selFormType === 'base' && r.alt) return false;
    }
    return true;
  };

  const filtered = useMemo(() => {
    return ENRICHED_RECORDS.filter((r) => matches(r)).sort(SORTS[sortKey]);
  }, [query, selProf, selRarity, selChapter, selRegion, selOrg, selIp, selFormType, sortKey]);

  // Dynamic facet counts
  const facetCounts = useMemo(() => {
    const prof = new Map<ConsoleProfCode, number>();
    const rarity = new Map<number, number>();
    const chapter = new Map<string, number>();
    const region = new Map<string, number>();
    const org = new Map<string, number>();
    const ip = new Map<string, number>();

    for (const r of ENRICHED_RECORDS) {
      if (matches(r, 'prof')) prof.set(r.prof, (prof.get(r.prof) || 0) + 1);
      if (matches(r, 'rarity')) rarity.set(r.rarity, (rarity.get(r.rarity) || 0) + 1);
      if (matches(r, 'chapter')) chapter.set(r.chapter, (chapter.get(r.chapter) || 0) + 1);
      if (matches(r, 'region')) {
        for (const rg of r._regions) region.set(rg, (region.get(rg) || 0) + 1);
      }
      if (matches(r, 'org')) {
        for (const o of r._orgs) org.set(o, (org.get(o) || 0) + 1);
      }
      if (matches(r, 'ip') && r.ip) ip.set(r.ip, (ip.get(r.ip) || 0) + 1);
    }
    return { prof, rarity, chapter, region, org, ip };
  }, [query, selProf, selRarity, selChapter, selRegion, selOrg, selIp, selFormType]);

  // Ensure selectedAsset stays valid when filters narrow
  useEffect(() => {
    if (filtered.length > 0 && !filtered.some((r) => r.asset === selectedAsset)) {
      setSelectedAsset(filtered[0].asset);
    }
  }, [filtered, selectedAsset]);

  const activeRecord = useMemo(
    () => CONSOLE_BY_ASSET.get(selectedAsset) || filtered[0] || ENRICHED_RECORDS[0],
    [selectedAsset, filtered],
  );

  const activeIndex = filtered.findIndex((r) => r.asset === activeRecord?.asset);
  const chapterAccent =
    (activeRecord && CHAPTER_STYLE[activeRecord.chapter]?.accent) || '#00e5ff';
  const relatedRecords = useMemo(
    () => (activeRecord ? getRelatedConsoleRecords(activeRecord.person, activeRecord.asset) : []),
    [activeRecord],
  );

  const isCurrentAssistant =
    activeRecord &&
    (currentAssistant.modelAsset === activeRecord.asset ||
      currentAssistant.modelKey === activeRecord.key);

  const stepRecord = (delta: number) => {
    if (!filtered.length) return;
    prtsAudio.playClick();
    const curIdx = filtered.findIndex((r) => r.asset === activeRecord?.asset);
    const next = filtered[((curIdx < 0 ? 0 : curIdx) + delta + filtered.length) % filtered.length];
    if (next) setSelectedAsset(next.asset);
  };

  // Keyboard shortcuts: `/` focus search, Left/Right step in dossier view
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (view === 'dossier' && e.key === 'ArrowRight') {
        e.preventDefault();
        stepRecord(1);
      } else if (view === 'dossier' && e.key === 'ArrowLeft') {
        e.preventDefault();
        stepRecord(-1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, filtered, activeRecord]);

  const handleSetAssistant = (rec: ConsoleModelRecord) => {
    const op = getOperatorForConsoleRecord(rec);
    prtsAudio.playPRTSBoot();
    setPulseTrigger((c) => c + 1);
    onSelectAsAssistant(op);
    showToast(`✓ 已将【${rec.name}】设为雷达助理并同步广播！`);
  };

  const handleDownloadGlb = async () => {
    if (!activeRecord || busyExport) return;
    setBusyExport('glb');
    prtsAudio.playClick();
    try {
      const bytes = await downloadRawGlb(activeRecord);
      showToast(`✓ 已下载 GLB · ${activeRecord.name} (${(bytes / 1048576).toFixed(2)} MB)`);
    } catch (e: any) {
      showToast(`✕ 下载失败: ${e?.message || '模型不可用'}`);
    } finally {
      setBusyExport(null);
    }
  };

  const handleExportHtml = async () => {
    if (!activeRecord || busyExport) return;
    setBusyExport('html');
    prtsAudio.playClick();
    showToast('正在打包离线单体 3D HTML...');
    try {
      const bytes = await exportStandaloneHtml(activeRecord, chapterAccent);
      showToast(`✓ 已导出单体 HTML · ${activeRecord.name} (${(bytes / 1048576).toFixed(2)} MB)`);
    } catch (e: any) {
      showToast(`✕ 导出失败: ${e?.message || '模型不可用'}`);
    } finally {
      setBusyExport(null);
    }
  };

  const hasActiveFilters =
    Boolean(query.trim()) ||
    selProf.size > 0 ||
    selRarity.size > 0 ||
    selChapter.size > 0 ||
    selRegion.size > 0 ||
    selOrg.size > 0 ||
    selIp.size > 0 ||
    selFormType !== 'all';

  // Panorama grouping
  const panoramaGroups = useMemo(() => {
    if (view !== 'panorama') return [];
    if (groupBy === 'chapter') {
      return CHAPTERS.map((c) => ({
        key: c.id,
        zh: c.zh,
        en: c.en,
        accent: CHAPTER_STYLE[c.id]?.accent || '#00e5ff',
        items: filtered.filter((r) => r.chapter === c.id),
      })).filter((g) => g.items.length > 0);
    }
    if (groupBy === 'prof') {
      return PROF_ORDER.map((p) => ({
        key: p,
        zh: PROF_META[p].zh,
        en: PROF_META[p].en,
        accent: '#00e5ff',
        items: filtered.filter((r) => r.prof === p),
      })).filter((g) => g.items.length > 0);
    }
    if (groupBy === 'rarity') {
      return [6, 5, 4, 3, 2, 1]
        .map((star) => ({
          key: String(star),
          zh: '★'.repeat(star),
          en: `${star}-STAR OPERATORS`,
          accent: RARITY_COLOR[star],
          items: filtered.filter((r) => r.rarity === star),
        }))
        .filter((g) => g.items.length > 0);
    }
    const keys = [...ALL_REGIONS, '__none__'];
    return keys
      .map((rg) => ({
        key: rg,
        zh: rg === '__none__' ? '其他 / 无地区' : rg,
        en: rg === '__none__' ? 'UNAFFILIATED' : 'REGION',
        accent: '#38bdf8',
        items: filtered.filter((r) => (rg === '__none__' ? !r.region : r.region === rg)),
      }))
      .filter((g) => g.items.length > 0);
  }, [view, groupBy, filtered]);

  // Facet sidebar content (shared between desktop sidebar and mobile drawer)
  const renderSidebarContent = () => (
    <div className="p-3.5 space-y-4 text-xs font-mono">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <div>
          <div className="text-[10px] text-[#00e5ff] font-bold tracking-widest">PRTS ARCHIVE</div>
          <div className="text-[11px] text-slate-400">
            匹配 <b className="text-white">{filtered.length}</b> / {CONSOLE_SUMMARY.models} 尊模型
          </div>
        </div>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="px-2 py-1 rounded text-[10px] bg-rose-950/50 text-rose-300 border border-rose-500/40 hover:bg-rose-900/60 flex items-center gap-1"
          >
            <RotateCcw size={10} /> 重置
          </button>
        )}
      </div>

      {/* Profession Grid */}
      <section className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] text-slate-400 uppercase tracking-wider">
          <span>职业 CLASS</span>
        </div>
        <div className="grid grid-cols-4 gap-1">
          {PROF_ORDER.map((p) => {
            const on = selProf.has(p);
            const cnt = facetCounts.prof.get(p) || 0;
            return (
              <button
                key={p}
                type="button"
                onClick={() => toggleSet(setSelProf, p)}
                className={`p-1.5 rounded border flex flex-col items-center gap-0.5 transition-all ${
                  on
                    ? 'bg-[#00e5ff]/20 text-[#00e5ff] border-[#00e5ff] font-bold'
                    : cnt === 0
                    ? 'bg-slate-900/40 text-slate-600 border-slate-800/60'
                    : 'bg-[#0c1320] text-slate-300 border-slate-800 hover:border-slate-600'
                }`}
              >
                <ClassGlyph prof={p} className="w-3.5 h-3.5" />
                <span className="text-[10px] leading-none">{PROF_META[p].zh}</span>
                <span className="text-[9px] opacity-70">{cnt}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Rarity */}
      <section className="space-y-1.5">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">星级 RARITY</div>
        <div className="grid grid-cols-6 gap-1">
          {[6, 5, 4, 3, 2, 1].map((star) => {
            const on = selRarity.has(star);
            const cnt = facetCounts.rarity.get(star) || 0;
            return (
              <button
                key={star}
                type="button"
                onClick={() => toggleSet(setSelRarity, star)}
                style={{ color: on ? '#090e17' : RARITY_COLOR[star] }}
                className={`py-1 rounded border flex flex-col items-center transition-all ${
                  on
                    ? 'bg-[#ffde00] border-[#ffde00] font-black'
                    : 'bg-[#0c1320] border-slate-800 hover:border-slate-600'
                }`}
              >
                <span className="text-[10px] font-bold">{star}★</span>
                <span className={`text-[9px] ${on ? 'text-slate-900' : 'text-slate-500'}`}>
                  {cnt}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Form Type: Base vs Alter */}
      <section className="space-y-1.5">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">形态 FORM</div>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              ['all', '全部'],
              ['base', '原型'],
              ['alt', `异格 (${CONSOLE_SUMMARY.alternateForms})`],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => {
                prtsAudio.playClick();
                setSelFormType(val);
              }}
              className={`py-1 px-1.5 rounded text-[10px] border transition-all ${
                selFormType === val
                  ? 'bg-amber-400/20 text-amber-300 border-amber-400 font-bold'
                  : 'bg-[#0c1320] text-slate-400 border-slate-800 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Chapters */}
      <section className="space-y-1.5">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">主题分组 CHAPTER</div>
        <div className="flex flex-wrap gap-1">
          {CHAPTERS.map((ch) => {
            const on = selChapter.has(ch.id);
            const cnt = facetCounts.chapter.get(ch.id) || 0;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => toggleSet(setSelChapter, ch.id)}
                className={`px-2 py-0.5 rounded text-[10px] border transition-all flex items-center gap-1 ${
                  on
                    ? 'bg-[#00e5ff]/20 text-[#00e5ff] border-[#00e5ff] font-bold'
                    : cnt === 0
                    ? 'bg-slate-900/30 text-slate-600 border-slate-800/50'
                    : 'bg-[#0c1320] text-slate-300 border-slate-800 hover:border-slate-600'
                }`}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: CHAPTER_STYLE[ch.id]?.accent || '#00e5ff' }}
                />
                <span>{ch.zh}</span>
                <span className="opacity-60">{cnt}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Collab IPs */}
      {ALL_IPS.length > 0 && (
        <section className="space-y-1.5">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">联动 COLLAB</div>
          <div className="flex flex-wrap gap-1">
            {ALL_IPS.map((ip) => {
              const on = selIp.has(ip);
              const cnt = facetCounts.ip.get(ip) || 0;
              return (
                <button
                  key={ip}
                  type="button"
                  onClick={() => toggleSet(setSelIp, ip)}
                  className={`px-2 py-0.5 rounded text-[10px] border transition-all ${
                    on
                      ? 'bg-rose-500/25 text-rose-200 border-rose-400 font-bold'
                      : 'bg-[#0c1320] text-slate-300 border-slate-800 hover:border-slate-600'
                  }`}
                >
                  {ip} <span className="opacity-60">{cnt}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Regions */}
      <section className="space-y-1.5">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">地区 REGION</div>
        <div className="flex flex-wrap gap-1 max-h-32 overflow-y-auto pr-1">
          {ALL_REGIONS.map((rg) => {
            const on = selRegion.has(rg);
            const cnt = facetCounts.region.get(rg) || 0;
            if (!on && cnt === 0) return null;
            return (
              <button
                key={rg}
                type="button"
                onClick={() => toggleSet(setSelRegion, rg)}
                className={`px-2 py-0.5 rounded text-[10px] border transition-all ${
                  on
                    ? 'bg-[#00e5ff]/20 text-[#00e5ff] border-[#00e5ff] font-bold'
                    : 'bg-[#0c1320] text-slate-300 border-slate-800 hover:border-slate-600'
                }`}
              >
                {rg} <span className="opacity-60">{cnt}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Orgs / Squads */}
      <section className="space-y-1.5">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">组织 / 小队 FACTION</div>
        <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto pr-1">
          {ALL_ORGS.slice(0, 40).map((org) => {
            const on = selOrg.has(org);
            const cnt = facetCounts.org.get(org) || 0;
            if (!on && cnt === 0) return null;
            return (
              <button
                key={org}
                type="button"
                onClick={() => toggleSet(setSelOrg, org)}
                className={`px-2 py-0.5 rounded text-[10px] border transition-all ${
                  on
                    ? 'bg-[#00e5ff]/20 text-[#00e5ff] border-[#00e5ff] font-bold'
                    : 'bg-[#0c1320] text-slate-300 border-slate-800 hover:border-slate-600'
                }`}
              >
                {org} <span className="opacity-60">{cnt}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );

  return (
    <div className="w-full flex-1 min-h-0 flex flex-col bg-[#070a0f] text-slate-200 font-mono overflow-hidden relative">
      {/* Console Sub-Header Bar */}
      <div className="bg-[#0b111c] border-b border-[#00e5ff]/20 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 z-20">
        {/* Left: Title + View Tabs */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              setMobileFilterOpen(true);
            }}
            className="lg:hidden px-2 py-1 rounded bg-[#111b2c] border border-slate-700 text-slate-200 text-xs flex items-center gap-1"
          >
            <Filter size={13} className="text-[#00e5ff]" />
            <span>筛选</span>
          </button>

          <div className="hidden sm:flex items-center gap-2 pr-2 border-r border-slate-800">
            <Box size={15} className="text-[#00e5ff]" />
            <div className="leading-tight">
              <div className="text-xs font-bold text-white tracking-wider">全息干员模型档案室</div>
              <div className="text-[9px] text-slate-400">
                {CONSOLE_SUMMARY.models} MODELS · {CONSOLE_SUMMARY.forms} FORMS ·{' '}
                {CONSOLE_SUMMARY.persons} PERSONS
              </div>
            </div>
          </div>

          <div className="flex items-center bg-[#080c14] p-0.5 rounded border border-slate-800">
            {(
              [
                ['dossier', '档案 3D', Sparkles],
                ['index', '名录表', Table2],
                ['panorama', '全景墙', Grid3X3],
              ] as const
            ).map(([v, label, Icon]) => (
              <button
                key={v}
                type="button"
                onClick={() => {
                  prtsAudio.playClick();
                  setView(v);
                }}
                className={`px-2.5 py-1 rounded text-[11px] flex items-center gap-1.5 transition-all ${
                  view === v
                    ? 'bg-[#00e5ff] text-slate-950 font-bold shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon size={12} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Right: Search, Sort / Group, Attribution */}
        <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
          <div className="relative flex-1 sm:w-56 md:w-64">
            <Search
              size={13}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜干员 / 英文 / 代号 (/)"
              className="w-full bg-[#080c14] border border-slate-700 text-slate-100 rounded pl-8 pr-7 py-1 text-xs focus:border-[#00e5ff] outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {view === 'panorama' ? (
            <select
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as GroupKey)}
              className="bg-[#080c14] border border-slate-700 text-slate-200 text-xs rounded px-2 py-1 focus:border-[#00e5ff] outline-none"
            >
              <option value="chapter">按主题分组</option>
              <option value="prof">按职业分组</option>
              <option value="rarity">按星级分组</option>
              <option value="region">按地区分组</option>
            </select>
          ) : (
            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              className="bg-[#080c14] border border-slate-700 text-slate-200 text-xs rounded px-2 py-1 focus:border-[#00e5ff] outline-none"
            >
              <option value="rarity">排序: 星级</option>
              <option value="prof">排序: 职业</option>
              <option value="chapter">排序: 章节</option>
              <option value="code">排序: 代号</option>
              <option value="name">排序: 名称</option>
            </select>
          )}

          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              setShowLicenseModal(true);
            }}
            className="p-1.5 rounded bg-[#111b2c] border border-slate-700 hover:border-[#00e5ff]/60 text-slate-300 hover:text-[#00e5ff]"
            title="模型版权与 CC BY-NC 4.0 归属声明"
          >
            <Info size={14} />
          </button>
        </div>
      </div>

      {/* Main Content Area: Sidebar + Active View */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Desktop Facet Sidebar */}
        <aside className="hidden lg:block w-64 xl:w-72 shrink-0 bg-[#090e17] border-r border-slate-800/90 overflow-y-auto">
          {renderSidebarContent()}
        </aside>

        {/* Mobile Facet Drawer */}
        {mobileFilterOpen && (
          <div className="fixed inset-0 z-[520] lg:hidden flex">
            <div
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
              onClick={() => setMobileFilterOpen(false)}
            />
            <div className="relative w-72 max-w-[85vw] bg-[#090e17] border-r border-[#00e5ff]/40 h-full overflow-y-auto z-10">
              <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-800">
                <span className="text-xs font-bold text-[#00e5ff]">多维筛选器</span>
                <button
                  type="button"
                  onClick={() => setMobileFilterOpen(false)}
                  className="text-slate-400 hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>
              {renderSidebarContent()}
            </div>
          </div>
        )}

        {/* Active View Panel */}
        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {/* VIEW 1: DOSSIER (Mobile: stacked unobstructed 3D top + dossier below; Desktop: full-bleed cinematic split) */}
          {view === 'dossier' && activeRecord && (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {/* Top Stage + Dossier Container */}
              <div className="relative flex-1 min-h-0 flex flex-col md:block overflow-y-auto md:overflow-hidden bg-[#060910]">
                {/* Oversized Typographic Backdrop */}
                <div
                  className="hidden md:block absolute inset-x-0 top-1/2 -translate-y-1/2 text-center pointer-events-none select-none overflow-hidden whitespace-nowrap font-black tracking-tight opacity-[0.045] text-white"
                  style={{ fontSize: 'clamp(72px, 14vw, 200px)' }}
                >
                  {(activeRecord.appellation || activeRecord.nameEn || activeRecord.name).toUpperCase()}
                </div>

                {/* Live 3D Stage: dedicated top canvas on mobile (<md), full-bleed on desktop (md+) */}
                <div className="relative h-[42vh] min-h-[240px] shrink-0 md:h-full md:w-full">
                  <Suspense
                    fallback={
                      <div className="w-full h-full flex flex-col items-center justify-center text-[#00e5ff] text-xs gap-2">
                        <Box size={28} className="animate-pulse" />
                        <span>正在启动 PRTS 全息投影引擎...</span>
                      </div>
                    }
                  >
                    <Operator3DStage
                      record={activeRecord}
                      accentColor={chapterAccent}
                      variant="cinema"
                      wideTargetOffsetX={-2.1}
                      pulseTrigger={pulseTrigger}
                      onMotionInfo={setMotionDetails}
                      className="w-full h-full"
                    />
                  </Suspense>
                </div>

                {/* Dossier Info Card: stacked smoothly below 3D stage on mobile, floating translucent HUD on desktop */}
                <div className="p-3 md:p-0 md:absolute md:left-6 md:bottom-5 md:top-12 md:w-[390px] lg:w-[410px] md:pointer-events-none flex flex-col justify-between z-10">
                  <div className="md:pointer-events-auto space-y-2.5 bg-[#090e17]/90 md:bg-[#090e17]/78 backdrop-blur-md border border-slate-800/90 rounded-lg p-3.5 sm:p-4 shadow-2xl md:max-h-full md:overflow-y-auto">
                    {/* Code + Stars + Index */}
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <div className="flex items-center gap-2">
                        <span
                          className="px-1.5 py-0.5 rounded font-bold tracking-wider"
                          style={{
                            backgroundColor: `${chapterAccent}22`,
                            color: chapterAccent,
                            border: `1px solid ${chapterAccent}55`,
                          }}
                        >
                          {activeRecord.code || 'NO.CODE'} /{' '}
                          {CHAPTER_BY_ID[activeRecord.chapter]?.en || activeRecord.chapter}
                        </span>
                      </div>
                      <span className="text-slate-400 font-bold">
                        {activeIndex >= 0
                          ? `${String(activeIndex + 1).padStart(3, '0')} / ${filtered.length}`
                          : `— / ${filtered.length}`}
                      </span>
                    </div>

                    {/* Name & Stars */}
                    <div>
                      <div
                        className="text-sm tracking-widest leading-none mb-1"
                        style={{ color: RARITY_COLOR[activeRecord.rarity] }}
                      >
                        {'★'.repeat(activeRecord.rarity)}
                      </div>
                      <h2 className="text-2xl sm:text-3xl font-black text-white tracking-wide leading-tight">
                        {activeRecord.name}
                      </h2>
                      <div className="text-xs tracking-[0.22em] text-slate-400 uppercase mt-0.5">
                        {activeRecord.appellation || activeRecord.nameEn || ''}
                      </div>
                    </div>

                    {/* Profession & Position bar */}
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-black text-slate-950"
                        style={{ backgroundColor: chapterAccent }}
                      >
                        <ClassGlyph prof={activeRecord.prof} className="w-3.5 h-3.5" />
                        <span>{PROF_META[activeRecord.prof]?.zh || activeRecord.profZh}</span>
                      </span>
                      <span className="text-[11px] text-slate-300 bg-slate-900/90 px-2 py-1 rounded border border-slate-700">
                        {PROF_META[activeRecord.prof]?.en} ·{' '}
                        {activeRecord.pos === 'MELEE'
                          ? '近战位'
                          : activeRecord.pos === 'RANGED'
                          ? '远程位'
                          : '特殊位'}
                      </span>
                      {activeRecord.alt && (
                        <span className="text-[10px] px-2 py-1 rounded bg-amber-500/20 text-amber-300 border border-amber-400/50 font-bold">
                          异格形态
                        </span>
                      )}
                    </div>

                    {/* Factions & IP chips */}
                    <div className="flex flex-wrap gap-1">
                      {activeRecord.factions.map((f) => (
                        <span
                          key={f}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900/90 text-slate-300 border border-slate-700/80"
                        >
                          {f}
                        </span>
                      ))}
                      {activeRecord.ip && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200 border border-rose-400/50 font-bold">
                          联动 · {activeRecord.ip}
                        </span>
                      )}
                    </div>

                    {/* Usage & Desc */}
                    {(activeRecord.usage || activeRecord.desc) && (
                      <div className="space-y-1 text-[11px] leading-relaxed border-l-2 pl-2.5 border-slate-700">
                        {activeRecord.usage && <p className="text-slate-200">{activeRecord.usage}</p>}
                        {activeRecord.desc && (
                          <p className="text-slate-400 italic">{activeRecord.desc}</p>
                        )}
                      </div>
                    )}

                    {/* Same Person Related Forms / Versions */}
                    {relatedRecords.length > 0 && (
                      <div className="pt-1 border-t border-slate-800/80 space-y-1.5">
                        <div className="text-[9px] text-slate-400 uppercase tracking-wider">
                          同一人物的其他独立形态 / 版本
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {relatedRecords.map((rel) => (
                            <button
                              key={rel.asset}
                              type="button"
                              onClick={() => {
                                prtsAudio.playClick();
                                setSelectedAsset(rel.asset);
                              }}
                              className="flex items-center gap-1.5 px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-[#00e5ff] text-[10px] text-slate-200 transition-all"
                            >
                              <img
                                src={getPortraitUrl(rel.asset)}
                                alt={rel.name}
                                className="w-5 h-5 rounded-full object-cover object-top"
                              />
                              <span>
                                {rel.name}
                                {rel.form === activeRecord.form ? ' · 另一版本' : ''}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Action Buttons: Sync to Radar + Download GLB + Export Standalone HTML */}
                    <div className="pt-1.5 space-y-1.5">
                      <button
                        type="button"
                        onClick={() => handleSetAssistant(activeRecord)}
                        className={`w-full py-2 px-3 rounded text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                          isCurrentAssistant
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/60'
                            : 'bg-[#00e5ff] hover:bg-[#38bdf8] text-slate-950 shadow-[0_0_16px_rgba(0,229,255,0.35)]'
                        }`}
                      >
                        {isCurrentAssistant ? (
                          <>
                            <Check size={14} /> 当前已设为我的雷达助理
                          </>
                        ) : (
                          <>
                            <UserCheck size={14} /> 设为我的雷达助理并同步信标
                          </>
                        )}
                      </button>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          disabled={busyExport !== null}
                          onClick={handleDownloadGlb}
                          className="py-1.5 px-2 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-[#00e5ff]/60 text-[11px] text-slate-200 flex items-center justify-center gap-1 disabled:opacity-50"
                        >
                          <Download size={12} className="text-[#00e5ff]" />
                          <span>{busyExport === 'glb' ? '下载中...' : '下载 GLB'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyExport !== null}
                          onClick={handleExportHtml}
                          className="py-1.5 px-2 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-[#ffde00]/60 text-[11px] text-slate-200 flex items-center justify-center gap-1 disabled:opacity-50"
                        >
                          <FileCode2 size={12} className="text-[#ffde00]" />
                          <span>{busyExport === 'html' ? '打包中...' : '导出单体 HTML'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Technical Metadata & Attribution */}
                    <div className="text-[9px] text-slate-500 leading-relaxed pt-1 border-t border-slate-800/80">
                      <div>
                        FORM {activeRecord.form} · ASSET {activeRecord.key}
                      </div>
                      {motionDetails && (
                        <div className="text-slate-400">
                          跑动: {motionDetails.run || '不可用'} · 内置:{' '}
                          {motionDetails.clips.join(' / ') || '无'}
                        </div>
                      )}
                      <div>
                        模型资源: Douglath / arknights-character-console (CC BY-NC 4.0)
                      </div>
                    </div>
                  </div>
                </div>

                {/* Prev / Next Floating Stepper */}
                <div className="absolute bottom-3 right-3 sm:right-5 flex items-center gap-1.5 z-10">
                  <button
                    type="button"
                    onClick={() => stepRecord(-1)}
                    className="p-2 rounded bg-[#090e17]/85 hover:bg-[#131d2e] border border-slate-700 hover:border-[#00e5ff] text-slate-200 backdrop-blur-sm"
                    title="上一位干员 (←)"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => stepRecord(1)}
                    className="p-2 rounded bg-[#090e17]/85 hover:bg-[#131d2e] border border-slate-700 hover:border-[#00e5ff] text-slate-200 backdrop-blur-sm"
                    title="下一位干员 (→)"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>

              {/* Bottom Filmstrip Selector (Horizontal scrollable portrait rail) */}
              <div className="h-32 shrink-0 bg-[#090e17] border-t border-slate-800 px-3 py-2 flex items-center gap-2 overflow-x-auto">
                {filtered.map((r) => {
                  const sel = r.asset === activeRecord.asset;
                  return (
                    <button
                      key={r.asset}
                      type="button"
                      onClick={() => {
                        prtsAudio.playClick();
                        setSelectedAsset(r.asset);
                      }}
                      className={`relative h-full w-20 shrink-0 rounded overflow-hidden border transition-all group ${
                        sel
                          ? 'border-[#00e5ff] ring-1 ring-[#00e5ff] shadow-[0_0_12px_rgba(0,229,255,0.4)] -translate-y-0.5'
                          : 'border-slate-800 hover:border-slate-500 opacity-85 hover:opacity-100'
                      }`}
                    >
                      <img
                        src={getPortraitUrl(r.asset)}
                        alt={r.name}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover object-top bg-[#0c1320]"
                      />
                      <div
                        className="absolute inset-x-0 bottom-0 h-1"
                        style={{ backgroundColor: RARITY_COLOR[r.rarity] }}
                      />
                      <div className="absolute inset-x-0 bottom-1 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-1 pt-3 pb-0.5 text-center">
                        <div className="text-[10px] font-bold text-white truncate leading-tight">
                          {r.name}
                        </div>
                      </div>
                      <span className="absolute top-1 left-1 text-[8px] px-1 rounded bg-black/70 text-slate-300">
                        {r.code || `${r.rarity}★`}
                      </span>
                      {r.alt && (
                        <span className="absolute top-1 right-1 text-[7px] px-1 rounded bg-amber-400 text-slate-950 font-black">
                          ALT
                        </span>
                      )}
                    </button>
                  );
                })}
                {filtered.length === 0 && (
                  <div className="w-full text-center text-xs text-slate-500">
                    当前筛选条件下暂无干员模型
                  </div>
                )}
              </div>
            </div>
          )}

          {/* VIEW 2: INDEX TABLE */}
          {view === 'index' && (
            <div className="flex-1 overflow-auto p-3 sm:p-4">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-[#0d1422] text-[10px] text-slate-400 uppercase tracking-wider border-b border-slate-800 z-10">
                  <tr>
                    <th className="py-2 px-2">代号</th>
                    <th className="py-2 px-2">立绘</th>
                    <th className="py-2 px-2">干员名称</th>
                    <th className="py-2 px-2">星级</th>
                    <th className="py-2 px-2">职业</th>
                    <th className="py-2 px-2 hidden md:table-cell">阵营 / 地区</th>
                    <th className="py-2 px-2 hidden lg:table-cell">主题分组</th>
                    <th className="py-2 px-2 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filtered.map((r) => (
                    <tr
                      key={r.asset}
                      onClick={() => {
                        prtsAudio.playClick();
                        setSelectedAsset(r.asset);
                        setView('dossier');
                      }}
                      className="hover:bg-[#101a2c] cursor-pointer transition-colors"
                    >
                      <td className="py-1.5 px-2 text-slate-400 font-bold">{r.code || '—'}</td>
                      <td className="py-1.5 px-2">
                        <img
                          src={getPortraitUrl(r.asset)}
                          alt={r.name}
                          loading="lazy"
                          className="w-9 h-9 rounded object-cover object-top bg-[#090e17] border border-slate-700"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <div className="font-bold text-white flex items-center gap-1.5">
                          <span>{r.name}</span>
                          {r.alt && (
                            <span className="text-[8px] px-1 rounded bg-amber-400/20 text-amber-300 border border-amber-400/40">
                              ALTER
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {r.appellation || r.nameEn || ''}
                        </div>
                      </td>
                      <td
                        className="py-1.5 px-2 whitespace-nowrap font-bold"
                        style={{ color: RARITY_COLOR[r.rarity] }}
                      >
                        {'★'.repeat(r.rarity)}
                      </td>
                      <td className="py-1.5 px-2 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 text-slate-200">
                          <ClassGlyph prof={r.prof} className="w-3.5 h-3.5 text-[#00e5ff]" />
                          {PROF_META[r.prof]?.zh || r.profZh}
                        </span>
                      </td>
                      <td className="py-1.5 px-2 text-slate-400 hidden md:table-cell max-w-[200px] truncate">
                        {r.factions.join(' / ') || '—'}
                      </td>
                      <td className="py-1.5 px-2 text-slate-300 hidden lg:table-cell">
                        {CHAPTER_BY_ID[r.chapter]?.zh || r.chapter}
                      </td>
                      <td className="py-1.5 px-2 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSetAssistant(r);
                          }}
                          className="px-2 py-1 rounded bg-[#00e5ff]/15 hover:bg-[#00e5ff]/30 text-[#00e5ff] border border-[#00e5ff]/40 text-[10px] font-bold"
                        >
                          设为助理
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* VIEW 3: PANORAMA WALL */}
          {view === 'panorama' && (
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
              {panoramaGroups.map((g) => (
                <section key={g.key} className="space-y-2.5">
                  <header className="flex items-baseline justify-between border-b border-slate-800 pb-1.5">
                    <div className="flex items-baseline gap-2.5">
                      <span
                        className="w-2.5 h-2.5 rounded-sm inline-block"
                        style={{ backgroundColor: g.accent }}
                      />
                      <h3 className="text-base font-black text-white">{g.zh}</h3>
                      <span className="text-[10px] tracking-[0.2em] text-slate-500 uppercase">
                        {g.en}
                      </span>
                    </div>
                    <span className="text-xs font-bold text-[#00e5ff]">{g.items.length}</span>
                  </header>
                  <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-7 lg:grid-cols-9 xl:grid-cols-11 gap-2">
                    {g.items.map((r) => (
                      <button
                        key={r.asset}
                        type="button"
                        onClick={() => {
                          prtsAudio.playClick();
                          setSelectedAsset(r.asset);
                          setView('dossier');
                        }}
                        className="relative aspect-[3/4] rounded overflow-hidden border border-slate-800 hover:border-[#00e5ff] group bg-[#0b111c] transition-all hover:scale-[1.03]"
                        title={`${r.name} (${r.appellation || r.nameEn || ''})`}
                      >
                        <img
                          src={getPortraitUrl(r.asset)}
                          alt={r.name}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover object-top"
                        />
                        <div
                          className="absolute inset-x-0 bottom-0 h-1"
                          style={{ backgroundColor: RARITY_COLOR[r.rarity] }}
                        />
                        <div className="absolute inset-x-0 bottom-1 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-1 pt-4 pb-0.5 text-center">
                          <div className="text-[10px] font-bold text-white truncate">{r.name}</div>
                        </div>
                        {r.alt && (
                          <span className="absolute top-1 right-1 text-[7px] px-1 rounded bg-amber-400 text-slate-950 font-black">
                            ALT
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </main>
      </div>

      {/* Floating Toast */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[600] px-4 py-2 rounded-md bg-[#0c1422]/95 border border-[#00e5ff]/60 text-[#00e5ff] text-xs font-bold shadow-[0_0_24px_rgba(0,229,255,0.3)] backdrop-blur-md">
          {toast}
        </div>
      )}

      {/* CC BY-NC 4.0 Attribution & License Modal */}
      {showLicenseModal && (
        <div className="fixed inset-0 z-[550] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-[#0d1420] border border-[#00e5ff]/50 rounded-lg overflow-hidden shadow-2xl">
            <div className="px-4 py-3 bg-[#121c2c] border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs font-bold text-[#00e5ff]">
                3D 干员模型资源声明与许可归属 (CC BY-NC 4.0)
              </span>
              <button
                type="button"
                onClick={() => setShowLicenseModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-4 text-xs text-slate-300 space-y-3 leading-relaxed">
              <p>
                本模块融合自开源非官方同人项目{' '}
                <a
                  href="https://github.com/Douglath/arknights-character-console"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#00e5ff] underline"
                >
                  Douglath / arknights-character-console
                </a>
                ，共包含 {CONSOLE_SUMMARY.models} 个 AI 辅助生成的体素 3D 模型与渲染缩略图。
              </p>
              <div className="bg-[#080d16] p-3 rounded border border-slate-800 space-y-1.5 text-[11px]">
                <div>
                  <b className="text-[#ffde00]">模型与缩略图许可：</b>
                  <a
                    href="https://creativecommons.org/licenses/by-nc/4.0/deed.zh-hans"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#00e5ff] underline"
                  >
                    CC BY-NC 4.0（署名—非商业性使用）
                  </a>
                </div>
                <div>
                  <b className="text-[#ffde00]">控制台代码许可：</b>MIT License
                </div>
                <div>
                  <b className="text-[#ffde00]">原 IP 归属：</b>
                  《明日方舟》角色、名称与设定版权归鹰角网络（Hypergryph / Yostar）所有；联动角色归各自版权方所有。本应用仅供非商业个人学习与同人交流使用。
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowLicenseModal(false)}
                  className="px-4 py-1.5 rounded bg-[#00e5ff] text-slate-950 font-bold text-xs"
                >
                  我已知晓
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default OperatorConsoleView;
