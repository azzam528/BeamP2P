import type { DeviceProfile } from '../../config/deviceProfile.ts';
import {
  MAX_SENDER_BYTES,
  ROOM_CODE_LENGTH,
  ROOM_CODE_PATTERN,
} from '../../config/protocol.ts';
import type { FileSummary, SessionState } from '../../session/types.ts';
import { sanitizeMimeType } from '../../transfer/metadata.ts';
import { formatBinarySize } from '../../transfer/metrics.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';
import { getSafeDisplayFilename } from '../utils/transferFormat.ts';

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
  const safeName = getSafeDisplayFilename(file.name);
  const safeMime = sanitizeMimeType(file.mime);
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
          text: safeName,
          attrs: { title: safeName },
        }),
        el('p', {
          className: 'mt-0.5 text-xs text-ink-muted tabular-nums',
          text: `${formatBinarySize(file.size)} · ${safeMime}`,
        }),
      ),
    ),
    el(
      'button',
      {
        className:
          'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-ink-subtle transition-colors hover:bg-surface hover:text-ink',
        attrs: {
          type: 'button',
          'aria-label': `Hapus pilihan file ${safeName}`,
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
    { className: 'flex flex-wrap items-center justify-between gap-2 pt-1' },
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
        'group relative flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-8 text-center transition-all duration-150 sm:px-6 sm:py-10',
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

  const createBtnLabel = el('span', {
    text: state.isJoining ? 'Membuat ruang...' : 'Buat ruang',
  });
  const createBtnIcon = el(
    'span',
    { className: 'inline-flex shrink-0 items-center justify-center' },
    state.isJoining
      ? el('span', { className: 'animate-spin-slow' }, icons.loader('w-4 h-4'))
      : icons.arrowRight('w-4 h-4'),
  );

  let isSubmitting = Boolean(state.isJoining);

  const createBtn = el(
    'button',
    {
      className: [
        'flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition-all duration-150',
        state.selectedFile && !isSubmitting
          ? 'bg-accent text-white shadow-button hover:bg-accent-hover active:scale-[0.995]'
          : 'cursor-not-allowed bg-surface-subtle text-ink-subtle',
      ].join(' '),
      attrs: {
        type: 'button',
        disabled: !state.selectedFile || isSubmitting ? true : undefined,
        'aria-busy': isSubmitting ? 'true' : undefined,
      },
      on: {
        click: () => {
          if (isSubmitting || !state.selectedFile) return;
          isSubmitting = true;
          createBtn.disabled = true;
          createBtn.setAttribute('aria-busy', 'true');
          createBtn.className =
            'flex min-h-[46px] w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-accent/80 px-4 py-3 text-sm font-semibold text-white shadow-button transition-all duration-150';
          createBtnIcon.replaceChildren(
            el('span', { className: 'animate-spin-slow' }, icons.loader('w-4 h-4')),
          );
          createBtnLabel.textContent = 'Membuat ruang...';
          callbacks.onCreateRoom();
        },
      },
    },
    createBtnIcon,
    createBtnLabel,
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

interface ParsedJoinInput {
  readonly code: string;
  readonly hadNonDigits: boolean;
  readonly wasTruncated: boolean;
  readonly fromJoinUrl: boolean;
}

/**
 * Mengekstrak kode ruang 6 digit sebagai string murni (nol di depan selalu terjaga).
 * Mendukung tempel kode biasa ("042731"), berpemisah ("042 731" / "042-731"),
 * maupun tautan QR penuh ("https://origin/#join=042731").
 */
function parseJoinCodeInput(raw: string): ParsedJoinInput {
  const trimmed = raw.trim();
  const fragmentMatch = /#join=([0-9]{6})/i.exec(trimmed);
  if (fragmentMatch && fragmentMatch[1]) {
    return {
      code: fragmentMatch[1],
      hadNonDigits: false,
      wasTruncated: false,
      fromJoinUrl: true,
    };
  }

  const digitsOnly = trimmed.replace(/[^0-9]/g, '');
  const hadNonDigits = /[^0-9\s\-·.]/.test(trimmed);
  const wasTruncated = digitsOnly.length > ROOM_CODE_LENGTH;
  return {
    code: digitsOnly.slice(0, ROOM_CODE_LENGTH),
    hadNonDigits,
    wasTruncated,
    fromJoinUrl: false,
  };
}

function createReceiverIdleView(
  state: SessionState,
  profile: DeviceProfile,
  callbacks: IdleViewCallbacks,
): HTMLElement {
  let isSubmitting = Boolean(state.isJoining);
  let hasAttemptedSubmit = false;
  const initialCode = state.joinCodeInput.replace(/[^0-9]/g, '').slice(0, ROOM_CODE_LENGTH);

  const joinBtnIcon = el(
    'span',
    { className: 'inline-flex shrink-0 items-center justify-center' },
    isSubmitting
      ? el('span', { className: 'animate-spin-slow' }, icons.loader('w-4 h-4'))
      : icons.arrowRight('w-4 h-4'),
  );
  const joinBtnLabel = el('span', {
    text: isSubmitting ? 'Menghubungkan ke ruang...' : 'Gabung ke ruang',
  });

  const joinBtn = el(
    'button',
    {
      className: [
        'flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition-all duration-150',
        ROOM_CODE_PATTERN.test(initialCode) && !isSubmitting
          ? 'bg-accent text-white shadow-button hover:bg-accent-hover active:scale-[0.995]'
          : isSubmitting
            ? 'cursor-not-allowed bg-accent/80 text-white shadow-button'
            : 'cursor-not-allowed bg-surface-subtle text-ink-subtle',
      ].join(' '),
      attrs: {
        type: 'submit',
        disabled: !ROOM_CODE_PATTERN.test(initialCode) || isSubmitting ? true : undefined,
        'aria-busy': isSubmitting ? 'true' : undefined,
      },
    },
    joinBtnIcon,
    joinBtnLabel,
  );

  const clearCodeBtn = el(
    'button',
    {
      className: [
        'absolute top-1/2 right-2.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-ink-subtle transition-colors hover:bg-surface-subtle hover:text-ink',
        initialCode.length > 0 && !isSubmitting ? '' : 'hidden',
      ].join(' '),
      attrs: {
        type: 'button',
        'aria-label': 'Bersihkan kode ruang',
        disabled: isSubmitting ? true : undefined,
      },
    },
    icons.close('w-4 h-4'),
  );

  const digitDots = Array.from({ length: ROOM_CODE_LENGTH }, (_, idx) =>
    el('span', {
      className: [
        'h-1.5 flex-1 rounded-full transition-colors duration-150',
        idx < initialCode.length ? 'bg-accent' : 'bg-line',
      ].join(' '),
      attrs: { 'aria-hidden': 'true' },
    }),
  );

  const digitCounter = el('span', {
    className: 'shrink-0 text-[11px] font-medium text-ink-subtle tabular-nums',
    text: `${initialCode.length}/${ROOM_CODE_LENGTH} digit`,
  });

  const feedbackText = el('p', {
    className: 'text-center text-xs text-ink-subtle',
    text: 'Masukkan 6 angka persis seperti di layar pengirim, termasuk nol di depan.',
    attrs: {
      id: 'beam-room-code-hint',
      'aria-live': 'polite',
    },
  });

  const codeInput = el('input', {
    className:
      'w-full rounded-2xl border border-line bg-surface-subtle/50 px-11 py-4 text-center font-mono text-[24px] font-semibold tracking-[0.2em] text-ink tabular-nums placeholder:text-ink-subtle/40 transition-colors hover:border-line-strong focus:border-accent focus:bg-surface disabled:cursor-not-allowed disabled:opacity-65 sm:px-12 sm:text-[28px] sm:tracking-[0.28em]',
    attrs: {
      type: 'text',
      id: 'beam-room-code-input',
      inputmode: 'numeric',
      pattern: '[0-9]*',
      autocomplete: 'one-time-code',
      spellcheck: 'false',
      autocapitalize: 'off',
      autocorrect: 'off',
      maxlength: ROOM_CODE_LENGTH,
      placeholder: '000000',
      value: initialCode,
      disabled: isSubmitting ? true : undefined,
      'aria-describedby': 'beam-room-code-hint',
      'aria-label': 'Kode ruang enam digit',
      'aria-invalid': 'false',
    },
  });

  const syncVisualState = (
    value: string,
    extraNote?: { tone: 'info' | 'warning' | 'error' | 'success'; message: string },
  ): void => {
    const valid = ROOM_CODE_PATTERN.test(value);
    const missingCount = ROOM_CODE_LENGTH - value.length;

    digitDots.forEach((dot, idx) => {
      dot.className = [
        'h-1.5 flex-1 rounded-full transition-colors duration-150',
        valid
          ? 'bg-success'
          : idx < value.length
            ? 'bg-accent'
            : hasAttemptedSubmit
              ? 'bg-danger/35'
              : 'bg-line',
      ].join(' ');
    });
    digitCounter.textContent = `${value.length}/${ROOM_CODE_LENGTH} digit`;

    clearCodeBtn.classList.toggle('hidden', value.length === 0 || isSubmitting);

    if (!isSubmitting) {
      joinBtn.disabled = !valid;
      joinBtn.className = [
        'flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition-all duration-150',
        valid
          ? 'bg-accent text-white shadow-button hover:bg-accent-hover active:scale-[0.995]'
          : 'cursor-not-allowed bg-surface-subtle text-ink-subtle',
      ].join(' ');
    }

    const showInvalid = !valid && hasAttemptedSubmit;
    codeInput.setAttribute('aria-invalid', String(showInvalid));
    codeInput.classList.toggle('border-danger/60', showInvalid);
    codeInput.classList.toggle('border-success/50', valid && !isSubmitting);
    codeInput.classList.toggle('border-line', !showInvalid && (!valid || isSubmitting));

    if (extraNote) {
      const toneClass =
        extraNote.tone === 'error'
          ? 'text-danger'
          : extraNote.tone === 'warning'
            ? 'text-warning'
            : extraNote.tone === 'success'
              ? 'text-success'
              : 'text-ink-muted';
      feedbackText.className = `text-center text-xs font-medium ${toneClass}`;
      feedbackText.textContent = extraNote.message;
      return;
    }

    if (isSubmitting) {
      feedbackText.className = 'text-center text-xs text-ink-muted';
      feedbackText.textContent = 'Mengirim permintaan bergabung ke server signaling...';
    } else if (valid) {
      feedbackText.className = 'text-center text-xs font-medium text-success';
      feedbackText.textContent = 'Format kode valid. Tekan Gabung untuk masuk ke ruang.';
    } else if (hasAttemptedSubmit) {
      feedbackText.className = 'text-center text-xs font-medium text-danger';
      feedbackText.textContent = `Kode harus tepat 6 angka (kurang ${missingCount} digit, contoh: 042731).`;
    } else if (value.length > 0) {
      feedbackText.className = 'text-center text-xs text-ink-muted';
      feedbackText.textContent = `Kurang ${missingCount} digit lagi. Nol di depan tetap dipertahankan.`;
    } else {
      feedbackText.className = 'text-center text-xs text-ink-subtle';
      feedbackText.textContent =
        'Masukkan 6 angka persis seperti di layar pengirim, termasuk nol di depan.';
    }
  };

  const applyCodeUpdate = (
    raw: string,
    mode: 'input' | 'paste',
  ): void => {
    const parsed = parseJoinCodeInput(raw);
    if (codeInput.value !== parsed.code) {
      codeInput.value = parsed.code;
    }
    callbacks.onJoinCodeChange(parsed.code);

    if (mode === 'paste') {
      if (parsed.fromJoinUrl) {
        hasAttemptedSubmit = false;
        syncVisualState(parsed.code, {
          tone: 'success',
          message: 'Kode diekstrak dari tautan BeamP2P. Tekan Gabung untuk melanjutkan.',
        });
        return;
      }
      if (parsed.code.length === 0) {
        syncVisualState(parsed.code, {
          tone: 'warning',
          message: 'Teks yang ditempel tidak berisi angka kode ruang.',
        });
        return;
      }
      if (parsed.wasTruncated) {
        syncVisualState(parsed.code, {
          tone: 'warning',
          message: 'Kode lebih dari 6 digit dipotong otomatis menjadi 6 digit pertama.',
        });
        return;
      }
      if (parsed.hadNonDigits && ROOM_CODE_PATTERN.test(parsed.code)) {
        hasAttemptedSubmit = false;
        syncVisualState(parsed.code, {
          tone: 'success',
          message: 'Karakter selain angka diabaikan. Kode 6 digit siap digunakan.',
        });
        return;
      }
      if (parsed.hadNonDigits) {
        syncVisualState(parsed.code, {
          tone: 'warning',
          message: 'Hanya angka 0–9 yang diterima. Periksa kembali kode ruang.',
        });
        return;
      }
    } else if (parsed.hadNonDigits) {
      syncVisualState(parsed.code, {
        tone: 'warning',
        message: 'Hanya angka 0–9 yang diterima (nol di depan tetap terjaga).',
      });
      return;
    }

    if (ROOM_CODE_PATTERN.test(parsed.code)) {
      hasAttemptedSubmit = false;
    }
    syncVisualState(parsed.code);
  };

  clearCodeBtn.addEventListener('click', () => {
    if (isSubmitting) return;
    hasAttemptedSubmit = false;
    codeInput.value = '';
    callbacks.onJoinCodeChange('');
    syncVisualState('');
    codeInput.focus();
  });

  codeInput.addEventListener('input', () => {
    if (isSubmitting) return;
    applyCodeUpdate(codeInput.value, 'input');
  });

  codeInput.addEventListener('paste', (event) => {
    if (isSubmitting) return;
    const pastedText = event.clipboardData?.getData('text') ?? '';
    if (!pastedText) return;
    event.preventDefault();
    applyCodeUpdate(pastedText, 'paste');
  });

  codeInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !isSubmitting && codeInput.value.length > 0) {
      event.preventDefault();
      hasAttemptedSubmit = false;
      codeInput.value = '';
      callbacks.onJoinCodeChange('');
      syncVisualState('');
    }
  });

  syncVisualState(initialCode);

  const form = el(
    'form',
    {
      className: 'space-y-4',
      attrs: { novalidate: true },
      on: {
        submit: (event) => {
          event.preventDefault();
          if (isSubmitting) return;

          const parsed = parseJoinCodeInput(codeInput.value);
          if (codeInput.value !== parsed.code) {
            codeInput.value = parsed.code;
            callbacks.onJoinCodeChange(parsed.code);
          }

          if (!ROOM_CODE_PATTERN.test(parsed.code)) {
            hasAttemptedSubmit = true;
            syncVisualState(parsed.code);
            codeInput.focus();
            return;
          }

          isSubmitting = true;
          codeInput.disabled = true;
          clearCodeBtn.disabled = true;
          joinBtn.disabled = true;
          joinBtn.setAttribute('aria-busy', 'true');
          joinBtn.className =
            'flex min-h-[46px] w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-accent/80 px-4 py-3 text-sm font-semibold text-white shadow-button transition-all duration-150';
          joinBtnIcon.replaceChildren(
            el('span', { className: 'animate-spin-slow' }, icons.loader('w-4 h-4')),
          );
          joinBtnLabel.textContent = 'Menghubungkan ke ruang...';
          syncVisualState(parsed.code);

          callbacks.onJoinRoom(parsed.code);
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
      el(
        'div',
        { className: 'relative' },
        codeInput,
        clearCodeBtn,
      ),
      el(
        'div',
        { className: 'flex items-center gap-2 px-1' },
        el('div', { className: 'flex flex-1 items-center gap-1.5' }, ...digitDots),
        digitCounter,
      ),
      feedbackText,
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
