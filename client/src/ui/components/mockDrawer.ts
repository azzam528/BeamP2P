import type { MockStatePreset } from '../../mock/presets.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';

/**
 * Panel terpisah untuk meninjau semua state UI dengan data mock (Phase 3).
 * Diberi penanda visual jelas agar tidak tertukar dengan alur produksi.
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
        className: 'text-[11px] font-semibold tracking-wider text-ink-subtle uppercase',
        text: title,
      }),
      el(
        'div',
        { className: 'flex flex-wrap gap-1.5' },
        ...items.map((preset) => {
          const isActive = preset.id === activePresetId;
          return el('button', {
            className: [
              'rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition-colors',
              isActive
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink',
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
        'flex min-h-[42px] w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-medium text-ink-muted transition-colors hover:text-ink',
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
      className: 'text-[11px] text-ink-subtle',
      text: isOpen ? 'Tutup' : 'Pilih state',
    }),
  );

  const content = isOpen
    ? el(
        'div',
        {
          className: 'space-y-3.5 border-t border-dashed border-line px-4 pt-3 pb-4',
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
        'mx-auto mt-6 w-full max-w-[540px] rounded-2xl border border-dashed border-line-strong bg-surface/75',
      attrs: { 'aria-label': 'Panel pratinjau state UI dengan data mock' },
    },
    toggleBtn,
    content,
  );
}
