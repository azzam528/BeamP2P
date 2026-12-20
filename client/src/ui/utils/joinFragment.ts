import { ROOM_CODE_PATTERN } from '../../config/protocol.ts';

/**
 * Membaca tautan QR berbentuk `https://<origin>/#join=042731` tepat satu kali,
 * kemudian menghapus fragment dengan `history.replaceState` sesuai PRD bagian 7.1.
 */
export function consumeJoinCodeFragment(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash;
  if (!hash || !hash.startsWith('#join=')) {
    return null;
  }

  const candidate = hash.slice('#join='.length).trim();
  // Hapus fragment segera agar tidak tertinggal di riwayat/address bar.
  const cleanUrl = `${window.location.pathname}${window.location.search}`;
  window.history.replaceState(null, '', cleanUrl);

  return ROOM_CODE_PATTERN.test(candidate) ? candidate : null;
}

/** Membentuk URL QR lokal dengan origin saat ini. */
export function buildJoinUrl(roomCode: string): string {
  const origin =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://beamp2p.local';
  return `${origin}/#join=${roomCode}`;
}
