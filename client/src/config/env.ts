export const DEFAULT_STUN_URL = 'stun:stun.l.google.com:19302' as const;

export interface AppEnv {
  readonly wsUrl: string;
  readonly stunUrl: string;
  readonly mockMode: boolean;
}

export function resolveEnv(): AppEnv {
  const env = import.meta.env;
  const local = 'ws://127.0.0.1:8080/ws';
  const fallback = env.DEV || typeof window === 'undefined'
    ? local
    : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws`;

  return {
    wsUrl: env.VITE_WS_URL?.trim() || fallback,
    stunUrl: env.VITE_STUN_URL?.trim() || DEFAULT_STUN_URL,
    mockMode: env.VITE_MOCK_MODE === 'true',
  };
}
