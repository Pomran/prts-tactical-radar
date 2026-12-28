import React, { useEffect, useState } from 'react';
import { Clock, ShieldAlert, Users, ChevronDown, ChevronUp } from 'lucide-react';
import { QueueState } from '../types';

interface QueueStatusBannerProps {
  queueState: QueueState | null;
}

export const QueueStatusBanner: React.FC<QueueStatusBannerProps> = ({ queueState }) => {
  const [collapsed, setCollapsed] = useState(false);
  const [countdown, setCountdown] = useState<number>(0);

  useEffect(() => {
    if (!queueState) return;
    if (queueState.mode === 'full') {
      setCountdown(queueState.retryAfterSec ?? 15);
    } else {
      setCountdown(queueState.estimatedWaitSec ?? 10);
    }
  }, [queueState?.mode, queueState?.position, queueState?.retryAfterSec, queueState?.estimatedWaitSec]);

  useEffect(() => {
    if (!queueState || countdown <= 0) return;
    const t = setInterval(() => {
      setCountdown((c) => Math.max(0, c - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [queueState, countdown > 0]);

  if (!queueState) return null;

  const isFull = queueState.mode === 'full';

  if (collapsed) {
    return (
      <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[560] pointer-events-auto animate-in fade-in">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="px-3.5 py-1.5 rounded-full bg-[#131722]/92 border border-[#ffde00]/45 backdrop-blur-xl shadow-xl flex items-center gap-2 text-xs text-[#ffde00]"
        >
          <span className="w-2 h-2 rounded-full bg-[#ffde00] animate-pulse" />
          <span className="font-medium">
            {isFull
              ? `通道暂满 · ${countdown}s 后重试`
              : `排队第 ${queueState.position ?? 1} 位`}
          </span>
          <ChevronDown size={13} />
        </button>
      </div>
    );
  }

  return (
    <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[560] w-[min(420px,calc(100vw-1.5rem))] pointer-events-auto animate-in fade-in slide-in-from-top-2">
      <div className="rounded-2xl bg-[#0e1420]/94 border border-[#ffde00]/35 backdrop-blur-2xl shadow-[0_14px_38px_rgba(0,0,0,0.6)] p-3.5 text-slate-200 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#ffde00]/14 border border-[#ffde00]/30 flex items-center justify-center shrink-0 text-[#ffde00]">
              {isFull ? <ShieldAlert size={16} /> : <Clock size={16} className="animate-pulse" />}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white flex items-center gap-2">
                <span>{isFull ? 'PRTS 实时通道暂满' : 'PRTS 实时通道排队中'}</span>
                {!isFull && queueState.position !== undefined && (
                  <span className="px-2 py-0.5 rounded-full bg-[#ffde00]/18 text-[#ffde00] text-[10px] font-mono">
                    第 {queueState.position} / {Math.max(queueState.position, queueState.totalQueued ?? queueState.position)} 位
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-400 flex items-center gap-2 mt-0.5">
                <span className="inline-flex items-center gap-1">
                  <Users size={11} className="text-[#00e5ff]" />
                  在线 {queueState.online}/{queueState.capacity}
                </span>
                <span>·</span>
                <span>
                  {isFull
                    ? countdown > 0
                      ? `${countdown}s 后自动重试`
                      : '正在尝试接入...'
                    : countdown > 0
                    ? `预计约 ${countdown}s`
                    : '即将为您接入...'}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="w-7 h-7 rounded-full bg-white/[0.05] hover:bg-white/[0.1] text-slate-400 hover:text-white flex items-center justify-center shrink-0 transition-colors"
            title="收起排队提示"
            aria-label="收起排队提示"
          >
            <ChevronUp size={14} />
          </button>
        </div>

        {/* Calm indeterminate waiting progress */}
        <div className="h-1 w-full rounded-full bg-white/[0.08] overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#00e5ff] via-[#ffde00] to-[#00e5ff] rounded-full transition-all duration-700"
            style={{
              width: isFull
                ? '100%'
                : `${Math.max(
                    18,
                    Math.min(
                      92,
                      100 -
                        ((queueState.position ?? 1) /
                          Math.max(1, (queueState.totalQueued ?? 1) + 1)) *
                          80,
                    ),
                  )}%`,
            }}
          />
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed">
          为保障免费服务器稳定运行，高峰期按先到先得自动放行。等待期间仍可自由浏览 3D 干员库与编辑名片。
        </p>
      </div>
    </div>
  );
};
