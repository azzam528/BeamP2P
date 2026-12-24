import type { SessionState } from '../../session/types.ts';
import { formatBinarySize } from '../../transfer/metrics.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';
import {
  canOfferRealDownload,
  getSafeDisplayFilename,
  isIosSafari,
  sanitizeByteValue,
} from '../utils/transferFormat.ts';
import { resetTransferUiContinuity } from './transferView.ts';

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
      } else if (
        state.outcomeMessage &&
        /transfer/i.test(state.outcomeMessage)
      ) {
        title = 'Waktu transfer habis';
      }
      return {
        tone: 'warning',
        icon: () => icons.clock('w-6 h-6'),
        title,
        fallbackMessage:
          'Transfer atau langkah protokol tidak selesai dalam batas waktu yang ditentukan. Silakan mulai sesi baru.',
        actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode baru',
        showRetryIcon: true,
      };
    }
    case 'USER_CANCELLED':
      return {
        tone: 'neutral',
        icon: () => icons.close('w-6 h-6'),
        title: 'Transfer dibatalkan',
        fallbackMessage:
          'Proses dihentikan karena pembatalan. Data parsial telah dibersihkan dari browser.',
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
    case 'READ_FAILED':
      return {
        tone: 'danger',
        icon: () => icons.alert('w-6 h-6'),
        title: 'Gagal membaca file',
        fallbackMessage:
          'File sumber tidak dapat dibaca. Pastikan file belum dipindahkan, dihapus, atau diubah saat pengiriman.',
        actionLabel: isSender ? 'Pilih file lain' : 'Masukkan kode baru',
        showRetryIcon: true,
      };
    case 'SIZE_MISMATCH':
      return {
        tone: 'danger',
        icon: () => icons.alert('w-6 h-6'),
        title: 'Ukuran file tidak valid',
        fallbackMessage:
          'Ukuran atau jumlah potongan data yang diterima tidak cocok dengan metadata. Data parsial telah dibuang.',
        actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode baru',
        showRetryIcon: true,
      };
    case 'BUFFER_FAILED':
      return {
        tone: 'danger',
        icon: () => icons.alert('w-6 h-6'),
        title: isSender
          ? 'Gagal mengirim data'
          : 'Memori perangkat tidak mencukupi',
        fallbackMessage: isSender
          ? 'Pengiriman terhenti karena batas buffer browser. Coba tutup tab berat atau gunakan file lebih kecil.'
          : 'Browser gagal menyiapkan penyimpanan sementara file. Tutup tab lain, gunakan ukuran lebih kecil, atau beralih ke desktop.',
        actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode baru',
        showRetryIcon: true,
      };
    case 'UNCONFIRMED_RECEIPT':
      return {
        tone: 'warning',
        icon: () => icons.clock('w-6 h-6'),
        title: 'Penerimaan belum terkonfirmasi',
        fallbackMessage:
          'Data telah selesai dikirim, tetapi perangkat penerima belum mengirimkan konfirmasi penerimaan lengkap. Transfer tidak dapat dinyatakan berhasil.',
        actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode baru',
        showRetryIcon: true,
      };
    case 'UNSUPPORTED_CHANNEL':
      return {
        tone: 'danger',
        icon: () => icons.alert('w-6 h-6'),
        title: 'Browser belum mendukung saluran transfer',
        fallbackMessage:
          'Browser tidak mendukung ukuran pesan WebRTC DataChannel yang diperlukan BeamP2P.',
        actionLabel: 'Kembali ke awal',
        showRetryIcon: false,
      };
    case 'PROTOCOL_ERROR':
    case 'BAD_MESSAGE':
    case 'INVALID_STATE':
      return {
        tone: 'danger',
        icon: () => icons.alert('w-6 h-6'),
        title: 'Terjadi kesalahan protokol',
        fallbackMessage:
          'Pesan yang diterima tidak sesuai urutan atau kontrak transfer. Mulai sesi baru untuk mencoba lagi.',
        actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode baru',
        showRetryIcon: true,
      };
    case 'UNSUPPORTED_VERSION':
      return {
        tone: 'warning',
        icon: () => icons.refresh('w-6 h-6'),
        title: 'Versi aplikasi tidak cocok',
        fallbackMessage:
          'Versi BeamP2P di kedua perangkat berbeda. Muat ulang halaman pada kedua perangkat lalu coba kembali.',
        actionLabel: 'Mulai ulang',
        showRetryIcon: true,
      };
    default:
      return state.phase === 'error'
        ? {
            tone: 'danger',
            icon: () => icons.wifiOff('w-6 h-6'),
            title: 'Transfer gagal',
            fallbackMessage: 'Sesi telah dihentikan. Data parsial dibuang dari browser.',
            actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode baru',
            showRetryIcon: true,
          }
        : {
            tone: 'neutral',
            icon: () => icons.close('w-6 h-6'),
            title: 'Transfer dibatalkan',
            fallbackMessage: 'Sesi telah dihentikan. Data parsial dibuang dari browser.',
            actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode baru',
            showRetryIcon: false,
          };
  }
}

/**
 * Membangun kontrol simpan file yang sesuai mode (nyata vs mock).
 *
 * Penting:
 * - Untuk file nyata, menggunakan elemen `<a download>` manual (tidak pernah auto-download).
 * - URL objek (`blob:...`) TIDAK pernah di-revoke oleh komponen UI karena siklus
 *   hidupnya dimiliki oleh transfer controller.
 * - Tautan unduhan hanya dirender bila `canOfferRealDownload(state)` bernilai `true`.
 */
function renderReceiverDownloadAction(
  state: SessionState,
  safeFilename: string,
  callbacks: TerminalViewCallbacks,
  saveFeedback: HTMLElement,
): HTMLElement {
  // 1. Jalur unduhan NYATA (Blob URL valid & terverifikasi selesai).
  if (canOfferRealDownload(state)) {
    const downloadUrl = state.receivedFile.downloadUrl;
    const downloadLink = el(
      'a',
      {
        className:
          'flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white shadow-button transition-colors hover:bg-accent-hover',
        attrs: {
          href: downloadUrl,
          download: safeFilename,
          rel: 'noopener noreferrer',
          'data-real-download-link': 'true',
        },
        on: {
          click: () => {
            saveFeedback.className = 'text-center text-xs text-success';
            saveFeedback.textContent =
              'Unduhan diminta ke browser. Jika file belum tersimpan, Anda dapat menekan Simpan File kembali.';
          },
        },
      },
      icons.download('w-4 h-4'),
      el('span', { text: 'Simpan File' }),
    );
    return downloadLink;
  }

  // 2. Jalur mode MOCK (terpisah dari unduhan nyata, tanpa URL objek).
  const isMockResult =
    state.isMockMode || state.receivedFile?.isMock === true;
  if (isMockResult) {
    return el(
      'button',
      {
        className:
          'flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white shadow-button transition-colors hover:bg-accent-hover',
        attrs: {
          type: 'button',
          'data-mock-download-button': 'true',
        },
        on: {
          click: () => {
            callbacks.onMockSaveFile();
            saveFeedback.className = 'text-center text-xs text-warning';
            saveFeedback.textContent =
              'Mode simulasi: tidak ada file nyata yang diunduh pada mode mock.';
          },
        },
      },
      icons.download('w-4 h-4'),
      el('span', { text: 'Simpan File' }),
    );
  }

  // 3. Guard keamanan: mode nyata tetapi URL hilang / tidak valid / belum terverifikasi.
  return el(
    'div',
    {
      className:
        'flex items-start gap-2.5 rounded-xl border border-warning/25 bg-warning-soft px-3.5 py-3 text-left text-xs leading-relaxed text-warning',
      attrs: { role: 'alert', 'data-download-unavailable': 'true' },
    },
    icons.alert('mt-0.5 h-4 w-4 shrink-0'),
    el('span', {
      text: 'Tautan unduhan file belum tersedia atau tidak valid. Demi keamanan, file parsial maupun tautan yang belum terverifikasi tidak ditampilkan.',
    }),
  );
}

/**
 * Merender kartu ringkasan file pada layar selesai tanpa pratinjau isi file.
 */
function renderCompletedFileCard(
  safeFilename: string,
  safeSize: number,
  mimeLabel: string | null,
  showVerifiedBadge: boolean,
): HTMLElement {
  return el(
    'div',
    {
      className:
        'flex items-start gap-3 rounded-2xl border border-line bg-surface-subtle/60 px-4 py-3 text-left',
    },
    icons.file('mt-0.5 h-5 w-5 shrink-0 text-success'),
    el(
      'div',
      { className: 'min-w-0 flex-1 space-y-1' },
      el('p', {
        className:
          'break-words [overflow-wrap:anywhere] text-sm font-semibold leading-snug text-ink',
        text: safeFilename,
        attrs: { title: safeFilename, 'data-completed-filename': 'true' },
      }),
      el(
        'div',
        { className: 'flex flex-wrap items-center gap-x-2 gap-y-1' },
        el('p', {
          className: 'text-xs text-ink-muted tabular-nums',
          text: mimeLabel
            ? `${formatBinarySize(safeSize)} · Klaim tipe: ${mimeLabel}`
            : formatBinarySize(safeSize),
        }),
        showVerifiedBadge
          ? el('span', {
              className:
                'shrink-0 rounded-full bg-success-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-success tabular-nums',
              text: '100%',
            })
          : null,
      ),
    ),
  );
}

/**
 * Merender layar penyelesaian (`completed`) untuk pengirim maupun penerima.
 *
 * - Pengirim: menampilkan konfirmasi penerimaan oleh browser tujuan dan tombol `Kirim Lagi`
 *   tanpa mengklaim file telah disimpan ke disk penerima.
 * - Penerima: menampilkan `File siap disimpan`, tombol `Simpan File` (nyata atau mock),
 *   dan tombol `Selesai`.
 */
export function createCompletedView(
  state: SessionState,
  callbacks: TerminalViewCallbacks,
): HTMLElement {
  resetTransferUiContinuity();

  const file = state.receivedFile ?? state.offeredFile ?? state.selectedFile;
  const safeFilename = getSafeDisplayFilename(file?.name);
  const safeSize = sanitizeByteValue(
    file?.size ?? state.transfer?.totalBytes ?? 0,
  );

  if (state.role === 'receiver') {
    const hasRealDownload = canOfferRealDownload(state);
    const isMockResult =
      state.isMockMode || state.receivedFile?.isMock === true;
    const heading =
      hasRealDownload || isMockResult
        ? 'File siap disimpan'
        : 'Tautan file belum tersedia';
    const description = hasRealDownload
      ? 'Data lengkap (100%) tersedia di browser ini. Pilih Simpan File untuk mengunduh ke perangkat.'
      : isMockResult
        ? 'Simulasi transfer selesai (100%). Pada mode nyata, tombol ini mengunduh file Blob hasil transfer.'
        : 'Sesi selesai, namun objek file siap simpan tidak ditemukan pada browser.';

    const saveFeedback = el('p', {
      className: 'hidden text-center text-xs',
      attrs: { role: 'status', 'aria-live': 'polite' },
    });

    const iosGuidance = isIosSafari()
      ? el(
          'div',
          {
            className:
              'flex items-start gap-2 rounded-xl border border-accent/20 bg-accent-soft px-3.5 py-2.5 text-left text-[11.5px] leading-relaxed text-ink-muted',
            attrs: { role: 'note', 'data-ios-safari-guidance': 'true' },
          },
          icons.info('mt-0.5 h-3.5 w-3.5 shrink-0 text-accent'),
          el('span', {
            text: 'Pengguna Safari iOS: ketuk Simpan File, konfirmasi Unduh, lalu buka atau simpan ke aplikasi Files (Save to Files).',
          }),
        )
      : el('p', {
          className: 'text-center text-[11.5px] leading-relaxed text-ink-subtle',
          text: 'Tautan simpan tetap tersedia hingga Anda menekan Selesai. Di Safari iOS, gunakan Save to Files.',
        });

    return el(
      'div',
      {
        className: 'animate-view-enter space-y-5',
        attrs: { 'data-completed-view': 'receiver' },
      },
      el(
        'div',
        { className: 'flex flex-col items-center space-y-2 text-center' },
        el(
          'div',
          {
            className: [
              'flex h-13 w-13 items-center justify-center rounded-2xl',
              hasRealDownload || isMockResult
                ? 'bg-success-soft text-success'
                : 'bg-warning-soft text-warning',
            ].join(' '),
          },
          hasRealDownload || isMockResult
            ? icons.check('w-6 h-6')
            : icons.alert('w-6 h-6'),
        ),
        el('h1', {
          className: 'text-[22px] font-semibold tracking-tight text-ink',
          text: heading,
        }),
        el('p', {
          className: 'max-w-[40ch] text-sm leading-relaxed text-ink-muted',
          text: description,
        }),
      ),
      file
        ? renderCompletedFileCard(
            safeFilename,
            safeSize,
            file.mime,
            hasRealDownload || isMockResult,
          )
        : null,
      el(
        'div',
        { className: 'space-y-2.5' },
        renderReceiverDownloadAction(state, safeFilename, callbacks, saveFeedback),
        saveFeedback,
        el(
          'button',
          {
            className:
              'min-h-[44px] w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:border-line-strong hover:bg-surface-subtle hover:text-ink',
            attrs: { type: 'button', 'data-finish-button': 'true' },
            on: { click: callbacks.onReset },
          },
          el('span', { text: 'Selesai' }),
        ),
      ),
      iosGuidance,
    );
  }

  return el(
    'div',
    {
      className: 'animate-view-enter space-y-5 text-center',
      attrs: { 'data-completed-view': 'sender' },
    },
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
        text: 'Transfer berhasil',
      }),
      el('p', {
        className: 'mx-auto max-w-[40ch] text-sm leading-relaxed text-ink-muted',
        text: 'Perangkat penerima telah mengonfirmasi seluruh data diterima lengkap (100%).',
      }),
    ),
    file ? renderCompletedFileCard(safeFilename, safeSize, null, true) : null,
    el('p', {
      className:
        'rounded-xl bg-surface-subtle/70 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-ink-subtle',
      text: 'Catatan: konfirmasi berarti file diterima di browser tujuan, bukan bukti pengguna telah menyimpannya ke penyimpanan perangkat.',
    }),
    el(
      'button',
      {
        className:
          'min-h-[46px] w-full rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white shadow-button transition-colors hover:bg-accent-hover',
        attrs: { type: 'button', 'data-send-again-button': 'true' },
        on: { click: callbacks.onReset },
      },
      el('span', { text: 'Kirim Lagi' }),
    ),
  );
}

export function createTerminalErrorView(
  state: SessionState,
  callbacks: TerminalViewCallbacks,
): HTMLElement {
  resetTransferUiContinuity();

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
