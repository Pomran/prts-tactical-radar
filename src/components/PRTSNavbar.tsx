import React, { useEffect, useState } from 'react';
import {
  Box,
  MessageSquare,
  Radar,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DoctorProfile } from '../types';
import { prtsAudio } from '../utils/audio';

export type NavTab = 'radar' | 'console' | 'logs';

interface PRTSNavbarProps {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  myProfile: DoctorProfile;
  onOpenProfile: () => void;
  onOpenSettings: () => void;
  beaconActive: boolean;
  unreadLogs?: number;
}

export const PRTSNavbar: React.FC<PRTSNavbarProps> = ({
  activeTab,
  setActiveTab,
  myProfile,
  onOpenProfile,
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

  const navItems: Array<{
    id: NavTab;
    label: string;
    Icon: React.FC<{ size?: number; className?: string }>;
    badge?: number;
  }> = [
    { id: 'radar', label: '雷达', Icon: Radar },
    { id: 'console', label: '干员库', Icon: Box },
    { id: 'logs', label: '消息', Icon: MessageSquare, badge: unreadLogs > 0 ? unreadLogs : undefined },
  ];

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

      {/* Center: Desktop 3-Tab Segmented Control */}
      <nav
        aria-label="主导航"
        className="hidden md:flex items-center p-1 rounded-full bg-white/[0.04] border border-white/[0.08]"
      >
        {navItems.map(({ id, label, Icon, badge }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleTabChange(id)}
              className={`relative px-4 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-all whitespace-nowrap ${
                active
                  ? id === 'console'
                    ? 'bg-[#ffde00]/16 text-[#ffde00] shadow-[inset_0_0_0_1px_rgba(255,222,0,0.32)]'
                    : 'bg-white/[0.12] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon size={14} className={active && id === 'radar' ? 'text-[#00e5ff]' : ''} />
              <span>{label}</span>
              {badge !== undefined && (
                <span className="ml-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#00e5ff]/20 text-[#00e5ff] text-[10px] font-semibold flex items-center justify-center leading-none">
                  {badge > 99 ? '99+' : badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Right: 3 Clean Utility Controls (Mute, Settings, Profile) */}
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
            onOpenProfile();
          }}
          className="flex items-center gap-2 pl-1 pr-1 sm:pr-3 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] hover:border-[#00e5ff]/40 transition-all"
          title="编辑博士名片"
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
          <span className="hidden sm:inline text-xs font-medium text-slate-100 max-w-[110px] truncate">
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
  unreadLogs?: number;
}

export const PRTSMobileBottomNav: React.FC<PRTSMobileBottomNavProps> = ({
  activeTab,
  setActiveTab,
  unreadLogs = 0,
}) => {
  const items: Array<{
    id: NavTab;
    label: string;
    Icon: React.FC<{ size?: number; className?: string }>;
    badge?: number;
    activeClass: string;
  }> = [
    { id: 'radar', label: '雷达', Icon: Radar, activeClass: 'text-[#00e5ff]' },
    { id: 'console', label: '干员库', Icon: Box, activeClass: 'text-[#ffde00]' },
    {
      id: 'logs',
      label: '消息',
      Icon: MessageSquare,
      badge: unreadLogs > 0 ? unreadLogs : undefined,
      activeClass: 'text-white',
    },
  ];

  return (
    <nav
      aria-label="主导航"
      className="md:hidden w-full shrink-0 bg-[#0a0f18]/94 border-t border-white/[0.08] backdrop-blur-xl pb-safe z-50"
    >
      <div className="grid grid-cols-3 h-14">
        {items.map(({ id, label, Icon, badge, activeClass }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                prtsAudio.playClick();
                setActiveTab(id);
              }}
              className={`relative flex flex-col items-center justify-center gap-1 transition-colors ${
                active ? `${activeClass} font-semibold` : 'text-slate-500 active:text-slate-200'
              }`}
            >
              {active && (
                <span className="absolute top-0 inset-x-8 h-[2px] rounded-full bg-current" />
              )}
              <div className="relative">
                <Icon size={18} />
                {badge !== undefined && (
                  <span className="absolute -top-1.5 -right-3 min-w-[16px] px-1 h-4 rounded-full bg-[#00e5ff] text-slate-950 text-[9px] font-bold flex items-center justify-center leading-none">
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </div>
              <span className="text-[11px] leading-none">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
