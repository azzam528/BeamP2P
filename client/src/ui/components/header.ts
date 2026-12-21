import { el } from '../dom.ts';
import { icons } from '../icons.ts';

export interface HeaderOptions {
  readonly isMockMode?: boolean;
}

/**
 * Header minimalis dengan identitas BeamP2P dan badge status arsitektur.
 * Parameter `options` bersifat opsional agar kompatibel dengan controller lama
 * serta siap menerima `isMockMode: false` saat integrasi WebSocket selesai.
 */
export function createHeader(
  onLogoClick: () => void,
  options?: HeaderOptions,
): HTMLElement {
  const isMockMode = options?.isMockMode ?? true;

  const logoBtn = el(
    'button',
    {
      className:
        'group inline-flex min-h-[44px] items-center gap-2.5 rounded-xl py-1 pr-2 text-left transition-colors',
      attrs: {
        type: 'button',
        'aria-label': 'BeamP2P — Kembali ke halaman awal',
      },
      on: { click: onLogoClick },
    },
    el(
      'span',
      {
        className:
          'flex h-9 w-9 items-center justify-center rounded-xl bg-ink text-white shadow-button transition-transform duration-200 group-hover:scale-[1.03]',
      },
      icons.brand('w-[18px] h-[18px]'),
    ),
    el(
      'span',
      { className: 'flex flex-col leading-none' },
      el('span', {
        className: 'text-[15px] font-semibold tracking-tight text-ink',
        text: 'BeamP2P',
      }),
      el('span', {
        className: 'mt-0.5 text-[11px] font-medium text-ink-subtle',
        text: 'Transfer langsung',
      }),
    ),
  );

  const badge = el(
    'div',
    {
      className:
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface/90 px-3 py-1 text-[11.5px] font-medium text-ink-muted',
      attrs: {
        title: isMockMode
          ? 'Mode pratinjau UI menggunakan data mock lokal'
          : 'Sesi langsung melalui WebSocket signaling & WebRTC DataChannel',
      },
    },
    el('span', {
      className: isMockMode
        ? 'h-1.5 w-1.5 rounded-full bg-warning'
        : 'h-1.5 w-1.5 rounded-full bg-accent',
      attrs: { 'aria-hidden': 'true' },
    }),
    el('span', { text: isMockMode ? 'Pratinjau Mock' : 'Signaling v1' }),
  );

  return el(
    'header',
    {
      className:
        'mx-auto flex w-full max-w-[540px] items-center justify-between gap-3 px-4 pt-6 pb-4 sm:px-0 sm:pt-10',
    },
    logoBtn,
    badge,
  );
}
