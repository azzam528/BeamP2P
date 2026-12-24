import {
  APPROVAL_TIMEOUT_MS,
  CHUNK_SIZE_BYTES,
  DATA_CHANNEL_LABEL,
  HELLO_TIMEOUT_MS,
  MAX_SENDER_BYTES,
  VERIFY_TIMEOUT_MS,
} from '../config/protocol.ts';
import { browserClock, TimerBag, type MonotonicClock } from '../session/timers.ts';
import type { FileSummary, SessionOutcomeCode } from '../session/types.ts';
import {
  createDcMessage,
  isInvalidErrorFrame,
  parseDcControlMessage,
  type DcControlMessage,
  type DcErrorCode,
} from '../transfer/dcProtocol.ts';
import { sanitizeFilename, sanitizeMimeType } from '../transfer/metadata.ts';
import { ChannelWriter } from '../transfer/writer.ts';
import { computeVerificationCode } from './verification.ts';
import type { SignalingRole } from './wsProtocol.ts';

/**
 * Tahap internal protokol RTCDataChannel v1 untuk Phase 6B.
 * Setiap transisi bersifat satu arah agar pesan di luar urutan langsung ditolak.
 */
export type HandshakeStage =
  | 'awaiting_hello'
  | 'verifying_fingerprint'
  | 'awaiting_verification'
  | 'awaiting_metadata'
  | 'awaiting_approval'
  | 'approved'
  | 'closed';

/** Callback untuk menghubungkan PeerHandshakeSession ke RoomDriver dan UI. */
export interface PeerHandshakeCallbacks {
  /**
   * Dipanggil tepat satu kali setelah kedua pesan `hello` valid dan batas ukuran cocok.
   * Dipakai RoomDriver untuk mengirim `{ v: 1, type: 'ready' }` ke server signaling.
   */
  readonly onHelloComplete: (effectiveMaxBytes: number) => void;
  /**
   * Dipanggil setelah kode verifikasi DTLS berhasil dihitung dari SDP lokal dan remote.
   * Pada tahap ini belum ada metadata file yang dikirim.
   */
  readonly onVerificationReady: (
    verificationCode: string,
    effectiveMaxBytes: number,
  ) => void;
  /** Dipanggil pada sender setelah pengguna mengonfirmasi kode dan `meta` berhasil dikirim. */
  readonly onMetadataSent: (offeredFile: FileSummary) => void;
  /** Dipanggil pada receiver setelah pesan `meta` valid diterima dari DataChannel. */
  readonly onMetadataReceived: (offeredFile: FileSummary) => void;
  /** Dipanggil pada kedua peer setelah keputusan `accept` sah terkirim atau diterima. */
  readonly onAccepted: (writer: ChannelWriter) => void;
  readonly onTransferData?: (data: unknown) => void;
  /** Dipanggil saat sesi dihentikan oleh pembatalan, penolakan, atau ketidakcocokan kode. */
  readonly onCancelled: (
    code: 'USER_CANCELLED' | 'USER_DECLINED' | 'VERIFICATION_MISMATCH',
    message?: string,
  ) => void;
  /** Dipanggil saat terjadi pelanggaran protokol, file terlalu besar, timeout, atau kegagalan. */
  readonly onError: (code: SessionOutcomeCode, message?: string) => void;
}

/** Opsi konfigurasi untuk membuat satu sesi handshake DataChannel. */
export interface PeerHandshakeOptions {
  /** Peran perangkat lokal pada sesi ini (`sender` atau `receiver`). */
  readonly role: SignalingRole;
  /** Objek `RTCDataChannel` nyata yang sudah terbuka (`onopen`). */
  readonly channel: RTCDataChannel;
  /** Batas maksimum ukuran file profil perangkat lokal (1..536.870.912 byte). */
  readonly localMaxBytes: number;
  /** Ringkasan file yang dipilih sender; null untuk receiver. */
  readonly selectedFile: FileSummary | null;
  /** Fungsi pengambil SDP hasil negosiasi agar tidak bergantung langsung pada RTCPeerConnection. */
  readonly getNegotiatedSdps: () => {
    readonly localSdp: string | null;
    readonly remoteSdp: string | null;
  };
  /** Batas `pc.sctp.maxMessageSize` hasil negosiasi, bila tersedia di browser. */
  readonly sctpMaxMessageSize: number | null;
  /** Kumpulan callback dari `RoomDriver`. */
  readonly callbacks: PeerHandshakeCallbacks;
  /** Jam monotonic opsional agar timeout dapat diuji secara deterministik. */
  readonly clock?: MonotonicClock;
  /** Fungsi hitung kode verifikasi opsional untuk keperluan pengujian khusus. */
  readonly calculateVerificationCode?: (input: {
    readonly role: SignalingRole;
    readonly localSdp: string;
    readonly remoteSdp: string;
  }) => Promise<string>;
}

/**
 * Validasi batas `pc.sctp.maxMessageSize` agar mampu mengirim chunk 16 KiB.
 * Nilai `null` diizinkan bila browser tidak menyediakan properti `pc.sctp`.
 * Nilai `Infinity` menurut spesifikasi W3C WebRTC berarti ukuran tidak dibatasi.
 */
export function isSupportedSctpMessageSize(
  maxMessageSize: number | null | undefined,
): boolean {
  if (maxMessageSize === null || maxMessageSize === undefined) {
    return true;
  }
  if (typeof maxMessageSize !== 'number' || Number.isNaN(maxMessageSize)) {
    return false;
  }
  if (maxMessageSize === Infinity) {
    return true;
  }
  return maxMessageSize >= CHUNK_SIZE_BYTES;
}

/**
 * Validasi konfigurasi DataChannel sesuai PRD bagian 7.4:
 * - label wajib `beam-v1`
 * - delivery wajib reliable dan ordered (`ordered: true`, tanpa `maxRetransmits`/`maxPacketLifeTime`)
 * - bukan channel `negotiated: true`
 */
function isValidDataChannelConfig(channel: RTCDataChannel): boolean {
  if (channel.label !== DATA_CHANNEL_LABEL) {
    return false;
  }
  if (channel.ordered !== true) {
    return false;
  }

  const extended = channel as RTCDataChannel & {
    readonly negotiated?: boolean;
    readonly maxRetransmits?: number | null;
    readonly maxPacketLifeTime?: number | null;
  };

  if (extended.negotiated === true) {
    return false;
  }
  if (
    extended.maxRetransmits !== undefined &&
    extended.maxRetransmits !== null
  ) {
    return false;
  }
  if (
    extended.maxPacketLifeTime !== undefined &&
    extended.maxPacketLifeTime !== null
  ) {
    return false;
  }

  return true;
}

/**
 * Memetakan kode error DataChannel v1 dari peer ke kode outcome lokal.
 */
function mapDcErrorToOutcome(code: DcErrorCode): SessionOutcomeCode {
  switch (code) {
    case 'TOO_LARGE':
      return 'TOO_LARGE';
    case 'SIZE_MISMATCH':
      return 'SIZE_MISMATCH';
    case 'READ_FAILED':
      return 'READ_FAILED';
    case 'BUFFER_FAILED':
      return 'BUFFER_FAILED';
    case 'TIMEOUT':
      return 'TIMEOUT';
    case 'PROTOCOL_ERROR':
      return 'PROTOCOL_ERROR';
  }
}

/**
 * Mengelola seluruh protokol Phase 6B di atas satu `RTCDataChannel` yang sudah terbuka:
 *
 * 1. Validasi konfigurasi channel & SCTP.
 * 2. Pertukaran `hello` tepat satu kali (timeout 5 detik) + hitung `effectiveMaxBytes`.
 * 3. Memicu detach signaling (`ready` -> `detached`) tepat setelah `hello` valid.
 * 4. Menghitung kode verifikasi pasangan DTLS melalui Web Crypto API (timeout 120 detik).
 * 5. Mengirim `meta` hanya setelah sender menekan konfirmasi eksplisit.
 * 6. Memproses satu keputusan `accept` atau `decline` dari receiver (timeout 120 detik).
 *
 * Penting: kelas ini tidak pernah mengirim byte isi file dan tidak pernah mencatat
 * fingerprint, SDP, ICE, nama file, atau kode ruang ke console.
 */
export class PeerHandshakeSession {
  private readonly role: SignalingRole;
  private readonly writer: ChannelWriter;
  private readonly channel: RTCDataChannel;
  private readonly localMaxBytes: number;
  private readonly selectedFile: FileSummary | null;
  private readonly getNegotiatedSdps: PeerHandshakeOptions['getNegotiatedSdps'];
  private readonly sctpMaxMessageSize: number | null;
  private readonly callbacks: PeerHandshakeCallbacks;
  private readonly timers: TimerBag;
  private readonly calculateVerificationCode: NonNullable<
    PeerHandshakeOptions['calculateVerificationCode']
  >;

  private stage: HandshakeStage = 'awaiting_hello';
  private isStarted = false;
  private isClosed = false;
  private hasReceivedHello = false;
  private hasSentMeta = false;
  private hasDecidedApproval = false;
  private effectiveMaxBytes: number | null = null;
  private sessionToken = 0;

  constructor(options: PeerHandshakeOptions) {
    this.role = options.role;
    this.channel = options.channel;
    this.writer = new ChannelWriter(options.channel);
    this.localMaxBytes = Math.min(MAX_SENDER_BYTES, Math.max(0, options.localMaxBytes));
    this.selectedFile = options.selectedFile;
    this.getNegotiatedSdps = options.getNegotiatedSdps;
    this.sctpMaxMessageSize = options.sctpMaxMessageSize;
    this.callbacks = options.callbacks;
    this.timers = new TimerBag(options.clock ?? browserClock);
    this.calculateVerificationCode =
      options.calculateVerificationCode ?? computeVerificationCode;
  }

  /** Mengembalikan tahap internal protokol saat ini. */
  getStage(): HandshakeStage {
    return this.stage;
  }

  /** Mengembalikan batas efektif kedua peer setelah pertukaran `hello` selesai. */
  getEffectiveMaxBytes(): number | null {
    return this.effectiveMaxBytes;
  }

  /**
   * Memulai validasi channel, memasang listener `onmessage`, dan mengirim pesan `hello`
   * tepat satu kali beserta timer timeout 5 detik.
   */
  start(): void {
    if (this.isStarted || this.isClosed) {
      return;
    }
    this.isStarted = true;

    if (!isValidDataChannelConfig(this.channel)) {
      this.failWithoutSendingError('UNSUPPORTED_CHANNEL');
      return;
    }

    if (!isSupportedSctpMessageSize(this.sctpMaxMessageSize)) {
      this.failWithoutSendingError('UNSUPPORTED_CHANNEL');
      return;
    }

    if (
      !Number.isSafeInteger(this.localMaxBytes) ||
      this.localMaxBytes < 1 ||
      this.localMaxBytes > MAX_SENDER_BYTES
    ) {
      this.failWithoutSendingError('PROTOCOL_ERROR');
      return;
    }

    // PRD 7.4: kedua sisi wajib memakai binaryType arraybuffer.
    this.channel.binaryType = 'arraybuffer';

    const token = this.sessionToken;
    this.channel.onmessage = (event) => {
      if (!this.isActive(token)) {
        return;
      }
      // Hanya satu pemilik onmessage, termasuk setelah persetujuan.
      if (this.stage === 'approved' && this.callbacks.onTransferData) {
        this.callbacks.onTransferData(event.data);
        return;
      }
      this.handleIncomingData(event.data, token);
    };

    this.stage = 'awaiting_hello';
    this.timers.after(HELLO_TIMEOUT_MS, () => {
      if (this.isActive(token) && this.stage === 'awaiting_hello') {
        this.sendErrorAndFail('TIMEOUT', 'TIMEOUT', 'Waktu tunggu hello habis.');
      }
    });

    const helloMessage = createDcMessage.hello(this.role, this.localMaxBytes);
    const sent = this.safeSend(helloMessage);
    if (!sent) {
      this.failWithoutSendingError('CONNECTION_FAILED');
    }
  }

  /**
   * Dipanggil oleh UI sender ketika pengguna menekan "Kode cocok, lanjut".
   * Sebelum fungsi ini dipanggil, 0 pesan `meta` dan 0 byte file dikirim.
   */
  confirmVerification(): void {
    if (this.isClosed || this.role !== 'sender') {
      return;
    }
    if (this.stage !== 'awaiting_verification' || this.hasSentMeta) {
      return;
    }
    if (!this.selectedFile || this.effectiveMaxBytes === null) {
      this.sendErrorAndFail('PROTOCOL_ERROR', 'PROTOCOL_ERROR');
      return;
    }

    // Periksa ulang batas ukuran sebelum membuat dan mengirim metadata.
    if (
      !Number.isSafeInteger(this.selectedFile.size) ||
      this.selectedFile.size < 0
    ) {
      this.sendErrorAndFail('PROTOCOL_ERROR', 'PROTOCOL_ERROR');
      return;
    }
    if (this.selectedFile.size > this.effectiveMaxBytes) {
      this.sendErrorAndFail('TOO_LARGE', 'TOO_LARGE');
      return;
    }

    const safeFile: FileSummary = {
      name: sanitizeFilename(this.selectedFile.name),
      size: this.selectedFile.size,
      mime: sanitizeMimeType(this.selectedFile.mime),
    };

    this.hasSentMeta = true;
    this.timers.clearAll();
    this.stage = 'awaiting_approval';

    const metaMessage = createDcMessage.meta(
      safeFile.name,
      safeFile.size,
      safeFile.mime,
    );
    const sent = this.safeSend(metaMessage);
    if (!sent) {
      this.failWithoutSendingError('CONNECTION_FAILED');
      return;
    }

    const token = this.sessionToken;
    this.timers.after(APPROVAL_TIMEOUT_MS, () => {
      if (this.isActive(token) && this.stage === 'awaiting_approval') {
        this.sendErrorAndFail('TIMEOUT', 'TIMEOUT', 'Waktu persetujuan habis.');
      }
    });

    this.callbacks.onMetadataSent(safeFile);
  }

  /**
   * Dipanggil oleh UI sender ketika pengguna menyatakan kode verifikasi tidak cocok.
   * Di jalur DataChannel, protokol v1 hanya mengenal `cancel` dengan `USER_CANCELLED`.
   */
  rejectVerification(): void {
    if (this.isClosed || this.role !== 'sender') {
      return;
    }
    if (this.stage !== 'awaiting_verification') {
      return;
    }
    this.safeSend(createDcMessage.cancel());
    this.close();
    this.callbacks.onCancelled('VERIFICATION_MISMATCH');
  }

  /**
   * Dipanggil oleh UI receiver ketika pengguna menekan "Terima".
   * Hanya satu keputusan yang diizinkan; pemanggilan ganda diabaikan.
   */
  acceptFile(): void {
    if (this.isClosed || this.role !== 'receiver') {
      return;
    }
    if (this.stage !== 'awaiting_approval' || this.hasDecidedApproval) {
      return;
    }

    this.hasDecidedApproval = true;
    this.timers.clearAll();
    this.stage = 'approved';

    const sent = this.safeSend(createDcMessage.accept());
    if (!sent) {
      this.failWithoutSendingError('CONNECTION_FAILED');
      return;
    }

    this.callbacks.onAccepted(this.writer);
  }

  /**
   * Dipanggil oleh UI receiver ketika pengguna menekan "Tolak".
   * Mengirim `decline` (`USER_DECLINED`) lalu menutup sesi secara bersih.
   */
  declineFile(): void {
    if (this.isClosed || this.role !== 'receiver') {
      return;
    }
    if (this.stage !== 'awaiting_approval' || this.hasDecidedApproval) {
      return;
    }

    this.hasDecidedApproval = true;
    this.safeSend(createDcMessage.decline());
    this.close();
    this.callbacks.onCancelled('USER_DECLINED');
  }

  /**
   * Membatalkan sesi secara eksplisit atas permintaan pengguna.
   * Mencoba mengirim `{ v: 1, type: 'cancel', reason: 'USER_CANCELLED' }`
   * terlebih dahulu sebelum membersihkan timer dan listener.
   */
  cancel(): void {
    if (this.isClosed) {
      return;
    }
    this.safeSend(createDcMessage.cancel());
    this.close();
    this.callbacks.onCancelled('USER_CANCELLED');
  }

  /**
   * Membersihkan timer dan melepas listener `onmessage` secara idempoten.
   * Penutupan transport fisik (`RTCPeerConnection` & `RTCDataChannel`) dilakukan
   * oleh pemiliknya (`RoomDriver` / `WebRtcSession`).
   */
  close(): void {
    if (this.isClosed) {
      return;
    }
    this.isClosed = true;
    this.stage = 'closed';
    this.sessionToken += 1;
    this.timers.clearAll();
    this.channel.onmessage = null;
  }

  private isActive(token: number): boolean {
    return !this.isClosed && this.sessionToken === token;
  }

  /**
   * Menolak frame biner selama handshake. Setelah persetujuan, router
   * meneruskannya ke mesin transfer jika tersedia.
   */
  private handleIncomingData(data: unknown, token: number): void {
    if (typeof data !== 'string') {
      this.sendErrorAndFail('PROTOCOL_ERROR', 'PROTOCOL_ERROR');
      return;
    }

    const message = parseDcControlMessage(data);
    if (!message) {
      if (isInvalidErrorFrame(data)) return this.failWithoutSendingError('PROTOCOL_ERROR');
      this.sendErrorAndFail('PROTOCOL_ERROR', 'PROTOCOL_ERROR');
      return;
    }

    // Pesan `cancel` valid dapat diterima di tahap mana pun sebelum state terminal.
    if (message.type === 'cancel') {
      this.close();
      this.callbacks.onCancelled('USER_CANCELLED');
      return;
    }

    // PRD 7.4: jangan membalas pesan `error` dengan `error` lagi.
    if (message.type === 'error') {
      this.failWithoutSendingError(mapDcErrorToOutcome(message.code));
      return;
    }

    switch (this.stage) {
      case 'awaiting_hello':
        this.handleHelloMessage(message, token);
        return;

      case 'awaiting_metadata':
        this.handleMetadataMessage(message, token);
        return;

      case 'awaiting_approval':
        this.handleApprovalResponse(message);
        return;

      case 'verifying_fingerprint':
      case 'awaiting_verification':
      case 'approved':
      case 'closed':
        // Pesan apa pun selain cancel/error di tahap ini berada di luar urutan.
        this.sendErrorAndFail('PROTOCOL_ERROR', 'PROTOCOL_ERROR');
        return;
    }
  }

  /**
   * Memproses pesan `hello` dari peer:
   * - Harus tepat satu kali.
   * - Peran harus berlawanan dengan perangkat lokal.
   * - Menghitung `effectiveMaxBytes = min(localMaxBytes, peerMaxBytes)`.
   * - Pada sender, tolak file yang melebihi batas efektif sebelum membaca isi file.
   */
  private handleHelloMessage(message: DcControlMessage, token: number): void {
    if (message.type !== 'hello' || this.hasReceivedHello) {
      this.sendErrorAndFail('PROTOCOL_ERROR', 'PROTOCOL_ERROR');
      return;
    }

    if (message.role === this.role) {
      this.sendErrorAndFail('PROTOCOL_ERROR', 'PROTOCOL_ERROR');
      return;
    }

    this.hasReceivedHello = true;
    this.timers.clearAll();

    const effectiveMaxBytes = Math.min(this.localMaxBytes, message.maxBytes);
    this.effectiveMaxBytes = effectiveMaxBytes;

    // FR-06: ukuran maksimum + 1 byte menghentikan sesi sebelum pembacaan isi file.
    if (
      this.role === 'sender' &&
      this.selectedFile !== null &&
      this.selectedFile.size > effectiveMaxBytes
    ) {
      this.sendErrorAndFail('TOO_LARGE', 'TOO_LARGE');
      return;
    }

    // Kedua `hello` sudah valid: lepaskan signaling agar tidak menjadi titik kegagalan P2P.
    this.stage = 'verifying_fingerprint';
    this.callbacks.onHelloComplete(effectiveMaxBytes);

    if (!this.isActive(token)) {
      return;
    }

    void this.runFingerprintVerification(effectiveMaxBytes, token);
  }

  /**
   * Menghitung kode verifikasi DTLS secara asinkron menggunakan Web Crypto API.
   * Token generasi memastikan hasil async usang langsung diabaikan jika sesi ditutup.
   */
  private async runFingerprintVerification(
    effectiveMaxBytes: number,
    token: number,
  ): Promise<void> {
    const { localSdp, remoteSdp } = this.getNegotiatedSdps();
    if (!localSdp || !remoteSdp) {
      if (this.isActive(token)) {
        this.sendErrorAndFail('PROTOCOL_ERROR', 'PROTOCOL_ERROR');
      }
      return;
    }

    let verificationCode: string;
    try {
      verificationCode = await this.calculateVerificationCode({
        role: this.role,
        localSdp,
        remoteSdp,
      });
    } catch {
      if (this.isActive(token)) {
        this.sendErrorAndFail('PROTOCOL_ERROR', 'PROTOCOL_ERROR');
      }
      return;
    }

    if (!this.isActive(token)) {
      return;
    }

    if (this.role === 'sender') {
      this.stage = 'awaiting_verification';
      this.timers.after(VERIFY_TIMEOUT_MS, () => {
        if (this.isActive(token) && this.stage === 'awaiting_verification') {
          this.sendErrorAndFail('TIMEOUT', 'TIMEOUT', 'Waktu verifikasi habis.');
        }
      });
    } else {
      // Receiver menunggu konfirmasi manusia dari sender hingga pesan `meta` tiba.
      this.stage = 'awaiting_metadata';
      this.timers.after(VERIFY_TIMEOUT_MS, () => {
        if (this.isActive(token) && this.stage === 'awaiting_metadata') {
          this.sendErrorAndFail('TIMEOUT', 'TIMEOUT', 'Waktu verifikasi habis.');
        }
      });
    }

    this.callbacks.onVerificationReady(verificationCode, effectiveMaxBytes);
  }

  /**
   * Memproses pesan `meta` pada sisi receiver.
   * Jika ukuran melebihi batas efektif, sesi langsung dihentikan dengan `TOO_LARGE`.
   */
  private handleMetadataMessage(message: DcControlMessage, token: number): void {
    if (this.role !== 'receiver' || message.type !== 'meta') {
      this.sendErrorAndFail('PROTOCOL_ERROR', 'PROTOCOL_ERROR');
      return;
    }

    if (
      this.effectiveMaxBytes === null ||
      message.size > this.effectiveMaxBytes
    ) {
      this.sendErrorAndFail('TOO_LARGE', 'TOO_LARGE');
      return;
    }

    this.timers.clearAll();
    this.stage = 'awaiting_approval';
    this.hasDecidedApproval = false;

    const offeredFile: FileSummary = {
      name: message.name,
      size: message.size,
      mime: message.mime,
    };

    this.timers.after(APPROVAL_TIMEOUT_MS, () => {
      if (this.isActive(token) && this.stage === 'awaiting_approval') {
        this.sendErrorAndFail('TIMEOUT', 'TIMEOUT', 'Waktu persetujuan habis.');
      }
    });

    this.callbacks.onMetadataReceived(offeredFile);
  }

  /**
   * Memproses keputusan `accept` atau `decline` pada sisi sender.
   */
  private handleApprovalResponse(message: DcControlMessage): void {
    if (this.role !== 'sender' || this.hasDecidedApproval) {
      this.sendErrorAndFail('PROTOCOL_ERROR', 'PROTOCOL_ERROR');
      return;
    }

    if (message.type === 'accept') {
      this.hasDecidedApproval = true;
      this.timers.clearAll();
      this.stage = 'approved';
      this.callbacks.onAccepted(this.writer);
      return;
    }

    if (message.type === 'decline') {
      this.hasDecidedApproval = true;
      this.close();
      this.callbacks.onCancelled('USER_DECLINED');
      return;
    }

    this.sendErrorAndFail('PROTOCOL_ERROR', 'PROTOCOL_ERROR');
  }

  /** Mengirim pesan kontrol JSON dengan validasi ukuran 4 KiB UTF-8. */
  private safeSend(message: DcControlMessage): boolean {
    return this.writer.send(message);
  }

  private sendErrorAndFail(
    wireCode: DcErrorCode,
    outcomeCode: SessionOutcomeCode,
    message?: string,
  ): void {
    this.safeSend(createDcMessage.error(wireCode));
    this.failWithoutSendingError(outcomeCode, message);
  }

  private failWithoutSendingError(
    code: SessionOutcomeCode,
    message?: string,
  ): void {
    if (this.isClosed) {
      return;
    }
    this.close();
    this.callbacks.onError(code, message);
  }
}
