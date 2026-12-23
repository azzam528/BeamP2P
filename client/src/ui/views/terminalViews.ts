import type { SessionState } from '../../session/types.ts';
import { formatBinarySize } from '../../transfer/metrics.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';

export interface TerminalViewCallbacks {
  readonly onReset: () => void;
  readonly onMockSaveFile: () => void;
}

interface OutcomePresentation {
  readonly tone: 'danger' | 'warning' | 'neutral';
  readonly icon: () => SVGElement;
  readonly title: string;
  readonly fallbackMessage: string;
  readonly actionLabel: string;
  readonly showRetryIcon: boolean;
}

function getOutcomePresentation(state: SessionState): OutcomePresentation {
  const isSender = state.role === 'sender';
  const rawCode: string | null = state.outcomeCode;

  switch (rawCode) {
    case 'ROOM_EXPIRED':
      return {
        tone: 'warning',
        icon: () => icons.clock('w-6 h-6'),
        title: 'Ruang kedaluwarsa',
        fallbackMessage:
          'Waktu tunggu habis sebelum perangkat kedua bergabung. Buat ruang baru untuk mendapatkan kode baru.',
        actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode baru',
        showRetryIcon: true,
      };
    case 'ROOM_UNAVAILABLE':
      return {
        tone: 'warning',
        icon: () => icons.searchX('w-6 h-6'),
        title: 'Ruang tidak tersedia',
        fallbackMessage:
          'Kode salah, tidak ditemukan, atau ruang sudah ditutup. Periksa kembali enam digit termasuk nol di depan.',
        actionLabel: isSender ? 'Buat ruang baru' : 'Coba kode lain',
        showRetryIcon: true,
      };
    case 'ROOM_FULL':
      return {
        tone: 'warning',
        icon: () => icons.users('w-6 h-6'),
        title: 'Ruang sudah penuh',
        fallbackMessage:
          'Ruang ini sudah digunakan oleh dua perangkat lain. Minta pengirim membuat ruang baru.',
        actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode lain',
        showRetryIcon: false,
      };
    case 'SERVER_BUSY':
      return {
        tone: 'warning',
        icon: () => icons.serverOff('w-6 h-6'),
        title: 'Server sedang sibuk',
        fallbackMessage:
          'Layanan signaling sedang penuh atau sementara tidak dapat memproses permintaan. Tunggu sebentar lalu coba lagi.',
        actionLabel: 'Coba lagi',
        showRetryIcon: true,
      };
    case 'RATE_LIMITED':
      return {
        tone: 'warning',
        icon: () => icons.clock('w-6 h-6'),
        title: 'Terlalu banyak percobaan',
        fallbackMessage:
          'Permintaan dibatasi sementara demi keamanan layanan. Tunggu beberapa saat sebelum mencoba lagi.',
        actionLabel: 'Coba lagi',
        showRetryIcon: true,
      };
    case 'SERVER_UNAVAILABLE':
      return {
        tone: 'danger',
        icon: () => icons.serverOff('w-6 h-6'),
        title: 'Server tidak tersedia',
        fallbackMessage:
          'Tidak dapat terhubung ke layanan signaling. Periksa koneksi internet Anda lalu coba lagi.',
        actionLabel: 'Coba lagi',
        showRetryIcon: true,
      };
    case 'PEER_DISCONNECTED':
      return {
        tone: 'danger',
        icon: () => icons.wifiOff('w-6 h-6'),
        title: 'Koneksi terputus',
        fallbackMessage:
          'Perangkat lain terputus sebelum proses selesai. Data parsial telah dibuang.',
        actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode baru',
        showRetryIcon: true,
      };
    case 'CONNECTION_FAILED':
      return {
        tone: 'danger',
        icon: () => icons.wifiOff('w-6 h-6'),
        title: 'Koneksi gagal',
        fallbackMessage:
          'Koneksi langsung gagal. Coba Wi-Fi lain atau jaringan yang sama.',
        actionLabel: 'Coba lagi',
        showRetryIcon: true,
      };
    case 'TIMEOUT': {
      let title = 'Waktu tunggu habis';
      if (state.outcomeMessage === 'Waktu verifikasi habis.') {
        title = 'Waktu verifikasi habis';
      } else if (state.outcomeMessage === 'Waktu persetujuan habis.') {
        title = 'Waktu persetujuan habis';
      }
      return {
        tone: 'warning',
        icon: () => icons.clock('w-6 h-6'),
        title,
        fallbackMessage:
          'Langkah tidak selesai dalam batas waktu yang ditentukan. Silakan mulai sesi baru.',
        actionLabel: 'Coba lagi',
        showRetryIcon: true,
      };
    }
    case 'USER_CANCELLED':
      return {
        tone: 'neutral',
        icon: () => icons.close('w-6 h-6'),
        title: 'Sesi dibatalkan',
        fallbackMessage: 'Proses dihentikan atas permintaan Anda. Data parsial telah dibersihkan.',
        actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode baru',
        showRetryIcon: false,
      };
    case 'USER_DECLINED':
      return {
        tone: 'warning',
        icon: () => icons.close('w-6 h-6'),
        title: 'File ditolak',
        fallbackMessage:
          'File ditolak oleh penerima. Tidak ada byte isi file yang dikirim.',
        actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode baru',
        showRetryIcon: false,
      };
    case 'VERIFICATION_MISMATCH':
      return {
        tone: 'danger',
        icon: () => icons.shield('w-6 h-6'),
        title: 'Verifikasi tidak cocok',
        fallbackMessage:
          'Kode keamanan kedua perangkat tidak cocok. Sesi dihentikan demi keamanan; buat ruang baru.',
        actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode baru',
        showRetryIcon: true,
      };
    case 'TOO_LARGE':
      return {
        tone: 'warning',
        icon: () => icons.alert('w-6 h-6'),
        title: 'Ukuran file melebihi batas',
        fallbackMessage:
          'Ukuran file melampaui batas memori yang diizinkan perangkat tujuan.',
        actionLabel: isSender ? 'Pilih file lain' : 'Masukkan kode baru',
        showRetryIcon: false,
      };
    default:
      return state.phase === 'error'
        ? {
            tone: 'danger',
            icon: () => icons.wifiOff('w-6 h-6'),
            title: 'Transfer tidak berhasil',
            fallbackMessage: 'Sesi telah dihentikan. Data parsial dibuang dari browser.',
            actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode baru',
            showRetryIcon: true,
          }
        : {
            tone: 'neutral',
            icon: () => icons.close('w-6 h-6'),
            title: 'Sesi dibatalkan',
            fallbackMessage: 'Sesi telah dihentikan. Data parsial dibuang dari browser.',
            actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode baru',
            showRetryIcon: false,
          };
  }
}

export function createCompletedView(
  state: SessionState,
  callbacks: TerminalViewCallbacks,
): HTMLElement {
  const file = state.receivedFile ?? state.offeredFile ?? state.selectedFile;

  if (state.role === 'receiver') {
    const saveFeedback = el('p', {
      className: 'hidden text-center text-xs text-success',
      attrs: { role: 'status', 'aria-live': 'polite' },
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
                attrs: { title: file.name },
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
              'flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white shadow-button transition-colors hover:bg-accent-hover',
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
              'min-h-[44px] w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:border-line-strong hover:bg-surface-subtle hover:text-ink',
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
            attrs: { title: file.name },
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
          'min-h-[46px] w-full rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white shadow-button transition-colors hover:bg-accent-hover',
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
  const presentation = getOutcomePresentation(state);

  const iconContainerClass =
    presentation.tone === 'danger'
      ? 'bg-danger-soft text-danger'
      : presentation.tone === 'warning'
        ? 'bg-warning-soft text-warning'
        : 'bg-surface-subtle text-ink-muted';

  let resetClicked = false;
  const actionBtn = el(
    'button',
    {
      className:
        'flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-ink px-4 py-3 text-sm font-semibold text-white shadow-button transition-colors hover:bg-ink/90 disabled:cursor-not-allowed disabled:opacity-60',
      attrs: {
        type: 'button',
        'data-retry-action': presentation.showRetryIcon ? 'true' : undefined,
      },
      on: {
        click: () => {
          if (resetClicked) return;
          resetClicked = true;
          actionBtn.disabled = true;
          actionBtn.setAttribute('aria-busy', 'true');
          callbacks.onReset();
        },
      },
    },
    presentation.showRetryIcon ? icons.refresh('w-4 h-4') : null,
    el('span', { text: presentation.actionLabel }),
  );

  const retainedFileHint =
    state.role === 'sender' && state.selectedFile
      ? el(
          'div',
          {
            className:
              'flex items-center gap-2.5 rounded-xl border border-line bg-surface-subtle/60 px-3.5 py-2.5 text-left text-xs text-ink-muted',
          },
          icons.file('h-4 w-4 shrink-0 text-ink-subtle'),
          el(
            'div',
            { className: 'min-w-0 flex-1' },
            el('p', {
              className: 'truncate font-medium text-ink',
              text: state.selectedFile.name,
              attrs: { title: state.selectedFile.name },
            }),
            el('p', {
              className: 'mt-0.5 text-[11px] text-ink-subtle',
              text: 'File tetap tersimpan untuk percobaan berikutnya.',
            }),
          ),
          el('span', {
            className: 'shrink-0 tabular-nums',
            text: formatBinarySize(state.selectedFile.size),
          }),
        )
      : null;

  return el(
    'div',
    {
      className: 'animate-view-enter space-y-5 text-center',
      attrs: { role: isError ? 'alert' : 'status' },
    },
    el(
      'div',
      {
        className: `mx-auto flex h-13 w-13 items-center justify-center rounded-2xl ${iconContainerClass}`,
      },
      presentation.icon(),
    ),
    el(
      'div',
      { className: 'space-y-1.5' },
      el('h1', {
        className: 'text-[22px] font-semibold tracking-tight text-ink',
        text: presentation.title,
      }),
      el('p', {
        className: 'mx-auto max-w-[40ch] text-sm leading-relaxed text-ink-muted',
        text: state.outcomeMessage ?? presentation.fallbackMessage,
      }),
      state.outcomeCode
        ? el('p', {
            className: 'pt-1 font-mono text-[11px] text-ink-subtle',
            text: `Kode status: ${state.outcomeCode}`,
          })
        : null,
    ),
    retainedFileHint,
    actionBtn,
  );
}
