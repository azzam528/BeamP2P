import { el } from '../dom.ts';
import { icons } from '../icons.ts';

/**
 * Ringkasan jujur batas janji zero-storage & koneksi langsung sesuai PRD bagian 1.
 */
export function createPrivacyNote(): HTMLElement {
  const summary = el(
    'summary',
    {
      className:
        'flex min-h-[40px] cursor-pointer list-none items-center justify-between gap-2 border-3 border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink shadow-[3px_3px_0_var(--shadow-color)] transition-colors hover:bg-accent-soft',
    },
    el(
      'span',
      { className: 'inline-flex items-center gap-2 font-semibold' },
      icons.lock('w-3.5 h-3.5 shrink-0'),
      el('span', { text: 'Tanpa akun & tanpa penyimpanan file di server' }),
    ),
    icons.chevronDown('w-3.5 h-3.5 shrink-0'),
  );

  const body = el(
    'div',
    {
      className:
        'mt-1.5 space-y-1.5 border-3 border-line bg-surface px-3.5 py-3 text-[12px] leading-relaxed text-ink-muted shadow-[3px_3px_0_var(--shadow-color)]',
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

  return el('details', { className: 'mt-3 w-full max-w-[540px]' }, summary, body);
}
