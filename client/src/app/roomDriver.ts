import { DEFAULT_STUN_URL } from '../config/env.ts';
import { ROOM_CODE_PATTERN, WS_CLOSE_CODE } from '../config/protocol.ts';
import { browserClock, TimerBag, type MonotonicClock } from '../session/timers.ts';
import type { SessionAction, SessionOutcomeCode, SessionState } from '../session/types.ts';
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
  /** Callback opsional saat DataChannel nyata terbuka (disiapkan untuk integrasi Phase 6). */
  readonly onChannelOpen?: (channel: RTCDataChannel) => void;
}

function closeOutcome(code: number): SessionOutcomeCode {
  switch (code) {
    case WS_CLOSE_CODE.TRY_AGAIN_LATER: return 'SERVER_BUSY';
    case WS_CLOSE_CODE.POLICY_VIOLATION: return 'INVALID_STATE';
    case WS_CLOSE_CODE.MESSAGE_TOO_BIG: return 'BAD_MESSAGE';
    default: return 'CONNECTION_FAILED';
  }
}

export class RoomDriver {
  private readonly dispatch: (action: SessionAction) => void;
  private readonly state: () => SessionState;
  private readonly makeClient: () => SignalingClient;
  private readonly clock: MonotonicClock;
  private readonly options: RoomDriverOptions;
  private readonly timers: TimerBag;
  private active: SignalingClient | null = null;
  private webrtc: WebRtcSession | null = null;
  private dataChannel: RTCDataChannel | null = null;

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

  start(code?: string): void {
    const state = this.state();
    if (state.phase !== 'idle' || state.isMockMode || this.active || this.webrtc) return;
    if (state.role === 'sender' ? code !== undefined || !state.selectedFile
      : typeof code !== 'string' || !ROOM_CODE_PATTERN.test(code)) return;

    this.dispatch(code === undefined
      ? { type: 'START_CREATING' }
      : { type: 'START_JOINING_RECEIVER', roomCode: code });
    const client = this.makeClient();
    this.active = client;
    const generation = this.state().generationId;
    const isGenerationCurrent = () => this.state().generationId === generation;
    const current = () => this.active === client && isGenerationCurrent();
    let sent = false;
    this.timers.after(REQUEST_TIMEOUT_MS, () => {
      if (current() && this.state().roomTtlSec === null && this.state().phase === 'waiting') {
        this.fail('TIMEOUT');
      }
    });
    try {
      client.connect({
        onOpen: () => {
          if (!current() || sent) return;
          sent = true;
          try {
            client.send(code === undefined ? createWsMessage.create() : createWsMessage.join(code));
          } catch {
            this.fail('CONNECTION_FAILED');
          }
        },
        onMessage: (message) => {
          if (!current()) return;
          if (!sent && message.type !== 'error') return this.fail('PROTOCOL_ERROR');
          this.receive(message, current, isGenerationCurrent);
        },
        onProtocolError: () => {
          if (!current()) return;
          if (this.dataChannel) {
            this.closeSignalingOnly();
            return;
          }
          this.fail('PROTOCOL_ERROR');
        },
        onError: () => {
          if (!current()) return;
          if (this.dataChannel) {
            this.closeSignalingOnly();
            return;
          }
          this.fail('CONNECTION_FAILED');
        },
        onClose: (closeCode) => {
          if (!current()) return;
          if (this.dataChannel) {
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

  private receive(
    message: WsServerMessage,
    current: () => boolean,
    isGenerationCurrent: () => boolean,
  ): void {
    const { phase, role, roomCode } = this.state();
    if (message.type === 'error') {
      if (this.dataChannel) {
        this.closeSignalingOnly();
        return;
      }
      return this.fail(message.code);
    }
    if (message.type === 'peer-left' && phase === 'connecting') {
      if (this.dataChannel) {
        // Setelah DataChannel terbuka, jangan menjatuhkan koneksi P2P karena signaling berakhir.
        this.closeSignalingOnly();
        return;
      }
      return this.fail(message.reason === 'timeout' ? 'TIMEOUT' : 'PEER_DISCONNECTED');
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

    if (phase !== 'waiting') return this.fail('PROTOCOL_ERROR');

    if (message.type === 'created' && role === 'sender' && roomCode === null) {
      this.timers.clearAll();
      const deadline = this.clock.now() + message.ttlSec * 1000;
      this.dispatch({ type: 'ROOM_CREATED', roomCode: message.code, ttlSec: message.ttlSec });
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
      this.dispatch({ type: 'ENTER_CONNECTING', roomCode, connectionStage: 'peer_found' });
      this.startWebRtc(role, isGenerationCurrent);
      return;
    }
    this.fail('PROTOCOL_ERROR');
  }

  /**
   * Membuat dan memulai sesi negosiasi WebRTC baru tepat setelah `joined` diterima.
   * WebSocket tetap terbuka selama negosiasi (dan tidak mengirim `ready` di Phase 5)
   * agar siap dipakai untuk handshake Phase 6.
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
          if (!isWebRtcCurrent()) return;
          this.dataChannel = channel;
          this.options.onChannelOpen?.(channel);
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

  /** Menutup hanya WebSocket signaling tanpa memutus DataChannel yang sudah terbuka. */
  private closeSignalingOnly(): void {
    const client = this.active;
    this.active = null;
    client?.close();
  }

  private fail(code: SessionOutcomeCode): void {
    this.stop();
    this.dispatch({ type: 'ENTER_ERROR', code, message: describeOutcome(code) });
  }

  cancel(): void {
    if (!this.active && !this.webrtc) return;
    this.stop();
    this.dispatch({ type: 'ENTER_CANCELLED', code: 'USER_CANCELLED', message: 'Sesi ruang dibatalkan.' });
  }

  stop(): void {
    const client = this.active;
    const webrtc = this.webrtc;
    this.active = null;
    this.webrtc = null;
    this.dataChannel = null;
    this.timers.clearAll();
    webrtc?.close();
    client?.close();
  }
}
