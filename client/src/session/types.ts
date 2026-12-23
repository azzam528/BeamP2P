import type { ProtocolVersion } from '../transport/wsProtocol.ts';

export type PeerRole = 'sender' | 'receiver';

/**
 * Tahap rinci selama fase `connecting` agar UI dapat menampilkan progres WebRTC
 * yang akurat tanpa mengklaim koneksi berhasil sebelum DataChannel terbuka.
 */
export type ConnectionStage =
  | 'peer_found'
  | 'connecting'
  | 'negotiating'
  | 'connected';

export type SessionPhase =
  | 'idle'
  | 'waiting'
  | 'connecting'
  | 'handshaking'
  | 'waiting_approval'
  | 'transferring'
  | 'completed'
  | 'error'
  | 'cancelled';

/** Kode hasil akhir yang dipetakan ke pesan lokal Bahasa Indonesia. */
export type SessionOutcomeCode =
  | 'USER_CANCELLED'
  | 'USER_DECLINED'
  | 'VERIFICATION_MISMATCH'
  | 'ROOM_UNAVAILABLE'
  | 'ROOM_FULL'
  | 'ROOM_EXPIRED'
  | 'RATE_LIMITED'
  | 'SERVER_BUSY'
  | 'BAD_MESSAGE'
  | 'UNSUPPORTED_VERSION'
  | 'INVALID_STATE'
  | 'CONNECTION_FAILED'
  | 'PEER_DISCONNECTED'
  | 'TOO_LARGE'
  | 'SIZE_MISMATCH'
  | 'READ_FAILED'
  | 'BUFFER_FAILED'
  | 'TIMEOUT'
  | 'PROTOCOL_ERROR'
  | 'UNSUPPORTED_CHANNEL'
  | 'UNCONFIRMED_RECEIPT';

export interface FileSummary {
  readonly name: string;
  readonly size: number;
  readonly mime: string;
  readonly lastModified?: number;
}

export interface TransferMetrics {
  readonly bytesTransferred: number;
  readonly totalBytes: number;
  /** Kecepatan dalam byte/detik. Null jika belum ada dua sampel atau laju nol. */
  readonly bytesPerSecond: number | null;
  /** Estimasi sisa waktu dalam detik bulat. Null jika tidak dapat dihitung. */
  readonly etaSeconds: number | null;
  /** True setelah `fin` dikirim namun `complete` belum diterima (sender). */
  readonly awaitingConfirmation: boolean;
  /** True saat ICE sempat terputus dan menunggu pemulihan hingga 10 detik. */
  readonly reconnecting: boolean;
}

export interface ReceivedFileReady {
  readonly name: string;
  readonly size: number;
  readonly mime: string;
  /** Object URL simulasi (Phase 3) atau Blob URL nyata pada integrasi berikutnya. */
  readonly downloadUrl: string | null;
  readonly isMock: boolean;
}

export interface SessionNotice {
  readonly tone: 'warning' | 'error' | 'info';
  readonly message: string;
}

export interface SessionState {
  readonly protocolVersion: ProtocolVersion;
  /** ID generasi untuk mengabaikan callback/timer dari sesi sebelumnya (PRD 7.1). */
  readonly generationId: number;
  readonly role: PeerRole;
  readonly phase: SessionPhase;
  /** Batas maksimum ukuran file yang dipilih pengguna pada perangkat ini. */
  readonly maxReceiverBytes: number;
  /** True ketika tampilan menggunakan driver mock (Phase 3). */
  readonly isMockMode: boolean;

  /** Sender: file lokal yang dipilih sebelum membuat room. */
  readonly selectedFile: FileSummary | null;
  /** Receiver: nilai input kode 6 digit yang sedang diketik. */
  readonly joinCodeInput: string;
  /** Kode room aktif (`^[0-9]{6}$`) setelah `created` atau `joined`. */
  readonly roomCode: string | null;
  /** Sisa waktu TTL room dalam detik (ditampilkan saat Waiting). */
  readonly roomTtlSec: number | null;
  /** True saat receiver sedang menunggu balasan `joined` dari signaling. */
  readonly isJoining: boolean;
  /** Tahap rinci negosiasi WebRTC ketika `phase === 'connecting'`. */
  readonly connectionStage: ConnectionStage | null;

  /** Kode verifikasi 8 digit hex terformat (`XXXX · XXXX`) pada tahap Handshaking. */
  readonly verificationCode: string | null;
  /** Metadata file yang ditawarkan sender kepada receiver. */
  readonly offeredFile: FileSummary | null;
  /** Mencegah klik ganda Accept/Decline (FR-05). */
  readonly approvalDecisionLocked: boolean;
  /** True setelah penerima menyetujui file pada Phase 6B (tanpa transfer nyata). */
  readonly approvalAccepted: boolean;
  /** Batas efektif kedua peer setelah pertukaran `hello`. */
  readonly effectiveMaxBytes: number | null;

  /** Metrik transfer real-time (PRD 7.4). */
  readonly transfer: TransferMetrics | null;
  /** Hasil siap simpan pada receiver saat Completed. */
  readonly receivedFile: ReceivedFileReady | null;

  /** Penyebab error / cancel terminal state. */
  readonly outcomeCode: SessionOutcomeCode | null;
  readonly outcomeMessage: string | null;
  /** Peringatan validasi lokal (mis. >1 file atau ukuran melebihi batas). */
  readonly localNotice: SessionNotice | null;
  /** Teks pengumuman untuk screen reader (`aria-live="polite"`). */
  readonly announcement: string;
  /** Penanda apakah state ini hasil lompatan pratinjau mock. */
  readonly activePresetId: string | null;
}

export type SessionAction =
  | { type: 'SWITCH_ROLE'; role: PeerRole }
  | { type: 'SET_MAX_RECEIVER_BYTES'; bytes: number }
  | { type: 'SET_SELECTED_FILE'; file: FileSummary | null }
  | { type: 'SET_JOIN_CODE_INPUT'; value: string }
  | { type: 'SET_LOCAL_NOTICE'; notice: SessionNotice | null }
  | { type: 'START_WAITING_SENDER'; roomCode: string; ttlSec: number }
  | { type: 'START_JOINING_RECEIVER'; roomCode: string }
  | { type: 'START_CREATING' }
  | { type: 'ROOM_CREATED'; roomCode: string; ttlSec: number }
  | { type: 'TICK_ROOM_TTL'; remainingSec?: number }
  | { type: 'ENTER_CONNECTING'; roomCode: string; connectionStage?: ConnectionStage }
  | { type: 'UPDATE_CONNECTION_STAGE'; stage: ConnectionStage }
  | {
      type: 'ENTER_HANDSHAKING';
      verificationCode: string;
      effectiveMaxBytes: number;
    }
  | { type: 'ENTER_WAITING_APPROVAL'; offeredFile: FileSummary }
  | { type: 'LOCK_APPROVAL_DECISION' }
  | { type: 'APPROVAL_ACCEPTED' }
  | { type: 'ENTER_TRANSFERRING'; totalBytes: number }
  | { type: 'UPDATE_TRANSFER'; metrics: TransferMetrics }
  | { type: 'ENTER_COMPLETED'; receivedFile?: ReceivedFileReady | null }
  | {
      type: 'ENTER_ERROR';
      code: SessionOutcomeCode;
      message: string;
    }
  | {
      type: 'ENTER_CANCELLED';
      code: 'USER_CANCELLED' | 'USER_DECLINED' | 'VERIFICATION_MISMATCH';
      message: string;
    }
  | { type: 'APPLY_SNAPSHOT'; state: Partial<SessionState>; presetId: string }
  | { type: 'RESET'; keepRole?: boolean; keepFile?: boolean };
