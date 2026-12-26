import type { ReceivedFileReady, SessionState } from '../../session/types.ts';
import { sanitizeFilename } from '../../transfer/metadata.ts';
import {
  computeDisplayPercent,
  formatBinarySize,
  formatSpeedMb,
} from '../../transfer/metrics.ts';

/**
 * Snapshot telemetri yang sudah dibersihkan agar UI tidak pernah menampilkan
 * `NaN`, `Infinity`, angka negatif, atau progres palsu.
 */
export interface NormalizedTransferDisplay {
  /** Byte yang ditampilkan (selalu dalam rentang aman `0..totalBytes`). */
  readonly bytesTransferred: number;
  /** Total ukuran file dalam byte (selalu >= 0 dan terhingga). */
  readonly totalBytes: number;
  /** Persentase tampilan: 0..99 saat aktif, 100 hanya saat `completed`. */
  readonly percent: number;
  /** Teks ukuran terkirim vs total (contoh: "32,0 MiB dari 50,0 MiB"). */
  readonly sizeProgressText: string;
  /** Teks kecepatan desimal 2 angka belakang koma, atau "—". */
  readonly speedText: string;
  /** Keterangan singkat saat kecepatan belum tersedia / dijeda (opsional). */
  readonly speedCaption: string | null;
  /** Teks estimasi sisa waktu Bahasa Indonesia, atau "—". */
  readonly etaText: string;
  /** Keterangan singkat saat ETA belum tersedia / tidak relevan (opsional). */
  readonly etaCaption: string | null;
  /** True jika data `state.transfer` belum tersedia dari engine. */
  readonly isMetricsPending: boolean;
  /** True jika ukuran file tepat 0 byte. */
  readonly isZeroByteFile: boolean;
  /** True jika semua byte sudah dikirim dan menunggu pesan `complete`. */
  readonly awaitingConfirmation: boolean;
  /** True jika koneksi sedang dipulihkan (`reconnecting`). */
  readonly reconnecting: boolean;
}

/**
 * Mengubah nilai byte mentah menjadi integer nonnegatif yang aman ditampilkan.
 * Menghindari `NaN`, `Infinity`, `-Infinity`, dan angka negatif.
 */
export function sanitizeByteValue(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.floor(value);
}

/**
 * Mengubah kecepatan transfer (byte/detik) menjadi nilai positif yang aman,
 * atau `null` bila belum tersedia/tidak valid/nol.
 */
export function sanitizeSpeedBytesPerSec(
  bytesPerSecond: number | null,
): number | null {
  if (
    bytesPerSecond === null ||
    !Number.isFinite(bytesPerSecond) ||
    bytesPerSecond <= 0
  ) {
    return null;
  }
  return bytesPerSecond;
}

/**
 * Memvalidasi estimasi sisa waktu (detik) agar selalu nonnegatif dan terhingga.
 * Mengembalikan `null` jika tidak tersedia atau tidak valid.
 */
export function sanitizeEtaSeconds(etaSeconds: number | null): number | null {
  if (
    etaSeconds === null ||
    !Number.isFinite(etaSeconds) ||
    etaSeconds < 0
  ) {
    return null;
  }
  return etaSeconds;
}

/**
 * Memformat estimasi sisa waktu ke Bahasa Indonesia yang mudah dibaca.
 *
 * Contoh hasil:
 * - `null` atau nilai tidak valid -> `"—"`
 * - `0` -> `"Kurang dari 1 detik"`
 * - `3` -> `"3 detik"`
 * - `125` -> `"2 menit 5 detik"`
 * - `3660` -> `"1 jam 1 menit"`
 */
export function formatReadableEta(etaSeconds: number | null): string {
  const safe = sanitizeEtaSeconds(etaSeconds);
  if (safe === null) {
    return '—';
  }

  // Nilai 0 detik saat transfer masih berjalan berarti sisa < 1 detik.
  if (safe === 0) {
    return 'Kurang dari 1 detik';
  }

  const totalSeconds = Math.ceil(safe);
  if (totalSeconds < 60) {
    return `${totalSeconds} detik`;
  }

  if (totalSeconds < 3_600) {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    if (seconds === 0) {
      return `${minutes} menit`;
    }
    return `${minutes} menit ${seconds} detik`;
  }

  const hours = Math.floor(totalSeconds / 3_600);
  const remainingMinutes = Math.floor((totalSeconds % 3_600) / 60);
  if (remainingMinutes === 0) {
    return `${hours} jam`;
  }
  return `${hours} jam ${remainingMinutes} menit`;
}

/**
 * Menentukan keterangan singkat yang jujur ketika nilai kecepatan atau ETA
 * belum tersedia (`"—"`), tanpa mengarang angka palsu.
 */
export function getMetricStatusCaption(
  metric: 'speed' | 'eta',
  context: {
    readonly isCompleted: boolean;
    readonly isMetricsPending: boolean;
    readonly isZeroByteFile: boolean;
    readonly reconnecting: boolean;
    readonly awaitingConfirmation: boolean;
    readonly hasSpeed: boolean;
    readonly hasEta: boolean;
  },
): string | null {
  if (context.isCompleted) {
    return null;
  }
  if (context.isZeroByteFile) {
    return 'File kosong';
  }
  if (context.reconnecting) {
    return 'Dijeda sementara';
  }
  if (metric === 'eta' && context.awaitingConfirmation) {
    return 'Menunggu konfirmasi';
  }
  if (metric === 'speed' && context.awaitingConfirmation && !context.hasSpeed) {
    return 'Menunggu konfirmasi';
  }
  if (context.isMetricsPending) {
    return 'Menyiapkan...';
  }
  if (metric === 'speed' && !context.hasSpeed) {
    return 'Menunggu sampel';
  }
  if (metric === 'eta' && !context.hasEta) {
    return 'Menghitung...';
  }
  return null;
}

/**
 * Mengambil dan menormalkan seluruh metrik dari `state.transfer` untuk layar transfer.
 *
 * Prinsip penting:
 * - Menggunakan data nyata dari `state.transfer` saja (tidak ada timer progres palsu).
 * - Membatasi progres maksimal 99% selama `phase === 'transferring'`.
 * - Menyembunyikan ETA ("—") saat `awaitingConfirmation`, `reconnecting`,
 *   file 0 byte, atau ketika kecepatan belum tersedia / bernilai nol.
 */
export function normalizeTransferMetrics(
  state: SessionState,
  isCompleted: boolean,
): NormalizedTransferDisplay {
  const file = state.offeredFile ?? state.selectedFile;
  const fallbackTotal = sanitizeByteValue(file?.size ?? 0);
  const rawMetrics = state.transfer;
  const isMetricsPending = !isCompleted && rawMetrics === null;

  const totalBytes = rawMetrics
    ? sanitizeByteValue(rawMetrics.totalBytes)
    : fallbackTotal;

  // Pastikan byte terkirim tidak pernah negatif maupun melampaui totalBytes.
  const rawTransferred = rawMetrics
    ? sanitizeByteValue(rawMetrics.bytesTransferred)
    : 0;
  const bytesTransferred =
    totalBytes > 0 ? Math.min(rawTransferred, totalBytes) : 0;

  const isZeroByteFile = totalBytes === 0;
  const awaitingConfirmation =
    !isCompleted && Boolean(rawMetrics?.awaitingConfirmation);
  const reconnecting = !isCompleted && Boolean(rawMetrics?.reconnecting);

  // Gunakan fungsi proyek yang sudah ada agar rumus persen tetap konsisten.
  const percent = computeDisplayPercent(
    bytesTransferred,
    totalBytes,
    isCompleted,
  );

  const safeSpeed =
    !isCompleted && !reconnecting && !isZeroByteFile && rawMetrics
      ? sanitizeSpeedBytesPerSec(rawMetrics.bytesPerSecond)
      : null;

  const speedText = formatSpeedMb(safeSpeed);

  // Jangan tampilkan ETA yang menyesatkan saat menunggu konfirmasi, reconnect,
  // file kosong, selesai, atau saat kecepatan bernilai nol/belum ada.
  const shouldHideEta =
    isCompleted ||
    awaitingConfirmation ||
    reconnecting ||
    isZeroByteFile ||
    safeSpeed === null;

  const etaText = shouldHideEta
    ? '—'
    : formatReadableEta(rawMetrics?.etaSeconds ?? null);

  const captionContext = {
    isCompleted,
    isMetricsPending,
    isZeroByteFile,
    reconnecting,
    awaitingConfirmation,
    hasSpeed: speedText !== '—',
    hasEta: etaText !== '—',
  };

  const sizeProgressText = `${formatBinarySize(bytesTransferred)} dari ${formatBinarySize(totalBytes)}`;

  return {
    bytesTransferred,
    totalBytes,
    percent,
    sizeProgressText,
    speedText,
    speedCaption: getMetricStatusCaption('speed', captionContext),
    etaText,
    etaCaption: getMetricStatusCaption('eta', captionContext),
    isMetricsPending,
    isZeroByteFile,
    awaitingConfirmation,
    reconnecting,
  };
}

/**
 * Menjaga agar nama file yang ditampilkan atau dipakai pada atribut `download`
 * selalu melalui sanitasi proyek (pertahanan berlapis / defense in depth).
 */
export function getSafeDisplayFilename(rawName: string | null | undefined): string {
  if (!rawName || rawName.trim().length === 0) {
    return 'download.bin';
  }
  return sanitizeFilename(rawName);
}

/**
 * Memastikan URL unduhan adalah Blob Object URL (`blob:`) yang valid.
 * Menolak skema berbahaya/tidak relevan seperti `javascript:`, `data:`, atau `http:`.
 */
export function isSafeBlobDownloadUrl(url: string | null | undefined): url is string {
  if (typeof url !== 'string') {
    return false;
  }
  if (url !== url.trim() || url.length <= 'blob:'.length) {
    return false;
  }
  if (/[\s\u0000-\u001F\u007F]/.test(url) || !url.startsWith('blob:')) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'blob:') {
    return false;
  }

  // Tolak skema bersarang berbahaya seperti `blob:javascript:...` atau `blob:data:...`.
  const inner = url.slice('blob:'.length);
  if (/^(?:javascript|data|vbscript|file):/i.test(inner)) {
    return false;
  }

  // Di browser nyata, Blob URL lokal selalu memiliki origin yang sama dengan halaman.
  if (
    typeof window !== 'undefined' &&
    window.location?.origin &&
    window.location.origin !== 'null'
  ) {
    return parsed.origin === window.location.origin;
  }

  return true;
}

/**
 * Mengecek apakah UI boleh menampilkan tautan unduhan file NYATA (`<a download>`).
 *
 * Syarat ketat (PRD FR-10 & keamanan Phase 7B):
 * 1. Peran harus `receiver` dan fase harus `completed`.
 * 2. Tidak boleh ada `outcomeCode` error/pembatalan.
 * 3. `state.receivedFile` harus ada dan `isMock === false`.
 * 4. `downloadUrl` wajib berupa Blob URL valid (`blob:...`).
 * 5. Status tidak sedang `awaitingConfirmation`.
 * 6. Ukuran file wajib safe integer nonnegatif dan cocok dengan `state.transfer.totalBytes`
 *    bila objek `state.transfer` tersedia.
 */
export function canOfferRealDownload(
  state: SessionState,
): state is SessionState & { readonly receivedFile: ReceivedFileReady & { readonly downloadUrl: string } } {
  if (state.role !== 'receiver' || state.phase !== 'completed') {
    return false;
  }
  if (state.outcomeCode !== null) {
    return false;
  }

  const received = state.receivedFile;
  if (!received || received.isMock) {
    return false;
  }
  if (!isSafeBlobDownloadUrl(received.downloadUrl)) {
    return false;
  }
  if (!Number.isSafeInteger(received.size) || received.size < 0) {
    return false;
  }

  if (state.transfer !== null) {
    if (state.transfer.awaitingConfirmation) {
      return false;
    }
    if (
      state.transfer.bytesTransferred !== state.transfer.totalBytes ||
      received.size !== state.transfer.totalBytes
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Deteksi sederhana Safari pada iOS / iPadOS (termasuk mode desktop iPadOS)
 * untuk menampilkan petunjuk penyimpanan lewat aplikasi Files.
 */
export function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent ?? '';
  const platform = navigator.platform ?? '';
  const maxTouchPoints = navigator.maxTouchPoints ?? 0;

  const isIosDevice =
    /iPad|iPhone|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && maxTouchPoints > 1) ||
    (platform === 'MacIntel' && maxTouchPoints > 1);

  if (!isIosDevice) {
    return false;
  }

  // Browser pihak ketiga di iOS (CriOS/FxiOS/EdgiOS/OPiOS) tetap memakai WebKit,
  // namun petunjuk "Save to Files" paling akurat untuk Safari murni.
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  return isSafari;
}

/**
 * Memeriksa apakah pengguna mengaktifkan preferensi `prefers-reduced-motion`.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
