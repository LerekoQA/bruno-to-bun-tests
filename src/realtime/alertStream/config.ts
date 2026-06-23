export const POLL_INTERVAL_MS = 500;
export const OVERLAP_WINDOW_MS = 2_500;
export const DEDUP_TTL_SECONDS = 60;
export const STREAM_KEY = "alerts:stream";
export const STREAM_MAX_LEN = 10_000;
export const XREAD_BLOCK_MS = 5_000;
// Whole-batch delivery attempts before the reader falls back to per-row isolation
export const MAX_BATCH_ATTEMPTS = 2;
