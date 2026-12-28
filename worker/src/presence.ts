/**
 * PRTS Tactical Radar — PresenceCoordinator Durable Object (Free-Tier Optimized).
 *
 * Level 1 realtime presence: a single SQLite-backed DO instance ("global") holds
 * live sessions in memory via hibernatable WebSockets.
 *
 * Free-Tier Optimizations:
 *  - WebSocket Hibernation (idle connections cost 0 duration).
 *  - Interactions (`interact:send`) travel over the open WS (20:1 billing ratio,
 *    0 Worker HTTP requests, and direct in-memory push with 0 D1 writes when the
 *    recipient is currently online!).
 *  - Offline beacons are cached in DO memory for 60s and pushed alongside
 *    `presence:init` (`beacons:init`), removing separate HTTP `/scan` calls.
 *  - `presence:init` is capped to the nearest 100 doctors to stay well inside
 *    the Cloudflare Free Plan 10ms CPU budget.
 *
 * Admission Control, Fair FIFO Queueing & Rate Limiting:
 *  - Active radar slots capped at `MAX_ONLINE_DOCTORS` (default 800).
 *  - Overflow connections enter a fair FIFO waiting room (`MAX_QUEUE_SLOTS`,
 *    default 400) receiving live `queue:status` updates and auto-promoting
 *    (`queue:promoted`) as soon as an active Doctor disconnects.
 *  - Per-user sliding-window rate limits protect `presence:set` (10s min interval
 *    for updates) and `interact:send` (12 actions / 60s).
 */
import { Env } from './env';
import { haversineMeters } from './geo';
import { queryBeacons } from './beacon';

export interface WireOperator {
  opId?: string;
  modelAsset?: string;
  modelKey?: string;
  dataUrl?: string;
  name: string;
  cnName: string;
  color: string;
  masterySkill?: string;
}

export interface WireSupport {
  operator: WireOperator;
  level: number;
  elite: number;
  skillLevel: string;
}

export interface Presence {
  id: string;
  name: string;
  title: string;
  level: number;
  uid: string;
  server: string;
  assistant: WireOperator;
  supportOperators: WireSupport[];
  motto: string;
  wantedClues: number[];
  extraClues: number[];
  lat: number;
  lng: number;
  isCamouflaged: boolean;
  offsetRadiusMeters: number;
  beaconBroadcastRadiusKm: number;
  broadcastVisibility: 'all' | 'radius';
  lastActive: number;
  receivedSanityCount: number;
  isOnline: boolean;
}

interface SocketMeta {
  userId: string;
  lat?: number;
  lng?: number;
  state: 'active' | 'queued';
  queuedAt?: number;
}

interface QueuedEntry {
  userId: string;
  presence: Presence;
  ws: WebSocket;
  enqueuedAt: number;
}

interface RateBucket {
  timestamps: number[];
}

const TTL_SEC = 600;
const MAX_RESPONSE = 100;
const BEACON_CACHE_TTL_MS = 60_000;
const PRESENCE_MIN_UPDATE_MS = 8_000;
const INTERACT_WINDOW_MS = 60_000;
const INTERACT_MAX_PER_WINDOW = 12;
const QUEUE_NOTIFY_DEBOUNCE_MS = 2_000;

function attachMeta(ws: WebSocket): SocketMeta | null {
  try {
    const m = ws.deserializeAttachment() as SocketMeta | null;
    return m && m.userId ? m : null;
  } catch {
    return null;
  }
}

export class PresenceCoordinator {
  private state: DurableObjectState;
  private env: Env;
  private users = new Map<string, Presence>();
  private waitQueue: QueuedEntry[] = [];
  private lastPresencePush = new Map<string, number>();
  private interactBuckets = new Map<string, RateBucket>();
  private lastQueueBroadcastAt = 0;

  // 60s shared in-memory cache of active offline beacons (cuts D1 reads by ~98%)
  private beaconCache: { fetchedAt: number; rows: Array<Record<string, unknown>> } | null = null;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  private get maxOnline(): number {
    return num(this.env.MAX_ONLINE_DOCTORS, 10, 5000, 800);
  }

  private get maxQueue(): number {
    return num(this.env.MAX_QUEUE_SLOTS, 10, 2000, 400);
  }

  // -------------------------------------------------------------------------
  // Entry
  // -------------------------------------------------------------------------
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // WebSocket upgrade → own the connection (hibernation-safe).
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const totalSockets = this.state.getWebSockets().length;
      if (totalSockets >= this.maxOnline + this.maxQueue) {
        return json(
          {
            ok: false,
            error: 'queue_full',
            online: this.users.size,
            capacity: this.maxOnline,
            queued: this.waitQueue.length,
            retryAfterSec: 15,
          },
          503,
        );
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.state.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }

    // HTTP RPC from the entry Worker.
    switch (url.pathname) {
      case '/snapshot': {
        const lat = num(url.searchParams.get('lat'), -85, 85, 0);
        const lng = num(url.searchParams.get('lng'), -180, 180, 0);
        const radiusKm = num(url.searchParams.get('radius'), 0.1, 100, 5);
        const exclude = url.searchParams.get('exclude') || '';
        const global = url.searchParams.get('global') === '1';
        return json(this.snapshot(lat, lng, radiusKm, exclude, global));
      }
      case '/presence': {
        const body: any = await request.json().catch(() => ({}));
        const p = this.sanitize(body);
        if (!p) return json({ ok: false, error: 'Invalid presence' }, 400);
        if (!this.users.has(p.id) && this.users.size >= this.maxOnline) {
          return json(
            {
              ok: false,
              error: 'capacity_full',
              online: this.users.size,
              capacity: this.maxOnline,
              queued: this.waitQueue.length,
              retryAfterSec: 10,
            },
            429,
          );
        }
        await this.upsertActive(p, null);
        return json({ ok: true });
      }
      case '/interact': {
        const body: any = await request.json().catch(() => ({}));
        const fromId = str(body?.fromDoctorId, 64);
        if (fromId) {
          const retryMs = this.checkInteractRateLimit(fromId);
          if (retryMs > 0) {
            return json(
              { ok: false, error: 'rate_limited', retryAfterSec: Math.ceil(retryMs / 1000) },
              429,
            );
          }
        }
        const ok = await this.deliverInteraction(body);
        return json({ ok });
      }
      case '/remove': {
        const body: any = await request.json().catch(() => ({}));
        const id = typeof body?.id === 'string' ? body.id : '';
        if (id) {
          this.removeQueuedByUserId(id);
          if (this.users.delete(id)) {
            this.broadcastAllActive({ type: 'presence:leave', userId: id });
            await this.promoteFromQueue();
          }
        }
        return json({ ok: true });
      }
      case '/beacons/invalidate': {
        this.beaconCache = null;
        return json({ ok: true });
      }
      case '/stats': {
        return json({
          ok: true,
          online: this.users.size,
          capacity: this.maxOnline,
          queued: this.waitQueue.length,
          maxQueue: this.maxQueue,
          sockets: this.state.getWebSockets().length,
        });
      }
      default:
        return json({ error: 'Not found' }, 404);
    }
  }

  // -------------------------------------------------------------------------
  // WebSocket lifecycle (Hibernation API)
  // -------------------------------------------------------------------------
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    let msg: any;
    try {
      msg = JSON.parse(String(message));
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    // 1. Presence upsert (with admission control + fair FIFO queue + update throttle)
    if (msg.type === 'presence:set' && msg.presence) {
      const p = this.sanitize(msg.presence);
      if (!p) return;

      const isAlreadyActive = this.users.has(p.id);
      if (isAlreadyActive) {
        // Per-user presence update throttle to save DO CPU & fanout bandwidth
        const now = Date.now();
        const prevPush = this.lastPresencePush.get(p.id) || 0;
        const prevUser = this.users.get(p.id);
        const profileChanged =
          !prevUser ||
          prevUser.name !== p.name ||
          prevUser.motto !== p.motto ||
          prevUser.assistant.modelAsset !== p.assistant.modelAsset ||
          prevUser.assistant.cnName !== p.assistant.cnName;

        if (!profileChanged && now - prevPush < PRESENCE_MIN_UPDATE_MS) {
          // Silently update coords in memory without re-broadcasting to all sockets
          this.users.set(p.id, p);
          ws.serializeAttachment({ userId: p.id, lat: p.lat, lng: p.lng, state: 'active' } satisfies SocketMeta);
          return;
        }
        this.lastPresencePush.set(p.id, now);
        await this.upsertActive(p, ws);
        return;
      }

      // New user joining: check capacity
      if (this.users.size < this.maxOnline && this.waitQueue.length === 0) {
        this.lastPresencePush.set(p.id, Date.now());
        await this.upsertActive(p, ws);
        return;
      }

      // Radar at capacity → enqueue in fair FIFO waiting room
      this.enqueueWaiting(p, ws);
      return;
    }

    // 2. Social interaction over existing WS (0 Worker HTTP requests + 20:1 DO billing!)
    if (msg.type === 'interact:send' && msg.interaction) {
      const meta = attachMeta(ws);
      const fromId = meta?.userId || str(msg.interaction?.fromDoctorId, 64);
      if (!fromId) return;

      // Queued users must wait until admitted before broadcasting interactions
      if (meta?.state === 'queued') {
        this.sendSafe(ws, {
          type: 'rate:limited',
          action: 'interact',
          retryAfterSec: 5,
          reason: '当前处于排队等待通道，进入雷达后即可发起互动',
        });
        return;
      }

      const retryMs = this.checkInteractRateLimit(fromId);
      if (retryMs > 0) {
        this.sendSafe(ws, {
          type: 'rate:limited',
          action: 'interact',
          retryAfterSec: Math.max(1, Math.ceil(retryMs / 1000)),
          reason: '操作过于频繁，已触发 PRTS 防刷限流保护',
        });
        return;
      }

      await this.deliverInteraction({ ...msg.interaction, fromDoctorId: fromId });
      return;
    }

    // 3. Lightweight ping (protocol keepalive / queue status check)
    if (msg.type === 'queue:ping') {
      const idx = this.waitQueue.findIndex((q) => q.ws === ws);
      if (idx >= 0) {
        this.sendQueueStatus(ws, idx + 1);
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const meta = attachMeta(ws);

    // If this socket was waiting in queue, remove it and refresh queue positions
    const prevQueueLen = this.waitQueue.length;
    this.waitQueue = this.waitQueue.filter((entry) => entry.ws !== ws);
    if (this.waitQueue.length !== prevQueueLen) {
      this.broadcastQueuePositions();
    }

    if (!meta || meta.state === 'queued') return;
    const { userId } = meta;

    // Only remove presence if this was the last active socket for this user
    const remaining = this.state.getWebSockets().some((w) => {
      const m = attachMeta(w);
      return w !== ws && m?.userId === userId && m?.state === 'active';
    });
    if (remaining) return;

    const p = this.users.get(userId);
    this.users.delete(userId);
    this.lastPresencePush.delete(userId);
    this.broadcastAllActive({ type: 'presence:leave', userId });

    // Immediately promote the next waiting Doctor from the FIFO queue
    await this.promoteFromQueue();

    // Level 2: record last-seen in D1 (best-effort)
    if (p) {
      this.env.DB.prepare(
        `INSERT INTO users (id, profile_json, last_active, last_lat, last_lng, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           profile_json = excluded.profile_json,
           last_active = excluded.last_active,
           last_lat = excluded.last_lat,
           last_lng = excluded.last_lng,
           updated_at = excluded.updated_at`,
      )
        .bind(p.id, JSON.stringify(p), Date.now(), p.lat, p.lng, Date.now())
        .run()
        .catch(() => {});
    }
  }

  // -------------------------------------------------------------------------
  // Fair FIFO Waiting Queue
  // -------------------------------------------------------------------------
  private enqueueWaiting(p: Presence, ws: WebSocket): void {
    // Check if user is already queued — update their saved presence in-place
    const existingIdx = this.waitQueue.findIndex((q) => q.userId === p.id);
    if (existingIdx >= 0) {
      this.waitQueue[existingIdx].presence = p;
      this.waitQueue[existingIdx].ws = ws;
      ws.serializeAttachment({
        userId: p.id,
        lat: p.lat,
        lng: p.lng,
        state: 'queued',
        queuedAt: this.waitQueue[existingIdx].enqueuedAt,
      } satisfies SocketMeta);
      this.sendQueueStatus(ws, existingIdx + 1);
      return;
    }

    if (this.waitQueue.length >= this.maxQueue) {
      this.sendSafe(ws, {
        type: 'queue:full',
        online: this.users.size,
        capacity: this.maxOnline,
        retryAfterSec: 15,
      });
      try {
        ws.close(4429, 'Queue full');
      } catch {
        /* ignore */
      }
      return;
    }

    const now = Date.now();
    this.waitQueue.push({ userId: p.id, presence: p, ws, enqueuedAt: now });
    ws.serializeAttachment({
      userId: p.id,
      lat: p.lat,
      lng: p.lng,
      state: 'queued',
      queuedAt: now,
    } satisfies SocketMeta);
    this.sendQueueStatus(ws, this.waitQueue.length);
  }

  private removeQueuedByUserId(userId: string): void {
    const before = this.waitQueue.length;
    this.waitQueue = this.waitQueue.filter((q) => q.userId !== userId);
    if (this.waitQueue.length !== before) {
      this.broadcastQueuePositions();
    }
  }

  private async promoteFromQueue(): Promise<void> {
    let promotedAny = false;
    while (this.users.size < this.maxOnline && this.waitQueue.length > 0) {
      const next = this.waitQueue.shift();
      if (!next) break;

      // Verify socket is still live before promoting
      const liveSockets = new Set(this.state.getWebSockets());
      if (!liveSockets.has(next.ws)) continue;

      this.lastPresencePush.set(next.userId, Date.now());
      this.sendSafe(next.ws, {
        type: 'queue:promoted',
        online: this.users.size + 1,
        capacity: this.maxOnline,
      });
      await this.upsertActive(next.presence, next.ws);
      promotedAny = true;
    }

    if (promotedAny && this.waitQueue.length > 0) {
      this.broadcastQueuePositions();
    }
  }

  private sendQueueStatus(ws: WebSocket, position: number): void {
    // Rough ETA: assume ~1 slot opens every ~4s under active load
    const estimatedWaitSec = Math.max(5, position * 4);
    this.sendSafe(ws, {
      type: 'queue:status',
      position,
      totalQueued: this.waitQueue.length,
      online: this.users.size,
      capacity: this.maxOnline,
      estimatedWaitSec,
    });
  }

  private broadcastQueuePositions(): void {
    const now = Date.now();
    if (now - this.lastQueueBroadcastAt < QUEUE_NOTIFY_DEBOUNCE_MS) return;
    this.lastQueueBroadcastAt = now;
    for (let i = 0; i < this.waitQueue.length; i++) {
      this.sendQueueStatus(this.waitQueue[i].ws, i + 1);
    }
  }

  // -------------------------------------------------------------------------
  // Per-User Sliding-Window Rate Limiter
  // -------------------------------------------------------------------------
  private checkInteractRateLimit(userId: string): number {
    const now = Date.now();
    let bucket = this.interactBuckets.get(userId);
    if (!bucket) {
      bucket = { timestamps: [] };
      this.interactBuckets.set(userId, bucket);
    }
    bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < INTERACT_WINDOW_MS);
    if (bucket.timestamps.length >= INTERACT_MAX_PER_WINDOW) {
      const oldest = bucket.timestamps[0];
      return Math.max(1000, INTERACT_WINDOW_MS - (now - oldest));
    }
    bucket.timestamps.push(now);
    // Periodic cleanup of stale buckets to keep DO memory lean
    if (this.interactBuckets.size > this.maxOnline * 2) {
      for (const [uid, b] of this.interactBuckets) {
        if (b.timestamps.length === 0 || now - b.timestamps[b.timestamps.length - 1] > INTERACT_WINDOW_MS) {
          this.interactBuckets.delete(uid);
        }
      }
    }
    return 0;
  }

  // -------------------------------------------------------------------------
  // Core presence operations
  // -------------------------------------------------------------------------
  private async upsertActive(p: Presence, ws: WebSocket | null): Promise<void> {
    const isNew = !this.users.has(p.id);
    this.users.set(p.id, p);

    if (ws) {
      ws.serializeAttachment({
        userId: p.id,
        lat: p.lat,
        lng: p.lng,
        state: 'active',
      } satisfies SocketMeta);

      // Cap initial snapshot to nearest MAX_RESPONSE doctors (protects 10ms Free CPU)
      const visible = this.visibleToSocket(ws, [...this.users.values()]).slice(0, MAX_RESPONSE);
      this.sendSafe(ws, {
        type: 'presence:init',
        users: visible,
        online: this.users.size,
        capacity: this.maxOnline,
      });

      // Push cached offline beacons alongside initial join (saves separate HTTP /scan!)
      if (isNew) {
        const beacons = await this.getCachedBeacons(p.lat, p.lng, p.id);
        if (beacons.length > 0) {
          this.sendSafe(ws, { type: 'beacons:init', beacons });
        }
        await this.pushInbox(ws, p.id);
      }
    }

    if (isNew) {
      this.broadcastActive({ type: 'presence:join', user: p }, p.id);
    } else {
      this.broadcastActive({ type: 'presence:update', user: p }, p.id);
    }
  }

  /** Cached offline beacons (shared across all joining users for 60s to cut D1 reads ~98%). */
  private async getCachedBeacons(
    lat: number,
    lng: number,
    excludeId: string,
  ): Promise<Array<Record<string, unknown>>> {
    const now = Date.now();
    if (!this.beaconCache || now - this.beaconCache.fetchedAt > BEACON_CACHE_TTL_MS) {
      const rows = await queryBeacons(this.env.DB, 0, 0, 100, '', true).catch(() => []);
      this.beaconCache = { fetchedAt: now, rows };
    }
    return this.beaconCache.rows
      .filter((b) => b.id !== excludeId)
      .map((b) => ({
        ...b,
        distance: haversineMeters(lat, lng, Number(b.lat) || 0, Number(b.lng) || 0),
      }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 60);
  }

  /** Doctors a socket may legally see, ordered by distance to the socket. */
  private visibleToSocket(ws: WebSocket, all: Presence[]): Presence[] {
    const meta = attachMeta(ws);
    const obsLat = meta?.lat;
    const obsLng = meta?.lng;
    const out: { p: Presence; d: number }[] = [];
    for (const p of all) {
      if (!this.visibleTo(obsLat, obsLng, p)) continue;
      out.push({ p, d: haversineMeters(obsLat ?? p.lat, obsLng ?? p.lng, p.lat, p.lng) });
    }
    out.sort((a, b) => a.d - b.d);
    return out.map((o) => o.p);
  }

  private visibleTo(obsLat: number | undefined, obsLng: number | undefined, p: Presence): boolean {
    if (p.broadcastVisibility === 'all') return true;
    if (obsLat === undefined || obsLng === undefined) return false;
    const dist = haversineMeters(obsLat, obsLng, p.lat, p.lng);
    return dist <= (p.beaconBroadcastRadiusKm || 5) * 1000;
  }

  private snapshot(lat: number, lng: number, radiusKm: number, exclude: string, global: boolean): any {
    const now = Date.now();
    const out: (Presence & { distance: number })[] = [];
    for (const p of this.users.values()) {
      if (p.id === exclude) continue;
      if (now - p.lastActive > TTL_SEC * 1000) continue;
      if (!this.visibleTo(lat, lng, p)) continue;
      const d = haversineMeters(lat, lng, p.lat, p.lng);
      if (!global && d > radiusKm * 1000) continue;
      out.push({ ...p, distance: d });
    }
    out.sort((a, b) => a.distance - b.distance);
    return {
      ok: true,
      doctors: out.slice(0, MAX_RESPONSE),
      scan_cache: 'ws',
      scan_cells: this.users.size,
      online: this.users.size,
      capacity: this.maxOnline,
    };
  }

  /** Broadcast a delta ONLY to active sockets EXCEPT `exceptUserId`. */
  private broadcastActive(msg: any, exceptUserId: string): void {
    const raw = JSON.stringify(msg);
    for (const ws of this.state.getWebSockets()) {
      const meta = attachMeta(ws);
      if (!meta || meta.state !== 'active' || meta.userId === exceptUserId) continue;
      if (msg.user && !this.visibleTo(meta.lat, meta.lng, msg.user as Presence)) continue;
      try {
        ws.send(raw);
      } catch {
        /* ignore */
      }
    }
  }

  private broadcastAllActive(msg: any): void {
    const raw = JSON.stringify(msg);
    for (const ws of this.state.getWebSockets()) {
      const meta = attachMeta(ws);
      if (!meta || meta.state !== 'active') continue;
      try {
        ws.send(raw);
      } catch {
        /* ignore */
      }
    }
  }

  private sendSafe(ws: WebSocket, payload: unknown): void {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      /* ignore */
    }
  }

  // -------------------------------------------------------------------------
  // Inbox (Level 3) — direct in-memory WS delivery when recipient is online
  // (0 D1 writes!), D1 persistence fallback ONLY when recipient is offline!
  // -------------------------------------------------------------------------
  private async deliverInteraction(body: any): Promise<boolean> {
    const type = typeof body?.type === 'string' ? body.type.slice(0, 10) : '';
    const toId = typeof body?.toDoctorId === 'string' ? body.toDoctorId : '';
    if (!type || !toId) return false;

    const item = {
      id: `it_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      type,
      fromDoctorId: str(body.fromDoctorId, 64),
      fromDoctorName: str(body.fromDoctorName, 48),
      fromAssistantName: str(body.fromAssistantName, 48),
      toDoctorId: toId,
      message: str(body.message, 500),
      timestamp: Date.now(),
    };

    // Fast path: if recipient is currently connected on an active WS, deliver in-memory
    // with ZERO D1 reads/writes (huge savings for Free Tier 100k D1 writes/day!).
    const targetSockets: WebSocket[] = [];
    for (const ws of this.state.getWebSockets()) {
      const meta = attachMeta(ws);
      if (meta?.state === 'active' && meta.userId === toId) {
        targetSockets.push(ws);
      }
    }

    if (targetSockets.length > 0) {
      const raw = JSON.stringify({ type: 'inbox:deliver', items: [item] });
      let delivered = false;
      for (const ws of targetSockets) {
        try {
          ws.send(raw);
          delivered = true;
        } catch {
          /* ignore */
        }
      }
      if (delivered) return true;
    }

    // Offline path (e.g. persistent beacon): persist to D1 inbox until recipient reconnects
    try {
      await this.env.DB.prepare(
        `INSERT INTO inbox (id, type, from_doctor_id, from_doctor_name, from_assistant_name, to_doctor_id, message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          item.id,
          item.type,
          item.fromDoctorId,
          item.fromDoctorName,
          item.fromAssistantName,
          item.toDoctorId,
          item.message,
          item.timestamp,
        )
        .run();
      return true;
    } catch {
      return false;
    }
  }

  private async pushInbox(ws: WebSocket, userId: string): Promise<void> {
    const { results } = await this.env.DB.prepare(
      `SELECT id, type, from_doctor_id, from_doctor_name, from_assistant_name, to_doctor_id, message, created_at
       FROM inbox WHERE to_doctor_id = ? ORDER BY created_at DESC LIMIT 50`,
    )
      .bind(userId)
      .all<InboxRow>()
      .catch(() => ({ results: [] } as any));
    if (results && results.length > 0) {
      this.sendSafe(ws, { type: 'inbox:deliver', items: results.map(rowToItem) });
      // Clear delivered offline inbox rows once pushed over WS
      await this.env.DB.prepare('DELETE FROM inbox WHERE to_doctor_id = ?')
        .bind(userId)
        .run()
        .catch(() => {});
    }
  }

  // -------------------------------------------------------------------------
  // Sanitization
  // -------------------------------------------------------------------------
  private sanitize(body: any): Presence | null {
    const id = str(body?.id, 64);
    if (!id) return null;
    const lat = num(body?.lat, -85, 85, 0);
    const lng = num(body?.lng, -180, 180, 0);
    if (!lat && !lng) return null;

    const sanitizeOp = (o: any): WireOperator => ({
      opId: typeof o?.opId === 'string' ? o.opId.slice(0, 40) : undefined,
      modelAsset: typeof o?.modelAsset === 'string' ? o.modelAsset.slice(0, 40) : undefined,
      modelKey: typeof o?.modelKey === 'string' ? o.modelKey.slice(0, 48) : undefined,
      dataUrl:
        typeof o?.dataUrl === 'string' && o.dataUrl.startsWith('data:image/')
          ? o.dataUrl.slice(0, 150000)
          : undefined,
      name: str(o?.name, 40, 'Unknown'),
      cnName: str(o?.cnName, 40, '未知'),
      color:
        typeof o?.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(o.color)
          ? o.color
          : '#00e5ff',
      masterySkill: str(o?.masterySkill, 60),
    });

    return {
      id,
      name: str(body?.name, 32, 'Doctor'),
      title: str(body?.title, 40, '罗德岛指挥官'),
      level: num(body?.level, 1, 180, 120),
      uid: str(body?.uid, 16, '--------'),
      server: str(body?.server, 16, 'CN_OFFICIAL'),
      assistant: sanitizeOp(body?.assistant),
      supportOperators: Array.isArray(body?.supportOperators)
        ? body.supportOperators.slice(0, 4).map((s: any) => ({
            operator: sanitizeOp(s?.operator),
            level: num(s?.level, 0, 120, 90),
            elite: num(s?.elite, 0, 3, 2),
            skillLevel: str(s?.skillLevel, 20, '专精 3'),
          }))
        : [],
      motto: str(body?.motto, 200),
      wantedClues: Array.isArray(body?.wantedClues)
        ? body.wantedClues.slice(0, 7).map((n: any) => num(n, 1, 7, 1))
        : [],
      extraClues: Array.isArray(body?.extraClues)
        ? body.extraClues.slice(0, 7).map((n: any) => num(n, 1, 7, 1))
        : [],
      lat,
      lng,
      isCamouflaged: !!body?.isCamouflaged,
      offsetRadiusMeters: num(body?.offsetRadiusMeters, 10, 5000, 300),
      beaconBroadcastRadiusKm: num(body?.beaconBroadcastRadiusKm, 0.1, 100, 5),
      broadcastVisibility: body?.broadcastVisibility === 'radius' ? 'radius' : 'all',
      lastActive: Date.now(),
      receivedSanityCount: num(body?.receivedSanityCount, 0, 99999, 0),
      isOnline: true,
    };
  }
}

interface InboxRow {
  id: string;
  type: string;
  from_doctor_id: string;
  from_doctor_name: string | null;
  from_assistant_name: string | null;
  to_doctor_id: string;
  message: string | null;
  created_at: number;
}

function rowToItem(r: InboxRow) {
  return {
    id: r.id,
    type: r.type,
    fromDoctorId: r.from_doctor_id,
    fromDoctorName: r.from_doctor_name || '',
    fromAssistantName: r.from_assistant_name || '',
    toDoctorId: r.to_doctor_id,
    message: r.message || '',
    timestamp: r.created_at,
  };
}

function num(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function str(v: unknown, maxLen: number, fallback = ''): string {
  return typeof v === 'string' ? v.slice(0, maxLen) : fallback;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
