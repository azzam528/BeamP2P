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
import { createPixelFolderSprite } from '../pixelArt/sprites.ts';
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
      ? 'border-line bg-danger-soft text-danger'
      : state.localNotice.tone === 'warning'
        ? 'border-line bg-warning-soft text-warning'
        : 'border-line bg-accent-soft text-ink';

  return el(
    'div',
    {
      className: `flex items-start gap-2.5 border-2 px-3 py-2.5 text-[12.5px] leading-snug font-medium shadow-[2px_2px_0_var(--shadow-color)] ${toneClass}`,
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
        'pixel-card flex items-center justify-between gap-3 px-3 py-2.5',
    },
    el(
      'div',
      { className: 'flex min-w-0 items-center gap-3' },
      el(
        'div',
        {
          className:
            'flex h-10 w-10 shrink-0 items-center justify-center border-2 border-line bg-butter text-navy',
        },
        icons.file('w-5 h-5'),
      ),
      el(
        'div',
        { className: 'min-w-0' },
        el('p', {
          className: 'truncate text-sm font-bold text-ink',
          text: safeName,
          attrs: { title: safeName },
        }),
        el('p', {
          className: 'mt-0.5 text-[11.5px] text-ink-muted tabular-nums',
          text: `${formatBinarySize(file.size)} · ${safeMime}`,
        }),
      ),
    ),
    el(
      'button',
      {
        className:
          'flex h-9 w-9 shrink-0 items-center justify-center border-2 border-line bg-surface text-ink shadow-[2px_2px_0_var(--shadow-color)] hover:bg-[#F87575] hover:text-[#171B4B] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none',
        attrs: {
          type: 'button',
          'aria-label': `Hapus pilihan file ${safeName}`,
        },
        on: { click: onClearFile },
      },
      icons.close('w-3.5 h-3.5'),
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
      className: 'pixel-select',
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
      className: 'text-xs font-medium text-ink-muted',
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

  const folderSlot = el(
    'div',
    {
      className: state.selectedFile
        ? 'mb-2 flex items-center justify-center'
        : 'animate-folder-bob mb-2 flex items-center justify-center',
    },
    createPixelFolderSprite(
      state.selectedFile ? 'open' : 'closed',
      state.selectedFile ? 'w-20 h-[52px] pixel-art' : 'w-28 h-[72px] pixel-art',
    ),
  );

  const setFolderOpen = (isOpen: boolean): void => {
    const sizeClass = state.selectedFile
      ? 'w-20 h-[52px] pixel-art'
      : 'w-28 h-[72px] pixel-art';
    folderSlot.replaceChildren(
      createPixelFolderSprite(isOpen ? 'open' : 'closed', sizeClass),
    );
  };

  const pickBtn = el(
    'button',
    {
      className: 'pixel-btn pixel-btn-primary mt-3',
      attrs: {
        type: 'button',
        'data-pick-file-button': 'true',
      },
      on: {
        click: (event) => {
          event.stopPropagation();
          fileInput.click();
        },
      },
    },
    el('span', { text: state.selectedFile ? 'Ganti file' : 'Pilih file' }),
    icons.arrowRight('w-4 h-4'),
  );

  const dropzone = el(
    'div',
    {
      className: state.selectedFile
        ? 'pixel-dropzone py-4'
        : 'pixel-dropzone py-6',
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
        mouseenter: () => {
          if (!state.selectedFile) setFolderOpen(true);
        },
        mouseleave: () => {
          if (!state.selectedFile) setFolderOpen(false);
        },
        dragover: (event) => {
          event.preventDefault();
          dropzone.setAttribute('data-dragging', 'true');
          setFolderOpen(true);
        },
        dragleave: () => {
          dropzone.removeAttribute('data-dragging');
          setFolderOpen(Boolean(state.selectedFile));
        },
        drop: (event) => {
          event.preventDefault();
          dropzone.removeAttribute('data-dragging');
          setFolderOpen(Boolean(state.selectedFile));
          callbacks.onPickFiles(event.dataTransfer?.files ?? null);
        },
      },
    },
    fileInput,
    folderSlot,
    el('h1', {
      className:
        'font-display text-[26px] leading-tight font-bold tracking-tight text-ink sm:text-[30px]',
      text: 'Kirim file langsung',
    }),
    el('p', {
      className: 'mt-1 max-w-[34ch] text-[13px] leading-snug text-ink-muted',
      text: state.selectedFile
        ? 'Tarik file lain ke sini untuk mengganti pilihan.'
        : 'Tarik file ke sini atau pilih dari perangkatmu',
    }),
    pickBtn,
    el('p', {
      className: 'mt-3 text-[11px] font-medium text-ink-subtle tabular-nums',
      text: `Maks. ${formatBinarySize(MAX_SENDER_BYTES)} · 1 file · file 0 B didukung`,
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
        'pixel-btn w-full',
        state.selectedFile && !isSubmitting
          ? 'pixel-btn-accent'
          : 'bg-surface-subtle text-ink-subtle',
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
          createBtn.className = 'pixel-btn w-full bg-accent text-white';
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
    { className: 'animate-view-enter space-y-3.5' },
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
        'pixel-btn w-full',
        ROOM_CODE_PATTERN.test(initialCode) && !isSubmitting
          ? 'pixel-btn-primary'
          : isSubmitting
            ? 'bg-accent text-white'
            : 'bg-surface-subtle text-ink-subtle',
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
        'absolute top-1/2 right-2.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center border-2 border-line bg-surface text-ink hover:bg-[#F87575] hover:text-[#171B4B]',
        initialCode.length > 0 && !isSubmitting ? '' : 'hidden',
      ].join(' '),
      attrs: {
        type: 'button',
        'aria-label': 'Bersihkan kode ruang',
        disabled: isSubmitting ? true : undefined,
      },
    },
    icons.close('w-3.5 h-3.5'),
  );

  const digitDots = Array.from({ length: ROOM_CODE_LENGTH }, (_, idx) =>
    el('span', {
      className: [
        'h-2.5 flex-1 border-2 border-line transition-colors duration-100',
        idx < initialCode.length ? 'bg-butter' : 'bg-surface-subtle',
      ].join(' '),
      attrs: { 'aria-hidden': 'true' },
    }),
  );

  const digitCounter = el('span', {
    className: 'font-pixel shrink-0 text-[10px] font-bold text-ink-muted tabular-nums',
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
      'pixel-input w-full px-12 py-4 text-center text-[26px] font-bold tracking-[0.2em] tabular-nums placeholder:opacity-35 disabled:cursor-not-allowed disabled:opacity-65 sm:text-[32px] sm:tracking-[0.26em]',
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
        'h-2.5 flex-1 border-2 border-line transition-colors duration-100',
        valid
          ? 'bg-[#8ED36A]'
          : idx < value.length
            ? 'bg-butter'
            : hasAttemptedSubmit
              ? 'bg-[#F87575]'
              : 'bg-surface-subtle',
      ].join(' ');
    });
    digitCounter.textContent = `${value.length}/${ROOM_CODE_LENGTH} digit`;

    clearCodeBtn.classList.toggle('hidden', value.length === 0 || isSubmitting);

    if (!isSubmitting) {
      joinBtn.disabled = !valid;
      joinBtn.className = [
        'pixel-btn w-full',
        valid
          ? 'pixel-btn-primary'
          : 'bg-surface-subtle text-ink-subtle',
      ].join(' ');
    }

    const showInvalid = !valid && hasAttemptedSubmit;
    codeInput.setAttribute('aria-invalid', String(showInvalid));

    if (extraNote) {
      const toneClass =
        extraNote.tone === 'error'
          ? 'text-danger'
          : extraNote.tone === 'warning'
            ? 'text-warning'
            : extraNote.tone === 'success'
              ? 'text-success'
              : 'text-ink-muted';
      feedbackText.className = `text-center text-xs font-semibold ${toneClass}`;
      feedbackText.textContent = extraNote.message;
      return;
    }

    if (isSubmitting) {
      feedbackText.className = 'text-center text-xs text-ink-muted';
      feedbackText.textContent = 'Mengirim permintaan bergabung ke server signaling...';
    } else if (valid) {
      feedbackText.className = 'text-center text-xs font-semibold text-success';
      feedbackText.textContent = 'Format kode valid. Tekan Gabung untuk masuk ke ruang.';
    } else if (hasAttemptedSubmit) {
      feedbackText.className = 'text-center text-xs font-semibold text-danger';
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
          joinBtn.className = 'pixel-btn w-full bg-accent text-white';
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
      { className: 'space-y-2.5' },
      el('label', {
        className: 'font-pixel block text-[11px] font-bold text-ink-muted uppercase',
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
        { className: 'flex items-center gap-2' },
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
    { className: 'animate-view-enter space-y-4' },
    el(
      'div',
      { className: 'space-y-1 text-center' },
      el('h1', {
        className:
          'font-display text-[26px] leading-tight font-bold tracking-tight text-ink sm:text-[30px]',
        text: 'Terima file',
      }),
      el('p', {
        className: 'text-[13px] leading-relaxed text-ink-muted',
        text: 'Masukkan kode dari perangkat pengirim, atau pindai QR dengan kamera perangkatmu.',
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
