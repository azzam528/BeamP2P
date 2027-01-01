import { el } from '../dom.ts';
import { icons } from '../icons.ts';
import { createWingedEnvelopeLogo } from '../pixelArt/sprites.ts';
import type { BeamTheme } from '../utils/theme.ts';

export const GITHUB_REPO_URL = 'https://github.com/zamabd/BeamP2P';

export interface HeaderOptions {
  readonly isMockMode?: boolean;
  readonly theme?: BeamTheme;
  readonly onOpenHelp?: () => void;
  readonly onToggleTheme?: () => void;
}

/**
 * Top bar retro desktop minimalis:
 * - Kiri: logo amplop bersayap pixel + wordmark BeamP2P
 * - Kanan: Cara pakai, tombol tema (siang/malam), dan tautan GitHub
 */
export function createHeader(
  onLogoClick: () => void,
  options?: HeaderOptions,
): HTMLElement {
  const theme: BeamTheme = options?.theme ?? 'day';
  const isNight = theme === 'night';

  const logoBtn = el(
    'button',
    {
      className:
        'group inline-flex min-h-[42px] items-center gap-2.5 py-1 pr-2 text-left transition-transform active:translate-y-[1px]',
      attrs: {
        type: 'button',
        'aria-label': 'BeamP2P — Kembali ke halaman awal',
      },
      on: { click: onLogoClick },
    },
    createWingedEnvelopeLogo('h-5 w-10 sm:h-6 sm:w-12 pixel-art shrink-0 transition-transform group-hover:-translate-y-[1px]'),
    el('span', {
      className:
        'font-display text-[18px] leading-none font-bold tracking-tight whitespace-nowrap sm:text-[26px]',
      text: 'BeamP2P',
    }),
  );

  const helpBtn = el(
    'button',
    {
      className: 'pixel-nav-link',
      attrs: {
        type: 'button',
        'data-open-help': 'true',
      },
      on: {
        click: () => options?.onOpenHelp?.(),
      },
    },
    el('span', { text: 'Cara pakai' }),
  );

  const themeBtn = el(
    'button',
    {
      className: 'pixel-theme-btn',
      attrs: {
        type: 'button',
        'aria-label': isNight
          ? 'Ganti ke mode siang'
          : 'Ganti ke mode malam',
        'aria-pressed': String(isNight),
        'data-theme-toggle': 'true',
        title: isNight ? 'Mode siang' : 'Mode malam',
      },
      on: {
        click: () => options?.onToggleTheme?.(),
      },
    },
    isNight ? icons.sun('h-4 w-4') : icons.moon('h-4 w-4'),
  );

  const githubLink = el(
    'a',
    {
      className: 'pixel-nav-link',
      attrs: {
        href: GITHUB_REPO_URL,
        target: '_blank',
        rel: 'noopener noreferrer',
        'aria-label': 'GitHub BeamP2P (buka di tab baru)',
      },
    },
    el('span', { text: 'GitHub' }),
    icons.externalLink('hidden h-3.5 w-3.5 sm:inline-block'),
  );

  return el(
    'header',
    {
      className: 'pixel-topbar relative z-20 w-full',
    },
    el(
      'div',
      {
        className:
          'mx-auto flex min-h-[56px] w-full max-w-[1440px] items-center justify-between gap-2 px-3 sm:px-6',
      },
      logoBtn,
      el(
        'nav',
        {
          className: 'flex items-center gap-1 sm:gap-2',
          attrs: { 'aria-label': 'Navigasi utama' },
        },
        helpBtn,
        themeBtn,
        githubLink,
      ),
    ),
  );
}
