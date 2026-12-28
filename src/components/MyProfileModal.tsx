import React, { Suspense, lazy, useMemo, useState } from 'react';
import { Check, ExternalLink, Save, Search, X } from 'lucide-react';
import { DoctorProfile, Operator, ServerRegion } from '../types';
import { FUSED_OPERATORS, getConsoleRecordForOperator } from '../data/consoleCatalog';
import { prtsAudio } from '../utils/audio';

const Operator3DStage = lazy(() => import('./Operator3DStage'));

interface MyProfileModalProps {
  profile: DoctorProfile;
  onSave: (updated: DoctorProfile) => void;
  onClose: () => void;
  onOpenConsole?: (asset?: string) => void;
}

export const MyProfileModal: React.FC<MyProfileModalProps> = ({
  profile,
  onSave,
  onClose,
  onOpenConsole,
}) => {
  const [name, setName] = useState(profile.name);
  const [level, setLevel] = useState(profile.level);
  const [uid, setUid] = useState(profile.uid);
  const [server, setServer] = useState<ServerRegion>(profile.server);
  const [motto, setMotto] = useState(profile.motto);
  const [selectedAssistant, setSelectedAssistant] = useState<Operator>(profile.assistant);
  const [search, setSearch] = useState('');

  const selectedRecord = useMemo(
    () => getConsoleRecordForOperator(selectedAssistant),
    [selectedAssistant],
  );

  const filteredOperators = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = FUSED_OPERATORS.filter((op) => {
      if (!q) return true;
      return (
        op.cnName.toLowerCase().includes(q) ||
        op.name.toLowerCase().includes(q) ||
        (op.operatorCode && op.operatorCode.toLowerCase().includes(q))
      );
    });
    return list.slice(0, 48);
  }, [search]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    prtsAudio.playPRTSBoot();
    onSave({
      ...profile,
      name: name.trim() || profile.name,
      level,
      uid: uid.trim() || profile.uid,
      server,
      motto,
      assistant: selectedAssistant,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[520] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-sm animate-in fade-in select-none"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-3xl max-h-[92dvh] flex flex-col bg-[#0c111a]/96 border-t sm:border border-white/[0.1] rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden text-slate-200 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/[0.07] flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-white">编辑博士名片</h2>
            <p className="text-[11px] text-slate-400">你的名片与 3D 助理会显示在附近博士的雷达上</p>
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

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {/* Assistant Picker + Compact 3D Preview */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-5 flex flex-col rounded-2xl overflow-hidden border border-white/[0.08] bg-[#080c14]">
              <div className="h-52 relative">
                <Suspense
                  fallback={
                    <div className="w-full h-full flex items-center justify-center text-slate-400">
                      加载 3D 助理...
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
              <div className="px-3.5 py-2.5 bg-[#0a0f18] border-t border-white/[0.07] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">
                    {selectedAssistant.cnName}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {selectedAssistant.name}
                  </div>
                </div>
                {onOpenConsole && (
                  <button
                    type="button"
                    onClick={() => {
                      prtsAudio.playClick();
                      onClose();
                      onOpenConsole(selectedRecord?.asset);
                    }}
                    className="text-[11px] text-[#ffde00] hover:text-white flex items-center gap-1 shrink-0 transition-colors"
                  >
                    <span>3D 干员库</span>
                    <ExternalLink size={11} />
                  </button>
                )}
              </div>
            </div>

            <div className="md:col-span-7 flex flex-col gap-2.5">
              <div className="relative">
                <Search
                  size={13}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索切换助理干员（如 阿米娅、维什戴尔、黍）"
                  className="w-full bg-white/[0.04] border border-white/[0.08] focus:border-[#00e5ff]/50 rounded-xl pl-8 pr-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5 max-h-52 overflow-y-auto pr-0.5">
                {filteredOperators.map((op) => {
                  const active = selectedAssistant.id === op.id;
                  return (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() => {
                        prtsAudio.playClick();
                        setSelectedAssistant(op);
                      }}
                      className={`relative p-1.5 rounded-xl border flex flex-col items-center gap-1 transition-all ${
                        active
                          ? 'bg-[#00e5ff]/15 border-[#00e5ff]/70'
                          : 'bg-white/[0.03] border-white/[0.06] hover:bg-white/[0.07]'
                      }`}
                    >
                      <img
                        src={op.avatar}
                        loading="lazy"
                        onError={(e) => {
                          if (op.fallbackAvatar) e.currentTarget.src = op.fallbackAvatar;
                        }}
                        alt={op.cnName}
                        className="w-9 h-9 rounded-full object-cover object-top bg-[#080d16]"
                      />
                      <span className="text-[10px] text-slate-200 truncate max-w-full">
                        {op.cnName}
                      </span>
                      {active && (
                        <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-full bg-[#00e5ff] text-slate-950 flex items-center justify-center">
                          <Check size={9} strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Core Identity Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
              <span className="text-[11px] text-slate-400">游戏 UID（方便互加好友）</span>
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
                className="w-full bg-[#101724] border border-white/[0.08] focus:border-[#00e5ff]/50 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none"
              >
                <option value="CN_OFFICIAL">官服 (鹰角网络)</option>
                <option value="CN_BILIBILI">B服 (哔哩哔哩)</option>
                <option value="GLOBAL">国际服 (Yostar Global)</option>
                <option value="JP">日服 (Yostar JP)</option>
                <option value="KR">韩服 (Yostar KR)</option>
                <option value="TW">繁中服 (龙成)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">指挥官等级</span>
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

          <label className="block space-y-1">
            <span className="text-[11px] text-slate-400">个性签名</span>
            <input
              type="text"
              value={motto}
              onChange={(e) => setMotto(e.target.value)}
              placeholder="写一句给路过博士的话..."
              className="w-full bg-white/[0.04] border border-white/[0.08] focus:border-[#00e5ff]/50 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none"
            />
          </label>

          {/* Save CTA */}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 text-xs font-medium transition-colors"
            >
              取消
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-[#00e5ff] hover:bg-[#38ecff] text-slate-950 font-semibold text-xs flex items-center gap-1.5 shadow-[0_8px_20px_rgba(0,229,255,0.22)] transition-all"
            >
              <Save size={14} />
              <span>保存名片</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
