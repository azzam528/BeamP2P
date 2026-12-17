import { ROOM_CODE_PATTERN, WS_CLOSE_CODE } from '../config/protocol.ts';
import { browserClock, TimerBag, type MonotonicClock } from '../session/timers.ts';
import type { SessionAction, SessionOutcomeCode, SessionState } from '../session/types.ts';
import type { SignalingClient } from '../transport/signaling.ts';
import { createWsMessage, type WsServerMessage } from '../transport/wsProtocol.ts';
import { describeOutcome } from './messages.ts';

const REQUEST_TIMEOUT_MS = 10_000;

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
  private readonly timers: TimerBag;
  private active: SignalingClient | null = null;

  constructor(
    dispatch: (action: SessionAction) => void,
    state: () => SessionState,
    makeClient: () => SignalingClient,
    clock: MonotonicClock = browserClock,
  ) {
    this.dispatch = dispatch;
    this.state = state;
    this.makeClient = makeClient;
    this.clock = clock;
    this.timers = new TimerBag(clock);
  }

  start(code?: string): void {
    const state = this.state();
    if (state.phase !== 'idle' || state.isMockMode || this.active) return;
    if (state.role === 'sender' ? code !== undefined || !state.selectedFile
      : typeof code !== 'string' || !ROOM_CODE_PATTERN.test(code)) return;

    this.dispatch(code === undefined
      ? { type: 'START_CREATING' }
      : { type: 'START_JOINING_RECEIVER', roomCode: code });
    const client = this.makeClient();
    this.active = client;
    const generation = this.state().generationId;
    const current = () => this.active === client && this.state().generationId === generation;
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
          this.receive(message, current);
        },
        onProtocolError: () => {
          if (current()) this.fail('PROTOCOL_ERROR');
        },
        onError: () => {
          if (current()) this.fail('CONNECTION_FAILED');
        },
        onClose: (closeCode) => {
          if (current()) this.fail(closeOutcome(closeCode));
        },
      });
    } catch {
      this.fail('CONNECTION_FAILED');
    }
  }

  private receive(message: WsServerMessage, current: () => boolean): void {
    const { phase, role, roomCode } = this.state();
    if (message.type === 'error') return this.fail(message.code);
    if (message.type === 'peer-left' && phase === 'connecting') {
      return this.fail(message.reason === 'timeout' ? 'TIMEOUT' : 'PEER_DISCONNECTED');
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
      // Tetap dengarkan peer-left. Negosiasi WebRTC belum dimulai pada fase ini.
      this.dispatch({ type: 'ENTER_CONNECTING', roomCode });
      return;
    }
    this.fail('PROTOCOL_ERROR');
  }

  private fail(code: SessionOutcomeCode): void {
    this.stop();
    const message = code === 'CONNECTION_FAILED'
      ? 'Koneksi ke server ruang gagal. Periksa jaringan dan coba lagi.'
      : describeOutcome(code);
    this.dispatch({ type: 'ENTER_ERROR', code, message });
  }

  cancel(): void {
    if (!this.active) return;
    this.stop();
    this.dispatch({ type: 'ENTER_CANCELLED', code: 'USER_CANCELLED', message: 'Sesi ruang dibatalkan.' });
  }

  stop(): void {
    const client = this.active;
    this.active = null;
    this.timers.clearAll();
    client?.close();
  }
}
