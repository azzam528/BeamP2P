import { DATA_CHANNEL_LABEL } from '../config/protocol.ts';
import type { SignalingRole } from './wsProtocol.ts';

/**
 * Format SHA-256 fingerprint SDP sesuai RFC 4572 / RFC 8122:
 * tepat 32 pasang digit heksadesimal yang dipisahkan tanda titik dua (`:`).
 */
const SHA256_FINGERPRINT_PATTERN = /^[0-9a-fA-F]{2}(?::[0-9a-fA-F]{2}){31}$/;

/** Pola baris atribut `a=fingerprint:<algoritma> <nilai>` pada SDP. */
const FINGERPRINT_LINE_PATTERN = /^a=fingerprint:(\S+)\s+(\S+)$/i;

const SHA256_BYTE_LENGTH = 32;
const utf8Encoder = new TextEncoder();

/** Input untuk menghitung kode verifikasi pasangan DTLS (PRD bagian 7.4). */
export interface VerificationCodeInput {
  /** Peran perangkat lokal saat ini (`sender` atau `receiver`). */
  readonly role: SignalingRole;
  /** SDP lokal hasil negosiasi (`pc.localDescription.sdp`). */
  readonly localSdp: string;
  /** SDP remote hasil negosiasi (`pc.remoteDescription.sdp`). */
  readonly remoteSdp: string;
}

/**
 * Memeriksa apakah sebuah baris `m=` adalah media section DataChannel WebRTC.
 * Contoh: `m=application 9 UDP/DTLS/SCTP webrtc-datachannel`.
 */
function isDataMediaLine(line: string): boolean {
  const parts = line.trim().split(/\s+/);
  if (parts.length < 4) {
    return false;
  }
  const mediaHeader = parts[0]?.toLowerCase() ?? '';
  const protocol = parts[2]?.toUpperCase() ?? '';
  const formats = parts.slice(3).map((token) => token.toLowerCase());

  if (mediaHeader !== 'm=application') {
    return false;
  }
  const isDtlsSctp =
    protocol === 'UDP/DTLS/SCTP' || protocol === 'TCP/DTLS/SCTP';
  return isDtlsSctp && formats.includes('webrtc-datachannel');
}

/**
 * Mengurai daftar baris `a=fingerprint:` dari sekumpulan baris SDP.
 * Menolak baris yang formatnya rusak agar tidak menerima nilai ambigu.
 */
function collectFingerprints(lines: ReadonlyArray<string>): {
  readonly hasAnyFingerprint: boolean;
  readonly sha256Values: string[];
} {
  let hasAnyFingerprint = false;
  const sha256Values: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.toLowerCase().startsWith('a=fingerprint:')) {
      continue;
    }

    hasAnyFingerprint = true;
    const match = FINGERPRINT_LINE_PATTERN.exec(line);
    if (!match || !match[1] || !match[2]) {
      // Baris fingerprint ada tetapi formatnya tidak sah/ambigu.
      throw new Error('Format atribut fingerprint SDP tidak valid.');
    }

    const algorithm = match[1].toLowerCase();
    const fingerprintValue = match[2];
    if (algorithm === 'sha-256') {
      sha256Values.push(fingerprintValue);
    }
  }

  return { hasAnyFingerprint, sha256Values };
}

/**
 * Mengubah string fingerprint SHA-256 berformat `AA:BB:...` menjadi tepat 32 byte.
 * Mengembalikan `null` jika format atau panjangnya tidak sesuai.
 *
 * Di Python, ini setara dengan:
 * `bytes.fromhex(raw.replace(":", ""))` disertai pengecekan regex ketat.
 */
export function decodeSha256Fingerprint(rawFingerprint: string): Uint8Array | null {
  const normalized = rawFingerprint.trim();
  if (!SHA256_FINGERPRINT_PATTERN.test(normalized)) {
    return null;
  }

  const compactHex = normalized.replaceAll(':', '').toLowerCase();
  if (compactHex.length !== SHA256_BYTE_LENGTH * 2) {
    return null;
  }

  const bytes = new Uint8Array(SHA256_BYTE_LENGTH);
  for (let i = 0; i < SHA256_BYTE_LENGTH; i += 1) {
    const hexPair = compactHex.slice(i * 2, i * 2 + 2);
    const parsedByte = Number.parseInt(hexPair, 16);
    if (!Number.isInteger(parsedByte) || parsedByte < 0 || parsedByte > 255) {
      return null;
    }
    bytes[i] = parsedByte;
  }

  return bytes;
}

/**
 * Mengekstrak fingerprint SHA-256 efektif untuk media section data dari SDP.
 * Aturan sesuai PRD bagian 7.4:
 * 1. Cari tepat satu media section data (`m=application ... DTLS/SCTP webrtc-datachannel`).
 * 2. Ambil `a=fingerprint:` pada level media data tersebut.
 * 3. Jika media data tidak memiliki `a=fingerprint:`, fallback ke session level.
 * 4. Gagal aman jika tidak ada SHA-256 atau ditemukan lebih dari satu (ambigu).
 *
 * Fungsi ini sengaja tidak pernah mencetak isi SDP atau fingerprint ke console.
 */
export function extractEffectiveSha256Fingerprint(sdp: string): string {
  if (typeof sdp !== 'string' || sdp.trim().length === 0) {
    throw new Error('SDP tidak tersedia.');
  }

  const lines = sdp.split(/\r\n|\n|\r/);
  const sessionLines: string[] = [];
  const mediaSections: Array<{ header: string; lines: string[] }> = [];
  let currentSection: { header: string; lines: string[] } | null = null;

  for (const line of lines) {
    if (line.startsWith('m=')) {
      currentSection = { header: line, lines: [] };
      mediaSections.push(currentSection);
      continue;
    }
    if (currentSection === null) {
      sessionLines.push(line);
    } else {
      currentSection.lines.push(line);
    }
  }

  const dataSections = mediaSections.filter((section) =>
    isDataMediaLine(section.header),
  );
  if (dataSections.length !== 1 || !dataSections[0]) {
    throw new Error('Media section data pada SDP hilang atau ambigu.');
  }

  const mediaFingerprints = collectFingerprints(dataSections[0].lines);
  const chosen = mediaFingerprints.hasAnyFingerprint
    ? mediaFingerprints
    : collectFingerprints(sessionLines);

  if (chosen.sha256Values.length !== 1 || !chosen.sha256Values[0]) {
    throw new Error('Fingerprint SHA-256 efektif hilang atau ambigu.');
  }

  const normalized = chosen.sha256Values[0].trim().toUpperCase();
  if (!SHA256_FINGERPRINT_PATTERN.test(normalized)) {
    throw new Error('Format fingerprint SHA-256 tidak valid.');
  }

  return normalized;
}

/**
 * Menggabungkan domain separator UTF-8 `beam-v1`, fingerprint sender (32 byte),
 * lalu fingerprint receiver (32 byte) menjadi satu array 71 byte.
 */
function buildDigestPayload(
  senderFingerprint: Uint8Array,
  receiverFingerprint: Uint8Array,
): Uint8Array<ArrayBuffer> {
  const domainBytes = utf8Encoder.encode(DATA_CHANNEL_LABEL);
  const totalLength =
    domainBytes.byteLength +
    senderFingerprint.byteLength +
    receiverFingerprint.byteLength;

  const buffer = new ArrayBuffer(totalLength);
  const payload = new Uint8Array(buffer);
  payload.set(domainBytes, 0);
  payload.set(senderFingerprint, domainBytes.byteLength);
  payload.set(
    receiverFingerprint,
    domainBytes.byteLength + senderFingerprint.byteLength,
  );
  return payload;
}

/**
 * Mengubah 4 byte pertama hasil digest SHA-256 menjadi kode 8 digit hex
 * dalam dua kelompok 4 digit (`XXXX · XXXX`).
 */
function formatVerificationCode(digestBuffer: ArrayBuffer): string {
  const digestBytes = new Uint8Array(digestBuffer);
  if (digestBytes.byteLength < 4) {
    throw new Error('Panjang digest SHA-256 tidak valid.');
  }

  let hex = '';
  for (let i = 0; i < 4; i += 1) {
    const byteValue = digestBytes[i];
    if (byteValue === undefined) {
      throw new Error('Byte digest SHA-256 tidak lengkap.');
    }
    hex += byteValue.toString(16).toUpperCase().padStart(2, '0');
  }

  return `${hex.slice(0, 4)} · ${hex.slice(4, 8)}`;
}

/**
 * Menghitung kode verifikasi pasangan DTLS menggunakan Web Crypto API native
 * sesuai PRD bagian 7.4.
 *
 * Urutan byte WAJIB selalu sama di kedua perangkat:
 * `SHA-256(utf8("beam-v1") || senderFingerprint32 || receiverFingerprint32)`.
 *
 * Oleh karena itu:
 * - Pada sender: `local` adalah sender, `remote` adalah receiver.
 * - Pada receiver: `remote` adalah sender, `local` adalah receiver.
 */
export async function computeVerificationCode(
  input: VerificationCodeInput,
): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Browser tidak mendukung Web Crypto API.');
  }

  const localFingerprintText = extractEffectiveSha256Fingerprint(input.localSdp);
  const remoteFingerprintText = extractEffectiveSha256Fingerprint(input.remoteSdp);

  const localBytes = decodeSha256Fingerprint(localFingerprintText);
  const remoteBytes = decodeSha256Fingerprint(remoteFingerprintText);
  if (!localBytes || !remoteBytes) {
    throw new Error('Fingerprint SHA-256 gagal didekode menjadi 32 byte.');
  }

  const senderBytes = input.role === 'sender' ? localBytes : remoteBytes;
  const receiverBytes = input.role === 'sender' ? remoteBytes : localBytes;

  const payload = buildDigestPayload(senderBytes, receiverBytes);
  const digest = await subtle.digest('SHA-256', payload);
  return formatVerificationCode(digest);
}
