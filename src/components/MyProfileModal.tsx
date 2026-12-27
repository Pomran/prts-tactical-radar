import React, { Suspense, lazy, useMemo, useState } from 'react';
import {
  X,
  Save,
  ShieldCheck,
  ShieldAlert,
  Sparkles,
  Radio,
  Radar,
  Check,
  Search,
  Quote,
  Box,
  ExternalLink,
} from 'lucide-react';
import { DoctorProfile, ServerRegion, Operator, OperatorClass } from '../types';
import { FUSED_OPERATORS, getConsoleRecordForOperator } from '../data/consoleCatalog';
import { prtsAudio } from '../utils/audio';

const Operator3DStage = lazy(() => import('./Operator3DStage'));

interface MyProfileModalProps {
  profile: DoctorProfile;
  onSave: (updated: DoctorProfile) => void;
  onClose: () => void;
  /** Persistent beacon (常驻信标) state. */
  hasBeacon?: boolean;
  onPlaceBeacon?: (message: string) => Promise<boolean>;
  onRemoveBeacon?: () => Promise<boolean>;
  /** Open the full-screen 3D Holographic Console for an operator */
  onOpenConsole?: (asset?: string) => void;
}

export const MyProfileModal: React.FC<MyProfileModalProps> = ({
  profile,
  onSave,
  onClose,
  hasBeacon = false,
  onPlaceBeacon,
  onRemoveBeacon,
  onOpenConsole,
}) => {
  const [name, setName] = useState(profile.name);
  const [level, setLevel] = useState(profile.level);
  const [uid, setUid] = useState(profile.uid);
  const [server, setServer] = useState<ServerRegion>(profile.server);
  const [motto, setMotto] = useState(profile.motto);
  const [selectedAssistant, setSelectedAssistant] = useState<Operator>(profile.assistant);
  const [currentSanity, setCurrentSanity] = useState(profile.sanity.current);
  const [isCamouflaged, setIsCamouflaged] = useState(profile.isCamouflaged);
  const [offsetRadiusMeters, setOffsetRadiusMeters] = useState(profile.offsetRadiusMeters || 300);
  const [beaconBroadcastRadiusKm, setBeaconBroadcastRadiusKm] = useState(
    profile.beaconBroadcastRadiusKm || 5,
  );
  const [broadcastVisibility, setBroadcastVisibility] = useState<'all' | 'radius'>(
    profile.broadcastVisibility || 'all',
  );
  const [show3DPreview, setShow3DPreview] = useState(true);

  // Operator filter & search state (across all 430+ fused operators!)
  const [operatorSearch, setOperatorSearch] = useState('');
  const [selectedClass, setSelectedClass] = useState<OperatorClass | 'ALL'>('ALL');
  const [selectedRarity, setSelectedRarity] = useState<
    'ALL' | '3D' | 'ALTER' | 'COLLAB' | 6 | 5 | 4 | 3 | 2 | 1
  >('ALL');

  const rarityCounts = useMemo(() => {
    const counts = {
      all: FUSED_OPERATORS.length,
      has3D: 0,
      alter: 0,
      collab: 0,
      6: 0,
      5: 0,
      4: 0,
      3: 0,
      2: 0,
      1: 0,
    };
    for (const op of FUSED_OPERATORS) {
      if (op.has3DModel) counts.has3D++;
      if (op.isAlter) counts.alter++;
      if (op.collabIp || op.faction === 'S.E.E.S.' || op.faction === 'Monster Hunter') counts.collab++;
      counts[op.rarity]++;
    }
    return counts;
  }, []);

  const filteredOperators = useMemo(() => {
    const q = operatorSearch.trim().toLowerCase();
    return FUSED_OPERATORS.filter((op) => {
      const matchClass = selectedClass === 'ALL' || op.classType === selectedClass;
      const matchRarity =
        selectedRarity === 'ALL'
          ? true
          : selectedRarity === '3D'
          ? !!op.has3DModel
          : selectedRarity === 'ALTER'
          ? !!op.isAlter
          : selectedRarity === 'COLLAB'
          ? !!(op.collabIp || op.faction === 'S.E.E.S.' || op.faction === 'Monster Hunter')
          : op.rarity === selectedRarity;

      const matchQuery =
        !q ||
        op.cnName.toLowerCase().includes(q) ||
        op.name.toLowerCase().includes(q) ||
        String(op.faction).toLowerCase().includes(q) ||
        (op.operatorCode && op.operatorCode.toLowerCase().includes(q)) ||
        (op.collabIp && op.collabIp.toLowerCase().includes(q)) ||
        (q === '异格' && !!op.isAlter) ||
        (q === '3d' && !!op.has3DModel) ||
        (q === 'p3r' && op.faction === 'S.E.E.S.');

      return matchClass && matchRarity && matchQuery;
    });
  }, [operatorSearch, selectedClass, selectedRarity]);

  const selectedRecord = useMemo(
    () => getConsoleRecordForOperator(selectedAssistant),
    [selectedAssistant],
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    prtsAudio.playPRTSBoot();
    const updated: DoctorProfile = {
      ...profile,
      name,
      level,
      uid,
      server,
      motto,
      assistant: selectedAssistant,
      sanity: {
        ...profile.sanity,
        current: currentSanity,
      },
      isCamouflaged,
      offsetRadiusMeters,
      beaconBroadcastRadiusKm,
      broadcastVisibility,
    };
    onSave(updated);
  };

  return (
    <div className="fixed inset-0 z-[500] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in select-none">
      <div className="relative w-full max-w-4xl bg-[#0d1420] border-t sm:border border-[#00e5ff]/50 rounded-t-2xl sm:rounded-lg shadow-[0_0_40px_rgba(0,229,255,0.22)] overflow-hidden font-mono text-slate-200 flex flex-col max-h-[92dvh] pb-safe">
        {/* Header */}
        <div className="bg-[#121c2c] border-b border-[#00e5ff]/30 px-4 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#ffde00] animate-ping" />
            <span className="text-xs font-bold tracking-wider text-[#ffde00]">
              PRTS // 个人指挥官终端档案配置 (含 {rarityCounts.has3D} 尊 3D 干员模型)
            </span>
          </div>
          <button
            onClick={() => {
              prtsAudio.playClick();
              onClose();
            }}
            className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 overflow-y-auto space-y-4 text-xs flex-1">
          {/* Assistant Selector + Live 3D Stage Section */}
          <div className="bg-[#121c2a] p-3.5 rounded border border-slate-800 space-y-3">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <span className="text-slate-200 font-bold flex items-center gap-1.5 text-xs">
                <Sparkles size={13} className="text-[#00e5ff]" /> 全息助理干员库 (共{' '}
                {FUSED_OPERATORS.length} 形态 · {rarityCounts.has3D} 个 3D 模型)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    prtsAudio.playClick();
                    setShow3DPreview((v) => !v);
                  }}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold border flex items-center gap-1 ${
                    show3DPreview
                      ? 'bg-[#00e5ff]/20 text-[#00e5ff] border-[#00e5ff]/60'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}
                >
                  <Box size={10} />
                  {show3DPreview ? '实时 3D 预览: ON' : '开启 3D 预览'}
                </button>
                {onOpenConsole && (
                  <button
                    type="button"
                    onClick={() => {
                      prtsAudio.playClick();
                      onClose();
                      onOpenConsole(selectedRecord?.asset);
                    }}
                    className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#ffde00]/15 text-[#ffde00] border border-[#ffde00]/50 hover:bg-[#ffde00]/25 flex items-center gap-1"
                  >
                    <span>打开全息档案室</span>
                    <ExternalLink size={10} />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
              {/* Left: Live 3D Preview of Selected Assistant */}
              {show3DPreview && (
                <div className="lg:col-span-4 flex flex-col rounded-lg overflow-hidden border border-[#00e5ff]/35 bg-[#080d16]">
                  <div className="h-56 lg:h-64 relative">
                    <Suspense
                      fallback={
                        <div className="w-full h-full flex items-center justify-center text-[#00e5ff] text-[11px]">
                          正在加载 3D 舞台...
                        </div>
                      }
                    >
                      <Operator3DStage
                        operator={selectedAssistant}
                        record={selectedRecord}
                        variant="sidebar"
                        className="w-full h-full"
                      />
                    </Suspense>
                  </div>
                  <div className="p-2.5 bg-[#0a101b] border-t border-slate-800 space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-white text-xs truncate">
                        {selectedAssistant.cnName}
                      </span>
                      <span className="text-[10px] text-amber-300 font-bold">
                        {'★'.repeat(selectedAssistant.rarity)}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 flex items-center gap-1.5 truncate">
                      <span>{selectedAssistant.name}</span>
                      {selectedAssistant.operatorCode && (
                        <>
                          <span>·</span>
                          <span className="text-[#00e5ff]">{selectedAssistant.operatorCode}</span>
                        </>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400 italic flex items-center gap-1 truncate">
                      <Quote size={10} className="text-[#00e5ff] shrink-0" />
                      <span className="truncate">{selectedAssistant.quote}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Right: Search, Filters & 430+ Operator Grid */}
              <div className={`${show3DPreview ? 'lg:col-span-8' : 'lg:col-span-12'} space-y-2.5`}>
                {/* Rarity & Category Filter Tabs */}
                <div className="flex items-center gap-1 overflow-x-auto pb-1 text-[10px]">
                  {(
                    [
                      ['ALL', `全部 (${rarityCounts.all})`],
                      ['3D', `🧊 3D模型 (${rarityCounts.has3D})`],
                      ['ALTER', `✨ 异格 (${rarityCounts.alter})`],
                      ['COLLAB', `🔥 联动 (${rarityCounts.collab})`],
                      [6, `6★ (${rarityCounts[6]})`],
                      [5, `5★ (${rarityCounts[5]})`],
                      [4, `4★ (${rarityCounts[4]})`],
                      [3, `3★ (${rarityCounts[3]})`],
                      [2, `2★ (${rarityCounts[2]})`],
                      [1, `1★ (${rarityCounts[1]})`],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      type="button"
                      key={String(val)}
                      onClick={() => {
                        prtsAudio.playClick();
                        setSelectedRarity(val);
                      }}
                      className={`px-2 py-0.5 rounded transition-all whitespace-nowrap text-[10px] border ${
                        selectedRarity === val
                          ? val === '3D'
                            ? 'bg-[#00e5ff] text-slate-950 border-[#00e5ff] font-bold'
                            : val === 'ALTER'
                            ? 'bg-amber-400 text-slate-950 border-amber-300 font-bold'
                            : val === 'COLLAB'
                            ? 'bg-rose-500 text-white border-rose-400 font-bold'
                            : 'bg-[#ffde00] text-slate-950 border-[#ffde00] font-bold'
                          : 'bg-slate-800/90 text-slate-400 hover:text-slate-200 border-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Search & Class Filter */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search
                      size={12}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      type="text"
                      placeholder="搜索干员中文/英文/代号/阵营/联动 (如 维什戴尔, 黍, 异格, B215...)"
                      value={operatorSearch}
                      onChange={(e) => setOperatorSearch(e.target.value)}
                      className="w-full bg-[#0a0f16] border border-slate-700 text-slate-100 rounded pl-7 pr-2 py-1 text-[11px] focus:border-[#00e5ff] outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5 text-[10px]">
                    {(
                      [
                        ['ALL', '全部'],
                        ['Vanguard', '先锋'],
                        ['Guard', '近卫'],
                        ['Defender', '重装'],
                        ['Sniper', '狙击'],
                        ['Caster', '术士'],
                        ['Medic', '医疗'],
                        ['Supporter', '辅助'],
                        ['Specialist', '特种'],
                      ] as const
                    ).map(([cls, label]) => (
                      <button
                        type="button"
                        key={cls}
                        onClick={() => {
                          prtsAudio.playClick();
                          setSelectedClass(cls);
                        }}
                        className={`px-2 py-1 rounded transition-colors whitespace-nowrap border ${
                          selectedClass === cls
                            ? 'bg-[#00e5ff] text-slate-950 border-[#00e5ff] font-bold'
                            : 'bg-slate-800/80 text-slate-400 hover:text-slate-200 border-slate-700'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Operator Grid List */}
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5 pt-1 max-h-56 overflow-y-auto pr-1">
                  {filteredOperators.map((op) => {
                    const isSelected = selectedAssistant.id === op.id;
                    return (
                      <button
                        type="button"
                        key={op.id}
                        onClick={() => {
                          prtsAudio.playClick();
                          setSelectedAssistant(op);
                        }}
                        className={`p-1.5 rounded border flex flex-col items-center gap-1 transition-all group relative ${
                          isSelected
                            ? 'bg-[#00e5ff]/20 border-[#00e5ff] shadow-[0_0_10px_rgba(0,229,255,0.4)] ring-1 ring-[#00e5ff]'
                            : 'bg-slate-800/60 border-slate-700 hover:border-slate-500 hover:bg-slate-800'
                        }`}
                        title={`${op.cnName} (${op.name}) - ${op.rarity}★ ${op.classType} / ${op.faction}`}
                      >
                        {op.has3DModel && (
                          <span className="absolute top-1 left-1 bg-[#080d16]/85 text-[#00e5ff] border border-[#00e5ff]/50 text-[7px] font-black px-1 rounded z-10">
                            3D
                          </span>
                        )}
                        {op.isAlter && (
                          <span className="absolute top-1 right-1 bg-amber-400 text-slate-950 text-[7px] font-black px-1 rounded z-10">
                            异格
                          </span>
                        )}
                        <div className="relative mt-0.5">
                          <img
                            src={op.avatar}
                            loading="lazy"
                            onError={(e) => {
                              if (op.fallbackAvatar) e.currentTarget.src = op.fallbackAvatar;
                            }}
                            alt={op.cnName}
                            className="w-10 h-10 rounded-full object-cover object-top bg-[#090e17] border border-slate-700 group-hover:scale-105 transition-transform"
                          />
                          {isSelected && (
                            <span className="absolute -bottom-1 -right-1 bg-[#00e5ff] text-slate-950 rounded-full p-0.5 shadow">
                              <Check size={9} strokeWidth={3} />
                            </span>
                          )}
                        </div>
                        <div className="flex flex-col items-center w-full">
                          <span
                            className={`text-[10px] font-bold truncate max-w-full leading-tight ${
                              isSelected ? 'text-[#00e5ff]' : 'text-slate-300'
                            }`}
                          >
                            {op.cnName}
                          </span>
                          <span className="text-[8px] text-slate-400 scale-90 -mt-0.5">
                            {op.rarity}★{' '}
                            {op.classType === 'Guard'
                              ? '近卫'
                              : op.classType === 'Caster'
                              ? '术士'
                              : op.classType === 'Sniper'
                              ? '狙击'
                              : op.classType === 'Specialist'
                              ? '特种'
                              : op.classType === 'Defender'
                              ? '重装'
                              : op.classType === 'Medic'
                              ? '医疗'
                              : op.classType === 'Supporter'
                              ? '辅助'
                              : '先锋'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                  {filteredOperators.length === 0 && (
                    <div className="col-span-4 sm:col-span-6 py-6 text-center text-slate-500 text-xs">
                      未探查到符合关键词的干员
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Identity Info */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-slate-400 block mb-1">博士昵称</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full bg-[#0a0f16] border border-slate-700 text-slate-100 rounded px-2.5 py-1.5 focus:border-[#00e5ff] outline-none"
              />
            </div>

            <div>
              <label className="text-slate-400 block mb-1">指挥官等级</label>
              <input
                type="number"
                min={1}
                max={120}
                value={level}
                onChange={(e) => setLevel(Number(e.target.value))}
                className="w-full bg-[#0a0f16] border border-slate-700 text-slate-100 rounded px-2.5 py-1.5 focus:border-[#00e5ff] outline-none"
              />
            </div>

            <div>
              <label className="text-slate-400 block mb-1">游戏区服</label>
              <select
                value={server}
                onChange={(e) => setServer(e.target.value as ServerRegion)}
                className="w-full bg-[#0a0f16] border border-slate-700 text-slate-100 rounded px-2 py-1.5 focus:border-[#00e5ff] outline-none font-mono"
              >
                <option value="CN_OFFICIAL">官服 (鹰角网络)</option>
                <option value="CN_BILIBILI">B服 (哔哩哔哩)</option>
                <option value="GLOBAL">国际服 (Yostar Global)</option>
                <option value="JP">日服 (Yostar JP)</option>
                <option value="KR">韩服 (Yostar KR)</option>
                <option value="TW">繁中服 (龙成)</option>
              </select>
            </div>
          </div>

          {/* UID & Sanity */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-slate-400 block mb-1">游戏内 UID (方便其他博士加好友)</label>
              <input
                type="text"
                value={uid}
                onChange={(e) => setUid(e.target.value)}
                required
                className="w-full bg-[#0a0f16] border border-slate-700 text-slate-100 rounded px-2.5 py-1.5 focus:border-[#00e5ff] outline-none"
              />
            </div>

            <div>
              <label className="text-slate-400 block mb-1">
                当前理智值: <span className="text-[#ffde00] font-bold">{currentSanity} / 135</span>
              </label>
              <input
                type="range"
                min={0}
                max={135}
                value={currentSanity}
                onChange={(e) => setCurrentSanity(Number(e.target.value))}
                className="w-full accent-[#ffde00] mt-2"
              />
            </div>
          </div>

          {/* Motto */}
          <div>
            <label className="text-slate-400 block mb-1">个人签名 / 助战简介</label>
            <input
              type="text"
              value={motto}
              onChange={(e) => setMotto(e.target.value)}
              className="w-full bg-[#0a0f16] border border-slate-700 text-slate-100 rounded px-2.5 py-1.5 focus:border-[#00e5ff] outline-none"
            />
          </div>

          {/* Beacon Broadcast Range */}
          <div className="bg-[#121c2a] p-3 rounded border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <div className="font-bold text-white flex items-center gap-1.5">
                  <Radar size={14} className="text-[#00e5ff]" />
                  <span>信标广播范围 (Beacon Broadcast Range)</span>
                </div>
                <p className="text-[10px] text-slate-400">
                  {broadcastVisibility === 'all'
                    ? '当前设为「所有人可见」:任何在线博士雷达都能看到您的讯号(全域)。'
                    : '设定罗德岛个人信标对外广播的有效半径。在此距离内的其他博士雷达方可探查到您的讯号。'}
                </p>
              </div>
              <div className="flex items-center gap-1.5 bg-[#0a0f16] px-2 py-1 rounded border border-[#00e5ff]/40">
                {broadcastVisibility === 'all' ? (
                  <span className="text-[#00e5ff] font-bold text-xs">全域</span>
                ) : (
                  <>
                    <input
                      type="number"
                      min={0.5}
                      max={100}
                      step={0.5}
                      value={beaconBroadcastRadiusKm}
                      onChange={(e) =>
                        setBeaconBroadcastRadiusKm(
                          Math.max(0.5, Math.min(100, Number(e.target.value) || 0.5)),
                        )
                      }
                      className="w-14 bg-transparent text-[#00e5ff] font-bold text-xs text-right outline-none"
                    />
                    <span className="text-[11px] text-slate-400 font-bold">km</span>
                  </>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <input
                type="range"
                min={0.5}
                max={100}
                step={0.5}
                value={beaconBroadcastRadiusKm}
                onChange={(e) => setBeaconBroadcastRadiusKm(Number(e.target.value))}
                className={`w-full accent-[#00e5ff] cursor-pointer ${
                  broadcastVisibility === 'all' ? 'opacity-40 pointer-events-none' : ''
                }`}
              />
              <div className="flex justify-between text-[9px] text-slate-500 font-mono">
                <span>0.5 km (近距同好)</span>
                <span>10 km (同城同好)</span>
                <span>100 km (战区广域)</span>
              </div>
            </div>

            <div className="bg-[#0a0f16] rounded border border-slate-800 p-2.5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-slate-300 text-[11px] font-bold">信标可见范围:</span>
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                    broadcastVisibility === 'all'
                      ? 'bg-[#ffde00]/20 text-[#ffde00] border-[#ffde00]/50'
                      : 'bg-slate-800/60 text-slate-300 border-slate-600'
                  }`}
                >
                  {broadcastVisibility === 'all' ? '全体在线博士可见' : '仅限广播半径内'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    prtsAudio.playClick();
                    setBroadcastVisibility('all');
                  }}
                  className={`px-2 py-1.5 rounded text-[10px] font-bold border transition-all ${
                    broadcastVisibility === 'all'
                      ? 'bg-[#ffde00]/25 text-[#ffde00] border-[#ffde00]'
                      : 'bg-slate-800/50 text-slate-400 border-slate-700 hover:text-slate-200'
                  }`}
                >
                  所有人可见 (默认)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    prtsAudio.playClick();
                    setBroadcastVisibility('radius');
                  }}
                  className={`px-2 py-1.5 rounded text-[10px] font-bold border transition-all ${
                    broadcastVisibility === 'radius'
                      ? 'bg-[#00e5ff]/25 text-[#00e5ff] border-[#00e5ff]'
                      : 'bg-slate-800/50 text-slate-400 border-slate-700 hover:text-slate-200'
                  }`}
                >
                  仅广播半径内
                </button>
              </div>
            </div>
          </div>

          {/* Persistent Beacon */}
          <div className="bg-[#121c2a] p-3 rounded border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <div className="font-bold text-white flex items-center gap-1.5">
                  <Radio size={14} className="text-[#ffde00]" />
                  <span>常驻信标 (Persistent Beacon)</span>
                </div>
                <p className="text-[10px] text-slate-400">
                  在当前位置部署一枚常驻信标。离线后其他博士仍能在雷达上看到您并向您发送互动，您上线时实时接收。
                </p>
              </div>
              <span
                className={`text-[10px] font-bold px-2 py-1 rounded border ${
                  hasBeacon
                    ? 'bg-[#ffde00]/20 text-[#ffde00] border-[#ffde00]/60'
                    : 'bg-slate-800/60 text-slate-400 border-slate-700'
                }`}
              >
                {hasBeacon ? '信标已部署 (24h)' : '未部署'}
              </span>
            </div>

            <BeaconControl
              hasBeacon={hasBeacon}
              onPlaceBeacon={onPlaceBeacon}
              onRemoveBeacon={onRemoveBeacon}
            />
          </div>

          {/* Tactical Camouflage Toggle */}
          <div className="bg-[#121c2a] p-3 rounded border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <div className="font-bold text-white flex items-center gap-1.5">
                  {isCamouflaged ? (
                    <ShieldCheck size={14} className="text-emerald-400" />
                  ) : (
                    <ShieldAlert size={14} className="text-amber-400" />
                  )}
                  <span>战术迷彩防御 (Tactical Camouflage)</span>
                </div>
                <p className="text-[10px] text-slate-400">
                  开启后向 PRTS 网络广播时自动施加随机位置偏移扰动，对外隐匿真实物理坐标。
                </p>
              </div>

              <input
                type="checkbox"
                checked={isCamouflaged}
                onChange={(e) => setIsCamouflaged(e.target.checked)}
                className="w-5 h-5 rounded bg-slate-800 border-slate-600 text-emerald-500 focus:ring-0 cursor-pointer"
              />
            </div>

            {isCamouflaged && (
              <div className="pt-2 border-t border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">设定迷彩扰动半径:</span>
                  <div className="flex items-center gap-1.5 bg-[#0a0f16] px-2 py-0.5 rounded border border-emerald-500/40">
                    <span className="text-emerald-400 font-bold">±</span>
                    <input
                      type="number"
                      min={10}
                      max={3000}
                      step={10}
                      value={offsetRadiusMeters}
                      onChange={(e) =>
                        setOffsetRadiusMeters(
                          Math.max(10, Math.min(3000, Number(e.target.value) || 10)),
                        )
                      }
                      className="w-14 bg-transparent text-emerald-400 font-bold text-xs text-right outline-none"
                    />
                    <span className="text-[11px] text-slate-400 font-bold">m</span>
                  </div>
                </div>

                <input
                  type="range"
                  min={50}
                  max={2000}
                  step={25}
                  value={offsetRadiusMeters}
                  onChange={(e) => setOffsetRadiusMeters(Number(e.target.value))}
                  className="w-full accent-emerald-400 cursor-pointer"
                />
                <div className="flex justify-between text-[9px] text-slate-500 font-mono">
                  <span>±50m (微扰动)</span>
                  <span>±500m (街区级)</span>
                  <span>±2000m (行政区级)</span>
                </div>
              </div>
            )}
          </div>

          {/* Save Button */}
          <button
            type="submit"
            className="w-full py-2.5 bg-[#00e5ff] hover:bg-[#38bdf8] text-slate-950 font-bold rounded text-xs flex items-center justify-center gap-2 shadow-[0_0_15px_rgba(0,229,255,0.4)] transition-all"
          >
            <Save size={14} /> 保存并向 PRTS 信标网络广播更新
          </button>
        </form>
      </div>
    </div>
  );
};

/** Inline control for deploying / removing the persistent beacon. */
function BeaconControl({
  hasBeacon,
  onPlaceBeacon,
  onRemoveBeacon,
}: {
  hasBeacon: boolean;
  onPlaceBeacon?: (message: string) => Promise<boolean>;
  onRemoveBeacon?: () => Promise<boolean>;
}) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const place = async () => {
    if (!onPlaceBeacon || busy) return;
    setBusy(true);
    const ok = await onPlaceBeacon(message);
    setBusy(false);
    setStatus(ok ? '✓ 信标已部署于当前位置 (有效 24 小时)' : '✕ 部署失败，请检查定位');
    setTimeout(() => setStatus(null), 3000);
  };

  const remove = async () => {
    if (!onRemoveBeacon || busy) return;
    setBusy(true);
    const ok = await onRemoveBeacon();
    setBusy(false);
    setStatus(ok ? '✓ 信标已移除' : '✕ 移除失败');
    setTimeout(() => setStatus(null), 3000);
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="信标留言 (可选，如「加好友一起打肉鸽」)"
          maxLength={300}
          className="flex-1 bg-[#0a0f16] border border-slate-700 rounded px-2.5 py-1.5 text-[11px] text-slate-200 placeholder-slate-500 outline-none focus:border-[#ffde00]/60"
        />
        <button
          type="button"
          disabled={busy}
          onClick={place}
          className={`px-3 py-1.5 rounded text-[11px] font-bold border transition-all ${
            hasBeacon
              ? 'bg-[#ffde00]/15 text-[#ffde00] border-[#ffde00]/50 hover:bg-[#ffde00]/25'
              : 'bg-[#ffde00] text-slate-950 border-[#ffde00] hover:bg-[#fbbf24]'
          }`}
        >
          {busy ? '处理中...' : hasBeacon ? '更新信标' : '部署信标'}
        </button>
      </div>
      {hasBeacon && onRemoveBeacon && (
        <button
          type="button"
          disabled={busy}
          onClick={remove}
          className="text-[10px] text-slate-500 hover:text-rose-400 underline underline-offset-2"
        >
          移除常驻信标
        </button>
      )}
      {status && <p className="text-[10px] text-[#ffde00]">{status}</p>}
    </div>
  );
}
