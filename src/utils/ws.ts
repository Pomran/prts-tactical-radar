/**
 * PRTS Tactical Radar — Presence WebSocket client (Free-Tier Optimized).
 *
 * Connects to /api/radar/ws, auto-reconnects with jittered exponential backoff,
 * pauses reconnect storms while tab is hidden, supports sending social
 * interactions over the existing WS (0 Worker HTTP requests + 20:1 DO billing),
 * and dispatches presence/beacons/queue/rate-limit events.
 */
import { PresenceMessage } from '../types';

const WS_URL = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/api/radar/ws`;

type MessageHandler = (msg: PresenceMessage) => void;
type StatusHandler = (connected: boolean) => void;

export interface WireInteractionPayload {
  type: 'SANITY' | 'INVITE' | 'CLUE' | 'PING';
  fromDoctorId: string;
  fromDoctorName: string;
  fromAssistantName: string;
  toDoctorId: string;
  message: string;
}

export class PresenceSocket {
  private ws: WebSocket | null = null;
  private handlers = new Set<MessageHandler>();
  private statusHandlers = new Set<StatusHandler>();
  private reconnectDelay = 800;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closedByUser = false;
  private connected = false;
  private onVisibilityChange: (() => void) | null = null;

  /** True once the socket has had at least one successful open. */
  connectedOnce = false;

  start(): void {
    this.closedByUser = false;
    if (!this.onVisibilityChange) {
      this.onVisibilityChange = () => {
        if (document.visibilityState === 'visible' && !this.connected && !this.closedByUser) {
          this.clearReconnectTimer();
          this.connect();
        }
      };
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
    this.connect();
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private connect(): void {
    if (this.closedByUser) return;
    if (document.visibilityState === 'hidden') return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;

    let ws: WebSocket;
    try {
      ws = new WebSocket(WS_URL);
    } catch {
      this.scheduleReconnect(5000);
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.connected = true;
      this.connectedOnce = true;
      this.reconnectDelay = 800;
      this.clearReconnectTimer();
      this.emitStatus(true);
    };

    ws.onmessage = (ev) => {
      let msg: PresenceMessage;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      for (const h of this.handlers) {
        try {
          h(msg);
        } catch {
          /* ignore handler errors */
        }
      }
    };

    ws.onclose = (ev) => {
      this.connected = false;
      this.emitStatus(false);
      if (this.closedByUser) return;
      // If server closed due to full queue (4429), back off cleanly (15s + jitter)
      if (ev.code === 4429) {
        this.scheduleReconnect(15_000 + Math.floor(Math.random() * 5000));
        return;
      }
      const delay = this.reconnectDelay + Math.floor(Math.random() * 600);
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, 30_000);
      this.scheduleReconnect(delay);
    };

    ws.onerror = () => {
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    };
  }

  private scheduleReconnect(delayMs: number): void {
    this.clearReconnectTimer();
    if (this.closedByUser || document.visibilityState === 'hidden') return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delayMs);
  }

  /** Send a presence:set upsert. Fire-and-forget. */
  sendPresence(presence: any): boolean {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify({ type: 'presence:set', presence }));
      return true;
    } catch {
      return false;
    }
  }

  /** Send a social interaction directly over WS (0 Worker HTTP requests + 20:1 DO billing). */
  sendInteract(interaction: WireInteractionPayload): boolean {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify({ type: 'interact:send', interaction }));
      return true;
    } catch {
      return false;
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  subscribe(handler: MessageHandler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  onStatus(handler: StatusHandler): () => void {
    this.statusHandlers.add(handler);
    handler(this.connected);
    return () => this.statusHandlers.delete(handler);
  }

  private emitStatus(connected: boolean): void {
    for (const h of this.statusHandlers) h(connected);
  }

  stop(): void {
    this.closedByUser = true;
    this.clearReconnectTimer();
    if (this.onVisibilityChange) {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
      this.onVisibilityChange = null;
    }
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
    this.ws = null;
    this.connected = false;
    this.emitStatus(false);
  }
}
