import type { SessionPhase } from '../../session/types.ts';
import { el } from '../dom.ts';

interface StepDef {
  readonly label: string;
  readonly phases: ReadonlyArray<SessionPhase>;
}

const STEPS: ReadonlyArray<StepDef> = [
  { label: 'Ruang', phases: ['waiting'] },
  { label: 'Koneksi', phases: ['connecting'] },
  { label: 'Izin', phases: ['handshaking', 'waiting_approval'] },
  { label: 'Transfer', phases: ['transferring', 'completed'] },
];

function stepIndexFor(phase: SessionPhase): number {
  return STEPS.findIndex((s) => s.phases.includes(phase));
}

/**
 * Indikator progres tahap bergaya blok pixel untuk alur aktif.
 */
export function createFlowStepper(phase: SessionPhase): HTMLElement {
  const activeIndex = stepIndexFor(phase);
  if (activeIndex < 0) {
    return el('div');
  }

  return el(
    'nav',
    {
      className: 'mb-4 grid grid-cols-4 gap-1.5',
      attrs: { 'aria-label': 'Tahap sesi transfer' },
    },
    ...STEPS.map((step, index) => {
      const isDone = index < activeIndex || phase === 'completed';
      const isCurrent = index === activeIndex && phase !== 'completed';
      const barClass = isDone
        ? 'bg-[#8ED36A]'
        : isCurrent
          ? 'bg-[#FFD54A]'
          : 'bg-surface-subtle';
      const labelClass =
        isDone || isCurrent ? 'text-ink font-bold' : 'text-ink-subtle';

      const statusLabel = isDone
        ? 'selesai'
        : isCurrent
          ? 'tahap saat ini'
          : 'belum dimulai';

      return el(
        'div',
        {
          className: 'flex min-w-0 flex-col gap-1',
          attrs: { 'aria-current': isCurrent ? 'step' : undefined },
        },
        el('div', {
          className: `h-2.5 w-full border-2 border-line ${barClass}`,
          attrs: { 'aria-hidden': 'true' },
        }),
        el(
          'span',
          {
            className: `font-pixel truncate text-center text-[9.5px] uppercase ${labelClass}`,
          },
          step.label,
          el('span', {
            className: 'sr-only',
            text: ` (${statusLabel})`,
          }),
        ),
      );
    }),
  );
}
