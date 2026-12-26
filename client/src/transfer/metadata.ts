import { MAX_FILENAME_BYTES, MAX_MIME_LENGTH } from '../config/protocol.ts';

const encoder = new TextEncoder();

/**
 * Karakter kontrol ASCII, separator path, karakter terlarang filesystem,
 * dan penanda arah bidi Unicode (termasuk LRM/RLM/ALM serta isolate).
 */
const UNSAFE_NAME_CHARS =
  /[\u0000-\u001F\u007F/\\:*?"<>|\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/**
 * Memotong string berdasarkan batas byte UTF-8 tanpa membelah pasangan surrogate UTF-16.
 * Mirip seperti mengiterasi karakter Unicode di Python (`for ch in text:`).
 */
function truncateToUtf8Bytes(value: string, maxBytes: number): string {
  let result = '';
  let usedBytes = 0;

  for (const char of value) {
    const charBytes = encoder.encode(char).byteLength;
    if (usedBytes + charBytes > maxBytes) {
      break;
    }
    result += char;
    usedBytes += charBytes;
  }

  return result;
}

/** Pola token MIME dasar `type/subtype` (ASCII aman tanpa parameter/markup). */
const SAFE_MIME_PATTERN =
  /^[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]*\/[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]*$/;

/**
 * Normalisasi nama file sesuai PRD bagian 7.4:
 * - Hanya nama dasar 1–255 byte UTF-8.
 * - Normalisasi NFC, hapus separator path, karakter kontrol & penanda bidi.
 * - Tolak `.` atau `..` sebagai nama utuh; fallback `download.bin`.
 */
export function sanitizeFilename(raw: string): string {
  if (typeof raw !== 'string') {
    return 'download.bin';
  }
  const normalized = raw.normalize('NFC').trim();
  const baseOnly = normalized.split(/[/\\]/).pop() ?? '';
  const cleaned = baseOnly.replace(UNSAFE_NAME_CHARS, '_').trim();

  if (cleaned.length === 0 || cleaned === '.' || cleaned === '..') {
    return 'download.bin';
  }

  const truncated = truncateToUtf8Bytes(cleaned, MAX_FILENAME_BYTES).trim();
  if (truncated.length === 0 || truncated === '.' || truncated === '..') {
    return 'download.bin';
  }

  return truncated;
}

/** Validasi tipe MIME klaim peer (ASCII ≤127 karakter, format type/subtype, fallback octet-stream). */
export function sanitizeMimeType(raw: string): string {
  if (typeof raw !== 'string') {
    return 'application/octet-stream';
  }
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_MIME_LENGTH ||
    !SAFE_MIME_PATTERN.test(trimmed)
  ) {
    return 'application/octet-stream';
  }
  return trimmed;
}
