import type { MockStatePreset } from '../../mock/presets.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';

/**
 * Panel terpisah untuk meninjau semua state UI dengan data mock (hanya saat VITE_MOCK_MODE=true).
 */
export function createMockDrawer(
  presets: ReadonlyArray<MockStatePreset>,
  activePresetId: string | null,
  isOpen: boolean,
  onToggleOpen: () => void,
  onSelectPreset: (preset: MockStatePreset) => void,
): HTMLElement {
  const senderPresets = presets.filter((p) => p.role === 'sender');
  const receiverPresets = presets.filter((p) => p.role === 'receiver');

  const renderGroup = (title: string, items: ReadonlyArray<MockStatePreset>) =>
    el(
      'div',
      { className: 'space-y-2' },
      el('p', {
        className: 'font-pixel text-[10px] tracking-wider text-ink-subtle uppercase',
        text: title,
      }),
      el(
        'div',
        { className: 'flex flex-wrap gap-1.5' },
        ...items.map((preset) => {
          const isActive = preset.id === activePresetId;
          return el('button', {
            className: [
              'border-2 border-line px-2.5 py-1 text-[11px] font-semibold transition-colors',
              isActive
                ? 'bg-butter text-navy shadow-[2px_2px_0_var(--shadow-color)]'
                : 'bg-surface text-ink-muted hover:bg-accent-soft hover:text-ink',
            ].join(' '),
            text: preset.label,
            attrs: {
              type: 'button',
              'aria-pressed': String(isActive),
            },
            on: { click: () => onSelectPreset(preset) },
          });
        }),
      ),
    );

  const contentId = 'mock-preview-drawer-content';

  const toggleBtn = el(
    'button',
    {
      className:
        'flex min-h-[42px] w-full items-center justify-between gap-2 px-4 py-2 text-left text-xs font-semibold text-ink hover:bg-accent-soft',
      attrs: {
        type: 'button',
        'aria-expanded': String(isOpen),
        'aria-controls': isOpen ? contentId : undefined,
      },
      on: { click: onToggleOpen },
    },
    el(
      'span',
      { className: 'inline-flex items-center gap-2' },
      icons.sliders('w-3.5 h-3.5'),
      el('span', { text: 'Panel Pratinjau UI · Data Mock' }),
    ),
    el('span', {
      className: 'font-pixel text-[10px] text-ink-subtle uppercase',
      text: isOpen ? 'Tutup' : 'Pilih state',
    }),
  );

  const content = isOpen
    ? el(
        'div',
        {
          className: 'space-y-3 border-t-3 border-dashed border-line px-4 pt-3 pb-4',
          attrs: { id: contentId },
        },
        el('p', {
          className: 'text-[11.5px] leading-relaxed text-ink-subtle',
          text: 'Hanya untuk meninjau tampilan setiap tahap PRD tanpa koneksi backend atau WebRTC nyata. Modul ini terpisah dari logika produksi di client/src/mock/.',
        }),
        renderGroup('Alur Kirim (Sender)', senderPresets),
        renderGroup('Alur Terima (Receiver)', receiverPresets),
      )
    : null;

  return el(
    'aside',
    {
      className:
        'mt-3 w-full max-w-[540px] border-3 border-dashed border-line bg-surface shadow-[4px_4px_0_var(--shadow-color)]',
      attrs: { 'aria-label': 'Panel pratinjau state UI dengan data mock' },
    },
    toggleBtn,
    content,
  );
}
