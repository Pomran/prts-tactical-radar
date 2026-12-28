import React, { useEffect, useState } from 'react';
import {
  MessageSquare,
  Radar,
  SlidersHorizontal,
  UserRound,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DoctorProfile } from '../types';
import { prtsAudio } from '../utils/audio';

export type NavTab = 'radar' | 'logs' | 'profile';

interface PRTSNavbarProps {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  myProfile: DoctorProfile;
  onOpenProfileTab: () => void;
  onOpenSettings: () => void;
  beaconActive: boolean;
  unreadLogs?: number;
}

export const PRTSNavbar: React.FC<PRTSNavbarProps> = ({
  activeTab,
  setActiveTab,
  myProfile,
  onOpenProfileTab,
  onOpenSettings,
  beaconActive,
  unreadLogs = 0,
}) => {
  const [isMuted, setIsMuted] = useState(prtsAudio.getIsMuted());

  useEffect(() => {
    return prtsAudio.subscribe((muted) => {
      setIsMuted(muted);
    });
  }, []);

  const handleTabChange = (tab: NavTab) => {
    prtsAudio.playClick();
    setActiveTab(tab);
  };

  const toggleSound = () => {
    const nextMuted = !isMuted;
    prtsAudio.setMuted(nextMuted);
    setIsMuted(nextMuted);
    if (!nextMuted) prtsAudio.playClick();
  };

  const isProfileActive = activeTab === 'profile';

  return (
    <header className="w-full h-12 md:h-[52px] shrink-0 bg-[#0a0f18]/88 backdrop-blur-xl border-b border-white/[0.07] px-3 md:px-5 sticky top-0 z-50 flex items-center justify-between gap-3 select-none">
      {/* Left: Minimal Brand */}
      <button
        type="button"
        onClick={() => handleTabChange('radar')}
        className="flex items-center gap-2.5 shrink-0 group"
      >
        <div className="relative flex items-center justify-center w-7 h-7 rounded-lg bg-white/[0.05] border border-white/[0.1] group-hover:border-[#00e5ff]/40 transition-colors">
          <span className="w-2 h-2 rounded-full bg-[#00e5ff] shadow-[0_0_8px_rgba(0,229,255,0.85)]" />
        </div>
        <div className="flex items-baseline gap-1.5 whitespace-nowrap">
          <span className="text-white font-semibold tracking-wide text-sm">PRTS</span>
          <span className="text-[#00e5ff] font-semibold tracking-wide text-sm">方舟雷达</span>
        </div>
      </button>

      {/* Center: Desktop 2-Tab Core Social Switcher (Profile & 3D Gallery lives on Avatar pill) */}
      <nav
        aria-label="主导航"
        className="hidden md:flex items-center p-1 rounded-full bg-white/[0.04] border border-white/[0.08]"
      >
        <button
          type="button"
          onClick={() => handleTabChange('radar')}
          className={`px-4 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-all whitespace-nowrap ${
            activeTab === 'radar'
              ? 'bg-white/[0.12] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Radar size={14} className={activeTab === 'radar' ? 'text-[#00e5ff]' : ''} />
          <span>雷达</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('logs')}
          className={`px-4 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-all whitespace-nowrap ${
            activeTab === 'logs'
              ? 'bg-white/[0.12] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <MessageSquare size={14} />
          <span>消息</span>
          {unreadLogs > 0 && (
            <span className="ml-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#00e5ff]/20 text-[#00e5ff] text-[10px] font-semibold flex items-center justify-center leading-none">
              {unreadLogs > 99 ? '99+' : unreadLogs}
            </span>
          )}
        </button>
      </nav>

      {/* Right: Mute + Settings (+ Desktop-only Avatar Pill — Mobile uses Bottom Tab "我的") */}
      <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
        <button
          type="button"
          onClick={toggleSound}
          className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
            isMuted
              ? 'bg-white/[0.03] border-white/[0.08] text-slate-500 hover:text-slate-300'
              : 'bg-white/[0.06] border-white/[0.12] text-slate-200 hover:border-[#00e5ff]/40 hover:text-[#00e5ff]'
          }`}
          title={isMuted ? '开启音效' : '静音'}
          aria-label={isMuted ? '开启音效' : '静音'}
        >
          {isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>

        <button
          type="button"
          onClick={() => {
            prtsAudio.playClick();
            onOpenSettings();
          }}
          className="relative w-8 h-8 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-white/20 text-slate-300 hover:text-white flex items-center justify-center transition-colors"
          title="雷达与隐私设置"
          aria-label="雷达与隐私设置"
        >
          <SlidersHorizontal size={15} />
          {beaconActive && (
            <span
              className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#ffde00] ring-2 ring-[#0a0f18]"
              title="常驻信标已部署"
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            prtsAudio.playClick();
            if (isProfileActive) {
              setActiveTab('radar');
            } else {
              onOpenProfileTab();
            }
          }}
          className={`hidden md:flex items-center gap-2 pl-1 pr-3 py-1 rounded-full border transition-all ${
            isProfileActive
              ? 'bg-[#ffde00]/16 border-[#ffde00]/55 text-[#ffde00] shadow-[0_0_16px_rgba(255,222,0,0.18)]'
              : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.1] hover:border-[#00e5ff]/40 text-slate-100'
          }`}
          title="个人名片与 3D 助理干员库"
        >
          <div className="w-6 h-6 rounded-full overflow-hidden border border-white/20 bg-[#080d16] shrink-0">
            <img
              src={myProfile.assistant.avatar}
              onError={(e) => {
                if (myProfile.assistant.fallbackAvatar) {
                  e.currentTarget.src = myProfile.assistant.fallbackAvatar;
                }
              }}
              alt={myProfile.assistant.cnName}
              className="w-full h-full object-cover object-top"
            />
          </div>
          <span className="text-xs font-medium max-w-[116px] truncate">
            {myProfile.name}
          </span>
        </button>
      </div>
    </header>
  );
};

interface PRTSMobileBottomNavProps {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  onOpenProfileTab: () => void;
  myProfile: DoctorProfile;
  unreadLogs?: number;
}

export const PRTSMobileBottomNav: React.FC<PRTSMobileBottomNavProps> = ({
  activeTab,
  setActiveTab,
  onOpenProfileTab,
  myProfile,
  unreadLogs = 0,
}) => {
  return (
    <nav
      aria-label="主导航"
      className="md:hidden w-full shrink-0 bg-[#0a0f18]/94 border-t border-white/[0.08] backdrop-blur-xl pb-safe z-50"
    >
      <div className="grid grid-cols-3 h-14">
        <button
          type="button"
          onClick={() => {
            prtsAudio.playClick();
            setActiveTab('radar');
          }}
          className={`relative flex flex-col items-center justify-center gap-1 transition-colors ${
            activeTab === 'radar'
              ? 'text-[#00e5ff] font-semibold'
              : 'text-slate-500 active:text-slate-200'
          }`}
        >
          {activeTab === 'radar' && (
            <span className="absolute top-0 inset-x-8 h-[2px] rounded-full bg-current" />
          )}
          <Radar size={18} />
          <span className="text-[11px] leading-none">雷达</span>
        </button>

        <button
          type="button"
          onClick={() => {
            prtsAudio.playClick();
            setActiveTab('logs');
          }}
          className={`relative flex flex-col items-center justify-center gap-1 transition-colors ${
            activeTab === 'logs'
              ? 'text-white font-semibold'
              : 'text-slate-500 active:text-slate-200'
          }`}
        >
          {activeTab === 'logs' && (
            <span className="absolute top-0 inset-x-8 h-[2px] rounded-full bg-current" />
          )}
          <div className="relative">
            <MessageSquare size={18} />
            {unreadLogs > 0 && (
              <span className="absolute -top-1.5 -right-3 min-w-[16px] px-1 h-4 rounded-full bg-[#00e5ff] text-slate-950 text-[9px] font-bold flex items-center justify-center leading-none">
                {unreadLogs > 99 ? '99+' : unreadLogs}
              </span>
            )}
          </div>
          <span className="text-[11px] leading-none">消息</span>
        </button>

        <button
          type="button"
          onClick={() => {
            prtsAudio.playClick();
            onOpenProfileTab();
          }}
          className={`relative flex flex-col items-center justify-center gap-1 transition-colors ${
            activeTab === 'profile'
              ? 'text-[#ffde00] font-semibold'
              : 'text-slate-500 active:text-slate-200'
          }`}
        >
          {activeTab === 'profile' && (
            <span className="absolute top-0 inset-x-8 h-[2px] rounded-full bg-current" />
          )}
          <div
            className={`w-5 h-5 rounded-full overflow-hidden border ${
              activeTab === 'profile' ? 'border-[#ffde00]' : 'border-white/25'
            } bg-[#080d16] flex items-center justify-center`}
          >
            {myProfile.assistant.avatar ? (
              <img
                src={myProfile.assistant.avatar}
                alt={myProfile.name}
                className="w-full h-full object-cover object-top"
              />
            ) : (
              <UserRound size={12} />
            )}
          </div>
          <span className="text-[11px] leading-none">我的</span>
        </button>
      </div>
    </nav>
  );
};
