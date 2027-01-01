import type { SessionState } from '../../session/types.ts';
import { sanitizeMimeType } from '../../transfer/metadata.ts';
import { formatBinarySize } from '../../transfer/metrics.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';
import { createCrtComputerSprite } from '../pixelArt/sprites.ts';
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

export type OutcomeIconKey =
  | 'clock'
  | 'searchX'
  | 'users'
  | 'serverOff'
  | 'wifiOff'
  | 'close'
  | 'shield'
  | 'alert'
  | 'refresh';

export interface OutcomeInfo {
  readonly tone: 'danger' | 'warning' | 'neutral';
  readonly iconKey: OutcomeIconKey;
  readonly title: string;
  readonly fallbackMessage: string;
  readonly recoveryTips: ReadonlyArray<string>;
  readonly actionLabel: string;
  readonly showRetryIcon: boolean;
  readonly retainedFileHintText: string;
}

export function getOutcomeInfo(state: SessionState): OutcomeInfo {
  const isSender = state.role === 'sender';
  const defaultActionLabel = isSender ? 'Buat ruang baru' : 'Masukkan kode baru';
  const defaultRetainedHint = 'File tetap terpilih untuk percobaan ruang baru.';

  switch (state.outcomeCode) {
    case 'ROOM_EXPIRED':
      return {
        tone: 'warning',
        iconKey: 'clock',
        title: 'Ruang kedaluwarsa',
        fallbackMessage:
          'Waktu tunggu habis sebelum perangkat kedua bergabung. Buat ruang baru untuk mendapatkan kode baru.',
        recoveryTips: [
          'Pastikan perangkat penerima sudah siap membuka BeamP2P sebelum membuat kode baru.',
        ],
        actionLabel: defaultActionLabel,
        showRetryIcon: true,
        retainedFileHintText: defaultRetainedHint,
      };
    case 'ROOM_UNAVAILABLE':
      return {
        tone: 'warning',
        iconKey: 'searchX',
        title: 'Ruang tidak tersedia',
        fallbackMessage:
          'Kode salah, tidak ditemukan, atau ruang sudah ditutup. Periksa kembali enam digit termasuk nol di depan.',
        recoveryTips: [
          'Minta pengirim memastikan halaman kode masih aktif dan belum kedaluwarsa.',
        ],
        actionLabel: isSender ? 'Buat ruang baru' : 'Coba kode lain',
        showRetryIcon: true,
        retainedFileHintText: defaultRetainedHint,
      };
    case 'ROOM_FULL':
      return {
        tone: 'warning',
        iconKey: 'users',
        title: 'Ruang sudah penuh',
        fallbackMessage:
          'Ruang ini sudah digunakan oleh dua perangkat lain. Minta pengirim membuat ruang baru.',
        recoveryTips: [
          'Satu ruang hanya melayani satu pengirim dan satu penerima.',
        ],
        actionLabel: isSender ? 'Buat ruang baru' : 'Masukkan kode lain',
        showRetryIcon: false,
        retainedFileHintText: defaultRetainedHint,
      };
    case 'SERVER_BUSY':
      return {
        tone: 'warning',
        iconKey: 'serverOff',
        title: 'Server sedang sibuk',
        fallbackMessage:
          'Layanan signaling sedang penuh atau sementara tidak dapat memproses permintaan. Tunggu sebentar lalu coba lagi.',
        recoveryTips: ['Tunggu beberapa detik sebelum mencoba membuat atau bergabung ke ruang.'],
        actionLabel: 'Coba lagi',
        showRetryIcon: true,
        retainedFileHintText: defaultRetainedHint,
      };
    case 'RATE_LIMITED':
      return {
        tone: 'warning',
        iconKey: 'clock',
        title: 'Terlalu banyak percobaan',
        fallbackMessage:
          'Permintaan dibatasi sementara demi keamanan layanan. Tunggu beberapa saat sebelum mencoba lagi.',
        recoveryTips: ['Hindari menekan Buat ruang atau Gabung berulang kali dalam waktu singkat.'],
        actionLabel: 'Coba lagi',
        showRetryIcon: true,
        retainedFileHintText: defaultRetainedHint,
      };
    case 'PEER_DISCONNECTED':
      return {
        tone: 'danger',
        iconKey: 'wifiOff',
        title: 'Perangkat lain terputus',
        fallbackMessage:
          'Perangkat lain terputus sebelum proses selesai. Data parsial telah dibuang dengan aman.',
        recoveryTips: [
          'Pastikan tab BeamP2P di kedua perangkat tetap terbuka dan layar tidak terkunci.',
          'Jika koneksi jaringan berpindah, mulai ruang baru dari awal.',
        ],
        actionLabel: defaultActionLabel,
        showRetryIcon: true,
        retainedFileHintText: defaultRetainedHint,
      };
    case 'CONNECTION_FAILED':
      return {
        tone: 'danger',
        iconKey: 'wifiOff',
        title: 'Koneksi langsung gagal',
        fallbackMessage:
          'Koneksi langsung gagal. Coba Wi-Fi lain atau jaringan yang sama.',
        recoveryTips: [
          'Hubungkan kedua perangkat ke Wi-Fi atau hotspot yang sama bila memungkinkan.',
          'Nonaktifkan VPN atau periksa apakah firewall kantor/kampus memblokir WebRTC.',
        ],
        actionLabel: 'Coba lagi',
        showRetryIcon: true,
        retainedFileHintText: defaultRetainedHint,
      };
    case 'TIMEOUT': {
      let title = 'Waktu tunggu habis';
      let tips: ReadonlyArray<string> = [
        'Pastikan kedua perangkat aktif dan memiliki koneksi stabil, lalu mulai sesi baru.',
      ];
      if (state.outcomeMessage === 'Waktu verifikasi habis.') {
        title = 'Waktu verifikasi habis';
        tips = [
          'Cocokkan kode verifikasi kedua layar dalam 2 menit setelah perangkat tersambung.',
        ];
      } else if (state.outcomeMessage === 'Waktu persetujuan habis.') {
        title = 'Waktu persetujuan habis';
        tips = [
          'Penerima perlu menekan Terima atau Tolak dalam 2 menit setelah tawaran file muncul.',
        ];
      } else if (
        state.outcomeMessage &&
        /transfer/i.test(state.outcomeMessage)
      ) {
        title = 'Waktu transfer habis';
        tips = [
          'Pastikan kedua tab tetap terbuka dan jaringan tidak terhenti saat transfer berjalan.',
        ];
      }
      return {
        tone: 'warning',
        iconKey: 'clock',
        title,
        fallbackMessage:
          'Transfer atau langkah protokol tidak selesai dalam batas waktu yang ditentukan. Silakan mulai sesi baru.',
        recoveryTips: tips,
        actionLabel: defaultActionLabel,
        showRetryIcon: true,
        retainedFileHintText: defaultRetainedHint,
      };
    }
    case 'USER_CANCELLED':
      return {
        tone: 'neutral',
        iconKey: 'close',
        title: 'Transfer dibatalkan',
        fallbackMessage:
          'Proses dihentikan karena pembatalan oleh Anda atau perangkat lawan. Data parsial telah dibersihkan dari browser.',
        recoveryTips: isSender
          ? ['Mulai ruang baru kapan saja jika ingin mengirim ulang file dari awal.']
          : ['Minta kode ruang baru dari pengirim bila Anda masih ingin menerima file.'],
        actionLabel: defaultActionLabel,
        showRetryIcon: false,
        retainedFileHintText: defaultRetainedHint,
      };
    case 'USER_DECLINED':
      return {
        tone: 'warning',
        iconKey: 'close',
        title: 'File ditolak',
        fallbackMessage:
          'File ditolak oleh penerima. Tidak ada byte isi file yang dikirim.',
        recoveryTips: isSender
          ? ['Pastikan penerima mengenali nama dan ukuran file sebelum mencoba lagi.']
          : ['Masukkan kode baru jika Anda menerima penawaran lain dari pengirim tepercaya.'],
        actionLabel: defaultActionLabel,
        showRetryIcon: false,
        retainedFileHintText: defaultRetainedHint,
      };
    case 'VERIFICATION_MISMATCH':
      return {
        tone: 'danger',
        iconKey: 'shield',
        title: 'Verifikasi tidak cocok',
        fallbackMessage:
          'Kode keamanan kedua perangkat tidak cocok. Sesi dihentikan demi keamanan; buat ruang baru.',
        recoveryTips: [
          'Pastikan kode ruang 6 digit diberikan langsung kepada penerima yang benar.',
        ],
        actionLabel: defaultActionLabel,
        showRetryIcon: true,
        retainedFileHintText: defaultRetainedHint,
      };
    case 'TOO_LARGE':
      return {
        tone: 'warning',
        iconKey: 'alert',
        title: 'Ukuran file melebihi batas',
        fallbackMessage:
          'Ukuran file melampaui batas memori yang diizinkan perangkat tujuan.',
        recoveryTips: isSender
          ? [
              'Pilih file yang lebih kecil, atau minta penerima menaikkan batas ukuran / memakai browser desktop.',
            ]
          : [
              'Bila perangkat Anda mendukung, naikkan batas terima di halaman awal atau gunakan browser desktop.',
            ],
        actionLabel: isSender ? 'Kembali & pilih file' : 'Masukkan kode baru',
        showRetryIcon: false,
        retainedFileHintText:
          'Kembali ke awal untuk memilih file lebih kecil atau menghapus file ini.',
      };
    case 'READ_FAILED':
      return {
        tone: 'danger',
        iconKey: 'alert',
        title: 'Gagal membaca file',
        fallbackMessage:
          'File sumber tidak dapat dibaca. Pastikan file belum dipindahkan, dihapus, atau diubah saat pengiriman.',
        recoveryTips: [
          'Pilih ulang file dari penyimpanan lokal sebelum membuat ruang baru.',
        ],
        actionLabel: isSender ? 'Pilih file lain' : 'Masukkan kode baru',
        showRetryIcon: true,
        retainedFileHintText:
          'Pastikan file masih tersedia di perangkat, atau ganti dengan file lain.',
      };
    case 'SIZE_MISMATCH':
      return {
        tone: 'danger',
        iconKey: 'alert',
        title: 'Ukuran file tidak valid',
        fallbackMessage:
          'Ukuran atau jumlah potongan data yang diterima tidak cocok dengan metadata. Data parsial telah dibuang.',
        recoveryTips: [
          'Pastikan file sumber tidak diubah selama pengiriman berlangsung, lalu ulangi dari awal.',
        ],
        actionLabel: defaultActionLabel,
        showRetryIcon: true,
        retainedFileHintText: defaultRetainedHint,
      };
    case 'BUFFER_FAILED':
      return {
        tone: 'danger',
        iconKey: 'alert',
        title: isSender
          ? 'Gagal mengirim data'
          : 'Memori perangkat tidak mencukupi',
        fallbackMessage: isSender
          ? 'Pengiriman terhenti karena batas buffer browser. Coba tutup tab berat atau gunakan file lebih kecil.'
          : 'Browser gagal menyiapkan penyimpanan sementara file. Tutup tab lain, gunakan ukuran lebih kecil, atau beralih ke desktop.',
        recoveryTips: [
          'Tutup tab atau aplikasi berat lainnya agar memori browser lebih lega.',
        ],
        actionLabel: defaultActionLabel,
        showRetryIcon: true,
        retainedFileHintText: defaultRetainedHint,
      };
    case 'UNCONFIRMED_RECEIPT':
      return {
        tone: 'warning',
        iconKey: 'clock',
        title: 'Penerimaan belum terkonfirmasi',
        fallbackMessage:
          'Data telah selesai dikirim, tetapi perangkat penerima belum mengirimkan konfirmasi penerimaan lengkap. Transfer tidak dapat dinyatakan berhasil.',
        recoveryTips: [
          'Tanyakan apakah perangkat penerima sudah menampilkan tombol Simpan File.',
          'Jika belum, buat ruang baru untuk mengirim ulang dari awal.',
        ],
        actionLabel: defaultActionLabel,
        showRetryIcon: true,
        retainedFileHintText: defaultRetainedHint,
      };
    case 'UNSUPPORTED_CHANNEL':
      return {
        tone: 'danger',
        iconKey: 'alert',
        title: 'Browser belum mendukung saluran transfer',
        fallbackMessage:
          'Browser tidak mendukung ukuran pesan WebRTC DataChannel yang diperlukan BeamP2P.',
        recoveryTips: [
          'Gunakan versi terbaru Chrome, Firefox, atau Safari di perangkat Anda.',
        ],
        actionLabel: 'Kembali ke awal',
        showRetryIcon: false,
        retainedFileHintText: defaultRetainedHint,
      };
    case 'PROTOCOL_ERROR':
    case 'BAD_MESSAGE':
    case 'INVALID_STATE':
      return {
        tone: 'danger',
        iconKey: 'alert',
        title: 'Terjadi kesalahan protokol',
        fallbackMessage:
          'Pesan yang diterima tidak sesuai urutan atau kontrak transfer. Mulai sesi baru untuk mencoba lagi.',
        recoveryTips: [
          'Jika masalah berulang, muat ulang halaman di kedua perangkat.',
        ],
        actionLabel: defaultActionLabel,
        showRetryIcon: true,
        retainedFileHintText: defaultRetainedHint,
      };
    case 'UNSUPPORTED_VERSION':
      return {
        tone: 'warning',
        iconKey: 'refresh',
        title: 'Versi aplikasi tidak cocok',
        fallbackMessage:
          'Versi BeamP2P di kedua perangkat berbeda. Muat ulang halaman pada kedua perangkat lalu coba kembali.',
        recoveryTips: ['Pastikan kedua tab memuat versi BeamP2P terbaru.'],
        actionLabel: 'Mulai ulang',
        showRetryIcon: true,
        retainedFileHintText: defaultRetainedHint,
      };
    default:
      return state.phase === 'error'
        ? {
            tone: 'danger',
            iconKey: 'wifiOff',
            title: 'Transfer gagal',
            fallbackMessage:
              'Sesi telah dihentikan. Data parsial dibuang dari browser.',
            recoveryTips: [
              'Periksa koneksi kedua perangkat lalu mulai sesi baru.',
            ],
            actionLabel: defaultActionLabel,
            showRetryIcon: true,
            retainedFileHintText: defaultRetainedHint,
          }
        : {
            tone: 'neutral',
            iconKey: 'close',
            title: 'Transfer dibatalkan',
            fallbackMessage:
              'Sesi telah dihentikan. Data parsial dibuang dari browser.',
            recoveryTips: [],
            actionLabel: defaultActionLabel,
            showRetryIcon: false,
            retainedFileHintText: defaultRetainedHint,
          };
  }
}

function createPixelConfettiBurst(): HTMLElement {
  return el(
    'div',
    { className: 'pixel-confetti', attrs: { 'aria-hidden': 'true' } },
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((idx) =>
      el('span', { className: `pixel-confetti-piece pixel-confetti-p${idx}` }),
    ),
  );
}

function renderReceiverDownloadAction(
  state: SessionState,
  safeFilename: string,
  callbacks: TerminalViewCallbacks,
  saveFeedback: HTMLElement,
): HTMLElement {
  if (canOfferRealDownload(state)) {
    const downloadUrl = state.receivedFile.downloadUrl;
    return el(
      'a',
      {
        className: 'pixel-btn pixel-btn-primary w-full',
        attrs: {
          href: downloadUrl,
          download: safeFilename,
          rel: 'noopener noreferrer',
          'data-real-download-link': 'true',
        },
        on: {
          click: () => {
            saveFeedback.className = 'text-center text-xs font-semibold text-success';
            saveFeedback.textContent =
              'Unduhan diminta ke browser. Jika file belum tersimpan, Anda dapat menekan Simpan File kembali.';
          },
        },
      },
      icons.download('w-4 h-4'),
      el('span', { text: 'Simpan File' }),
    );
  }

  const isMockResult =
    state.isMockMode || state.receivedFile?.isMock === true;
  if (isMockResult) {
    return el(
      'button',
      {
        className: 'pixel-btn pixel-btn-primary w-full',
        attrs: {
          type: 'button',
          'data-mock-download-button': 'true',
        },
        on: {
          click: () => {
            callbacks.onMockSaveFile();
            saveFeedback.className = 'text-center text-xs font-semibold text-warning';
            saveFeedback.textContent =
              'Mode simulasi: tidak ada file nyata yang diunduh pada mode mock.';
          },
        },
      },
      icons.download('w-4 h-4'),
      el('span', { text: 'Simpan File' }),
    );
  }

  return el(
    'div',
    {
      className:
        'flex items-start gap-2.5 border-2 border-line bg-warning-soft px-3.5 py-3 text-left text-xs leading-relaxed text-warning',
      attrs: { role: 'alert', 'data-download-unavailable': 'true' },
    },
    icons.alert('mt-0.5 h-4 w-4 shrink-0'),
    el('span', {
      text: 'Tautan unduhan file belum tersedia atau tidak valid. Demi keamanan, file parsial maupun tautan yang belum terverifikasi tidak ditampilkan.',
    }),
  );
}

function renderCompletedFileCard(
  safeFilename: string,
  safeSize: number,
  metaLine: string | null,
  showVerifiedBadge: boolean,
): HTMLElement {
  const isZeroByte = safeSize === 0;
  const sizeText = isZeroByte
    ? `${formatBinarySize(safeSize)} · File kosong`
    : formatBinarySize(safeSize);

  return el(
    'div',
    { className: 'pixel-card flex items-start gap-3 px-3.5 py-3 text-left' },
    el(
      'div',
      {
        className:
          'flex h-10 w-10 shrink-0 items-center justify-center border-2 border-line bg-[#8ED36A] text-[#171B4B]',
      },
      icons.file('h-5 w-5'),
    ),
    el(
      'div',
      { className: 'min-w-0 flex-1 space-y-1' },
      el('p', {
        className:
          'break-words [overflow-wrap:anywhere] text-sm font-bold leading-snug text-ink',
        text: safeFilename,
        attrs: { title: safeFilename, 'data-completed-filename': 'true' },
      }),
      el(
        'div',
        { className: 'flex flex-wrap items-center gap-x-2 gap-y-1' },
        el('p', {
          className: 'text-xs font-medium text-ink-muted tabular-nums',
          text: sizeText,
        }),
        showVerifiedBadge
          ? el('span', {
              className:
                'shrink-0 border-2 border-line bg-[#8ED36A] px-2 py-0.5 font-pixel text-[9.5px] font-bold text-[#171B4B] tabular-nums',
              text: '100%',
            })
          : null,
      ),
      metaLine
        ? el('p', {
            className: 'break-words [overflow-wrap:anywhere] text-[11px] text-ink-subtle',
            text: metaLine,
          })
        : null,
    ),
  );
}

function renderCompletedRoleBadges(
  role: SessionState['role'],
  isMock: boolean,
  isReady: boolean,
): HTMLElement {
  const roleLabel =
    role === 'sender'
      ? 'Pengirim · Terkonfirmasi'
      : isReady
        ? 'Penerima · Siap disimpan'
        : 'Penerima';
  const roleBadgeClass = isReady
    ? 'pixel-badge bg-[#8ED36A] text-[#171B4B]'
    : 'pixel-badge bg-warning-soft text-warning';

  return el(
    'div',
    { className: 'flex flex-wrap items-center justify-center gap-2' },
    el('span', {
      className: roleBadgeClass,
      text: roleLabel,
      attrs: { 'data-completed-role-badge': role },
    }),
    isMock
      ? el('span', {
          className: 'pixel-badge bg-warning-soft text-warning',
          text: 'Simulasi lokal',
        })
      : null,
  );
}

function createGuardedResetButton(
  label: string,
  className: string,
  dataAttr: string,
  onReset: () => void,
): HTMLButtonElement {
  let clicked = false;
  const button = el(
    'button',
    {
      className: `${className} disabled:cursor-not-allowed disabled:opacity-60`,
      attrs: { type: 'button', [dataAttr]: 'true' },
      on: {
        click: () => {
          if (clicked) return;
          clicked = true;
          button.disabled = true;
          button.setAttribute('aria-busy', 'true');
          onReset();
        },
      },
    },
    el('span', { text: label }),
  );
  return button;
}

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
    const isReady = hasRealDownload || isMockResult;
    const heading = isReady
      ? 'File siap disimpan'
      : 'Tautan file belum tersedia';
    const description = hasRealDownload
      ? 'Seluruh byte (100%) telah diterima dan diverifikasi di browser ini. Pilih Simpan File untuk menyimpan ke perangkat.'
      : isMockResult
        ? 'Simulasi transfer selesai (100%). Pada mode nyata, tombol ini mengunduh file Blob hasil transfer.'
        : 'Sesi selesai, namun objek file siap simpan tidak ditemukan pada browser.';

    const claimedMime = state.offeredFile?.mime
      ? sanitizeMimeType(state.offeredFile.mime)
      : null;
    const storedMime = state.receivedFile?.mime
      ? sanitizeMimeType(state.receivedFile.mime)
      : null;
    let receiverMetaLine: string | null = null;
    if (claimedMime && storedMime && claimedMime !== storedMime) {
      receiverMetaLine = `Klaim tipe pengirim: ${claimedMime} · Disimpan aman sebagai ${storedMime}`;
    } else if (claimedMime) {
      receiverMetaLine = `Klaim tipe pengirim: ${claimedMime}`;
    } else if (storedMime) {
      receiverMetaLine = `Tipe simpan aman: ${storedMime}`;
    }

    const saveFeedback = el('p', {
      className: 'hidden text-center text-xs',
      attrs: { role: 'status', 'aria-live': 'polite' },
    });

    const iosGuidance = isIosSafari()
      ? el(
          'div',
          {
            className:
              'flex items-start gap-2 border-2 border-line bg-accent-soft px-3 py-2.5 text-left text-[11.5px] leading-relaxed text-ink-muted',
            attrs: { role: 'note', 'data-ios-safari-guidance': 'true' },
          },
          icons.info('mt-0.5 h-3.5 w-3.5 shrink-0 text-accent'),
          el('span', {
            text: 'Pengguna Safari iOS: ketuk Simpan File, konfirmasi Unduh, lalu buka atau simpan ke aplikasi Files (Save to Files).',
          }),
        )
      : el('p', {
          className: 'text-center text-[11.5px] leading-relaxed text-ink-subtle',
          text: 'Tautan simpan tetap tersedia hingga Anda menekan Selesai (yang menghapus salinan sementara di memori browser). Di Safari iOS, gunakan Save to Files.',
        });

    const finishBtn = createGuardedResetButton(
      'Selesai',
      'pixel-btn pixel-btn-secondary w-full',
      'data-finish-button',
      callbacks.onReset,
    );

    return el(
      'div',
      {
        className: 'animate-view-enter relative space-y-4',
        attrs: { 'data-completed-view': 'receiver' },
      },
      isReady ? createPixelConfettiBurst() : null,
      el(
        'div',
        { className: 'flex flex-col items-center space-y-2 text-center' },
        renderCompletedRoleBadges('receiver', isMockResult, isReady),
        createCrtComputerSprite(isReady ? 'completed' : 'waiting', {
          className: 'h-20 w-24 pixel-art',
        }),
        el('h1', {
          className: 'font-display text-[26px] leading-tight font-bold text-ink',
          text: heading,
        }),
        el('p', {
          className: 'max-w-[40ch] text-[13px] leading-relaxed text-ink-muted',
          text: description,
        }),
      ),
      file
        ? renderCompletedFileCard(
            safeFilename,
            safeSize,
            receiverMetaLine,
            isReady,
          )
        : null,
      el(
        'div',
        { className: 'space-y-2.5' },
        renderReceiverDownloadAction(state, safeFilename, callbacks, saveFeedback),
        saveFeedback,
        finishBtn,
      ),
      iosGuidance,
    );
  }

  const senderMetaLine = file?.mime ? `Tipe file: ${sanitizeMimeType(file.mime)}` : null;
  const sendAgainBtn = createGuardedResetButton(
    'Kirim Lagi',
    'pixel-btn pixel-btn-primary w-full',
    'data-send-again-button',
    callbacks.onReset,
  );

  return el(
    'div',
    {
      className: 'animate-view-enter relative space-y-4 text-center',
      attrs: { 'data-completed-view': 'sender' },
    },
    createPixelConfettiBurst(),
    el(
      'div',
      { className: 'flex flex-col items-center space-y-2' },
      renderCompletedRoleBadges('sender', state.isMockMode, true),
      createCrtComputerSprite('completed', {
        className: 'h-20 w-24 pixel-art',
      }),
      el(
        'div',
        { className: 'space-y-1.5' },
        el('h1', {
          className: 'font-display text-[26px] leading-tight font-bold text-ink',
          text: 'Transfer berhasil',
        }),
        el('p', {
          className: 'mx-auto max-w-[40ch] text-[13px] leading-relaxed text-ink-muted',
          text: 'Perangkat penerima telah mengonfirmasi seluruh data diterima lengkap (100%).',
        }),
      ),
    ),
    file ? renderCompletedFileCard(safeFilename, safeSize, senderMetaLine, true) : null,
    el('p', {
      className:
        'pixel-card-inset px-3.5 py-2.5 text-[11.5px] leading-relaxed text-ink-subtle',
      text: 'Catatan: konfirmasi berarti file diterima di browser tujuan, bukan bukti pengguna telah menyimpannya ke penyimpanan perangkat.',
    }),
    sendAgainBtn,
  );
}

function renderRecoveryTips(tips: ReadonlyArray<string>): HTMLElement | null {
  if (tips.length === 0) {
    return null;
  }
  return el(
    'div',
    {
      className: 'pixel-card-inset px-3.5 py-3 text-left',
      attrs: { 'data-recovery-tips': 'true' },
    },
    el('p', {
      className: 'font-pixel text-[10px] font-bold tracking-wide text-ink-muted uppercase',
      text: 'Langkah yang bisa dicoba',
    }),
    el(
      'ul',
      { className: 'mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-ink-muted' },
      ...tips.map((tip) => el('li', { text: tip })),
    ),
  );
}

export function createTerminalErrorView(
  state: SessionState,
  callbacks: TerminalViewCallbacks,
): HTMLElement {
  resetTransferUiContinuity();

  const isError = state.phase === 'error';
  const presentation = getOutcomeInfo(state);
  const badgeClass =
    presentation.tone === 'danger'
      ? 'pixel-badge bg-[#F87575] text-[#171B4B]'
      : presentation.tone === 'warning'
        ? 'pixel-badge bg-warning-soft text-warning'
        : 'pixel-badge bg-surface-subtle text-ink-muted';

  let resetClicked = false;
  const actionBtn = el(
    'button',
    {
      className: 'pixel-btn pixel-btn-primary w-full',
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

  const safeRetainedFilename = state.selectedFile
    ? getSafeDisplayFilename(state.selectedFile.name)
    : null;

  const retainedFileHint =
    state.role === 'sender' && state.selectedFile && safeRetainedFilename
      ? el(
          'div',
          { className: 'pixel-card flex items-start gap-2.5 px-3.5 py-2.5 text-left text-xs text-ink-muted' },
          icons.file('mt-0.5 h-4 w-4 shrink-0 text-accent'),
          el(
            'div',
            { className: 'min-w-0 flex-1 space-y-0.5' },
            el('p', {
              className:
                'break-words [overflow-wrap:anywhere] font-bold leading-snug text-ink',
              text: safeRetainedFilename,
              attrs: { title: safeRetainedFilename },
            }),
            el('p', {
              className: 'text-[11px] leading-snug text-ink-subtle tabular-nums',
              text: `${formatBinarySize(sanitizeByteValue(state.selectedFile.size))} · ${presentation.retainedFileHintText}`,
            }),
          ),
        )
      : null;

  return el(
    'div',
    {
      className: 'animate-view-enter space-y-4 text-center',
      attrs: { role: isError ? 'alert' : 'status' },
    },
    el(
      'div',
      { className: 'flex flex-col items-center space-y-2' },
      el('span', {
        className: badgeClass,
        text: isError ? 'Terhenti' : 'Dibatalkan',
      }),
      createCrtComputerSprite(isError ? 'error' : 'cancelled', {
        className: 'h-20 w-24 pixel-art',
      }),
      el(
        'div',
        { className: 'space-y-1.5' },
        el('h1', {
          className: 'font-display text-[26px] leading-tight font-bold text-ink',
          text: presentation.title,
        }),
        el('p', {
          className: 'mx-auto max-w-[40ch] text-[13px] leading-relaxed text-ink-muted',
          text: state.outcomeMessage ?? presentation.fallbackMessage,
        }),
        state.outcomeCode
          ? el('p', {
              className: 'pt-1 font-mono text-[11px] font-semibold text-ink-subtle',
              text: `Kode status: ${state.outcomeCode}`,
            })
          : null,
      ),
    ),
    renderRecoveryTips(presentation.recoveryTips),
    retainedFileHint,
    actionBtn,
  );
}
