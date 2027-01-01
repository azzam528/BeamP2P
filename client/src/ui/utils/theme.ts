export type BeamTheme = 'day' | 'night';

/**
 * Hanya menyimpan satu kunci preferensi tampilan (`'day' | 'night'`).
 * Tidak ada informasi file, kode ruang, maupun data sesi yang pernah disimpan.
 */
const THEME_STORAGE_KEY = 'beamp2p-theme';

function isValidTheme(value: unknown): value is BeamTheme {
  return value === 'day' || value === 'night';
}

export function readStoredTheme(): BeamTheme | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isValidTheme(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function resolveInitialTheme(): BeamTheme {
  const stored = readStoredTheme();
  if (stored) return stored;

  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'night';
  }
  return 'day';
}

export function applyTheme(theme: BeamTheme): void {
  const safeTheme: BeamTheme = isValidTheme(theme) ? theme : 'day';
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.setAttribute('data-theme', safeTheme);
  }
}

export function saveTheme(theme: BeamTheme): void {
  const safeTheme: BeamTheme = isValidTheme(theme) ? theme : 'day';
  applyTheme(safeTheme);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(THEME_STORAGE_KEY, safeTheme);
    }
  } catch {
    // Abaikan jika browser membatasi storage lokal (mode privat ketat).
  }
}

export function toggleTheme(current: BeamTheme): BeamTheme {
  const next: BeamTheme = current === 'day' ? 'night' : 'day';
  saveTheme(next);
  return next;
}

export function initSceneVisibilityPause(): () => void {
  if (typeof document === 'undefined') {
    return () => undefined;
  }
  const sync = (): void => {
    document.documentElement.setAttribute(
      'data-page-hidden',
      document.hidden ? 'true' : 'false',
    );
  };
  sync();
  document.addEventListener('visibilitychange', sync);
  return () => {
    document.removeEventListener('visibilitychange', sync);
  };
}
