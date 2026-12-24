import {
  CHUNK_SIZE_BYTES,
  CONNECT_TIMEOUT_MS,
  DATA_CHANNEL_LABEL,
  MAX_ICE_CANDIDATE_BYTES,
  MAX_REMOTE_ICE_CANDIDATES,
  MAX_SDP_BYTES,
  MAX_SDP_MID_BYTES,
  MAX_SDP_MLINE_INDEX,
  MAX_USERNAME_FRAGMENT_BYTES,
} from '../config/protocol.ts';
import { DEFAULT_STUN_URL } from '../config/env.ts';
import { browserClock, TimerBag, type MonotonicClock } from '../session/timers.ts';
import type { SessionOutcomeCode } from '../session/types.ts';
import {
  createWsMessage,
  type SignalingRole,
  type WsAnswerMessage,
  type WsIceCandidateMessage,
  type WsIceCandidatePayload,
  type WsOfferMessage,
} from './wsProtocol.ts';

/** Tahap internal koneksi WebRTC yang dilaporkan ke state sesi dan UI. */
export type WebRtcStage = 'connecting' | 'negotiating' | 'connected';

/** Pesan signaling yang berkaitan dengan negosiasi WebRTC (PRD bagian 7.3). */
export type WebRtcSignalMessage =
  | WsOfferMessage
  | WsAnswerMessage
  | WsIceCandidateMessage;

/** Fungsi pembuat RTCPeerConnection agar mudah diganti test double saat pengujian. */
export type PeerConnectionFactory = (
  configuration: RTCConfiguration,
) => RTCPeerConnection;

/** Callback untuk menghubungkan WebRtcSession ke RoomDriver dan WebSocket. */
export interface WebRtcCallbacks {
  readonly onIceDisconnected?: (disconnected: boolean) => void;
  /** Dipanggil ketika tahap koneksi WebRTC berubah. */
  readonly onStageChange: (stage: WebRtcStage) => void;
  /**
   * Dipanggil ketika Offer, Answer, atau ICE candidate siap dikirim ke WebSocket.
   * Jika pengiriman gagal, implementasi boleh melempar error agar sesi dihentikan.
   */
  readonly onSignal: (message: WebRtcSignalMessage) => void;
  /** Dipanggil tepat sekali ketika DataChannel nyata benar-benar terbuka (`onopen`). */
  readonly onChannelOpen: (channel: RTCDataChannel) => void;
  /** Dipanggil jika DataChannel yang sudah terbuka kemudian tertutup oleh peer. */
  readonly onChannelClose: () => void;
  /** Dipanggil saat negosiasi, ICE, atau timeout gagal. */
  readonly onError: (code: SessionOutcomeCode) => void;
}

/** Opsi konfigurasi untuk membuat satu sesi negosiasi WebRTC baru. */
export interface WebRtcSessionOptions {
  /** Peran perangkat pada sesi ini: `sender` (pembuat offer) atau `receiver` (pembuat answer). */
  readonly role: SignalingRole;
  /** Alamat server STUN dari konfigurasi `VITE_STUN_URL`. */
  readonly stunUrl?: string;
  /** Kumpulan callback dari lapisan orkestrasi (`RoomDriver`). */
  readonly callbacks: WebRtcCallbacks;
  /** Factory `RTCPeerConnection` opsional untuk pengujian otomatis. */
  readonly createPeerConnection?: PeerConnectionFactory;
  /** Jam monotonic opsional agar timeout dapat diuji secara deterministik. */
  readonly clock?: MonotonicClock;
  /** Batas waktu dari mulai negosiasi sampai DataChannel terbuka (default 20 detik). */
  readonly connectTimeoutMs?: number;
}

const utf8Encoder = new TextEncoder();

function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).byteLength;
}

/**
 * Membuat konfigurasi `RTCConfiguration` menggunakan satu server STUN.
 * MVP tidak menggunakan server TURN sesuai PRD bagian 3.1 dan 7.1.
 *
 * @param stunUrl URL server STUN, misalnya `stun:stun.l.google.com:19302`.
 * @returns Objek konfigurasi untuk konstruktor `RTCPeerConnection`.
 */
export function buildRtcConfiguration(stunUrl: string): RTCConfiguration {
  const normalizedUrl = stunUrl.trim() || DEFAULT_STUN_URL;
  return {
    iceServers: [{ urls: normalizedUrl }],
  };
}

/**
 * Memastikan string SDP ada dan ukurannya sesuai kontrak WebSocket v1 (1..49.152 byte UTF-8).
 *
 * @param sdp Nilai SDP dari browser atau pesan signaling.
 * @returns True jika string SDP valid.
 */
function isValidSdpString(sdp: string | undefined): sdp is string {
  if (typeof sdp !== 'string') {
    return false;
  }
  const byteLength = utf8ByteLength(sdp);
  return byteLength >= 1 && byteLength <= MAX_SDP_BYTES;
}

/**
 * Mengubah objek `RTCIceCandidate` bawaan browser menjadi payload kontrak v1.
 * Hanya menyalin field yang diizinkan server signaling dan memeriksa batas panjangnya.
 *
 * @param candidate Objek ICE candidate lokal dari event `onicecandidate`.
 * @returns Payload aman untuk JSON WebSocket, atau `null` jika tidak memenuhi kontrak.
 */
export function toIceCandidatePayload(
  candidate: RTCIceCandidate,
): WsIceCandidatePayload | null {
  if (typeof candidate.candidate !== 'string') {
    return null;
  }
  if (utf8ByteLength(candidate.candidate) > MAX_ICE_CANDIDATE_BYTES) {
    return null;
  }

  const sdpMid = candidate.sdpMid;
  const sdpMLineIndex = candidate.sdpMLineIndex;
  const usernameFragment = candidate.usernameFragment;

  const hasValidMid =
    typeof sdpMid === 'string' && utf8ByteLength(sdpMid) <= MAX_SDP_MID_BYTES;
  const hasValidLineIndex =
    typeof sdpMLineIndex === 'number' &&
    Number.isInteger(sdpMLineIndex) &&
    sdpMLineIndex >= 0 &&
    sdpMLineIndex <= MAX_SDP_MLINE_INDEX;

  if (sdpMid !== undefined && sdpMid !== null && !hasValidMid) {
    return null;
  }
  if (
    sdpMLineIndex !== undefined &&
    sdpMLineIndex !== null &&
    !hasValidLineIndex
  ) {
    return null;
  }
  // Kontrak PRD 7.3 mewajibkan minimal salah satu dari sdpMid atau sdpMLineIndex ada.
  if (!hasValidMid && !hasValidLineIndex) {
    return null;
  }
  if (
    usernameFragment !== undefined &&
    usernameFragment !== null &&
    (typeof usernameFragment !== 'string' ||
      utf8ByteLength(usernameFragment) > MAX_USERNAME_FRAGMENT_BYTES)
  ) {
    return null;
  }

  // Bangun objek tanpa properti bernilai undefined agar kompatibel dengan exactOptionalPropertyTypes.
  const payload: {
    candidate: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
    usernameFragment?: string | null;
  } = {
    candidate: candidate.candidate,
  };

  if (sdpMid !== undefined) {
    payload.sdpMid = sdpMid;
  }
  if (sdpMLineIndex !== undefined) {
    payload.sdpMLineIndex = sdpMLineIndex;
  }
  if (usernameFragment !== undefined) {
    payload.usernameFragment = usernameFragment;
  }

  return payload;
}

/**
 * Factory default yang membuat instance native `RTCPeerConnection` browser.
 * Dipisahkan agar mudah disuntikkan dengan fake class saat unit test di Node.js.
 */
function defaultCreatePeerConnection(
  configuration: RTCConfiguration,
): RTCPeerConnection {
  if (typeof globalThis.RTCPeerConnection !== 'function') {
    throw new Error('Browser tidak mendukung RTCPeerConnection.');
  }
  return new globalThis.RTCPeerConnection(configuration);
}

/**
 * Mengelola satu siklus hidup negosiasi WebRTC browser-ke-browser (Phase 5).
 *
 * Kelas ini tidak menyentuh DOM, tidak mengirim file, dan tidak mengirim `ready`.
 * Tugasnya hanya membuka satu `RTCDataChannel` yang reliable dan ordered sesuai
 * urutan negosiasi pada PRD bagian 7.3.
 */
export class WebRtcSession {
  private readonly role: SignalingRole;
  private readonly stunUrl: string;
  private readonly callbacks: WebRtcCallbacks;
  private readonly createPeerConnection: PeerConnectionFactory;
  private readonly timers: TimerBag;
  private readonly connectTimeoutMs: number;

  private peerConnection: RTCPeerConnection | null = null;
  private dataChannel: RTCDataChannel | null = null;

  private isStarted = false;
  private isClosed = false;
  private isChannelOpen = false;
  private hasSentLocalDescription = false;
  private hasAppliedRemoteDescription = false;
  private hasReceivedOffer = false;
  private hasReceivedAnswer = false;
  private hasSentEndOfCandidates = false;
  private hasReceivedEndOfCandidates = false;
  private remoteNonNullCandidateCount = 0;

  /**
   * Candidate lokal ditahan sampai SDP lokal (offer/answer) masuk antrean WebSocket.
   * Ini mencegah peer menerima candidate sebelum deskripsi SDP pasangannya tersedia.
   */
  private readonly pendingLocalCandidates: Array<WsIceCandidatePayload | null> = [];

  /**
   * Candidate remote ditahan (buffer FIFO) sampai `setRemoteDescription` berhasil.
   * WebRTC akan melempar error bila `addIceCandidate` dipanggil terlalu dini.
   */
  private readonly pendingRemoteCandidates: Array<WsIceCandidatePayload | null> = [];

  /**
   * Rantai Promise untuk menserialkan operasi async (offer, answer, addIceCandidate).
   * Tanpa serialisasi ini, dua pesan WebSocket yang datang berdekatan dapat saling balapan.
   */
  private signalQueue: Promise<void> = Promise.resolve();

  /**
   * Token generasi untuk membuang callback async yang terlambat setelah `close()` dipanggil.
   * Setiap penutupan menaikkan angka ini sehingga callback lama langsung diabaikan.
   */
  private sessionToken = 0;

  constructor(options: WebRtcSessionOptions) {
    this.role = options.role;
    this.stunUrl = options.stunUrl ?? DEFAULT_STUN_URL;
    this.callbacks = options.callbacks;
    this.createPeerConnection =
      options.createPeerConnection ?? defaultCreatePeerConnection;
    this.timers = new TimerBag(options.clock ?? browserClock);
    this.connectTimeoutMs = options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS;
  }

  /** Mengembalikan true jika DataChannel nyata sudah terbuka dan sesi masih aktif. */
  isConnected(): boolean {
    return this.isChannelOpen && !this.isClosed;
  }

  /** Mengembalikan referensi DataChannel aktif, atau `null` jika belum dibuat/sudah ditutup. */
  getDataChannel(): RTCDataChannel | null {
    return this.dataChannel;
  }

  /**
   * Mengembalikan SDP lokal dan remote hasil negosiasi untuk perhitungan
   * kode verifikasi DTLS pada Phase 6B.
   */
  getNegotiatedSdps(): {
    readonly localSdp: string | null;
    readonly remoteSdp: string | null;
  } {
    const pc = this.peerConnection;
    return {
      localSdp: pc?.localDescription?.sdp ?? null,
      remoteSdp: pc?.remoteDescription?.sdp ?? null,
    };
  }

  /**
   * Mengembalikan batas ukuran pesan SCTP hasil negosiasi bila tersedia.
   */
  getSctpMaxMessageSize(): number | null {
    const maxMessageSize = this.peerConnection?.sctp?.maxMessageSize;
    return typeof maxMessageSize === 'number' ? maxMessageSize : null;
  }

  /**
   * Memulai negosiasi WebRTC tepat satu kali setelah `joined` diterima dari server signaling.
   * Sender akan langsung membuat DataChannel dan mengirim Offer; Receiver menunggu Offer.
   */
  start(): void {
    if (this.isStarted || this.isClosed) {
      return;
    }
    this.isStarted = true;
    const token = this.sessionToken;

    // PRD bagian 4 & 8: seluruh proses sampai DataChannel terbuka dibatasi 20 detik.
    this.timers.after(this.connectTimeoutMs, () => {
      if (this.isActive(token) && !this.isChannelOpen) {
        this.fail('TIMEOUT');
      }
    });

    this.callbacks.onStageChange('connecting');

    let pc: RTCPeerConnection;
    try {
      const configuration = buildRtcConfiguration(this.stunUrl);
      pc = this.createPeerConnection(configuration);
    } catch {
      this.fail('CONNECTION_FAILED');
      return;
    }

    this.peerConnection = pc;
    // Daftarkan semua event listener sebelum membuat DataChannel atau menerapkan Offer
    // agar tidak ada event awal (seperti ondatachannel atau onicecandidate) yang terlewat.
    this.registerPeerListeners(pc, token);

    if (this.role === 'sender') {
      try {
        // PRD 7.4: satu channel bernama `beam-v1`, reliable dan ordered.
        const channel = pc.createDataChannel(DATA_CHANNEL_LABEL, {
          ordered: true,
          negotiated: false,
        });
        this.attachDataChannel(channel, pc, token);
      } catch {
        this.fail('CONNECTION_FAILED');
        return;
      }

      this.callbacks.onStageChange('negotiating');
      this.enqueueTask(token, async () => {
        await this.createAndSendOffer(pc, token);
      });
    }
  }

  /**
   * Menerima pesan signaling WebRTC (`offer`, `answer`, atau `ice-candidate`) dari server.
   * Seluruh penanganan dijalankan secara berurutan melalui `signalQueue`.
   *
   * @param message Pesan signaling v1 yang sudah divalidasi oleh `wsProtocol.ts`.
   */
  handleSignal(message: WebRtcSignalMessage): void {
    if (this.isClosed || !this.isStarted || !this.peerConnection) {
      return;
    }

    const token = this.sessionToken;
    const pc = this.peerConnection;

    switch (message.type) {
      case 'offer':
        this.enqueueTask(token, async () => {
          await this.handleOffer(pc, message.sdp, token);
        });
        return;

      case 'answer':
        this.enqueueTask(token, async () => {
          await this.handleAnswer(pc, message.sdp, token);
        });
        return;

      case 'ice-candidate':
        this.enqueueTask(token, async () => {
          await this.handleRemoteCandidate(pc, message.candidate, token);
        });
        return;
    }
  }

  /**
   * Menutup PeerConnection, DataChannel, timer, antrean candidate, dan melepas semua listener.
   * Bersifat idempoten: aman dipanggil berkali-kali dari cancel, error, maupun retry.
   */
  close(): void {
    if (this.isClosed) {
      return;
    }
    this.isClosed = true;
    this.isChannelOpen = false;
    this.sessionToken += 1;

    this.timers.clearAll();
    this.pendingLocalCandidates.length = 0;
    this.pendingRemoteCandidates.length = 0;

    const channel = this.dataChannel;
    this.dataChannel = null;
    if (channel) {
      channel.onopen = null;
      channel.onclose = null;
      channel.onerror = null;
      channel.onmessage = null;
      try {
        channel.close();
      } catch {
        // Mengabaikan error penutupan bila channel sudah ditutup browser.
      }
    }

    const pc = this.peerConnection;
    this.peerConnection = null;
    if (pc) {
      pc.onicecandidate = null;
      pc.oniceconnectionstatechange = null;
      pc.onconnectionstatechange = null;
      pc.ondatachannel = null;
      try {
        pc.close();
      } catch {
        // Mengabaikan error penutupan bila PeerConnection sudah tertutup.
      }
    }
  }

  /** Mengecek apakah sesi masih terbuka dan callback masih berasal dari generasi yang sama. */
  private isActive(token: number): boolean {
    return !this.isClosed && this.sessionToken === token;
  }

  /** Menjadwalkan pekerjaan async agar berjalan satu per satu (tidak saling bertabrakan). */
  private enqueueTask(token: number, task: () => Promise<void>): void {
    this.signalQueue = this.signalQueue.then(async () => {
      if (!this.isActive(token)) {
        return;
      }
      try {
        await task();
      } catch {
        if (this.isActive(token)) {
          this.fail('CONNECTION_FAILED');
        }
      }
    });
  }

  /** Menutup seluruh resource secara rapi lalu melaporkan satu kode error ke pemanggil. */
  private fail(code: SessionOutcomeCode): void {
    if (this.isClosed) {
      return;
    }
    this.close();
    this.callbacks.onError(code);
  }

  /**
   * Memasang event listener pada `RTCPeerConnection`.
   * Listener diperlukan karena WebRTC bekerja berbasis event asinkron:
   * candidate jaringan, perubahan koneksi, dan channel dari peer tiba kapan saja.
   */
  private registerPeerListeners(pc: RTCPeerConnection, token: number): void {
    pc.onicecandidate = (event) => {
      if (!this.isActive(token)) {
        return;
      }
      this.handleLocalIceCandidate(event.candidate);
    };

    pc.oniceconnectionstatechange = () => {
      if (!this.isActive(token)) {
        return;
      }
      if (pc.iceConnectionState === 'disconnected') {
        this.callbacks.onIceDisconnected?.(true);
      } else if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        this.callbacks.onIceDisconnected?.(false);
      } else if (pc.iceConnectionState === 'failed') {
        this.fail('CONNECTION_FAILED');
      } else if (pc.iceConnectionState === 'closed') {
        this.fail(this.isChannelOpen ? 'PEER_DISCONNECTED' : 'CONNECTION_FAILED');
      }
    };

    pc.onconnectionstatechange = () => {
      if (!this.isActive(token)) {
        return;
      }
      if (pc.connectionState === 'failed') {
        this.fail('CONNECTION_FAILED');
      } else if (pc.connectionState === 'closed') {
        this.fail(this.isChannelOpen ? 'PEER_DISCONNECTED' : 'CONNECTION_FAILED');
      }
    };

    // Receiver wajib memasang ondatachannel sebelum memanggil setRemoteDescription(offer).
    // Pada sender, event ini dipakai untuk mendeteksi dan menolak channel tambahan tidak sah.
    pc.ondatachannel = (event) => {
      if (!this.isActive(token)) {
        return;
      }
      const incoming = event.channel;

      if (this.role !== 'receiver' || this.dataChannel !== null) {
        this.safeCloseChannel(incoming);
        this.fail('PROTOCOL_ERROR');
        return;
      }

      const extended = incoming as RTCDataChannel & {
        readonly negotiated?: boolean;
        readonly maxRetransmits?: number | null;
        readonly maxPacketLifeTime?: number | null;
      };
      if (
        incoming.label !== DATA_CHANNEL_LABEL ||
        incoming.ordered !== true ||
        extended.negotiated === true ||
        (extended.maxRetransmits !== undefined &&
          extended.maxRetransmits !== null) ||
        (extended.maxPacketLifeTime !== undefined &&
          extended.maxPacketLifeTime !== null)
      ) {
        this.safeCloseChannel(incoming);
        this.fail('PROTOCOL_ERROR');
        return;
      }

      this.attachDataChannel(incoming, pc, token);
    };
  }

  /**
   * Menyimpan DataChannel utama, menetapkan `binaryType = 'arraybuffer'`,
   * lalu memasang listener siklus hidup channel (`open`, `close`, `error`).
   */
  private attachDataChannel(
    channel: RTCDataChannel,
    pc: RTCPeerConnection,
    token: number,
  ): void {
    channel.binaryType = 'arraybuffer';
    this.dataChannel = channel;

    channel.onopen = () => {
      if (!this.isActive(token) || this.isChannelOpen) {
        return;
      }

      // PRD 7.4: pastikan SCTP mendukung chunk 16 KiB bila properti tersedia.
      const maxMessageSize = pc.sctp?.maxMessageSize;
      if (
        typeof maxMessageSize === 'number' &&
        (Number.isNaN(maxMessageSize) ||
          (maxMessageSize !== Infinity && maxMessageSize < CHUNK_SIZE_BYTES))
      ) {
        this.fail('UNSUPPORTED_CHANNEL');
        return;
      }

      this.isChannelOpen = true;
      // Timeout 20 detik tidak lagi berlaku setelah DataChannel benar-benar terbuka.
      this.timers.clearAll();
      this.callbacks.onStageChange('connected');
      this.callbacks.onChannelOpen(channel);
    };

    channel.onclose = () => {
      if (!this.isActive(token)) {
        return;
      }
      if (this.isChannelOpen) {
        this.isChannelOpen = false;
        this.close();
        this.callbacks.onChannelClose();
      } else {
        this.fail('CONNECTION_FAILED');
      }
    };

    channel.onerror = () => {
      if (!this.isActive(token)) {
        return;
      }
      this.fail('CONNECTION_FAILED');
    };
  }

  /** Langkah negosiasi Sender: membuat Offer, menerapkan SDP lokal, lalu langsung mengirimnya. */
  private async createAndSendOffer(
    pc: RTCPeerConnection,
    token: number,
  ): Promise<void> {
    const offer = await pc.createOffer();
    if (!this.isActive(token)) {
      return;
    }
    if (!isValidSdpString(offer.sdp)) {
      this.fail('PROTOCOL_ERROR');
      return;
    }

    await pc.setLocalDescription(offer);
    if (!this.isActive(token)) {
      return;
    }

    // Tidak menunggu iceGatheringState === 'complete' agar trickle ICE langsung berjalan.
    const localSdp = pc.localDescription?.sdp ?? offer.sdp;
    if (!isValidSdpString(localSdp)) {
      this.fail('PROTOCOL_ERROR');
      return;
    }

    this.sendSignalOrFail(createWsMessage.offer(localSdp), token);
    if (!this.isActive(token)) {
      return;
    }

    this.hasSentLocalDescription = true;
    this.flushLocalCandidates(token);
  }

  /**
   * Langkah negosiasi Receiver: menerapkan Offer remote, menguras buffer ICE remote,
   * lalu membuat, menerapkan, dan mengirim Answer.
   */
  private async handleOffer(
    pc: RTCPeerConnection,
    sdp: string,
    token: number,
  ): Promise<void> {
    if (this.role !== 'receiver' || this.hasReceivedOffer) {
      this.fail('PROTOCOL_ERROR');
      return;
    }
    if (!isValidSdpString(sdp)) {
      this.fail('PROTOCOL_ERROR');
      return;
    }

    this.hasReceivedOffer = true;
    this.callbacks.onStageChange('negotiating');

    await pc.setRemoteDescription({ type: 'offer', sdp });
    if (!this.isActive(token)) {
      return;
    }

    this.hasAppliedRemoteDescription = true;
    await this.flushRemoteCandidates(pc, token);
    if (!this.isActive(token)) {
      return;
    }

    const answer = await pc.createAnswer();
    if (!this.isActive(token)) {
      return;
    }
    if (!isValidSdpString(answer.sdp)) {
      this.fail('PROTOCOL_ERROR');
      return;
    }

    await pc.setLocalDescription(answer);
    if (!this.isActive(token)) {
      return;
    }

    const localSdp = pc.localDescription?.sdp ?? answer.sdp;
    if (!isValidSdpString(localSdp)) {
      this.fail('PROTOCOL_ERROR');
      return;
    }

    this.sendSignalOrFail(createWsMessage.answer(localSdp), token);
    if (!this.isActive(token)) {
      return;
    }

    this.hasSentLocalDescription = true;
    this.flushLocalCandidates(token);
  }

  /** Langkah negosiasi Sender: menerapkan Answer remote lalu menguras buffer ICE remote. */
  private async handleAnswer(
    pc: RTCPeerConnection,
    sdp: string,
    token: number,
  ): Promise<void> {
    if (
      this.role !== 'sender' ||
      this.hasReceivedAnswer ||
      !this.hasSentLocalDescription
    ) {
      this.fail('PROTOCOL_ERROR');
      return;
    }
    if (!isValidSdpString(sdp)) {
      this.fail('PROTOCOL_ERROR');
      return;
    }

    this.hasReceivedAnswer = true;

    await pc.setRemoteDescription({ type: 'answer', sdp });
    if (!this.isActive(token)) {
      return;
    }

    this.hasAppliedRemoteDescription = true;
    await this.flushRemoteCandidates(pc, token);
  }

  /**
   * Menangani candidate lokal dari `pc.onicecandidate`.
   * Nilai `null` menandakan seluruh gathering candidate lokal telah selesai.
   */
  private handleLocalIceCandidate(candidate: RTCIceCandidate | null): void {
    const token = this.sessionToken;

    if (candidate === null) {
      if (this.hasSentEndOfCandidates) {
        return;
      }
      this.hasSentEndOfCandidates = true;

      if (!this.hasSentLocalDescription) {
        this.pendingLocalCandidates.push(null);
        return;
      }
      this.sendSignalOrFail(createWsMessage.iceCandidate(null), token);
      return;
    }

    const payload = toIceCandidatePayload(candidate);
    if (!payload) {
      this.fail('PROTOCOL_ERROR');
      return;
    }

    if (!this.hasSentLocalDescription) {
      if (this.pendingLocalCandidates.length >= MAX_REMOTE_ICE_CANDIDATES) {
        this.fail('PROTOCOL_ERROR');
        return;
      }
      this.pendingLocalCandidates.push(payload);
      return;
    }

    this.sendSignalOrFail(createWsMessage.iceCandidate(payload), token);
  }

  /** Mengirim semua candidate lokal yang sempat tertahan secara FIFO setelah SDP dikirim. */
  private flushLocalCandidates(token: number): void {
    while (this.pendingLocalCandidates.length > 0 && this.isActive(token)) {
      const nextCandidate = this.pendingLocalCandidates.shift();
      if (nextCandidate === undefined) {
        break;
      }
      this.sendSignalOrFail(createWsMessage.iceCandidate(nextCandidate), token);
    }
  }

  /**
   * Menangani ICE candidate remote dari WebSocket.
   * Jika remote SDP belum diterapkan, candidate disimpan di buffer FIFO (maksimal 128).
   */
  private async handleRemoteCandidate(
    pc: RTCPeerConnection,
    candidate: WsIceCandidatePayload | null,
    token: number,
  ): Promise<void> {
    if (candidate === null) {
      if (this.hasReceivedEndOfCandidates) {
        return;
      }
      this.hasReceivedEndOfCandidates = true;

      if (!this.hasAppliedRemoteDescription) {
        this.pendingRemoteCandidates.push(null);
        return;
      }
      await pc.addIceCandidate(null);
      return;
    }

    // PRD 7.3 & 7.5: batasi maksimal 128 candidate non-null per peer per sesi.
    if (this.remoteNonNullCandidateCount >= MAX_REMOTE_ICE_CANDIDATES) {
      this.fail('PROTOCOL_ERROR');
      return;
    }

    if (!this.hasAppliedRemoteDescription) {
      if (this.pendingRemoteCandidates.length >= MAX_REMOTE_ICE_CANDIDATES) {
        this.fail('PROTOCOL_ERROR');
        return;
      }
      this.remoteNonNullCandidateCount += 1;
      this.pendingRemoteCandidates.push(candidate);
      return;
    }

    this.remoteNonNullCandidateCount += 1;
    await pc.addIceCandidate(candidate);
    void token;
  }

  /** Menerapkan semua candidate remote yang tertahan secara berurutan (FIFO). */
  private async flushRemoteCandidates(
    pc: RTCPeerConnection,
    token: number,
  ): Promise<void> {
    while (this.pendingRemoteCandidates.length > 0 && this.isActive(token)) {
      const nextCandidate = this.pendingRemoteCandidates.shift();
      if (nextCandidate === undefined) {
        break;
      }
      await pc.addIceCandidate(nextCandidate);
    }
  }

  /** Mengirim pesan signaling via callback dan gagal rapi jika WebSocket sudah tidak bisa mengirim. */
  private sendSignalOrFail(message: WebRtcSignalMessage, token: number): void {
    if (!this.isActive(token)) {
      return;
    }
    try {
      this.callbacks.onSignal(message);
    } catch {
      this.fail('CONNECTION_FAILED');
    }
  }

  /** Menutup channel asing tanpa membiarkan exception mengganggu pembersihan sesi. */
  private safeCloseChannel(channel: RTCDataChannel): void {
    try {
      channel.close();
    } catch {
      // Abaikan error saat menutup channel yang sudah ditolak.
    }
  }
}
