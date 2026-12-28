import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Radio,
  Scroll,
  Send,
  Swords,
  X,
  Zap,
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

const PRESET_MESSAGES = [
  '加个好友一起打肉鸽！',
  '求借专三助战，谢谢博士',
  '需要线索 7 吗？我多了一张',
];

const SERVER_LABEL: Record<string, string> = {
  CN_OFFICIAL: '官服',
  CN_BILIBILI: 'B服',
  GLOBAL: '国际服',
  JP: '日服',
  KR: '韩服',
  TW: '繁中服',
};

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
  const [customMsg, setCustomMsg] = useState('');
  const [activeTab, setActiveTab] = useState<'social' | 'support'>('social');
  const [previewOp, setPreviewOp] = useState<Operator | null>(null);
  const [pulseTrigger, setPulseTrigger] = useState(0);

  useEffect(() => {
    if (doctor) {
      setPreviewOp(doctor.assistant);
      setActiveTab('social');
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
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSanityClick = () => {
    prtsAudio.playSanityChime();
    setPulseTrigger((c) => c + 1);
    confetti({
      particleCount: 45,
      spread: 60,
      origin: { y: 0.62 },
      colors: ['#ffde00', '#00e5ff', '#ffffff'],
    });
    onSendSanity(doctor);
  };

  const handleSendPing = (text?: string) => {
    const content = (text ?? customMsg).trim();
    if (!content) return;
    prtsAudio.playClick();
    setPulseTrigger((c) => c + 1);
    onSendMessage(doctor, content);
    if (!text) setCustomMsg('');
  };

  const unitSwitchers: Array<{ label: string; op: Operator }> = [
    { label: `助理 · ${doctor.assistant.cnName}`, op: doctor.assistant },
    ...doctor.supportOperators.map((s, idx) => ({
      label: `助战${idx + 1} · ${s.operator.cnName}`,
      op: s.operator,
    })),
  ];

  return (
    <div
      className="fixed inset-0 z-[520] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-sm animate-in fade-in select-none"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl max-h-[92dvh] flex flex-col bg-[#0c111a]/96 border-t sm:border border-white/[0.1] rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden text-slate-200 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Close Bar */}
        <div className="px-5 py-3.5 border-b border-white/[0.07] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
            <span className="text-sm font-semibold text-white truncate">{doctor.name}</span>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/[0.06] text-slate-300">
              Lv.{doctor.level}
            </span>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/[0.06] text-slate-400">
              {SERVER_LABEL[doctor.server] || doctor.server}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              prtsAudio.playClick();
              onClose();
            }}
            className="w-8 h-8 rounded-full bg-white/[0.05] hover:bg-white/[0.1] text-slate-400 hover:text-white flex items-center justify-center transition-colors"
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>

        {/* Two-Column Body: Left = Clean 3D Stage, Right = Social & Support */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-y-auto md:overflow-hidden">
          {/* Left: Live 3D Assistant & Support Showcase */}
          <div className="md:col-span-5 flex flex-col border-b md:border-b-0 md:border-r border-white/[0.07] bg-[#080c14]">
            <div className="relative h-60 sm:h-68 md:flex-1 md:min-h-[320px]">
              <Suspense
                fallback={
                  <div className="w-full h-full flex items-center justify-center text-slate-400 text-xs">
                    正在加载 3D 展示...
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
            </div>

            {/* Clean Unit Switcher Pills */}
            <div className="p-3 bg-[#0a0f18] border-t border-white/[0.07] space-y-2">
              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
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
                      className={`px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap border transition-colors ${
                        isActive
                          ? 'bg-white/[0.14] text-white border-white/25 font-medium'
                          : 'bg-white/[0.03] text-slate-400 border-white/[0.07] hover:text-slate-200'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              {activeRecord && onInspectInConsole && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      prtsAudio.playClick();
                      onClose();
                      onInspectInConsole(activeRecord.asset);
                    }}
                    className="text-[11px] text-[#00e5ff] hover:text-white flex items-center gap-1 transition-colors"
                  >
                    <span>在干员库中查看 3D 详情</span>
                    <ExternalLink size={11} />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right: Social Interactions & Support Roster */}
          <div className="md:col-span-7 flex flex-col min-h-0">
            {/* Identity & Motto Header */}
            <div className="px-5 py-4 border-b border-white/[0.07] space-y-3 shrink-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={handleCopyUid}
                  className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-200 transition-colors"
                >
                  <span className="text-slate-400">UID</span>
                  <span className="font-mono font-medium text-[#00e5ff]">{doctor.uid}</span>
                  {copied ? (
                    <Check size={12} className="text-emerald-400" />
                  ) : (
                    <Copy size={12} className="text-slate-400" />
                  )}
                </button>
                <span className="px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.06] text-slate-300">
                  {doctor.distance
                    ? doctor.distance < 1000
                      ? `距离 ${doctor.distance}m`
                      : `距离 ${(doctor.distance / 1000).toFixed(1)}km`
                    : '附近坐标'}
                </span>
                <span className="px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.06] text-[#ffde00]">
                  理智 {doctor.sanity.current}/{doctor.sanity.max}
                </span>
              </div>

              {doctor.motto && (
                <p className="text-xs text-slate-300 leading-relaxed bg-white/[0.03] px-3.5 py-2.5 rounded-xl border border-white/[0.06]">
                  {doctor.motto}
                </p>
              )}

              {doctor.isBeacon && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#ffde00]/10 border border-[#ffde00]/25 text-xs text-[#ffde00]">
                  <Radio size={13} className="shrink-0" />
                  <span className="truncate">
                    {doctor.beaconMessage || '常驻离线信标 · 留言与理智将在上线后接收'}
                  </span>
                </div>
              )}
            </div>

            {/* 2 Clean Tabs */}
            <div className="px-5 pt-3 flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  prtsAudio.playClick();
                  setActiveTab('social');
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  activeTab === 'social'
                    ? 'bg-white/[0.12] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                互动与留言
              </button>
              <button
                type="button"
                onClick={() => {
                  prtsAudio.playClick();
                  setActiveTab('support');
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  activeTab === 'support'
                    ? 'bg-white/[0.12] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                助战干员 ({doctor.supportOperators.length})
              </button>
            </div>

            {/* Tab Content */}
            <div className="p-5 flex-1 overflow-y-auto space-y-4">
              {activeTab === 'social' && (
                <>
                  {/* Primary Social Action: Gift Sanity */}
                  <button
                    type="button"
                    onClick={handleSanityClick}
                    className="w-full py-3 rounded-2xl bg-[#ffde00] hover:bg-[#ffe74c] text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(255,222,0,0.22)] transition-all active:scale-[0.99]"
                  >
                    <Zap size={16} />
                    <span>赠送应急理智顶剂 (+10)</span>
                  </button>

                  {/* Quick Co-op Invites & Clues */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] space-y-2">
                      <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                        <Swords size={12} className="text-[#00e5ff]" />
                        <span>发起约战邀请</span>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            prtsAudio.playCombatAlert();
                            setPulseTrigger((c) => c + 1);
                            onSendInvite(doctor, '危机合约');
                          }}
                          className="flex-1 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] text-xs text-slate-200 transition-colors"
                        >
                          危机合约
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            prtsAudio.playCombatAlert();
                            setPulseTrigger((c) => c + 1);
                            onSendInvite(doctor, '肉鸽联机');
                          }}
                          className="flex-1 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] text-xs text-slate-200 transition-colors"
                        >
                          肉鸽切磋
                        </button>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] space-y-2">
                      <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                        <Scroll size={12} className="text-emerald-400" />
                        <span>赠送会客室线索</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(doctor.wantedClues.length > 0 ? doctor.wantedClues : [4, 7]).map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => {
                              prtsAudio.playClick();
                              setPulseTrigger((n) => n + 1);
                              onSendClue(doctor, c);
                            }}
                            className="px-2.5 py-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-emerald-300 text-xs transition-colors"
                          >
                            送线索 {c}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Quick Message */}
                  <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] space-y-2.5">
                    <div className="text-[11px] text-slate-400">发一句短讯</div>
                    <div className="flex flex-wrap gap-1.5">
                      {PRESET_MESSAGES.map((pm) => (
                        <button
                          key={pm}
                          type="button"
                          onClick={() => handleSendPing(pm)}
                          className="px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.07] text-[11px] text-slate-300 transition-colors"
                        >
                          {pm}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={customMsg}
                        onChange={(e) => setCustomMsg(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSendPing();
                        }}
                        placeholder="写给这位博士的话..."
                        className="flex-1 bg-black/30 border border-white/[0.08] focus:border-[#00e5ff]/50 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleSendPing()}
                        className="px-3.5 py-2 rounded-xl bg-[#00e5ff]/18 hover:bg-[#00e5ff]/28 border border-[#00e5ff]/40 text-[#00e5ff] font-medium text-xs flex items-center gap-1 transition-colors"
                      >
                        <Send size={13} />
                        <span>发送</span>
                      </button>
                    </div>
                  </div>
                </>
              )}

              {activeTab === 'support' && (
                <div className="space-y-2.5">
                  <p className="text-xs text-slate-400">
                    点击助战干员即可在左侧实时切换 3D 展示：
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
                          className={`text-left p-3 rounded-2xl border flex items-center gap-3 transition-all ${
                            isPreviewing
                              ? 'bg-[#00e5ff]/12 border-[#00e5ff]/50'
                              : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.06]'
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
                            className="w-11 h-11 rounded-full object-cover object-top bg-[#080d16] border border-white/15 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-white truncate">
                              {sup.operator.cnName}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate mt-0.5">
                              精二 Lv.{sup.level} · {sup.skillLevel}
                            </div>
                          </div>
                        </button>
                      );
                    })}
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
