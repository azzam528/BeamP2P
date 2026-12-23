import { DEFAULT_STUN_URL } from '../config/env.ts';
import {
  MAX_SENDER_BYTES,
  ROOM_CODE_PATTERN,
  WS_CLOSE_CODE,
} from '../config/protocol.ts';
import { browserClock, TimerBag, type MonotonicClock } from '../session/timers.ts';
import type {
  SessionAction,
  SessionOutcomeCode,
  SessionState,
} from '../session/types.ts';
import { PeerHandshakeSession } from '../transport/handshake.ts';
import type { SignalingClient } from '../transport/signaling.ts';
import {
  WebRtcSession,
  type PeerConnectionFactory,
  type WebRtcSessionOptions,
} from '../transport/webrtc.ts';
import { createWsMessage, type WsServerMessage } from '../transport/wsProtocol.ts';
import { describeOutcome } from './messages.ts';

const REQUEST_TIMEOUT_MS = 10_000;

/** Opsi tambahan opsional untuk mengonfigurasi negosiasi WebRTC di dalam RoomDriver. */
export interface RoomDriverOptions {
  /** URL server STUN dari konfigurasi environment (`VITE_STUN_URL`). */
  readonly stunUrl?: string;
  /** Factory `RTCPeerConnection` opsional untuk pengujian otomatis di Node.js. */
  readonly createPeerConnection?: PeerConnectionFactory;
  /** Batas waktu negosiasi WebRTC dalam milidetik (default PRD: 20.000 ms). */
  readonly connectTimeoutMs?: number;
  /** Callback opsional saat DataChannel nyata terbuka. */
  readonly onChannelOpen?: (channel: RTCDataChannel) => void;
}

function closeOutcome(code: number): SessionOutcomeCode {
  switch (code) {
    case WS_CLOSE_CODE.TRY_AGAIN_LATER:
      return 'SERVER_BUSY';
    case WS_CLOSE_CODE.POLICY_VIOLATION:
      return 'INVALID_STATE';
    case WS_CLOSE_CODE.MESSAGE_TOO_BIG:
      return 'BAD_MESSAGE';
    default:
      return 'CONNECTION_FAILED';
  }
}

/**
 * Mengoordinasikan dua siklus hidup yang sengaja dipisahkan:
 * 1. Siklus hidup **Signaling WebSocket** (create, join, SDP/ICE, ready/detached).
 * 2. Siklus hidup **Peer WebRTC & Handshake** (DataChannel, hello, verifikasi, meta, accept/decline).
 *
 * Setelah pertukaran `hello` berhasil, penutupan atau error pada WebSocket signaling
 * tidak akan menjatuhkan koneksi P2P yang sehat.
 */
export class RoomDriver {
  private readonly dispatch: (action: SessionAction) => void;
  private readonly state: () => SessionState;
  private readonly makeClient: () => SignalingClient;
  private readonly clock: MonotonicClock;
  private readonly options: RoomDriverOptions;
  private readonly timers: TimerBag;
  private active: SignalingClient | null = null;
  private webrtc: WebRtcSession | null = null;
  private handshake: PeerHandshakeSession | null = null;
  private dataChannel: RTCDataChannel | null = null;
  private signalingReadySent = false;
  private signalingDetached = false;

  constructor(
    dispatch: (action: SessionAction) => void,
    state: () => SessionState,
    makeClient: () => SignalingClient,
    clock: MonotonicClock = browserClock,
    options: RoomDriverOptions = {},
  ) {
    this.dispatch = dispatch;
    this.state = state;
    this.makeClient = makeClient;
    this.clock = clock;
    this.options = options;
    this.timers = new TimerBag(clock);
  }

  /** Mengembalikan DataChannel aktif jika koneksi P2P sudah terbuka, atau `null`. */
  getDataChannel(): RTCDataChannel | null {
    return this.dataChannel;
  }

  /** Mengembalikan true jika server signaling sudah mengirim `detached`. */
  isSignalingDetached(): boolean {
    return this.signalingDetached;
  }

  /** Mengembalikan sesi handshake DataChannel aktif, bila sudah dimulai. */
  getHandshake(): PeerHandshakeSession | null {
    return this.handshake;
  }

  /** Sender mengonfirmasi bahwa kode verifikasi di kedua layar cocok. */
  confirmVerification(): void {
    this.handshake?.confirmVerification();
  }

  /** Sender menyatakan kode verifikasi tidak cocok dan menghentikan sesi sebelum `meta`. */
  rejectVerification(): void {
    this.handshake?.rejectVerification();
  }

  /** Receiver menyetujui file yang ditawarkan dan mengunci keputusan agar tidak ganda. */
  acceptFile(): void {
    if (!this.handshake || this.state().approvalDecisionLocked) {
      return;
    }
    this.dispatch({ type: 'LOCK_APPROVAL_DECISION' });
    this.handshake.acceptFile();
  }

  /** Receiver menolak file yang ditawarkan dan mengakhiri sesi secara bersih. */
  declineFile(): void {
    if (!this.handshake || this.state().approvalDecisionLocked) {
      return;
    }
    this.dispatch({ type: 'LOCK_APPROVAL_DECISION' });
    this.handshake.declineFile();
  }

  start(code?: string): void {
    const state = this.state();
    if (state.phase !== 'idle' || state.isMockMode || this.active || this.webrtc) {
      return;
    }
    if (
      state.role === 'sender'
        ? code !== undefined || !state.selectedFile
        : typeof code !== 'string' || !ROOM_CODE_PATTERN.test(code)
    ) {
      return;
    }

    this.signalingReadySent = false;
    this.signalingDetached = false;

    this.dispatch(
      code === undefined
        ? { type: 'START_CREATING' }
        : { type: 'START_JOINING_RECEIVER', roomCode: code },
    );
    const client = this.makeClient();
    this.active = client;
    const generation = this.state().generationId;
    const isGenerationCurrent = () => this.state().generationId === generation;
    const current = () => this.active === client && isGenerationCurrent();
    let sent = false;

    this.timers.after(REQUEST_TIMEOUT_MS, () => {
      // Timer signaling hanya berlaku saat menunggu balasan create/join.
      if (
        current() &&
        !this.dataChannel &&
        this.state().roomTtlSec === null &&
        this.state().phase === 'waiting'
      ) {
        this.fail('TIMEOUT');
      }
    });

    try {
      client.connect({
        onOpen: () => {
          if (!current() || sent) return;
          sent = true;
          try {
            client.send(
              code === undefined
                ? createWsMessage.create()
                : createWsMessage.join(code),
            );
          } catch {
            this.fail('CONNECTION_FAILED');
          }
        },
        onMessage: (message) => {
          if (!current()) return;
          if (!sent && message.type !== 'error') {
            return this.fail('PROTOCOL_ERROR');
          }
          this.receive(message, current, isGenerationCurrent);
        },
        onProtocolError: () => {
          if (!current()) return;
          if (this.hasActivePeerChannel()) {
            this.closeSignalingOnly();
            return;
          }
          this.fail('PROTOCOL_ERROR');
        },
        onError: () => {
          if (!current()) return;
          if (this.hasActivePeerChannel()) {
            this.closeSignalingOnly();
            return;
          }
          this.fail('CONNECTION_FAILED');
        },
        onClose: (closeCode) => {
          if (!current()) return;
          if (this.hasActivePeerChannel()) {
            // Penutupan normal signaling setelah DataChannel terbuka bukan kegagalan P2P.
            this.closeSignalingOnly();
            return;
          }
          this.fail(closeOutcome(closeCode));
        },
      });
    } catch {
      this.fail('CONNECTION_FAILED');
    }
  }

  private hasActivePeerChannel(): boolean {
    return this.dataChannel !== null || this.signalingReadySent;
  }

  private receive(
    message: WsServerMessage,
    current: () => boolean,
    isGenerationCurrent: () => boolean,
  ): void {
    const { phase, role, roomCode } = this.state();

    if (message.type === 'detached') {
      if (this.signalingReadySent) {
        this.signalingDetached = true;
        this.closeSignalingOnly();
        return;
      }
      if (this.hasActivePeerChannel()) {
        this.closeSignalingOnly();
        return;
      }
      return this.fail('PROTOCOL_ERROR');
    }

    if (message.type === 'error') {
      if (this.hasActivePeerChannel()) {
        this.closeSignalingOnly();
        return;
      }
      return this.fail(message.code);
    }

    if (message.type === 'peer-left') {
      if (this.hasActivePeerChannel()) {
        // Setelah hello/channel aktif, sumber status tunggal adalah DataChannel.
        this.closeSignalingOnly();
        return;
      }
      if (phase === 'connecting') {
        return this.fail(
          message.reason === 'timeout' ? 'TIMEOUT' : 'PEER_DISCONNECTED',
        );
      }
      return this.fail('PROTOCOL_ERROR');
    }

    if (
      phase === 'connecting' &&
      (message.type === 'offer' ||
        message.type === 'answer' ||
        message.type === 'ice-candidate')
    ) {
      if (!this.webrtc) {
        return this.fail('PROTOCOL_ERROR');
      }
      this.webrtc.handleSignal(message);
      return;
    }

    if (phase !== 'waiting') {
      if (this.hasActivePeerChannel()) {
        this.closeSignalingOnly();
        return;
      }
      return this.fail('PROTOCOL_ERROR');
    }

    if (message.type === 'created' && role === 'sender' && roomCode === null) {
      this.timers.clearAll();
      const deadline = this.clock.now() + message.ttlSec * 1000;
      this.dispatch({
        type: 'ROOM_CREATED',
        roomCode: message.code,
        ttlSec: message.ttlSec,
      });
      this.timers.every(1000, () => {
        if (!current() || this.state().phase !== 'waiting') return;
        const remainingSec = Math.ceil((deadline - this.clock.now()) / 1000);
        if (remainingSec <= 0) return this.fail('ROOM_EXPIRED');
        this.dispatch({ type: 'TICK_ROOM_TTL', remainingSec });
      });
      return;
    }

    if (message.type === 'joined' && message.role === role && roomCode !== null) {
      this.timers.clearAll();
      this.dispatch({
        type: 'ENTER_CONNECTING',
        roomCode,
        connectionStage: 'peer_found',
      });
      this.startWebRtc(role, isGenerationCurrent);
      return;
    }

    this.fail('PROTOCOL_ERROR');
  }

  /**
   * Membuat dan memulai sesi negosiasi WebRTC baru tepat setelah `joined` diterima.
   * WebSocket tetap terbuka hingga kedua peer selesai bertukar `hello` valid.
   */
  private startWebRtc(
    role: 'sender' | 'receiver',
    isGenerationCurrent: () => boolean,
  ): void {
    // Guard terpisah dari status WebSocket agar event DataChannel tetap diproses
    // meskipun WebSocket signaling ditutup setelah jalur P2P terbuka.
    let session: WebRtcSession | null = null;
    const isWebRtcCurrent = () =>
      session !== null && this.webrtc === session && isGenerationCurrent();

    const webrtcOptions: WebRtcSessionOptions = {
      role,
      stunUrl: this.options.stunUrl ?? DEFAULT_STUN_URL,
      clock: this.clock,
      callbacks: {
        onStageChange: (stage) => {
          if (!isWebRtcCurrent()) return;
          this.dispatch({ type: 'UPDATE_CONNECTION_STAGE', stage });
        },
        onSignal: (signalMessage) => {
          const client = this.active;
          if (!isWebRtcCurrent() || !client) {
            throw new Error('Koneksi signaling tidak aktif.');
          }
          client.send(signalMessage);
        },
        onChannelOpen: (channel) => {
          if (!isWebRtcCurrent() || !session) return;
          this.dataChannel = channel;
          this.options.onChannelOpen?.(channel);
          this.startHandshake(role, channel, session, isWebRtcCurrent);
        },
        onChannelClose: () => {
          if (!isWebRtcCurrent()) return;
          this.fail('PEER_DISCONNECTED');
        },
        onError: (code) => {
          if (!isWebRtcCurrent()) return;
          this.fail(code);
        },
      },
      ...(this.options.createPeerConnection
        ? { createPeerConnection: this.options.createPeerConnection }
        : {}),
      ...(this.options.connectTimeoutMs !== undefined
        ? { connectTimeoutMs: this.options.connectTimeoutMs }
        : {}),
    };

    session = new WebRtcSession(webrtcOptions);
    this.webrtc = session;
    session.start();
  }

  /**
   * Memulai handshake DataChannel Phase 6B tepat setelah `onChannelOpen`.
   * Pesan `ready` baru dikirim ke server signaling setelah kedua `hello` valid.
   */
  private startHandshake(
    role: 'sender' | 'receiver',
    channel: RTCDataChannel,
    webrtcSession: WebRtcSession,
    isWebRtcCurrent: () => boolean,
  ): void {
    const currentState = this.state();
    const localMaxBytes = Math.min(
      MAX_SENDER_BYTES,
      currentState.maxReceiverBytes,
    );
    const selectedFile = role === 'sender' ? currentState.selectedFile : null;

    let handshakeSession: PeerHandshakeSession | null = null;
    const isHandshakeCurrent = () =>
      handshakeSession !== null &&
      this.handshake === handshakeSession &&
      isWebRtcCurrent();

    handshakeSession = new PeerHandshakeSession({
      role,
      channel,
      localMaxBytes,
      selectedFile,
      getNegotiatedSdps: () => webrtcSession.getNegotiatedSdps(),
      sctpMaxMessageSize: webrtcSession.getSctpMaxMessageSize(),
      clock: this.clock,
      callbacks: {
        onHelloComplete: () => {
          if (!isHandshakeCurrent()) return;
          this.sendSignalingReady();
        },
        onVerificationReady: (verificationCode, effectiveMaxBytes) => {
          if (!isHandshakeCurrent()) return;
          this.dispatch({
            type: 'ENTER_HANDSHAKING',
            verificationCode,
            effectiveMaxBytes,
          });
        },
        onMetadataSent: (offeredFile) => {
          if (!isHandshakeCurrent()) return;
          this.dispatch({ type: 'ENTER_WAITING_APPROVAL', offeredFile });
        },
        onMetadataReceived: (offeredFile) => {
          if (!isHandshakeCurrent()) return;
          this.dispatch({ type: 'ENTER_WAITING_APPROVAL', offeredFile });
        },
        onAccepted: () => {
          if (!isHandshakeCurrent()) return;
          this.dispatch({ type: 'APPROVAL_ACCEPTED' });
        },
        onCancelled: (code, message) => {
          if (!isHandshakeCurrent()) return;
          this.stop();
          this.dispatch({
            type: 'ENTER_CANCELLED',
            code,
            message: message ?? describeOutcome(code),
          });
        },
        onError: (code, message) => {
          if (!isHandshakeCurrent()) return;
          this.stop();
          this.dispatch({
            type: 'ENTER_ERROR',
            code,
            message: message ?? describeOutcome(code),
          });
        },
      },
    });

    this.handshake = handshakeSession;
    handshakeSession.start();
  }

  /**
   * Mengirim `{ v: 1, type: 'ready' }` ke server signaling tepat satu kali
   * setelah kedua `hello` berhasil. Jika WebSocket sudah tertutup, koneksi P2P
   * yang sehat tetap dibiarkan berjalan.
   */
  private sendSignalingReady(): void {
    if (this.signalingReadySent) {
      return;
    }
    this.signalingReadySent = true;
    this.timers.clearAll();

    const client = this.active;
    if (!client) {
      return;
    }
    try {
      client.send(createWsMessage.ready());
    } catch {
      this.closeSignalingOnly();
    }
  }

  /** Menutup hanya WebSocket signaling tanpa memutus DataChannel yang sudah terbuka. */
  private closeSignalingOnly(): void {
    const client = this.active;
    this.active = null;
    this.timers.clearAll();
    client?.close();
  }

  private fail(code: SessionOutcomeCode, message?: string): void {
    this.stop();
    this.dispatch({
      type: 'ENTER_ERROR',
      code,
      message: message ?? describeOutcome(code),
    });
  }

  cancel(): void {
    if (!this.active && !this.webrtc && !this.handshake) {
      return;
    }
    if (this.handshake) {
      // Biarkan handshake mengirim `cancel` ke peer lalu memanggil onCancelled -> stop().
      this.handshake.cancel();
      return;
    }
    this.stop();
    this.dispatch({
      type: 'ENTER_CANCELLED',
      code: 'USER_CANCELLED',
      message: 'Sesi ruang dibatalkan.',
    });
  }

  stop(): void {
    const client = this.active;
    const webrtc = this.webrtc;
    const handshake = this.handshake;
    this.active = null;
    this.webrtc = null;
    this.handshake = null;
    this.dataChannel = null;
    this.signalingReadySent = false;
    this.signalingDetached = false;
    this.timers.clearAll();
    handshake?.close();
    webrtc?.close();
    client?.close();
  }
}
