import QRCode from 'qrcode';
import { el } from '../dom.ts';
import { buildJoinUrl } from '../utils/joinFragment.ts';

/**
 * Merender kode QR lokal dari paket `qrcode` (tanpa request API eksternal).
 * Berisi `https://<origin>/#join=<6-digit-code>` sesuai PRD bagian 7.1.
 */
export function createQrCodeElement(roomCode: string): HTMLElement {
  const url = buildJoinUrl(roomCode);
  const wrapper = el('div', {
    className:
      'relative flex h-[176px] w-[176px] items-center justify-center rounded-2xl border border-line bg-white p-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]',
  });

  const canvas = el('canvas', {
    className: 'h-full w-full rounded-lg',
    attrs: {
      role: 'img',
      'aria-label': `Kode QR untuk bergabung ke ruang ${roomCode.split('').join(' ')}`,
    },
  });
  wrapper.appendChild(canvas);

  void QRCode.toCanvas(canvas, url, {
    width: 156,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  }).catch(() => {
    wrapper.replaceChildren(
      el('p', {
        className: 'px-3 text-center text-xs text-ink-muted',
        text: 'QR gagal dibuat. Gunakan kode 6 digit di bawah.',
      }),
    );
  });

  return wrapper;
}
