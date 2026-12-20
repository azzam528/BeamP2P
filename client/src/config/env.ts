export interface AppEnv {
  readonly wsUrl: string;
  readonly stunUrl: string;
}

const DEFAULT_STUN_URL = 'stun:stun.l.google.com:19302';

/**
 * Resolusi konfigurasi runtime tanpa menyematkan kredensial atau rahasia.
 * Pada Phase 3 belum ada koneksi otomatis ke WebSocket backend.
 */
export function resolveEnv(): AppEnv {
  const configuredWs = import.meta.env.VITE_WS_URL?.trim();
  const configuredStun = import.meta.env.VITE_STUN_URL?.trim();

  let wsUrl: string;
  if (configuredWs && configuredWs.length > 0) {
    wsUrl = configuredWs;
  } else if (typeof window !== 'undefined') {
    const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    wsUrl = `${scheme}//${window.location.host}/ws`;
  } else {
    wsUrl = 'ws://127.0.0.1:5173/ws';
  }

  return {
    wsUrl,
    stunUrl: configuredStun && configuredStun.length > 0 ? configuredStun : DEFAULT_STUN_URL,
  };
}
