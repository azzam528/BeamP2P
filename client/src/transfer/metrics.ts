import { KIB, MB_DECIMAL, MIB, RATE_WINDOW_MS } from '../config/protocol.ts';

/**
 * Format ukuran file memakai satuan biner eksplisit (PRD bagian 3.1):
 * 1 KiB = 1.024 byte, 1 MiB = 1.048.576 byte.
 */
export function formatBinarySize(bytes: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (safe < KIB) {
    return `${Math.round(safe).toLocaleString('id-ID')} B`;
  }
  if (safe < MIB) {
    return `${(safe / KIB).toLocaleString('id-ID', {
      minimumFractionDigits: safe < 10 * KIB ? 1 : 0,
      maximumFractionDigits: 1,
    })} KiB`;
  }
  return `${(safe / MIB).toLocaleString('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  })} MiB`;
}

/**
 * Format laju transfer memakai satuan desimal (PRD bagian 3.1 & 7.4):
 * 1 MB/s = 1.000.000 byte/detik, 2 angka desimal.
 */
export function formatSpeedMb(bytesPerSecond: number | null): string {
  if (
    bytesPerSecond === null ||
    !Number.isFinite(bytesPerSecond) ||
    bytesPerSecond <= 0
  ) {
    return '—';
  }
  const mbPerSec = bytesPerSecond / MB_DECIMAL;
  return `${mbPerSec.toLocaleString('id-ID', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} MB/s`;
}

/** Format ETA dalam Bahasa Indonesia; mengembalikan "—" jika belum tersedia. */
export function formatEta(etaSeconds: number | null): string {
  if (etaSeconds === null || !Number.isFinite(etaSeconds) || etaSeconds < 0) {
    return '—';
  }
  const total = Math.ceil(etaSeconds);
  if (total < 60) {
    return `${total} dtk`;
  }
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return seconds === 0 ? `${minutes} mnt` : `${minutes} mnt ${seconds} dtk`;
}

/** Format hitung mundur MM:SS untuk TTL room. */
export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Persentase progress sesuai PRD bagian 7.4:
 * dibatasi maksimal 99% hingga state Completed benar-benar tercapai.
 */
export function computeDisplayPercent(
  bytesTransferred: number,
  totalBytes: number,
  isCompleted: boolean,
): number {
  if (isCompleted) return 100;
  if (totalBytes <= 0) return 0;
  const raw = Math.floor((100 * bytesTransferred) / totalBytes);
  return Math.max(0, Math.min(99, raw));
}

/** Sampel kumulatif memakai waktu aktual karena timer tab bisa terlambat. */
export class TransferRate {
  private readonly samples: { time: number; bytes: number }[] = [];

  sample(time: number, bytes: number, total: number, waiting: boolean) {
    this.samples.push({ time, bytes });
    while (this.samples[0] && time - this.samples[0].time > RATE_WINDOW_MS) {
      this.samples.shift();
    }
    const first = this.samples[0];
    const elapsed = first ? time - first.time : 0;
    const rate = first && elapsed > 0 ? (bytes - first.bytes) * 1000 / elapsed : 0;
    const bytesPerSecond = Number.isFinite(rate) && rate > 0 ? rate : null;
    const eta = bytesPerSecond && !waiting ? Math.ceil((total - bytes) / bytesPerSecond) : null;
    return { bytesPerSecond, etaSeconds: Number.isFinite(eta) ? eta : null };
  }
}
