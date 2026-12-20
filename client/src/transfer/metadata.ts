import { MAX_FILENAME_BYTES, MAX_MIME_LENGTH } from '../config/protocol.ts';

const encoder = new TextEncoder();

/** Karakter kontrol, separator path, dan penanda arah bidi Unicode. */
const UNSAFE_NAME_CHARS =
  /[\u0000-\u001F\u007F/\\:*?"<>|\u202A-\u202E\u2066-\u2069]/g;

/**
 * Normalisasi nama file sesuai PRD bagian 7.4:
 * - Hanya nama dasar 1–255 byte UTF-8.
 * - Normalisasi NFC, hapus separator path, karakter kontrol & penanda bidi.
 * - Tolak `.` atau `..` sebagai nama utuh; fallback `download.bin`.
 */
export function sanitizeFilename(raw: string): string {
  const normalized = raw.normalize('NFC').trim();
  const baseOnly = normalized.split(/[/\\]/).pop() ?? '';
  const cleaned = baseOnly.replace(UNSAFE_NAME_CHARS, '_').trim();

  if (cleaned.length === 0 || cleaned === '.' || cleaned === '..') {
    return 'download.bin';
  }

  // Potong berdasarkan byte UTF-8 agar tidak melebihi 255 byte.
  let result = cleaned;
  while (encoder.encode(result).byteLength > MAX_FILENAME_BYTES) {
    result = result.slice(0, -1);
  }
  return result.length > 0 ? result : 'download.bin';
}

/** Validasi tipe MIME klaim peer (ASCII ≤127 karakter, fallback octet-stream). */
export function sanitizeMimeType(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_MIME_LENGTH ||
    !/^[\x21-\x7E]+$/.test(trimmed) ||
    !trimmed.includes('/')
  ) {
    return 'application/octet-stream';
  }
  return trimmed;
}
