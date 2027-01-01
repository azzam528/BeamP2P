import type { PeerRole } from '../../session/types.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';

/**
 * Tab folder desktop retro (role="tablist") untuk berpindah antara
 * mode Kirim (sender) dan Terima (receiver) dengan navigasi keyboard penuh.
 */
export function createModeSwitch(
  activeRole: PeerRole,
  onChange: (role: PeerRole) => void,
): HTMLElement {
  const buildTab = (role: PeerRole, label: string, icon: SVGElement) => {
    const isSelected = activeRole === role;
    return el(
      'button',
      {
        className: 'pixel-tab',
        attrs: {
          type: 'button',
          role: 'tab',
          'aria-selected': String(isSelected),
          tabindex: isSelected ? 0 : -1,
        },
        on: {
          click: () => onChange(role),
          keydown: (event) => {
            if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
              event.preventDefault();
              onChange(role === 'sender' ? 'receiver' : 'sender');
            } else if (event.key === 'Home') {
              event.preventDefault();
              onChange('sender');
            } else if (event.key === 'End') {
              event.preventDefault();
              onChange('receiver');
            }
          },
        },
      },
      icon,
      el('span', { text: label }),
    );
  };

  return el(
    'div',
    {
      className: 'pixel-tablist',
      attrs: { role: 'tablist', 'aria-label': 'Pilih mode transfer' },
    },
    buildTab('sender', 'Kirim', icons.arrowRight('w-4 h-4')),
    buildTab('receiver', 'Terima', icons.arrowLeft('w-4 h-4')),
  );
}
