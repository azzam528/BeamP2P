import type { SessionPhase } from '../../session/types.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';

export interface WindowFrameOptions {
  readonly phase: SessionPhase;
  readonly isMockMode: boolean;
  readonly footerNote?: HTMLElement | null;
}

/**
 * Bingkai jendela desktop retro "BeamP2P.exe".
 * Tidak menampilkan tombol tutup/minimize/maximize palsu — hanya ikon disket,
 * judul aplikasi, dan aksen garis diagonal dekoratif sesuai referensi visual.
 */
export function createWindowFrame(
  options: WindowFrameOptions,
  ...children: (Node | string | null | undefined | false)[]
): HTMLElement {
  const titleBar = el(
    'div',
    { className: 'pixel-titlebar' },
    el(
      'div',
      { className: 'flex min-w-0 items-center gap-2.5' },
      icons.floppyDisk('w-5 h-5'),
      el('span', {
        className: 'font-pixel truncate text-[13px] tracking-wide text-white sm:text-[14px]',
        text: 'BeamP2P.exe',
      }),
      options.isMockMode
        ? el('span', {
            className:
              'border-2 border-line bg-butter px-1.5 py-0.5 font-pixel text-[9px] font-bold text-navy uppercase',
            text: 'MOCK',
          })
        : null,
    ),
    el('div', {
      className: 'pixel-titlebar-stripes',
      attrs: { 'aria-hidden': 'true' },
    }),
  );

  const body = el('div', { className: 'pixel-window-body' }, ...children);

  const footerLabel = options.isMockMode
    ? 'Langsung antarperangkat · Simulasi lokal'
    : 'Langsung antarperangkat';

  const statusTag =
    options.phase === 'transferring'
      ? 'DTLS aktif'
      : options.phase === 'completed'
        ? 'Selesai'
        : options.phase === 'error' || options.phase === 'cancelled'
          ? 'Berhenti'
          : 'WebRTC v1';

  const footer = el(
    'div',
    { className: 'pixel-window-footer' },
    el(
      'span',
      { className: 'inline-flex min-w-0 items-center gap-1.5 text-[11.5px] font-medium' },
      icons.lock('w-3.5 h-3.5'),
      el('span', { className: 'truncate', text: footerLabel }),
    ),
    el('span', {
      className: 'font-pixel shrink-0 text-[9.5px] tracking-wider text-ink-subtle uppercase',
      text: statusTag,
    }),
  );

  return el(
    'section',
    {
      className: 'pixel-window',
      attrs: { 'aria-label': 'Area transfer file BeamP2P' },
    },
    titleBar,
    body,
    footer,
  );
}
