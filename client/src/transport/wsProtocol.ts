import {
  DEFAULT_ROOM_TTL_SEC,
  MAX_WS_MESSAGE_BYTES,
  MAX_ICE_CANDIDATE_BYTES,
  MAX_SDP_BYTES,
  MAX_SDP_MID_BYTES,
  MAX_SDP_MLINE_INDEX,
  MAX_USERNAME_FRAGMENT_BYTES,
  PROTOCOL_VERSION,
  ROOM_CODE_PATTERN,
} from '../config/protocol.ts';

export type ProtocolVersion = typeof PROTOCOL_VERSION;
export type SignalingRole = 'sender' | 'receiver';

/** Kode error resmi dari server signaling WebSocket v1 (PRD bagian 7.3). */
export const WS_ERROR_CODES = [
  'BAD_MESSAGE',
  'UNSUPPORTED_VERSION',
  'INVALID_STATE',
  'ROOM_UNAVAILABLE',
  'ROOM_FULL',
  'ROOM_EXPIRED',
  'RATE_LIMITED',
  'SERVER_BUSY',
] as const;

export type WsErrorCode = (typeof WS_ERROR_CODES)[number];

/** Alasan pesan `peer-left` dari server signaling (PRD bagian 7.3). */
export type PeerLeftReason = 'disconnect' | 'timeout';

/** Bentuk payload `RTCIceCandidateInit` yang diterima kontrak v1. */
export interface WsIceCandidatePayload {
  readonly candidate: string;
  readonly sdpMid?: string | null;
  readonly sdpMLineIndex?: number | null;
  readonly usernameFragment?: string | null;
}

/* -------------------------------------------------------------------------- */
/*  Pesan Klien -> Server (WebSocket v1)                                      */
/* -------------------------------------------------------------------------- */

export interface WsCreateMessage {
  readonly v: ProtocolVersion;
  readonly type: 'create';
}

export interface WsJoinMessage {
  readonly v: ProtocolVersion;
  readonly type: 'join';
  readonly code: string;
}

export interface WsOfferMessage {
  readonly v: ProtocolVersion;
  readonly type: 'offer';
  readonly sdp: string;
}

export interface WsAnswerMessage {
  readonly v: ProtocolVersion;
  readonly type: 'answer';
  readonly sdp: string;
}

export interface WsIceCandidateMessage {
  readonly v: ProtocolVersion;
  readonly type: 'ice-candidate';
  readonly candidate: WsIceCandidatePayload | null;
}

export interface WsReadyMessage {
  readonly v: ProtocolVersion;
  readonly type: 'ready';
}

export type WsClientMessage =
  | WsCreateMessage
  | WsJoinMessage
  | WsOfferMessage
  | WsAnswerMessage
  | WsIceCandidateMessage
  | WsReadyMessage;

/* -------------------------------------------------------------------------- */
/*  Pesan Server -> Klien (WebSocket v1)                                      */
/* -------------------------------------------------------------------------- */

export interface WsCreatedMessage {
  readonly v: ProtocolVersion;
  readonly type: 'created';
  readonly code: string;
  readonly ttlSec: number;
}

export interface WsJoinedMessage {
  readonly v: ProtocolVersion;
  readonly type: 'joined';
  readonly role: SignalingRole;
}

export interface WsDetachedMessage {
  readonly v: ProtocolVersion;
  readonly type: 'detached';
}

export interface WsErrorMessage {
  readonly v: ProtocolVersion;
  readonly type: 'error';
  readonly code: WsErrorCode;
}

export interface WsPeerLeftMessage {
  readonly v: ProtocolVersion;
  readonly type: 'peer-left';
  readonly reason: PeerLeftReason;
}

export type WsServerMessage =
  | WsCreatedMessage
  | WsJoinedMessage
  | WsOfferMessage
  | WsAnswerMessage
  | WsIceCandidateMessage
  | WsDetachedMessage
  | WsErrorMessage
  | WsPeerLeftMessage;

/** Union seluruh frame aplikasi WebSocket v1. */
export type WsProtocolMessage = WsClientMessage | WsServerMessage;

/* -------------------------------------------------------------------------- */
/*  Validator Runtime Ketat (siap dipakai saat integrasi backend)             */
/* -------------------------------------------------------------------------- */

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

function isWsErrorCode(value: unknown): value is WsErrorCode {
  return (
    typeof value === 'string' &&
    (WS_ERROR_CODES as readonly string[]).includes(value)
  );
}

function isValidSdp(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) return false;
  const bytes = utf8ByteLength(value);
  return bytes >= 1 && bytes <= MAX_SDP_BYTES;
}

function isValidIceCandidatePayload(
  value: unknown,
): value is WsIceCandidatePayload {
  if (!isPlainRecord(value)) return false;
  if (
    !hasOnlyKeys(
      value,
      new Set(['candidate', 'sdpMid', 'sdpMLineIndex', 'usernameFragment']),
    )
  ) {
    return false;
  }
  if (
    typeof value['candidate'] !== 'string' ||
    utf8ByteLength(value['candidate']) > MAX_ICE_CANDIDATE_BYTES
  ) {
    return false;
  }

  const sdpMid = value['sdpMid'];
  const sdpMLineIndex = value['sdpMLineIndex'];
  const usernameFragment = value['usernameFragment'];

  const hasValidMid =
    typeof sdpMid === 'string' && utf8ByteLength(sdpMid) <= MAX_SDP_MID_BYTES;
  const hasValidLineIndex =
    typeof sdpMLineIndex === 'number' &&
    Number.isInteger(sdpMLineIndex) &&
    sdpMLineIndex >= 0 &&
    sdpMLineIndex <= MAX_SDP_MLINE_INDEX;

  if (sdpMid !== undefined && sdpMid !== null && !hasValidMid) {
    return false;
  }
  if (
    sdpMLineIndex !== undefined &&
    sdpMLineIndex !== null &&
    !hasValidLineIndex
  ) {
    return false;
  }
  // Minimal satu dari sdpMid atau sdpMLineIndex harus non-null (PRD 7.3).
  if (!hasValidMid && !hasValidLineIndex) {
    return false;
  }
  if (
    usernameFragment !== undefined &&
    usernameFragment !== null &&
    (typeof usernameFragment !== 'string' ||
      utf8ByteLength(usernameFragment) > MAX_USERNAME_FRAGMENT_BYTES)
  ) {
    return false;
  }
  return true;
}

/**
 * Validasi pesan masuk dari server signaling sesuai kontrak v1.
 * Mengembalikan null bila struktur, versi, tipe, atau field tidak sah.
 */
export function parseWsServerMessage(rawJson: string): WsServerMessage | null {
  if (rawJson.length > MAX_WS_MESSAGE_BYTES || utf8ByteLength(rawJson) > MAX_WS_MESSAGE_BYTES) {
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
    case 'created':
      if (
        hasOnlyKeys(parsed, new Set(['v', 'type', 'code', 'ttlSec'])) &&
        typeof parsed['code'] === 'string' &&
        ROOM_CODE_PATTERN.test(parsed['code']) &&
        typeof parsed['ttlSec'] === 'number' &&
        Number.isInteger(parsed['ttlSec']) &&
        parsed['ttlSec'] > 0 &&
        parsed['ttlSec'] <= DEFAULT_ROOM_TTL_SEC
      ) {
        return {
          v: PROTOCOL_VERSION,
          type: 'created',
          code: parsed['code'],
          ttlSec: parsed['ttlSec'],
        };
      }
      return null;

    case 'joined':
      if (
        hasOnlyKeys(parsed, new Set(['v', 'type', 'role'])) &&
        (parsed['role'] === 'sender' || parsed['role'] === 'receiver')
      ) {
        return {
          v: PROTOCOL_VERSION,
          type: 'joined',
          role: parsed['role'],
        };
      }
      return null;

    case 'offer':
    case 'answer':
      if (
        hasOnlyKeys(parsed, new Set(['v', 'type', 'sdp'])) &&
        isValidSdp(parsed['sdp'])
      ) {
        return {
          v: PROTOCOL_VERSION,
          type: parsed['type'],
          sdp: parsed['sdp'],
        };
      }
      return null;

    case 'ice-candidate':
      if (
        hasOnlyKeys(parsed, new Set(['v', 'type', 'candidate'])) &&
        (parsed['candidate'] === null ||
          isValidIceCandidatePayload(parsed['candidate']))
      ) {
        return {
          v: PROTOCOL_VERSION,
          type: 'ice-candidate',
          candidate: parsed['candidate'],
        };
      }
      return null;

    case 'detached':
      return hasOnlyKeys(parsed, new Set(['v', 'type']))
        ? { v: PROTOCOL_VERSION, type: 'detached' }
        : null;

    case 'error':
      if (
        hasOnlyKeys(parsed, new Set(['v', 'type', 'code'])) &&
        isWsErrorCode(parsed['code'])
      ) {
        return {
          v: PROTOCOL_VERSION,
          type: 'error',
          code: parsed['code'],
        };
      }
      return null;

    case 'peer-left':
      if (
        hasOnlyKeys(parsed, new Set(['v', 'type', 'reason'])) &&
        (parsed['reason'] === 'disconnect' || parsed['reason'] === 'timeout')
      ) {
        return {
          v: PROTOCOL_VERSION,
          type: 'peer-left',
          reason: parsed['reason'],
        };
      }
      return null;

    default:
      return null;
  }
}

/** Membantu membangun pesan klien keluar dengan tipe aman. */
export const createWsMessage = {
  create: (): WsCreateMessage => ({ v: PROTOCOL_VERSION, type: 'create' }),
  join: (code: string): WsJoinMessage => ({
    v: PROTOCOL_VERSION,
    type: 'join',
    code,
  }),
  offer: (sdp: string): WsOfferMessage => ({
    v: PROTOCOL_VERSION,
    type: 'offer',
    sdp,
  }),
  answer: (sdp: string): WsAnswerMessage => ({
    v: PROTOCOL_VERSION,
    type: 'answer',
    sdp,
  }),
  iceCandidate: (
    candidate: WsIceCandidatePayload | null,
  ): WsIceCandidateMessage => ({
    v: PROTOCOL_VERSION,
    type: 'ice-candidate',
    candidate,
  }),
  ready: (): WsReadyMessage => ({ v: PROTOCOL_VERSION, type: 'ready' }),
};
