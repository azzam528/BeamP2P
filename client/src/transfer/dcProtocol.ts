import type { ProtocolVersion, SignalingRole } from '../transport/wsProtocol.ts';

/** Kode error kontrol RTCDataChannel v1 (PRD bagian 7.4). */
export type DcErrorCode =
  | 'PROTOCOL_ERROR'
  | 'TOO_LARGE'
  | 'SIZE_MISMATCH'
  | 'READ_FAILED'
  | 'BUFFER_FAILED'
  | 'TIMEOUT';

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
