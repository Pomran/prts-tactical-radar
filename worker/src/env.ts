/**
 * PRTS Tactical Radar — Worker environment bindings.
 * Shared by the entry Worker (index.ts) and the PresenceCoordinator Durable Object.
 */
export interface Env {
  /** Legacy KV presence buckets — kept for backward-compatible reads only. */
  RADAR_KV: KVNamespace;
  /** Presence Durable Object namespace (single "global" instance). */
  PRESENCE: DurableObjectNamespace;
  /** D1 for Level 2/3 persistence: user profiles, last-seen, inbox. */
  DB: D1Database;
  /** Optional Cloudflare R2 bucket storing 3D GLB models & WebP portraits (models/*.glb). */
  MODELS_BUCKET?: R2Bucket;
  /** Gaode (AMap) WebService REST API key. Set via Secret (production) or .dev.vars (local). */
  GAODE_KEY?: string;
  /** Max concurrent active online doctors in the single DO (default: 800 for Free Tier safety). */
  MAX_ONLINE_DOCTORS?: string;
  /** Max FIFO waiting queue slots when radar reaches capacity (default: 400). */
  MAX_QUEUE_SLOTS?: string;
}
