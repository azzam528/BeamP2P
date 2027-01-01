import QRCode from 'qrcode';
import { ROOM_CODE_PATTERN } from '../../config/protocol.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';
import { buildJoinUrl } from '../utils/joinFragment.ts';

/**
 * Merender kode QR lokal dari paket `qrcode` (tanpa request API eksternal)
 * dalam bingkai pixel berbatas tegas dengan quiet zone putih untuk keterbacaan tinggi.
 */
export function createQrCodeElement(roomCode: string): HTMLElement {
  const wrapper = el('div', {
    className:
      'relative flex h-[172px] w-[172px] items-center justify-center border-3 border-[#171B4B] bg-white p-2.5 shadow-[4px_4px_0_var(--shadow-color)] sm:h-[188px] sm:w-[188px]',
  });

  if (!ROOM_CODE_PATTERN.test(roomCode)) {
    wrapper.appendChild(
      el(
        'div',
        {
          className:
            'flex flex-col items-center gap-2 px-3 text-center text-[#171B4B]',
          attrs: { role: 'status' },
        },
        icons.alert('h-5 w-5 text-[#cf722d]'),
        el('p', {
          className: 'text-xs leading-snug font-medium',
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
      className: 'qr-skeleton absolute inset-2.5 flex items-center justify-center',
      attrs: { 'aria-hidden': 'true' },
    });

    const canvas = el('canvas', {
      className: 'pixel-art h-full w-full opacity-0 transition-opacity duration-200',
      attrs: {
        role: 'img',
        'aria-label': `Kode QR untuk bergabung ke ruang ${spokenCode}`,
      },
    });

    wrapper.replaceChildren(skeleton, canvas);

    void QRCode.toCanvas(canvas, url, {
      width: 168,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#171b4b',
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
            className: 'pixel-btn pixel-btn-secondary mt-1 min-h-[34px] px-2.5 py-1 text-xs',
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
                'flex flex-col items-center gap-1.5 px-3 text-center text-[#171B4B]',
              attrs: { role: 'alert' },
            },
            icons.alert('h-5 w-5 text-[#cf722d]'),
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
