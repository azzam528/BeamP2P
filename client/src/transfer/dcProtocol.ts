import {
  CHUNK_SIZE_BYTES,
  MAX_CONTROL_MESSAGE_BYTES,
  MAX_FILENAME_BYTES,
  MAX_SENDER_BYTES,
  PROTOCOL_VERSION,
} from '../config/protocol.ts';
import type { ProtocolVersion, SignalingRole } from '../transport/wsProtocol.ts';
import { sanitizeFilename, sanitizeMimeType } from './metadata.ts';

/** Daftar resmi kode error kontrol RTCDataChannel v1 (PRD bagian 7.4). */
export const DC_ERROR_CODES = [
  'PROTOCOL_ERROR',
  'TOO_LARGE',
  'SIZE_MISMATCH',
  'READ_FAILED',
  'BUFFER_FAILED',
  'TIMEOUT',
] as const;

/** Kode error kontrol RTCDataChannel v1 (PRD bagian 7.4). */
export type DcErrorCode = (typeof DC_ERROR_CODES)[number];

export interface DcHelloMessage {
  readonly v: ProtocolVersion;
  readonly type: 'hello';
  readonly role: SignalingRole;
  readonly maxBytes: number;
}

export interface DcMetaMessage {
  readonly v: ProtocolVersion;
  readonly type: 'meta';
  readonly name: string;
  readonly size: number;
  readonly mime: string;
  readonly chunkSize: 16384;
}

export interface DcAcceptMessage {
  readonly v: ProtocolVersion;
  readonly type: 'accept';
}

export interface DcDeclineMessage {
  readonly v: ProtocolVersion;
  readonly type: 'decline';
  readonly reason: 'USER_DECLINED';
}

export interface DcProgressMessage {
  readonly v: ProtocolVersion;
  readonly type: 'progress';
  readonly bytes: number;
}

export interface DcFinMessage {
  readonly v: ProtocolVersion;
  readonly type: 'fin';
  readonly bytes: number;
  readonly chunks: number;
}

export interface DcCompleteMessage {
  readonly v: ProtocolVersion;
  readonly type: 'complete';
  readonly bytes: number;
  readonly chunks: number;
}

export interface DcAckMessage {
  readonly v: ProtocolVersion;
  readonly type: 'ack';
}

export interface DcCancelMessage {
  readonly v: ProtocolVersion;
  readonly type: 'cancel';
  readonly reason: 'USER_CANCELLED';
}

export interface DcErrorMessage {
  readonly v: ProtocolVersion;
  readonly type: 'error';
  readonly code: DcErrorCode;
}

export type DcControlMessage =
  | DcHelloMessage
  | DcMetaMessage
  | DcAcceptMessage
  | DcDeclineMessage
  | DcProgressMessage
  | DcFinMessage
  | DcCompleteMessage
  | DcAckMessage
  | DcCancelMessage
  | DcErrorMessage;

const utf8Encoder = new TextEncoder();

function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).byteLength;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOnlyKeys(
  record: Record<string, unknown>,
  allowed: ReadonlySet<string>,
): boolean {
  return Object.keys(record).every((key) => allowed.has(key));
}

function isSafeNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isDcErrorCode(value: unknown): value is DcErrorCode {
  return (
    typeof value === 'string' &&
    (DC_ERROR_CODES as readonly string[]).includes(value)
  );
}

/**
 * Memvalidasi dan mengurai string JSON pesan kontrol masuk dari RTCDataChannel v1.
 * Mengembalikan `null` jika ukuran > 4 KiB UTF-8, JSON rusak, versi salah,
 * memiliki field asing, atau tipe datanya tidak sesuai PRD bagian 7.4.
 *
 * Di Python, ini mirip memvalidasi dict hasil `json.loads()` secara ketat
 * sebelum diproses oleh state machine.
 */
export function parseDcControlMessage(rawJson: string): DcControlMessage | null {
  if (
    rawJson.length > MAX_CONTROL_MESSAGE_BYTES ||
    utf8ByteLength(rawJson) > MAX_CONTROL_MESSAGE_BYTES
  ) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }

  if (!isPlainRecord(parsed) || parsed['v'] !== PROTOCOL_VERSION) {
    return null;
  }

  switch (parsed['type']) {
    case 'hello': {
      const role = parsed['role'];
      const maxBytes = parsed['maxBytes'];
      if (
        !hasOnlyKeys(parsed, new Set(['v', 'type', 'role', 'maxBytes'])) ||
        (role !== 'sender' && role !== 'receiver') ||
        typeof maxBytes !== 'number' ||
        !Number.isSafeInteger(maxBytes) ||
        maxBytes < 1 ||
        maxBytes > MAX_SENDER_BYTES
      ) {
        return null;
      }
      return {
        v: PROTOCOL_VERSION,
        type: 'hello',
        role,
        maxBytes,
      };
    }

    case 'meta': {
      const rawName = parsed['name'];
      const size = parsed['size'];
      const rawMime = parsed['mime'];
      const chunkSize = parsed['chunkSize'];

      if (
        !hasOnlyKeys(
          parsed,
          new Set(['v', 'type', 'name', 'size', 'mime', 'chunkSize']),
        ) ||
        typeof rawName !== 'string' ||
        rawName.length === 0 ||
        utf8ByteLength(rawName) > MAX_FILENAME_BYTES ||
        !isSafeNonNegativeInteger(size) ||
        typeof rawMime !== 'string' ||
        chunkSize !== CHUNK_SIZE_BYTES
      ) {
        return null;
      }

      // Sanitasi defensif pada sisi penerima agar nama file dan MIME selalu aman dirender.
      return {
        v: PROTOCOL_VERSION,
        type: 'meta',
        name: sanitizeFilename(rawName),
        size,
        mime: sanitizeMimeType(rawMime),
        chunkSize: 16384,
      };
    }

    case 'accept':
      if (!hasOnlyKeys(parsed, new Set(['v', 'type']))) {
        return null;
      }
      return { v: PROTOCOL_VERSION, type: 'accept' };

    case 'decline':
      if (
        !hasOnlyKeys(parsed, new Set(['v', 'type', 'reason'])) ||
        parsed['reason'] !== 'USER_DECLINED'
      ) {
        return null;
      }
      return {
        v: PROTOCOL_VERSION,
        type: 'decline',
        reason: 'USER_DECLINED',
      };

    case 'progress':
      if (
        !hasOnlyKeys(parsed, new Set(['v', 'type', 'bytes'])) ||
        !isSafeNonNegativeInteger(parsed['bytes'])
      ) {
        return null;
      }
      return {
        v: PROTOCOL_VERSION,
        type: 'progress',
        bytes: parsed['bytes'],
      };

    case 'fin':
    case 'complete':
      if (
        !hasOnlyKeys(parsed, new Set(['v', 'type', 'bytes', 'chunks'])) ||
        !isSafeNonNegativeInteger(parsed['bytes']) ||
        !isSafeNonNegativeInteger(parsed['chunks'])
      ) {
        return null;
      }
      return {
        v: PROTOCOL_VERSION,
        type: parsed['type'],
        bytes: parsed['bytes'],
        chunks: parsed['chunks'],
      };

    case 'ack':
      if (!hasOnlyKeys(parsed, new Set(['v', 'type']))) {
        return null;
      }
      return { v: PROTOCOL_VERSION, type: 'ack' };

    case 'cancel':
      if (
        !hasOnlyKeys(parsed, new Set(['v', 'type', 'reason'])) ||
        parsed['reason'] !== 'USER_CANCELLED'
      ) {
        return null;
      }
      return {
        v: PROTOCOL_VERSION,
        type: 'cancel',
        reason: 'USER_CANCELLED',
      };

    case 'error':
      if (
        !hasOnlyKeys(parsed, new Set(['v', 'type', 'code'])) ||
        !isDcErrorCode(parsed['code'])
      ) {
        return null;
      }
      return {
        v: PROTOCOL_VERSION,
        type: 'error',
        code: parsed['code'],
      };

    default:
      return null;
  }
}

/**
 * Mengubah pesan kontrol menjadi string JSON UTF-8 dan memastikan ukurannya
 * tidak melampaui batas 4 KiB sebelum dikirim ke DataChannel.
 */
export function serializeDcMessage(message: DcControlMessage): string {
  const encoded = JSON.stringify(message);
  if (utf8ByteLength(encoded) > MAX_CONTROL_MESSAGE_BYTES) {
    throw new Error('Pesan kontrol DataChannel melebihi batas 4 KiB.');
  }
  return encoded;
}

/** Helper pembuat pesan kontrol RTCDataChannel v1 dengan tipe yang aman. */
export const createDcMessage = {
  hello: (role: SignalingRole, maxBytes: number): DcHelloMessage => ({
    v: PROTOCOL_VERSION,
    type: 'hello',
    role,
    maxBytes,
  }),
  meta: (name: string, size: number, mime: string): DcMetaMessage => ({
    v: PROTOCOL_VERSION,
    type: 'meta',
    name: sanitizeFilename(name),
    size,
    mime: sanitizeMimeType(mime),
    chunkSize: 16384,
  }),
  progress: (bytes: number): DcProgressMessage => ({
    v: PROTOCOL_VERSION, type: 'progress', bytes,
  }),
  fin: (bytes: number, chunks: number): DcFinMessage => ({
    v: PROTOCOL_VERSION, type: 'fin', bytes, chunks,
  }),
  complete: (bytes: number, chunks: number): DcCompleteMessage => ({
    v: PROTOCOL_VERSION, type: 'complete', bytes, chunks,
  }),
  ack: (): DcAckMessage => ({ v: PROTOCOL_VERSION, type: 'ack' }),
  accept: (): DcAcceptMessage => ({
    v: PROTOCOL_VERSION,
    type: 'accept',
  }),
  decline: (): DcDeclineMessage => ({
    v: PROTOCOL_VERSION,
    type: 'decline',
    reason: 'USER_DECLINED',
  }),
  cancel: (): DcCancelMessage => ({
    v: PROTOCOL_VERSION,
    type: 'cancel',
    reason: 'USER_CANCELLED',
  }),
  error: (code: DcErrorCode): DcErrorMessage => ({
    v: PROTOCOL_VERSION,
    type: 'error',
    code,
  }),
};

/** Jangan memicu balasan berulang sekalipun kode error lawan tidak dikenal. */
export function isInvalidErrorFrame(raw: string): boolean {
  if (
    raw.length > MAX_CONTROL_MESSAGE_BYTES ||
    utf8ByteLength(raw) > MAX_CONTROL_MESSAGE_BYTES
  ) {
    return false;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return isPlainRecord(parsed) && parsed['type'] === 'error';
  } catch {
    return false;
  }
}
