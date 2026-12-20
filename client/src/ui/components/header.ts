import { el } from '../dom.ts';
import { icons } from '../icons.ts';

/**
 * Header minimalis dengan identitas BeamP2P dan badge status arsitektur.
 */
export function createHeader(onLogoClick: () => void): HTMLElement {
  const logoBtn = el(
    'button',
    {
      className:
        'group inline-flex items-center gap-2.5 rounded-xl py-1 pr-2 text-left transition-colors',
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
        'inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/90 px-3 py-1 text-[11.5px] font-medium text-ink-muted',
      attrs: {
        title: 'Fase 3: pratinjau UI menggunakan data mock lokal',
      },
    },
    el('span', {
      className: 'h-1.5 w-1.5 rounded-full bg-warning',
      attrs: { 'aria-hidden': 'true' },
    }),
    el('span', { text: 'Pratinjau Mock' }),
  );

  return el(
    'header',
    {
      className:
        'mx-auto flex w-full max-w-[540px] items-center justify-between px-4 pt-6 pb-4 sm:px-0 sm:pt-10',
    },
    logoBtn,
    badge,
  );
}
