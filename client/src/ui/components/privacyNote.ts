import { el } from '../dom.ts';
import { icons } from '../icons.ts';

/**
 * Ringkasan jujur batas janji zero-storage & koneksi langsung sesuai PRD bagian 1.
 * Ditampilkan secara ringkas agar tidak memenuhi layar, namun tetap mudah dibaca
 * sebelum pengguna membuat ruang.
 */
export function createPrivacyNote(): HTMLElement {
  const summary = el(
    'summary',
    {
      className:
        'flex min-h-[40px] cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink',
    },
    el(
      'span',
      { className: 'inline-flex items-center gap-1.5 font-medium' },
      icons.lock('w-3.5 h-3.5 text-ink-subtle'),
      el('span', { text: 'Tanpa akun & tanpa penyimpanan file di server' }),
    ),
    icons.chevronDown('w-3.5 h-3.5 text-ink-subtle'),
  );

  const body = el(
    'div',
    {
      className:
        'mt-1 space-y-1.5 rounded-xl border border-line bg-surface px-3.5 py-3 text-[12px] leading-relaxed text-ink-muted',
    },
    el('p', {
      text: 'File dikirim langsung antar browser melalui WebRTC DataChannel (DTLS) tanpa diunggah ke server.',
    }),
    el('p', {
      text: 'Signaling memproses alamat jaringan dan SDP secara sementara. Google STUN melihat alamat sumber permintaan, dan kedua perangkat dapat mengetahui alamat jaringan satu sama lain.',
    }),
    el('p', {
      text: 'Tanpa server relay (TURN) pada versi MVP, sebagian jaringan dengan NAT ketat mungkin gagal tersambung.',
    }),
  );

  return el('details', { className: 'mt-4' }, summary, body);
}
