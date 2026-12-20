import type { DeviceProfile } from '../../config/deviceProfile.ts';
import {
  MAX_SENDER_BYTES,
  ROOM_CODE_LENGTH,
  ROOM_CODE_PATTERN,
} from '../../config/protocol.ts';
import type { FileSummary, SessionState } from '../../session/types.ts';
import { formatBinarySize } from '../../transfer/metrics.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';

export interface IdleViewCallbacks {
  readonly onPickFiles: (files: FileList | null) => void;
  readonly onClearFile: () => void;
  readonly onCreateRoom: () => void;
  readonly onJoinCodeChange: (raw: string) => void;
  readonly onJoinRoom: (code: string) => void;
  readonly onLimitChange: (bytes: number) => void;
}

function renderLocalNotice(state: SessionState): HTMLElement | null {
  if (!state.localNotice) return null;
  const toneClass =
    state.localNotice.tone === 'error'
      ? 'border-danger/20 bg-danger-soft text-danger'
      : state.localNotice.tone === 'warning'
        ? 'border-warning/20 bg-warning-soft text-warning'
        : 'border-accent/20 bg-accent-soft text-accent';

  return el(
    'div',
    {
      className: `flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px] leading-snug ${toneClass}`,
      attrs: { role: 'alert' },
    },
    icons.alert('mt-0.5 h-4 w-4 shrink-0'),
    el('span', { text: state.localNotice.message }),
  );
}

function renderSelectedFileCard(
  file: FileSummary,
  onClearFile: () => void,
): HTMLElement {
  return el(
    'div',
    {
      className:
        'flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-subtle/65 px-3.5 py-3',
    },
    el(
      'div',
      { className: 'flex min-w-0 items-center gap-3' },
      el(
        'div',
        {
          className:
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-accent',
        },
        icons.file('w-5 h-5'),
      ),
      el(
        'div',
        { className: 'min-w-0' },
        el('p', {
          className: 'truncate text-sm font-medium text-ink',
          text: file.name,
          attrs: { title: file.name },
        }),
        el('p', {
          className: 'mt-0.5 text-xs text-ink-muted tabular-nums',
          text: `${formatBinarySize(file.size)} · ${file.mime}`,
        }),
      ),
    ),
    el(
      'button',
      {
        className:
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-subtle transition-colors hover:bg-surface hover:text-ink',
        attrs: {
          type: 'button',
          'aria-label': `Hapus pilihan file ${file.name}`,
        },
        on: { click: onClearFile },
      },
      icons.close('w-4 h-4'),
    ),
  );
}

function renderLimitSelector(
  profile: DeviceProfile,
  selectedBytes: number,
  onChange: (bytes: number) => void,
): HTMLElement {
  const selectId = 'device-limit-select';
  const select = el(
    'select',
    {
      className:
        'rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-line-strong',
      attrs: { id: selectId },
      on: {
        change: (event) => {
          const target = event.target as HTMLSelectElement;
          const parsed = Number(target.value);
          if (Number.isFinite(parsed) && parsed > 0) {
            onChange(parsed);
          }
        },
      },
    },
    ...profile.limitOptions.map((opt) =>
      el('option', {
        text: opt.label,
        attrs: {
          value: String(opt.bytes),
          selected: opt.bytes === selectedBytes ? true : undefined,
        },
      }),
    ),
  );

  return el(
    'div',
    { className: 'flex items-center justify-between gap-2 pt-1' },
    el('label', {
      className: 'text-xs text-ink-subtle',
      text: `Batas terima (${profile.label})`,
      attrs: { for: selectId },
    }),
    select,
  );
}

function createSenderIdleView(
  state: SessionState,
  profile: DeviceProfile,
  callbacks: IdleViewCallbacks,
): HTMLElement {
  const fileInput = el('input', {
    className: 'sr-only',
    attrs: {
      type: 'file',
      id: 'beam-file-input',
      multiple: false,
      'aria-label': 'Pilih satu file untuk dikirim',
    },
    on: {
      change: () => {
        callbacks.onPickFiles(fileInput.files);
        fileInput.value = '';
      },
    },
  });

  const dropzone = el(
    'div',
    {
      className: [
        'group relative flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-10 text-center transition-all duration-150',
        state.selectedFile
          ? 'border-line bg-surface-subtle/40 py-6 hover:border-line-strong hover:bg-surface-subtle/70'
          : 'border-line-strong bg-surface-subtle/45 hover:border-accent/60 hover:bg-accent-soft/45',
      ].join(' '),
      attrs: {
        role: 'button',
        tabindex: 0,
        'aria-label': state.selectedFile
          ? 'Ganti file yang dipilih atau seret file baru ke sini'
          : 'Seret dan lepas satu file di sini, atau tekan Enter untuk memilih file',
      },
      on: {
        click: () => fileInput.click(),
        keydown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            fileInput.click();
          }
        },
        dragover: (event) => {
          event.preventDefault();
          dropzone.classList.add('border-accent', 'bg-accent-soft/70');
        },
        dragleave: () => {
          dropzone.classList.remove('border-accent', 'bg-accent-soft/70');
        },
        drop: (event) => {
          event.preventDefault();
          dropzone.classList.remove('border-accent', 'bg-accent-soft/70');
          callbacks.onPickFiles(event.dataTransfer?.files ?? null);
        },
      },
    },
    fileInput,
    el(
      'div',
      {
        className:
          'mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-surface text-ink-muted shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition-colors group-hover:border-accent/25 group-hover:text-accent',
      },
      icons.upload('w-5 h-5'),
    ),
    el('p', {
      className: 'text-sm font-medium text-ink',
      text: state.selectedFile
        ? 'Pilih file lain'
        : 'Seret satu file ke sini, atau pilih dari perangkat',
    }),
    el('p', {
      className: 'mt-1 text-xs text-ink-subtle',
      text: `Maks. ${formatBinarySize(MAX_SENDER_BYTES)} · 1 file per ruang · file 0 B didukung`,
    }),
  );

  const selectedCard = state.selectedFile
    ? renderSelectedFileCard(state.selectedFile, callbacks.onClearFile)
    : null;

  const createBtn = el(
    'button',
    {
      className: [
        'flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition-all duration-150',
        state.selectedFile
          ? 'bg-accent text-white shadow-button hover:bg-accent-hover active:scale-[0.995]'
          : 'cursor-not-allowed bg-surface-subtle text-ink-subtle',
      ].join(' '),
      attrs: {
        type: 'button',
        disabled: !state.selectedFile ? true : undefined,
      },
      on: { click: callbacks.onCreateRoom },
    },
    el('span', { text: 'Buat ruang' }),
    icons.arrowRight('w-4 h-4'),
  );

  return el(
    'div',
    { className: 'animate-view-enter space-y-5' },
    el(
      'div',
      { className: 'space-y-1' },
      el('h1', {
        className: 'text-[22px] font-semibold tracking-tight text-ink',
        text: 'Kirim file langsung',
      }),
      el('p', {
        className: 'text-sm leading-relaxed text-ink-muted',
        text: 'Bagikan kode enam digit atau pindai QR. Byte file dikirim langsung ke perangkat penerima.',
      }),
    ),
    dropzone,
    selectedCard,
    renderLocalNotice(state),
    createBtn,
    renderLimitSelector(profile, state.maxReceiverBytes, callbacks.onLimitChange),
  );
}

function createReceiverIdleView(
  state: SessionState,
  profile: DeviceProfile,
  callbacks: IdleViewCallbacks,
): HTMLElement {
  const isCodeComplete = ROOM_CODE_PATTERN.test(state.joinCodeInput);

  const joinBtn = el(
    'button',
    {
      className: [
        'flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition-all duration-150',
        isCodeComplete
          ? 'bg-accent text-white shadow-button hover:bg-accent-hover active:scale-[0.995]'
          : 'cursor-not-allowed bg-surface-subtle text-ink-subtle',
      ].join(' '),
      attrs: {
        type: 'submit',
        disabled: !isCodeComplete ? true : undefined,
      },
    },
    el('span', { text: 'Gabung ke ruang' }),
    icons.arrowRight('w-4 h-4'),
  );

  const codeInput = el('input', {
    className:
      'w-full rounded-2xl border border-line bg-surface-subtle/50 px-4 py-4 text-center font-mono text-[28px] font-semibold tracking-[0.28em] text-ink tabular-nums placeholder:text-ink-subtle/45 transition-colors hover:border-line-strong focus:border-accent focus:bg-surface',
    attrs: {
      type: 'text',
      id: 'beam-room-code-input',
      inputmode: 'numeric',
      autocomplete: 'one-time-code',
      maxlength: ROOM_CODE_LENGTH,
      placeholder: '000000',
      value: state.joinCodeInput,
      'aria-describedby': 'beam-room-code-hint',
      'aria-label': 'Kode ruang enam digit',
    },
    on: {
      input: () => {
        const cleaned = codeInput.value
          .replace(/[^0-9]/g, '')
          .slice(0, ROOM_CODE_LENGTH);
        if (codeInput.value !== cleaned) {
          codeInput.value = cleaned;
        }
        callbacks.onJoinCodeChange(cleaned);
        const valid = ROOM_CODE_PATTERN.test(cleaned);
        joinBtn.disabled = !valid;
        joinBtn.className = [
          'flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition-all duration-150',
          valid
            ? 'bg-accent text-white shadow-button hover:bg-accent-hover active:scale-[0.995]'
            : 'cursor-not-allowed bg-surface-subtle text-ink-subtle',
        ].join(' ');
      },
    },
  });

  const form = el(
    'form',
    {
      className: 'space-y-4',
      attrs: { novalidate: true },
      on: {
        submit: (event) => {
          event.preventDefault();
          callbacks.onJoinRoom(codeInput.value);
        },
      },
    },
    el(
      'div',
      { className: 'space-y-2' },
      el('label', {
        className: 'block text-xs font-medium text-ink-muted',
        text: 'Kode ruang enam digit',
        attrs: { for: 'beam-room-code-input' },
      }),
      codeInput,
      el('p', {
        className: 'text-center text-xs text-ink-subtle',
        text: 'Masukkan 6 angka persis seperti di layar pengirim, termasuk nol di depan.',
        attrs: { id: 'beam-room-code-hint' },
      }),
    ),
    renderLocalNotice(state),
    joinBtn,
  );

  return el(
    'div',
    { className: 'animate-view-enter space-y-5' },
    el(
      'div',
      { className: 'space-y-1' },
      el('h1', {
        className: 'text-[22px] font-semibold tracking-tight text-ink',
        text: 'Terima file',
      }),
      el('p', {
        className: 'text-sm leading-relaxed text-ink-muted',
        text: 'Masukkan kode dari perangkat pengirim, atau pindai QR dengan kamera perangkat Anda.',
      }),
    ),
    form,
    renderLimitSelector(profile, state.maxReceiverBytes, callbacks.onLimitChange),
  );
}

export function createIdleView(
  state: SessionState,
  profile: DeviceProfile,
  callbacks: IdleViewCallbacks,
): HTMLElement {
  return state.role === 'sender'
    ? createSenderIdleView(state, profile, callbacks)
    : createReceiverIdleView(state, profile, callbacks);
}
