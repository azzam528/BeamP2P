import type { SessionState } from '../../session/types.ts';
import { formatBinarySize } from '../../transfer/metrics.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';

export interface TerminalViewCallbacks {
  readonly onReset: () => void;
  readonly onMockSaveFile: () => void;
}

export function createCompletedView(
  state: SessionState,
  callbacks: TerminalViewCallbacks,
): HTMLElement {
  const file = state.receivedFile ?? state.offeredFile ?? state.selectedFile;

  if (state.role === 'receiver') {
    const saveFeedback = el('p', {
      className: 'hidden text-center text-xs text-success',
      attrs: { role: 'status' },
    });

    return el(
      'div',
      { className: 'animate-view-enter space-y-5' },
      el(
        'div',
        { className: 'flex flex-col items-center space-y-2 text-center' },
        el(
          'div',
          {
            className:
              'flex h-13 w-13 items-center justify-center rounded-2xl bg-success-soft text-success',
          },
          icons.check('w-6 h-6'),
        ),
        el('h1', {
          className: 'text-[22px] font-semibold tracking-tight text-ink',
          text: 'File siap disimpan',
        }),
        el('p', {
          className: 'text-sm text-ink-muted',
          text: 'Data lengkap (100%) tersedia di browser ini. Pilih Simpan untuk mengunduh ke perangkat.',
        }),
      ),
      file
        ? el(
            'div',
            {
              className:
                'flex items-center gap-3 rounded-2xl border border-line bg-surface-subtle/60 px-4 py-3',
            },
            icons.file('h-5 w-5 shrink-0 text-success'),
            el(
              'div',
              { className: 'min-w-0 flex-1' },
              el('p', {
                className: 'truncate text-sm font-medium text-ink',
                text: file.name,
              }),
              el('p', {
                className: 'mt-0.5 text-xs text-ink-muted tabular-nums',
                text: `${formatBinarySize(file.size)} · ${file.mime}`,
              }),
            ),
          )
        : null,
      el(
        'div',
        { className: 'space-y-2.5' },
        el(
          'button',
          {
            className:
              'flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white shadow-button transition-colors hover:bg-accent-hover',
            attrs: { type: 'button' },
            on: {
              click: () => {
                callbacks.onMockSaveFile();
                saveFeedback.textContent =
                  'Mode pratinjau mock: unduhan Blob nyata aktif saat integrasi WebRTC selesai.';
                saveFeedback.classList.remove('hidden');
              },
            },
          },
          icons.download('w-4 h-4'),
          el('span', { text: 'Simpan file' }),
        ),
        saveFeedback,
        el(
          'button',
          {
            className:
              'w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:border-line-strong hover:bg-surface-subtle hover:text-ink',
            attrs: { type: 'button' },
            on: { click: callbacks.onReset },
          },
          el('span', { text: 'Selesai & bersihkan sesi' }),
        ),
      ),
      el('p', {
        className: 'text-center text-[11.5px] leading-relaxed text-ink-subtle',
        text: 'Tautan simpan tetap tersedia hingga Anda menekan Selesai. Pada iOS Safari, pilih Save to Files.',
      }),
    );
  }

  return el(
    'div',
    { className: 'animate-view-enter space-y-5 text-center' },
    el(
      'div',
      {
        className:
          'mx-auto flex h-13 w-13 items-center justify-center rounded-2xl bg-success-soft text-success',
      },
      icons.check('w-6 h-6'),
    ),
    el(
      'div',
      { className: 'space-y-1.5' },
      el('h1', {
        className: 'text-[22px] font-semibold tracking-tight text-ink',
        text: 'File diterima',
      }),
      el('p', {
        className: 'text-sm text-ink-muted',
        text: 'Perangkat penerima telah mengonfirmasi seluruh data diterima lengkap (100%).',
      }),
    ),
    file
      ? el(
          'div',
          {
            className:
              'flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-subtle/60 px-3.5 py-2.5 text-left text-xs text-ink-muted',
          },
          el('span', {
            className: 'min-w-0 flex-1 truncate font-medium text-ink',
            text: file.name,
          }),
          el('span', {
            className: 'shrink-0 tabular-nums',
            text: formatBinarySize(file.size),
          }),
        )
      : null,
    el(
      'button',
      {
        className:
          'w-full rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white shadow-button transition-colors hover:bg-accent-hover',
        attrs: { type: 'button' },
        on: { click: callbacks.onReset },
      },
      el('span', { text: 'Kirim file lain' }),
    ),
  );
}

export function createTerminalErrorView(
  state: SessionState,
  callbacks: TerminalViewCallbacks,
): HTMLElement {
  const isError = state.phase === 'error';
  const title = isError ? 'Transfer tidak berhasil' : 'Sesi dibatalkan';
  const actionLabel =
    state.role === 'sender' ? 'Buat ruang baru' : 'Masukkan kode baru';

  return el(
    'div',
    { className: 'animate-view-enter space-y-5 text-center' },
    el(
      'div',
      {
        className: [
          'mx-auto flex h-13 w-13 items-center justify-center rounded-2xl',
          isError
            ? 'bg-danger-soft text-danger'
            : 'bg-surface-subtle text-ink-muted',
        ].join(' '),
      },
      isError ? icons.wifiOff('w-6 h-6') : icons.close('w-6 h-6'),
    ),
    el(
      'div',
      { className: 'space-y-1.5' },
      el('h1', {
        className: 'text-[22px] font-semibold tracking-tight text-ink',
        text: title,
      }),
      el('p', {
        className: 'text-sm leading-relaxed text-ink-muted',
        text:
          state.outcomeMessage ??
          'Sesi telah dihentikan. Data parsial dibuang dari browser.',
      }),
      state.outcomeCode
        ? el('p', {
            className: 'pt-1 font-mono text-[11px] text-ink-subtle',
            text: `Kode: ${state.outcomeCode}`,
          })
        : null,
    ),
    el(
      'button',
      {
        className:
          'w-full rounded-xl bg-ink px-4 py-3 text-sm font-semibold text-white shadow-button transition-colors hover:bg-ink/90',
        attrs: { type: 'button' },
        on: { click: callbacks.onReset },
      },
      el('span', { text: actionLabel }),
    ),
  );
}
