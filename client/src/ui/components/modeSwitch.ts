import type { PeerRole } from '../../session/types.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';

/**
 * Segmented control aksesibel (role="tablist") untuk berpindah antara
 * mode Kirim (sender) dan Terima (receiver).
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
        className: [
          'flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-medium transition-all duration-150',
          isSelected
            ? 'bg-surface text-ink shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
            : 'text-ink-muted hover:text-ink',
        ].join(' '),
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
      className:
        'flex items-center gap-1 rounded-xl border border-line bg-surface-subtle p-1',
      attrs: { role: 'tablist', 'aria-label': 'Pilih mode transfer' },
    },
    buildTab('sender', 'Kirim', icons.sendArrow('w-4 h-4')),
    buildTab('receiver', 'Terima', icons.inboxArrow('w-4 h-4')),
  );
}
