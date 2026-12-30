import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Token-bucket pacer sisi pengujian untuk menghormati rate limiter backend
 * tanpa menonaktifkan atau melemahkan perlindungan server.
 *
 * Referensi `server/internal/websocket/limits.go`:
 * - create: 10/menit (1 token tiap 6.000 ms), kapasitas burst 5
 * - join  : 30/menit (1 token tiap 2.000 ms), kapasitas burst 10
 *
 * Karena pada Compose lokal `BEAM_TRUSTED_PROXY` sengaja tidak disetel,
 * semua browser di balik Nginx berbagi satu kuota IP.
 *
 * State bucket disimpan di file sementara OS (`tmpdir`) agar tetap akurat
 * meskipun Playwright me-restart proses worker setelah suatu tes gagal
 * atau saat pengguna menjalankan suite berulang dalam waktu singkat.
 */
interface BucketState {
  tokens: number;
  lastRefillMs: number;
}

interface PersistedBuckets {
  create: BucketState;
  join: BucketState;
}

const STATE_FILE = join(tmpdir(), 'beamp2p-e2e-rate-limit.json');

const CREATE_CONFIG = { capacity: 4, refillIntervalMs: 6_200 } as const;
const JOIN_CONFIG = { capacity: 8, refillIntervalMs: 2_100 } as const;

function defaultState(now: number): PersistedBuckets {
  return {
    create: { tokens: CREATE_CONFIG.capacity, lastRefillMs: now },
    join: { tokens: JOIN_CONFIG.capacity, lastRefillMs: now },
  };
}

async function loadState(now: number): Promise<PersistedBuckets> {
  try {
    const raw = await readFile(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedBuckets>;
    const createValid =
      parsed.create &&
      typeof parsed.create.tokens === 'number' &&
      typeof parsed.create.lastRefillMs === 'number';
    const joinValid =
      parsed.join &&
      typeof parsed.join.tokens === 'number' &&
      typeof parsed.join.lastRefillMs === 'number';
    if (createValid && joinValid) {
      return {
        create: parsed.create!,
        join: parsed.join!,
      };
    }
  } catch {
    // File belum ada atau tidak valid — mulai dari kapasitas awal konservatif.
  }
  return defaultState(now);
}

async function saveState(state: PersistedBuckets): Promise<void> {
  try {
    await writeFile(STATE_FILE, JSON.stringify(state), 'utf8');
  } catch {
    // Gagal menyimpan state lokal tidak boleh menghentikan pengujian.
  }
}

async function acquireSlot(
  key: keyof PersistedBuckets,
  config: { readonly capacity: number; readonly refillIntervalMs: number },
): Promise<void> {
  while (true) {
    const now = Date.now();
    const state = await loadState(now);
    const bucket = state[key];

    const elapsed = Math.max(0, now - bucket.lastRefillMs);
    if (elapsed > 0) {
      const refilled = elapsed / config.refillIntervalMs;
      bucket.tokens = Math.min(config.capacity, bucket.tokens + refilled);
      bucket.lastRefillMs = now;
    }

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      await saveState(state);
      return;
    }

    await saveState(state);
    const waitMs = Math.ceil((1 - bucket.tokens) * config.refillIntervalMs);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, waitMs);
    });
  }
}

/** Menunggu slot kuota `create` sebelum membuat room baru. */
export async function acquireCreateSlot(): Promise<void> {
  await acquireSlot('create', CREATE_CONFIG);
}

/** Menunggu slot kuota `join` sebelum bergabung ke room. */
export async function acquireJoinSlot(): Promise<void> {
  await acquireSlot('join', JOIN_CONFIG);
}
