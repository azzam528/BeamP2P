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
 * Indikator progres tahap ringkas untuk alur aktif (bukan clutter saat Idle).
 */
export function createFlowStepper(phase: SessionPhase): HTMLElement {
  const activeIndex = stepIndexFor(phase);
  if (activeIndex < 0) {
    return el('div');
  }

  return el(
    'nav',
    {
      className: 'mb-6 flex items-center gap-2',
      attrs: { 'aria-label': 'Tahap sesi transfer' },
    },
    ...STEPS.map((step, index) => {
      const isDone = index < activeIndex || phase === 'completed';
      const isCurrent = index === activeIndex && phase !== 'completed';
      const barClass = isDone
        ? 'bg-accent'
        : isCurrent
          ? 'bg-accent/55'
          : 'bg-line';
      const labelClass = isDone || isCurrent ? 'text-ink-muted' : 'text-ink-subtle';

      const statusLabel = isDone
        ? 'selesai'
        : isCurrent
          ? 'tahap saat ini'
          : 'belum dimulai';

      return el(
        'div',
        {
          className: 'flex flex-1 flex-col gap-1.5',
          attrs: { 'aria-current': isCurrent ? 'step' : undefined },
        },
        el('div', {
          className: `h-1 w-full rounded-full transition-colors duration-300 ${barClass}`,
          attrs: { 'aria-hidden': 'true' },
        }),
        el(
          'span',
          {
            className: `text-[11px] font-medium ${labelClass}`,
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
