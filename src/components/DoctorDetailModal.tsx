import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  X,
  Copy,
  Check,
  Zap,
  Swords,
  Scroll,
  ShieldCheck,
  ShieldAlert,
  Send,
  Radio,
  Box,
  Image as ImageIcon,
  ExternalLink,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { DoctorProfile, Operator } from '../types';
import { getConsoleRecordForOperator } from '../data/consoleCatalog';
import { prtsAudio } from '../utils/audio';

const Operator3DStage = lazy(() => import('./Operator3DStage'));

interface DoctorDetailModalProps {
  doctor: DoctorProfile | null;
  onClose: () => void;
  onSendSanity: (doc: DoctorProfile) => void;
  onSendInvite: (doc: DoctorProfile, drillName: string) => void;
  onSendClue: (doc: DoctorProfile, clueNum: number) => void;
  onSendMessage: (doc: DoctorProfile, msg: string) => void;
  onInspectInConsole?: (asset: string) => void;
}

const CLUE_NAMES = [
  '线索1 (莱茵生命)',
  '线索2 (企鹅物流)',
  '线索3 (黑钢国际)',
  '线索4 (乌萨斯学生自治团)',
  '线索5 (格拉斯哥帮)',
  '线索6 (喀兰贸易)',
  '线索7 (罗德岛制药)',
];

const PRESET_MESSAGES = [
  '“博士，需要线索7吗？我这边多了一张！”',
  '“肉鸽 N15 组队切磋暗号已发，随时可进！”',
  '“求借专三助战打剿灭，谢谢大佬！”',
  '“理智已送到，今晚保全派驻一起冲！”',
];

export const DoctorDetailModal: React.FC<DoctorDetailModalProps> = ({
  doctor,
  onClose,
  onSendSanity,
  onSendInvite,
  onSendClue,
  onSendMessage,
  onInspectInConsole,
}) => {
  const [copied, setCopied] = useState(false);
  const [selectedClue, setSelectedClue] = useState<number>(7);
  const [customMsg, setCustomMsg] = useState('');
  const [activeTab, setActiveTab] = useState<'overview' | 'support' | 'interact'>('overview');
  const [previewOp, setPreviewOp] = useState<Operator | null>(null);
  const [use3D, setUse3D] = useState(true);
  const [pulseTrigger, setPulseTrigger] = useState(0);

  useEffect(() => {
    if (doctor) {
      setPreviewOp(doctor.assistant);
      setActiveTab('overview');
      setPulseTrigger(0);
    }
  }, [doctor?.id]);

  if (!doctor) return null;

  const activeOp = previewOp || doctor.assistant;
  const activeRecord = getConsoleRecordForOperator(activeOp);

  const handleCopyUid = () => {
    navigator.clipboard.writeText(doctor.uid);
    setCopied(true);
    prtsAudio.playClick();
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSanityClick = () => {
    prtsAudio.playSanityChime();
    setPulseTrigger((c) => c + 1);
    confetti({
      particleCount: 55,
      spread: 65,
      origin: { y: 0.6 },
      colors: ['#ffde00', '#00e5ff', '#ffffff'],
    });
    onSendSanity(doctor);
  };

  const handleInviteClick = (drillType: string) => {
    prtsAudio.playCombatAlert();
    setPulseTrigger((c) => c + 1);
    onSendInvite(doctor, drillType);
  };

  const handleClueTrade = () => {
    prtsAudio.playClick();
    setPulseTrigger((c) => c + 1);
    onSendClue(doctor, selectedClue);
  };

  const handleSendPing = () => {
    if (!customMsg.trim()) return;
    prtsAudio.playClick();
    setPulseTrigger((c) => c + 1);
    onSendMessage(doctor, customMsg);
    setCustomMsg('');
  };

  const unitSwitchers: Array<{ label: string; op: Operator }> = [
    { label: `助理 · ${doctor.assistant.cnName}`, op: doctor.assistant },
    ...doctor.supportOperators.map((s, idx) => ({
      label: `助战${idx + 1} · ${s.operator.cnName}`,
      op: s.operator,
    })),
  ];

  return (
    <div className="fixed inset-0 z-[500] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in select-none">
      <div className="relative w-full max-w-4xl max-h-[92dvh] flex flex-col bg-[#0d1420] border-t sm:border border-[#00e5ff]/50 rounded-t-2xl sm:rounded-lg shadow-[0_0_40px_rgba(0,229,255,0.22)] overflow-hidden font-mono text-slate-200 pb-safe">
        {/* Header Ribbon */}
        <div className="bg-[#121c2c] border-b border-[#00e5ff]/30 px-4 py-2.5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-[#00e5ff] animate-ping shrink-0" />
            <span className="text-xs font-bold tracking-wider text-[#00e5ff] truncate">
              PRTS // 战术指挥官加密全息档案 [ID: {doctor.uid.slice(0, 5)}***]
            </span>
            {doctor.isDrillTarget && (
              <span className="px-1.5 py-0.5 text-[9px] rounded bg-amber-500/20 text-amber-300 border border-amber-400/40 shrink-0">
                演习模拟目标
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                prtsAudio.playClick();
                setUse3D((v) => !v);
              }}
              className={`px-2 py-1 rounded text-[10px] font-bold border transition-all flex items-center gap-1 ${
                use3D
                  ? 'bg-[#00e5ff]/20 text-[#00e5ff] border-[#00e5ff]/60'
                  : 'bg-slate-800 text-slate-300 border-slate-700'
              }`}
              title="切换 3D 全息渲染 / 2D 节能立绘"
            >
              {use3D ? <Box size={11} /> : <ImageIcon size={11} />}
              <span>{use3D ? '3D 全息: ON' : '2D 节能模式'}</span>
            </button>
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
        </div>

        {/* Two-column body: Left = Live 3D Hologram Stage, Right = Dossier & Interactions */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-y-auto md:overflow-hidden">
          {/* Left Column: 3D Holographic Operator Stage */}
          <div className="md:col-span-5 flex flex-col border-b md:border-b-0 md:border-r border-slate-800 bg-[#080d16]">
            <div className="relative h-64 sm:h-72 md:flex-1 md:min-h-[340px]">
              {use3D ? (
                <Suspense
                  fallback={
                    <div className="w-full h-full flex flex-col items-center justify-center bg-[#070b12] text-[#00e5ff] text-xs gap-2">
                      <Box size={22} className="animate-pulse" />
                      <span>正在初始化 Three.js 全息舞台...</span>
                    </div>
                  }
                >
                  <Operator3DStage
                    operator={activeOp}
                    record={activeRecord}
                    variant="compact"
                    pulseTrigger={pulseTrigger}
                    className="w-full h-full"
                  />
                </Suspense>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-gradient-to-b from-[#0d1626] to-[#070b12]">
                  <img
                    src={activeOp.avatar}
                    onError={(e) => {
                      if (activeOp.fallbackAvatar) e.currentTarget.src = activeOp.fallbackAvatar;
                    }}
                    alt={activeOp.cnName}
                    className="h-44 object-contain drop-shadow-[0_0_24px_rgba(0,229,255,0.3)]"
                  />
                  <div className="mt-2 text-xs font-bold text-white">{activeOp.cnName}</div>
                  <div className="text-[10px] text-slate-400">{activeOp.name}</div>
                </div>
              )}
            </div>

            {/* Unit Switcher + Jump to Full Console */}
            <div className="p-2.5 bg-[#0b121e] border-t border-slate-800/90 space-y-2">
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                {unitSwitchers.map((item, idx) => {
                  const isActive = activeOp.id === item.op.id && activeOp.cnName === item.op.cnName;
                  return (
                    <button
                      key={`${item.op.id}-${idx}`}
                      type="button"
                      onClick={() => {
                        prtsAudio.playClick();
                        setPreviewOp(item.op);
                      }}
                      className={`px-2 py-1 rounded text-[10px] whitespace-nowrap border transition-all ${
                        isActive
                          ? 'bg-[#00e5ff]/20 text-[#00e5ff] border-[#00e5ff] font-bold'
                          : 'bg-slate-900/90 text-slate-400 border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 text-[9px] text-slate-500">
                <span className="truncate">
                  {activeRecord
                    ? `FORM ${activeRecord.form} · Douglath CC BY-NC 4.0`
                    : `${activeOp.cnName} · 2D 战术头像`}
                </span>
                {activeRecord && onInspectInConsole && (
                  <button
                    type="button"
                    onClick={() => {
                      prtsAudio.playClick();
                      onClose();
                      onInspectInConsole(activeRecord.asset);
                    }}
                    className="text-[#00e5ff] hover:text-white flex items-center gap-1 shrink-0 font-bold"
                  >
                    <span>全息档案室</span>
                    <ExternalLink size={10} />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Doctor Profile & Tactical Actions */}
          <div className="md:col-span-7 flex flex-col min-h-0">
            {/* Doctor Header Banner */}
            <div className="p-4 bg-gradient-to-b from-[#101b2a] to-[#0d1420] border-b border-slate-800 shrink-0">
              <div className="flex items-start gap-3.5">
                {/* Assistant Avatar */}
                <div className="relative group shrink-0">
                  <div
                    className="w-14 h-14 rounded-full border-2 p-0.5 overflow-hidden shadow-lg bg-[#0a0f16]"
                    style={{ borderColor: doctor.assistant.color }}
                  >
                    <img
                      src={doctor.assistant.avatar}
                      onError={(e) => {
                        if (doctor.assistant.fallbackAvatar) {
                          e.currentTarget.src = doctor.assistant.fallbackAvatar;
                        }
                      }}
                      alt="Avatar"
                      className="w-full h-full object-cover object-top rounded-full"
                    />
                  </div>
                  <span
                    className={`absolute -bottom-1 -right-1 px-1.5 py-0.2 text-[9px] font-bold rounded ${
                      doctor.assistant.id === 'koromaru'
                        ? 'bg-emerald-400 text-slate-950 font-black ring-1 ring-sky-400'
                        : doctor.assistant.faction === 'S.E.E.S.'
                        ? 'bg-sky-500 text-slate-950 font-black'
                        : doctor.assistant.rarity === 6
                        ? 'bg-amber-400 text-slate-950'
                        : doctor.assistant.rarity === 5
                        ? 'bg-yellow-400 text-slate-950'
                        : doctor.assistant.rarity === 4
                        ? 'bg-purple-400 text-slate-950'
                        : 'bg-emerald-400 text-slate-950 font-black'
                    }`}
                  >
                    {doctor.assistant.id === 'koromaru'
                      ? '1★ P3R'
                      : doctor.assistant.faction === 'S.E.E.S.'
                      ? 'P3R'
                      : `${doctor.assistant.rarity}★`}
                  </span>
                </div>

                {/* Basic Info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <h3 className="text-base font-bold text-white tracking-wide truncate">
                      {doctor.name}
                    </h3>
                    <span className="text-[10px] px-1.5 py-0.5 bg-[#00e5ff]/20 text-[#00e5ff] border border-[#00e5ff]/40 rounded">
                      Lv.{doctor.level}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 bg-[#ffde00]/20 text-[#ffde00] border border-[#ffde00]/40 rounded">
                      {doctor.server}
                    </span>
                  </div>

                  <div className="text-xs text-slate-400 mb-2 flex items-center gap-2 flex-wrap">
                    <span>
                      助理干员: <b className="text-slate-200">{doctor.assistant.cnName}</b>
                    </span>
                    <span className="text-slate-600">|</span>
                    <span className="truncate">{doctor.title}</span>
                  </div>

                  {/* UID & Distance row */}
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <div className="flex items-center gap-1 bg-[#15202e] px-2 py-0.5 rounded border border-slate-700">
                      <span className="text-slate-400">UID:</span>
                      <span className="text-[#00e5ff] font-bold">{doctor.uid}</span>
                      <button
                        onClick={handleCopyUid}
                        className="ml-1 text-slate-400 hover:text-white"
                        title="复制游戏UID"
                      >
                        {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                      </button>
                    </div>

                    <div className="flex items-center gap-1 bg-[#15202e] px-2 py-0.5 rounded border border-slate-700">
                      <span className="text-slate-400">直线距离:</span>
                      <span className="text-[#ffde00] font-bold">
                        {doctor.distance
                          ? doctor.distance < 1000
                            ? `${doctor.distance} 米`
                            : `${(doctor.distance / 1000).toFixed(2)} 公里`
                          : '当前坐标'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Motto quote */}
              <div className="mt-3 p-2 bg-[#090e17] rounded border-l-2 border-[#ffde00] text-xs text-slate-300 italic">
                {doctor.motto}
              </div>
            </div>

            {/* Tabs for Navigation */}
            <div className="flex border-b border-slate-800 bg-[#0a0f18] px-4 text-xs shrink-0">
              <button
                onClick={() => {
                  prtsAudio.playClick();
                  setActiveTab('overview');
                }}
                className={`py-2 px-3 border-b-2 font-bold transition-all ${
                  activeTab === 'overview'
                    ? 'border-[#00e5ff] text-[#00e5ff]'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                战术概况
              </button>
              <button
                onClick={() => {
                  prtsAudio.playClick();
                  setActiveTab('support');
                }}
                className={`py-2 px-3 border-b-2 font-bold transition-all ${
                  activeTab === 'support'
                    ? 'border-[#00e5ff] text-[#00e5ff]'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                助战干员 ({doctor.supportOperators.length})
              </button>
              <button
                onClick={() => {
                  prtsAudio.playClick();
                  setActiveTab('interact');
                }}
                className={`py-2 px-3 border-b-2 font-bold transition-all ${
                  activeTab === 'interact'
                    ? 'border-[#ffde00] text-[#ffde00]'
                    : 'border-transparent text-slate-400 hover:text-[#ffde00]'
                }`}
              >
                战术互动 & 密话
              </button>
            </div>

            {/* Tab Content */}
            <div className="p-4 flex-1 overflow-y-auto space-y-4">
              {activeTab === 'overview' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-[#121c2a] p-2.5 rounded border border-slate-800">
                      <div className="flex justify-between text-xs text-slate-400 mb-1">
                        <span className="flex items-center gap-1">
                          <Zap size={12} className="text-[#ffde00]" /> 当前理智
                        </span>
                        <span className="text-[#ffde00] font-bold">
                          {doctor.sanity.current} / {doctor.sanity.max}
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-900 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-amber-500 to-yellow-400 rounded-full"
                          style={{
                            width: `${Math.min(100, (doctor.sanity.current / doctor.sanity.max) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="bg-[#121c2a] p-2.5 rounded border border-slate-800">
                      <div className="text-xs text-slate-400 mb-1">安全与迷彩状态</div>
                      <div className="flex items-center gap-1.5 text-xs">
                        {doctor.isCamouflaged ? (
                          <>
                            <ShieldCheck size={14} className="text-emerald-400" />
                            <span className="text-emerald-300 font-bold">
                              迷彩伪装 (±{doctor.offsetRadiusMeters || 300}m)
                            </span>
                          </>
                        ) : (
                          <>
                            <ShieldAlert size={14} className="text-amber-400" />
                            <span className="text-amber-300 font-bold">公开信标广播</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {doctor.isBeacon && (
                    <div className="bg-[#2a2208]/40 border border-[#ffde00]/40 rounded p-2.5">
                      <div className="flex items-center gap-1.5 text-xs text-[#ffde00] font-bold mb-1">
                        <Radio size={13} /> 常驻信标 · 当前离线
                      </div>
                      <p className="text-[11px] text-[#ffde00]/90 leading-relaxed">
                        {doctor.beaconMessage ||
                          '这位博士在此留下了常驻信标。可向 TA 发送互动，上线后实时接收。'}
                      </p>
                    </div>
                  )}

                  {/* Clues Wanted and Surplus */}
                  <div className="bg-[#121c2a] p-3 rounded border border-slate-800">
                    <div className="flex items-center gap-1.5 text-xs text-[#00e5ff] font-bold mb-2">
                      <Scroll size={13} /> 罗德岛会客室线索动态
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-slate-400 text-[11px] block mb-1">急需线索:</span>
                        <div className="flex gap-1 flex-wrap">
                          {doctor.wantedClues.map((c) => (
                            <span
                              key={c}
                              className="px-2 py-0.5 bg-rose-950/60 text-rose-300 border border-rose-600/40 rounded text-[10px] font-bold"
                            >
                              线索 {c}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div>
                        <span className="text-slate-400 text-[11px] block mb-1">多余可赠送:</span>
                        <div className="flex gap-1 flex-wrap">
                          {doctor.extraClues.map((c) => (
                            <span
                              key={c}
                              className="px-2 py-0.5 bg-emerald-950/60 text-emerald-300 border border-emerald-600/40 rounded text-[10px] font-bold"
                            >
                              线索 {c}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Quick Sanity Potion Delivery Button */}
                  <button
                    onClick={handleSanityClick}
                    className="w-full py-2.5 bg-gradient-to-r from-amber-500/20 via-yellow-400/20 to-amber-500/20 hover:from-amber-500/30 hover:to-yellow-400/30 text-[#ffde00] border border-[#ffde00]/60 rounded text-xs font-bold flex items-center justify-center gap-2 shadow-[0_0_15px_rgba(255,222,0,0.25)] transition-all active:scale-[0.99]"
                  >
                    <Zap size={15} /> 投递【应急理智顶剂】(+10 Sanity & 触发 3D 互动)
                  </button>
                </div>
              )}

              {activeTab === 'support' && (
                <div className="space-y-2.5">
                  <p className="text-xs text-slate-400">
                    点击任意助战干员，立即在左侧全息舞台切换 3D 检视：
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {doctor.supportOperators.map((sup, idx) => {
                      const isPreviewing = activeOp.id === sup.operator.id;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            prtsAudio.playClick();
                            setPreviewOp(sup.operator);
                          }}
                          className={`text-left p-2.5 rounded border flex items-center gap-3 transition-all ${
                            isPreviewing
                              ? 'bg-[#00e5ff]/15 border-[#00e5ff] shadow-[0_0_12px_rgba(0,229,255,0.2)]'
                              : 'bg-[#121c2a] border-slate-800 hover:border-slate-600'
                          }`}
                        >
                          <img
                            src={sup.operator.avatar}
                            onError={(e) => {
                              if (sup.operator.fallbackAvatar) {
                                e.currentTarget.src = sup.operator.fallbackAvatar;
                              }
                            }}
                            alt={sup.operator.cnName}
                            className="w-11 h-11 rounded-full border border-slate-600 object-cover object-top bg-[#080d16]"
                          />
                          <div className="text-xs leading-tight flex-1 min-w-0">
                            <div className="font-bold text-white flex items-center gap-1.5">
                              <span className="truncate">{sup.operator.cnName}</span>
                              {sup.operator.has3DModel && (
                                <span className="text-[8px] px-1 py-0.2 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                                  3D
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {sup.operator.name}
                            </div>
                            <div className="text-[10px] text-[#00e5ff] mt-0.5 flex items-center gap-2">
                              <span>精二 Lv.{sup.level}</span>
                              <span>{sup.skillLevel}</span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeTab === 'interact' && (
                <div className="space-y-3">
                  {/* Tactical Exercise Invites */}
                  <div className="bg-[#121c2a] p-3 rounded border border-slate-800">
                    <span className="text-xs text-[#00e5ff] font-bold block mb-2 flex items-center gap-1.5">
                      <Swords size={13} /> 发起联合突袭 / 危机合约切磋演习
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => handleInviteClick('危机合约 18级')}
                        className="py-1.5 px-2 bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 border border-rose-500/40 rounded text-[11px] font-bold transition-colors text-left"
                      >
                        ⚔️ 危机合约 18级联习
                      </button>
                      <button
                        onClick={() => handleInviteClick('萨卡兹肉鸽 N15')}
                        className="py-1.5 px-2 bg-purple-950/40 hover:bg-purple-900/50 text-purple-300 border border-purple-500/40 rounded text-[11px] font-bold transition-colors text-left"
                      >
                        🎲 探索者的银凇肉鸽
                      </button>
                    </div>
                  </div>

                  {/* Clue Gifting */}
                  <div className="bg-[#121c2a] p-3 rounded border border-slate-800">
                    <span className="text-xs text-[#00e5ff] font-bold block mb-2 flex items-center gap-1.5">
                      <Scroll size={13} /> 投递线索至其会客室
                    </span>
                    <div className="flex gap-1.5 items-center">
                      <select
                        value={selectedClue}
                        onChange={(e) => setSelectedClue(Number(e.target.value))}
                        className="bg-[#0a0f16] border border-slate-700 text-slate-200 text-xs rounded p-1.5 flex-1 font-mono"
                      >
                        {CLUE_NAMES.map((name, idx) => (
                          <option key={idx + 1} value={idx + 1}>
                            {name}
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={handleClueTrade}
                        className="py-1.5 px-3 bg-[#00e5ff]/20 hover:bg-[#00e5ff]/30 text-[#00e5ff] border border-[#00e5ff]/60 rounded text-xs font-bold transition-colors"
                      >
                        发送线索
                      </button>
                    </div>
                  </div>

                  {/* Custom Tactical Ping */}
                  <div className="bg-[#121c2a] p-3 rounded border border-slate-800 space-y-2">
                    <span className="text-xs text-[#ffde00] font-bold flex items-center gap-1.5">
                      <Send size={13} /> 发送加密战术短讯 (PRTS Ping)
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {PRESET_MESSAGES.map((pm, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            prtsAudio.playClick();
                            setCustomMsg(pm);
                          }}
                          className="text-[10px] px-2 py-0.5 rounded bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-700 truncate max-w-full"
                        >
                          {pm}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={customMsg}
                        onChange={(e) => setCustomMsg(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSendPing();
                        }}
                        placeholder="输入发送给对方的战术暗号..."
                        className="flex-1 bg-[#0a0f16] border border-slate-700 text-slate-100 rounded px-2.5 py-1.5 text-xs focus:border-[#ffde00] outline-none"
                      />
                      <button
                        onClick={handleSendPing}
                        className="px-3 py-1.5 bg-[#ffde00] hover:bg-[#fbbf24] text-slate-950 font-bold rounded text-xs flex items-center gap-1"
                      >
                        <Send size={12} /> 发送
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
