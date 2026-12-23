import type { SessionOutcomeCode } from '../session/types.ts';

/**
 * Pemetaan kode hasil/error protokol ke pesan pengguna Bahasa Indonesia
 * yang jelas dan dapat ditindaklanjuti (PRD bagian 7.3, 7.4 & 8).
 */
export function describeOutcome(
  code: SessionOutcomeCode,
  context?: { maxBytesLabel?: string },
): string {
  switch (code) {
    case 'USER_CANCELLED':
      return 'Transfer dibatalkan.';
    case 'USER_DECLINED':
      return 'File ditolak oleh penerima. Tidak ada isi file yang dikirim.';
    case 'VERIFICATION_MISMATCH':
      return 'Pasangan tidak cocok. Buat kode ruang baru untuk keamanan.';
    case 'ROOM_UNAVAILABLE':
      return 'Kode salah atau ruang sudah kedaluwarsa.';
    case 'ROOM_FULL':
      return 'Ruang sudah terisi oleh dua perangkat lain.';
    case 'ROOM_EXPIRED':
      return 'Waktu tunggu ruang habis sebelum perangkat kedua bergabung.';
    case 'RATE_LIMITED':
      return 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.';
    case 'SERVER_BUSY':
      return 'Layanan signaling sedang penuh. Coba lagi beberapa saat.';
    case 'BAD_MESSAGE':
    case 'INVALID_STATE':
    case 'PROTOCOL_ERROR':
      return 'Terjadi ketidaksesuaian protokol. Mulai sesi baru.';
    case 'UNSUPPORTED_VERSION':
      return 'Versi aplikasi kedua perangkat tidak cocok. Muat ulang halaman.';
    case 'CONNECTION_FAILED':
      return 'Koneksi langsung gagal. Coba Wi-Fi lain atau jaringan yang sama.';
    case 'PEER_DISCONNECTED':
      return 'Perangkat lain terputus.';
    case 'TOO_LARGE':
      return context?.maxBytesLabel
        ? `Ukuran file melebihi batas perangkat (${context.maxBytesLabel}).`
        : 'Ukuran file melebihi batas perangkat yang didukung.';
    case 'SIZE_MISMATCH':
      return 'Ukuran atau jumlah data tidak cocok. File parsial telah dibuang.';
    case 'READ_FAILED':
      return 'File tidak dapat dibaca. Pastikan file belum dipindahkan atau diubah.';
    case 'BUFFER_FAILED':
      return 'Pengiriman terhenti karena batas memori browser. Coba ukuran lebih kecil atau gunakan desktop.';
    case 'TIMEOUT':
      return 'Waktu tunggu habis sebelum langkah selesai.';
    case 'UNSUPPORTED_CHANNEL':
      return 'Browser tidak mendukung ukuran pesan DataChannel yang diperlukan.';
    case 'UNCONFIRMED_RECEIPT':
      return 'Penerimaan belum terkonfirmasi oleh perangkat tujuan.';
  }
}
