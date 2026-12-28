import React from 'react';
import {
  Clock,
  MessageSquare,
  Radio,
  Scroll,
  Swords,
  Trash2,
  Zap,
} from 'lucide-react';
import { TacticalInteraction } from '../types';
import { prtsAudio } from '../utils/audio';

interface CommsLogModalProps {
  logs: TacticalInteraction[];
  onClearLogs: () => void;
}

export const CommsLogModal: React.FC<CommsLogModalProps> = ({ logs, onClearLogs }) => {
  return (
    <div className="w-full flex-1 min-h-0 overflow-y-auto bg-[#080c14] text-slate-200 px-4 py-6 md:px-8">
      <div className="max-w-3xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.07] pb-4">
          <div>
            <h1 className="text-lg font-semibold text-white">消息与互动记录</h1>
            <p className="text-xs text-slate-400 mt-0.5">
              你与附近博士的理智互赠、打招呼、线索投递与约战记录
            </p>
          </div>

          {logs.length > 0 && (
            <button
              type="button"
              onClick={() => {
                prtsAudio.playClick();
                onClearLogs();
              }}
              className="px-3 py-1.5 rounded-full bg-white/[0.04] hover:bg-rose-500/15 border border-white/[0.08] hover:border-rose-400/35 text-slate-400 hover:text-rose-300 text-xs flex items-center gap-1.5 transition-colors"
            >
              <Trash2 size={13} />
              <span>清空</span>
            </button>
          )}
        </div>

        {/* Messages */}
        {logs.length > 0 ? (
          <div className="space-y-2.5">
            {logs.map((log) => {
              const timeStr = new Date(log.timestamp).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });

              return (
                <div
                  key={log.id}
                  className="bg-white/[0.03] hover:bg-white/[0.05] border border-white/[0.07] rounded-2xl p-4 flex items-start gap-3.5 transition-colors"
                >
                  <div className="w-9 h-9 rounded-xl bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
                    {log.type === 'SANITY' && <Zap size={16} className="text-[#ffde00]" />}
                    {log.type === 'INVITE' && <Swords size={16} className="text-rose-400" />}
                    {log.type === 'CLUE' && <Scroll size={16} className="text-emerald-400" />}
                    {log.type === 'PING' && <Radio size={16} className="text-[#00e5ff]" />}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="font-medium text-white">{log.fromDoctorName}</span>
                        <span className="text-[11px] text-slate-500">
                          · {log.fromAssistantName}
                        </span>
                      </div>
                      <span className="text-[11px] flex items-center gap-1 text-slate-500 font-mono">
                        <Clock size={11} />
                        {timeStr}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{log.message}</p>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bg-white/[0.02] border border-white/[0.06] rounded-3xl p-14 text-center text-slate-400 space-y-2.5">
            <div className="w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/[0.07] mx-auto flex items-center justify-center">
              <MessageSquare size={20} className="text-slate-500" />
            </div>
            <p className="text-sm text-slate-200 font-medium">暂无互动消息</p>
            <p className="text-xs text-slate-500">
              去雷达地图上点击任意博士，送一瓶理智或打个招呼吧
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
