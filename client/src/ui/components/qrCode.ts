import QRCode from 'qrcode';
import { ROOM_CODE_PATTERN } from '../../config/protocol.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';
import { buildJoinUrl } from '../utils/joinFragment.ts';

/**
 * Merender kode QR lokal dari paket `qrcode` (tanpa request API eksternal).
 * Hanya merender bila `roomCode` valid tepat 6 digit ASCII (PRD bagian 7.1).
 * Berisi `https://<origin>/#join=<6-digit-code>` dengan nol di depan tetap utuh.
 */
export function createQrCodeElement(roomCode: string): HTMLElement {
  const wrapper = el('div', {
    className:
      'relative flex h-[168px] w-[168px] items-center justify-center rounded-2xl border border-line bg-white p-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:h-[184px] sm:w-[184px]',
  });

  if (!ROOM_CODE_PATTERN.test(roomCode)) {
    wrapper.appendChild(
      el(
        'div',
        {
          className:
            'flex flex-col items-center gap-2 px-3 text-center text-ink-subtle',
          attrs: { role: 'status' },
        },
        icons.alert('h-5 w-5 text-warning'),
        el('p', {
          className: 'text-xs leading-snug',
          text: 'Kode ruang belum valid untuk membuat QR.',
        }),
      ),
    );
    return wrapper;
  }

  const url = buildJoinUrl(roomCode);
  const spokenCode = roomCode.split('').join(' ');

  const renderQr = (): void => {
    wrapper.setAttribute('aria-busy', 'true');

    const skeleton = el('div', {
      className:
        'qr-skeleton absolute inset-2.5 flex items-center justify-center rounded-lg',
      attrs: { 'aria-hidden': 'true' },
    });

    const canvas = el('canvas', {
      className: 'h-full w-full rounded-lg opacity-0 transition-opacity duration-200',
      attrs: {
        role: 'img',
        'aria-label': `Kode QR untuk bergabung ke ruang ${spokenCode}`,
      },
    });

    wrapper.replaceChildren(skeleton, canvas);

    void QRCode.toCanvas(canvas, url, {
      width: 164,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then(() => {
        skeleton.remove();
        canvas.classList.remove('opacity-0');
        wrapper.setAttribute('aria-busy', 'false');
      })
      .catch(() => {
        wrapper.setAttribute('aria-busy', 'false');
        const retryBtn = el(
          'button',
          {
            className:
              'mt-1 inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[11.5px] font-medium text-ink-muted transition-colors hover:border-line-strong hover:text-ink',
            attrs: { type: 'button' },
            on: { click: renderQr },
          },
          icons.refresh('h-3 w-3'),
          el('span', { text: 'Coba lagi' }),
        );
        wrapper.replaceChildren(
          el(
            'div',
            {
              className:
                'flex flex-col items-center gap-1.5 px-3 text-center text-ink-muted',
              attrs: { role: 'alert' },
            },
            icons.alert('h-5 w-5 text-warning'),
            el('p', {
              className: 'text-[11.5px] leading-snug',
              text: 'QR gagal dibuat. Gunakan kode 6 digit di bawah.',
            }),
            retryBtn,
          ),
        );
      });
  };

  renderQr();
  return wrapper;
}
