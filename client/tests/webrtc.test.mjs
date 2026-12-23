import assert from 'node:assert/strict';
import test from 'node:test';
import { RoomDriver } from '../src/app/roomDriver.ts';
import { DEFAULT_STUN_URL } from '../src/config/env.ts';
import {
  CONNECT_TIMEOUT_MS,
  DATA_CHANNEL_LABEL,
  MAX_REMOTE_ICE_CANDIDATES,
} from '../src/config/protocol.ts';
import { createInitialState, sessionReducer } from '../src/session/reducer.ts';
import { WebSocketSignalingClient } from '../src/transport/signaling.ts';
import {
  buildRtcConfiguration,
  toIceCandidatePayload,
  WebRtcSession,
} from '../src/transport/webrtc.ts';

/**
 * Helper untuk menunggu seluruh microtask dan Promise chain di `signalQueue` selesai.
 * Satu putaran `setTimeout(resolve, 0)` memastikan seluruh rantai Promise panjang ikut terkuras.
 */
async function flushAsync() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Membuat jam tiruan deterministik agar uji timeout 20 detik berjalan instan.
 */
function createFakeClock() {
  let now = 0;
  let nextId = 0;
  const timers = new Map();

  const schedule = (fn, delay) => {
    const id = ++nextId;
    timers.set(id, { fn, delay, triggerAt: now + delay });
    return id;
  };

  return {
    timers,
    clock: {
      now: () => now,
      setTimeout: schedule,
      setInterval: schedule,
      clearTimeout: (id) => timers.delete(id),
      clearInterval: (id) => timers.delete(id),
    },
    advance(ms) {
      now += ms;
      for (const [id, entry] of [...timers.entries()]) {
        if (entry.triggerAt <= now) {
          timers.delete(id);
          entry.fn();
        }
      }
    },
  };
}

/**
 * Membuat test double `RTCDataChannel` untuk pengujian di lingkungan Node.js.
 */
function createFakeDataChannel(label = DATA_CHANNEL_LABEL, ordered = true) {
  return {
    label,
    ordered,
    binaryType: 'blob',
    readyState: 'connecting',
    closed: false,
    sent: [],
    onopen: null,
    onclose: null,
    onerror: null,
    onmessage: null,
    send(data) {
      this.sent.push(data);
    },
    open() {
      this.readyState = 'open';
      this.onopen?.();
    },
    triggerClose() {
      this.readyState = 'closed';
      this.onclose?.();
    },
    triggerError() {
      this.onerror?.();
    },
    close() {
      this.closed = true;
      this.readyState = 'closed';
    },
  };
}

/**
 * Membuat test double `RTCPeerConnection` yang mencatat urutan operasi WebRTC.
 */
function createFakePeerConnection(config, overrides = {}) {
  const events = [];
  const addedCandidates = [];
  const channels = [];

  const pc = {
    config,
    events,
    addedCandidates,
    channels,
    iceGatheringState: 'gathering',
    iceConnectionState: 'new',
    connectionState: 'new',
    localDescription: null,
    remoteDescription: null,
    sctp: { maxMessageSize: 65536 },
    closed: false,
    onicecandidate: null,
    oniceconnectionstatechange: null,
    onconnectionstatechange: null,
    ondatachannel: null,

    createDataChannel(label, options) {
      events.push(`createDataChannel:${label}:ordered=${String(options?.ordered)}`);
      const channel = createFakeDataChannel(label, options?.ordered ?? true);
      channels.push(channel);
      return channel;
    },

    async createOffer() {
      events.push('createOffer');
      if (overrides.createOffer) {
        return overrides.createOffer(pc);
      }
      return { type: 'offer', sdp: 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n' };
    },

    async createAnswer() {
      events.push('createAnswer');
      if (overrides.createAnswer) {
        return overrides.createAnswer(pc);
      }
      return { type: 'answer', sdp: 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n' };
    },

    async setLocalDescription(desc) {
      events.push(`setLocalDescription:${desc.type}`);
      if (overrides.setLocalDescription) {
        await overrides.setLocalDescription(desc, pc);
      }
      pc.localDescription = desc;
    },

    async setRemoteDescription(desc) {
      events.push(`setRemoteDescription:${desc.type}`);
      if (overrides.setRemoteDescription) {
        await overrides.setRemoteDescription(desc, pc);
      }
      pc.remoteDescription = desc;
    },

    async addIceCandidate(candidate) {
      events.push(
        candidate === null
          ? 'addIceCandidate:null'
          : `addIceCandidate:${candidate.candidate}`,
      );
      if (overrides.addIceCandidate) {
        await overrides.addIceCandidate(candidate, pc);
      }
      addedCandidates.push(candidate);
    },

    emitLocalCandidate(candidate) {
      pc.onicecandidate?.({ candidate });
    },

    emitDataChannel(channel) {
      pc.ondatachannel?.({ channel });
    },

    setIceConnectionState(state) {
      pc.iceConnectionState = state;
      pc.oniceconnectionstatechange?.();
    },

    setConnectionState(state) {
      pc.connectionState = state;
      pc.onconnectionstatechange?.();
    },

    close() {
      events.push('close');
      pc.closed = true;
    },
  };

  return pc;
}

function makeCandidate(index) {
  return {
    candidate: `candidate:${index} 1 udp 2122260223 192.0.2.${(index % 250) + 1} 50000 typ host`,
    sdpMid: '0',
    sdpMLineIndex: 0,
  };
}

function createSessionHarness(role, options = {}) {
  const fakeClock = createFakeClock();
  const peers = [];
  const signals = [];
  const stages = [];
  const errors = [];
  let openedChannel = null;
  let channelClosed = 0;

  const session = new WebRtcSession({
    role,
    stunUrl: options.stunUrl,
    clock: fakeClock.clock,
    connectTimeoutMs: options.connectTimeoutMs,
    createPeerConnection: (config) => {
      const pc = createFakePeerConnection(config, options.overrides);
      peers.push(pc);
      return pc;
    },
    callbacks: {
      onStageChange: (stage) => stages.push(stage),
      onSignal: (message) => {
        if (options.onSignal) {
          options.onSignal(message);
        }
        signals.push(message);
      },
      onChannelOpen: (channel) => {
        openedChannel = channel;
      },
      onChannelClose: () => {
        channelClosed += 1;
      },
      onError: (code) => errors.push(code),
    },
  });

  return {
    session,
    fakeClock,
    peers,
    signals,
    stages,
    errors,
    get openedChannel() { return openedChannel; },
    get channelClosed() { return channelClosed; },
  };
}

test('buildRtcConfiguration memakai default Google STUN dan menghormati konfigurasi khusus', () => {
  assert.deepEqual(buildRtcConfiguration(''), {
    iceServers: [{ urls: DEFAULT_STUN_URL }],
  });
  assert.deepEqual(buildRtcConfiguration('stun:stun.example.org:3478'), {
    iceServers: [{ urls: 'stun:stun.example.org:3478' }],
  });
});

test('toIceCandidatePayload memvalidasi payload dan hanya menyalin field kontrak v1', () => {
  const valid = toIceCandidatePayload({
    candidate: 'candidate:1 1 udp 1 192.0.2.1 4000 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
    usernameFragment: 'ufrag',
    extraIgnored: 'jangan-kirim',
  });
  assert.deepEqual(valid, {
    candidate: 'candidate:1 1 udp 1 192.0.2.1 4000 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
    usernameFragment: 'ufrag',
  });

  // Tidak punya sdpMid maupun sdpMLineIndex -> ditolak.
  assert.equal(
    toIceCandidatePayload({
      candidate: 'candidate:1 1 udp 1 192.0.2.1 4000 typ host',
      sdpMid: null,
      sdpMLineIndex: null,
    }),
    null,
  );
});

test('negosiasi sender mengikuti urutan PRD 7.3 dan mendukung trickle ICE', async () => {
  const h = createSessionHarness('sender');
  h.session.start();
  const pc = h.peers[0];

  // Memanggil start kedua kali tidak boleh membuat PeerConnection ganda.
  h.session.start();
  assert.equal(h.peers.length, 1);

  assert.deepEqual(pc.config, { iceServers: [{ urls: DEFAULT_STUN_URL }] });
  assert.equal(typeof pc.onicecandidate, 'function');
  assert.equal(typeof pc.oniceconnectionstatechange, 'function');
  assert.equal(typeof pc.onconnectionstatechange, 'function');
  assert.equal(typeof pc.ondatachannel, 'function');

  // DataChannel reliable & ordered dibuat sebelum createOffer.
  assert.equal(pc.channels.length, 1);
  assert.equal(pc.channels[0].label, DATA_CHANNEL_LABEL);
  assert.equal(pc.channels[0].ordered, true);
  assert.equal(pc.channels[0].binaryType, 'arraybuffer');

  // Emit candidate lokal sebelum offer selesai dikirim -> harus ditahan.
  pc.emitLocalCandidate(makeCandidate(1));
  assert.equal(h.signals.length, 0);

  await flushAsync();

  // SDP offer harus terkirim meski iceGatheringState masih 'gathering'.
  assert.equal(pc.iceGatheringState, 'gathering');
  assert.deepEqual(pc.events.slice(0, 3), [
    'createDataChannel:beam-v1:ordered=true',
    'createOffer',
    'setLocalDescription:offer',
  ]);
  assert.equal(h.signals[0].type, 'offer');
  assert.equal(h.signals[1].type, 'ice-candidate');
  assert.equal(h.signals[1].candidate.candidate, makeCandidate(1).candidate);

  // Terima answer lalu pastikan remote SDP diterapkan.
  h.session.handleSignal({ v: 1, type: 'answer', sdp: 'v=0\r\nanswer\r\n' });
  await flushAsync();
  assert.ok(pc.events.includes('setRemoteDescription:answer'));

  // Status connected hanya muncul setelah DataChannel benar-benar terbuka.
  assert.equal(h.stages.includes('connected'), false);
  pc.channels[0].open();
  assert.equal(h.stages.at(-1), 'connected');
  assert.equal(h.openedChannel, pc.channels[0]);
  assert.equal(h.fakeClock.timers.size, 0);

  // Timeout lama tidak boleh terpicu lagi setelah channel terbuka.
  h.fakeClock.advance(CONNECT_TIMEOUT_MS + 5000);
  assert.deepEqual(h.errors, []);
});

test('negosiasi receiver memasang ondatachannel sebelum offer dan menguras buffer ICE FIFO', async () => {
  const h = createSessionHarness('receiver');
  h.session.start();
  const pc = h.peers[0];

  assert.equal(typeof pc.ondatachannel, 'function');

  // Early ICE candidates datang sebelum offer diterima.
  const c1 = makeCandidate(1);
  const c2 = makeCandidate(2);
  h.session.handleSignal({ v: 1, type: 'ice-candidate', candidate: c1 });
  h.session.handleSignal({ v: 1, type: 'ice-candidate', candidate: c2 });
  h.session.handleSignal({ v: 1, type: 'ice-candidate', candidate: null });
  await flushAsync();
  assert.equal(pc.addedCandidates.length, 0);

  // Kirim offer -> remote SDP diterapkan -> buffer dikuras FIFO -> answer dibuat & dikirim.
  h.session.handleSignal({ v: 1, type: 'offer', sdp: 'v=0\r\noffer\r\n' });
  await flushAsync();

  assert.deepEqual(pc.events, [
    'setRemoteDescription:offer',
    `addIceCandidate:${c1.candidate}`,
    `addIceCandidate:${c2.candidate}`,
    'addIceCandidate:null',
    'createAnswer',
    'setLocalDescription:answer',
  ]);
  assert.equal(h.signals.length, 1);
  assert.equal(h.signals[0].type, 'answer');

  const incomingChannel = createFakeDataChannel(DATA_CHANNEL_LABEL, true);
  pc.emitDataChannel(incomingChannel);
  assert.equal(incomingChannel.binaryType, 'arraybuffer');

  incomingChannel.open();
  assert.equal(h.openedChannel, incomingChannel);
  assert.equal(h.stages.at(-1), 'connected');
});

test('end-of-candidates lokal (null) ditahan sebelum SDP dan hanya dikirim sekali', async () => {
  const h = createSessionHarness('sender');
  h.session.start();
  const pc = h.peers[0];

  pc.emitLocalCandidate(makeCandidate(1));
  pc.emitLocalCandidate(null);
  pc.emitLocalCandidate(null);
  assert.equal(h.signals.length, 0);

  await flushAsync();
  assert.equal(h.signals.length, 3);
  assert.equal(h.signals[0].type, 'offer');
  assert.equal(h.signals[1].type, 'ice-candidate');
  assert.equal(h.signals[2].type, 'ice-candidate');
  assert.equal(h.signals[2].candidate, null);
});

test('buffer overflow > 128 ICE candidate remote menghentikan sesi dengan PROTOCOL_ERROR', async () => {
  const h = createSessionHarness('receiver');
  h.session.start();

  for (let i = 1; i <= MAX_REMOTE_ICE_CANDIDATES; i += 1) {
    h.session.handleSignal({
      v: 1,
      type: 'ice-candidate',
      candidate: makeCandidate(i),
    });
  }
  await flushAsync();
  assert.deepEqual(h.errors, []);

  // Candidate ke-129 saat masih di buffer melebihi batas PRD 128.
  h.session.handleSignal({
    v: 1,
    type: 'ice-candidate',
    candidate: makeCandidate(MAX_REMOTE_ICE_CANDIDATES + 1),
  });
  await flushAsync();
  assert.deepEqual(h.errors, ['PROTOCOL_ERROR']);
  assert.equal(h.peers[0].closed, true);

  // Batas 128 candidate non-null juga berlaku setelah setRemoteDescription selesai.
  const afterSdp = createSessionHarness('receiver');
  afterSdp.session.start();
  afterSdp.session.handleSignal({ v: 1, type: 'offer', sdp: 'v=0\r\noffer\r\n' });
  await flushAsync();
  for (let i = 1; i <= MAX_REMOTE_ICE_CANDIDATES; i += 1) {
    afterSdp.session.handleSignal({
      v: 1,
      type: 'ice-candidate',
      candidate: makeCandidate(i),
    });
  }
  await flushAsync();
  assert.deepEqual(afterSdp.errors, []);
  afterSdp.session.handleSignal({
    v: 1,
    type: 'ice-candidate',
    candidate: makeCandidate(MAX_REMOTE_ICE_CANDIDATES + 1),
  });
  await flushAsync();
  assert.deepEqual(afterSdp.errors, ['PROTOCOL_ERROR']);
  assert.equal(afterSdp.peers[0].closed, true);
});

test('serialisasi handler async menjaga urutan saat setRemoteDescription lambat', async () => {
  let releaseOffer;
  const offerGate = new Promise((resolve) => {
    releaseOffer = resolve;
  });
  const h = createSessionHarness('receiver', {
    overrides: {
      setRemoteDescription: async () => {
        await offerGate;
      },
    },
  });

  h.session.start();
  const pc = h.peers[0];

  // Offer masuk lebih dulu namun tertahan; candidate menyusul segera.
  h.session.handleSignal({ v: 1, type: 'offer', sdp: 'v=0\r\noffer\r\n' });
  h.session.handleSignal({
    v: 1,
    type: 'ice-candidate',
    candidate: makeCandidate(10),
  });
  await flushAsync();

  assert.equal(pc.addedCandidates.length, 0);
  releaseOffer();
  await flushAsync();

  assert.deepEqual(pc.events, [
    'setRemoteDescription:offer',
    'createAnswer',
    'setLocalDescription:answer',
    `addIceCandidate:${makeCandidate(10).candidate}`,
  ]);
});

test('kegagalan negosiasi, ICE failed, duplikasi SDP, dan channel tidak didukung ditangani aman', async () => {
  // setLocalDescription gagal
  const failLocal = createSessionHarness('sender', {
    overrides: {
      setLocalDescription: async () => {
        throw new Error('SDP invalid');
      },
    },
  });
  failLocal.session.start();
  await flushAsync();
  assert.deepEqual(failLocal.errors, ['CONNECTION_FAILED']);
  assert.equal(failLocal.peers[0].closed, true);

  // ICE state failed
  const failIce = createSessionHarness('sender');
  failIce.session.start();
  await flushAsync();
  failIce.peers[0].setIceConnectionState('failed');
  assert.deepEqual(failIce.errors, ['CONNECTION_FAILED']);

  // Duplikasi offer pada receiver
  const dupOffer = createSessionHarness('receiver');
  dupOffer.session.start();
  dupOffer.session.handleSignal({ v: 1, type: 'offer', sdp: 'v=0\r\noffer-1\r\n' });
  dupOffer.session.handleSignal({ v: 1, type: 'offer', sdp: 'v=0\r\noffer-2\r\n' });
  await flushAsync();
  assert.deepEqual(dupOffer.errors, ['PROTOCOL_ERROR']);

  // SCTP maxMessageSize < 16384 byte ditolak
  const smallSctp = createSessionHarness('sender');
  smallSctp.session.start();
  smallSctp.peers[0].sctp = { maxMessageSize: 4096 };
  await flushAsync();
  smallSctp.peers[0].channels[0].open();
  assert.deepEqual(smallSctp.errors, ['UNSUPPORTED_CHANNEL']);

  // Channel tambahan pada receiver ditolak
  const extraChannel = createSessionHarness('receiver');
  extraChannel.session.start();
  const ch1 = createFakeDataChannel(DATA_CHANNEL_LABEL, true);
  const ch2 = createFakeDataChannel(DATA_CHANNEL_LABEL, true);
  extraChannel.peers[0].emitDataChannel(ch1);
  extraChannel.peers[0].emitDataChannel(ch2);
  assert.equal(ch2.closed, true);
  assert.deepEqual(extraChannel.errors, ['PROTOCOL_ERROR']);

  // onSignal melempar error
  const failSend = createSessionHarness('sender', {
    onSignal: () => {
      throw new Error('WS tertutup');
    },
  });
  failSend.session.start();
  await flushAsync();
  assert.deepEqual(failSend.errors, ['CONNECTION_FAILED']);
});

test('timeout koneksi 20 detik membersihkan semua resource', async () => {
  const h = createSessionHarness('sender');
  h.session.start();
  await flushAsync();

  h.fakeClock.advance(CONNECT_TIMEOUT_MS - 1);
  assert.deepEqual(h.errors, []);

  h.fakeClock.advance(1);
  assert.deepEqual(h.errors, ['TIMEOUT']);
  assert.equal(h.peers[0].closed, true);
  assert.equal(h.peers[0].channels[0].closed, true);
  assert.equal(h.fakeClock.timers.size, 0);
});

test('cleanup, pembatalan, dan perlindungan callback usang bekerja penuh', async () => {
  let resolveOffer;
  const h = createSessionHarness('sender', {
    overrides: {
      createOffer: () => new Promise((resolve) => {
        resolveOffer = resolve;
      }),
    },
  });
  h.session.start();
  await Promise.resolve();
  const pc = h.peers[0];
  const channel = pc.channels[0];

  const staleIce = pc.onicecandidate;
  const staleState = pc.onconnectionstatechange;
  const staleOpen = channel.onopen;

  h.session.close();
  h.session.close(); // idempoten

  assert.equal(pc.closed, true);
  assert.equal(channel.closed, true);
  assert.equal(pc.onicecandidate, null);
  assert.equal(pc.oniceconnectionstatechange, null);
  assert.equal(pc.onconnectionstatechange, null);
  assert.equal(pc.ondatachannel, null);
  assert.equal(channel.onopen, null);
  assert.equal(channel.onclose, null);
  assert.equal(channel.onerror, null);
  assert.equal(h.fakeClock.timers.size, 0);

  // Callback usang tidak boleh memicu sinyal, error, atau channelOpen.
  staleIce({ candidate: makeCandidate(99) });
  staleState();
  staleOpen();
  resolveOffer({ type: 'offer', sdp: 'v=0\r\nlate-offer\r\n' });
  await flushAsync();

  assert.equal(h.signals.length, 0);
  assert.equal(h.openedChannel, null);
  assert.deepEqual(h.errors, []);
});

test('integrasi RoomDriver sender & receiver membuka DataChannel tanpa mengirim ready prematur', async (t) => {
  const nativeWebSocket = globalThis.WebSocket;
  t.after(() => {
    globalThis.WebSocket = nativeWebSocket;
  });

  const sockets = [];
  globalThis.WebSocket = class {
    static OPEN = 1;
    static CLOSING = 2;
    readyState = 0;
    sent = [];
    constructor() {
      sockets.push(this);
    }
    open() {
      this.readyState = 1;
      this.onopen?.();
    }
    send(raw) {
      this.sent.push(JSON.parse(raw));
    }
    receive(message) {
      this.onmessage?.({ data: JSON.stringify(message) });
    }
    close() {
      this.readyState = 2;
    }
  };

  function createDriverHarness(role) {
    const fakeClock = createFakeClock();
    const peers = [];
    let state = createInitialState(1024, role, false);
    const dispatch = (action) => {
      state = sessionReducer(state, action);
    };
    if (role === 'sender') {
      dispatch({
        type: 'SET_SELECTED_FILE',
        file: { name: 'doc.pdf', size: 100, mime: 'application/pdf' },
      });
    }
    const driver = new RoomDriver(
      dispatch,
      () => state,
      () => new WebSocketSignalingClient('ws://test/ws'),
      fakeClock.clock,
      {
        stunUrl: 'stun:stun.example.org:3478',
        createPeerConnection: (config) => {
          const pc = createFakePeerConnection(config);
          peers.push(pc);
          return pc;
        },
      },
    );
    return {
      driver,
      peers,
      dispatch,
      get state() { return state; },
    };
  }

  const sender = createDriverHarness('sender');
  const receiver = createDriverHarness('receiver');

  sender.driver.start();
  const senderWs = sockets[0];
  senderWs.open();
  senderWs.receive({ v: 1, type: 'created', code: '042731', ttlSec: 300 });

  receiver.driver.start('042731');
  const receiverWs = sockets[1];
  receiverWs.open();

  // Server mengirim joined ke receiver lalu sender.
  receiverWs.receive({ v: 1, type: 'joined', role: 'receiver' });
  senderWs.receive({ v: 1, type: 'joined', role: 'sender' });
  await flushAsync();

  assert.equal(sender.state.phase, 'connecting');
  assert.equal(receiver.state.phase, 'connecting');
  assert.equal(sender.peers[0].config.iceServers[0].urls, 'stun:stun.example.org:3478');
  assert.equal(receiver.peers[0].config.iceServers[0].urls, 'stun:stun.example.org:3478');

  // Relay offer dari sender ke receiver.
  const offer = senderWs.sent.find((m) => m.type === 'offer');
  assert.ok(offer);
  receiverWs.receive(offer);
  await flushAsync();

  // Relay answer dari receiver ke sender.
  const answer = receiverWs.sent.find((m) => m.type === 'answer');
  assert.ok(answer);
  senderWs.receive(answer);
  await flushAsync();

  // Relay satu ICE candidate dari sender ke receiver.
  sender.peers[0].emitLocalCandidate(makeCandidate(1));
  const iceMsg = senderWs.sent.find((m) => m.type === 'ice-candidate');
  assert.ok(iceMsg);
  receiverWs.receive(iceMsg);
  await flushAsync();

  // Sebelum DataChannel terbuka, status belum boleh 'connected'.
  assert.notEqual(sender.state.connectionStage, 'connected');
  assert.notEqual(receiver.state.connectionStage, 'connected');

  // Simulasikan DataChannel terbuka di kedua sisi.
  const rxChannel = createFakeDataChannel(DATA_CHANNEL_LABEL, true);
  receiver.peers[0].emitDataChannel(rxChannel);
  sender.peers[0].channels[0].open();
  rxChannel.open();

  assert.equal(sender.state.connectionStage, 'connected');
  assert.equal(receiver.state.connectionStage, 'connected');
  assert.ok(sender.driver.getDataChannel());
  assert.ok(receiver.driver.getDataChannel());

  // Pastikan Phase 5 tidak mengirim `ready` prematur.
  assert.equal(senderWs.sent.some((m) => m.type === 'ready'), false);
  assert.equal(receiverWs.sent.some((m) => m.type === 'ready'), false);

  // Penutupan WS setelah DataChannel terbuka tidak menjatuhkan koneksi P2P.
  senderWs.onclose?.({ code: 1000, wasClean: true });
  assert.equal(sender.state.phase, 'connecting');
  assert.equal(sender.state.connectionStage, 'connected');

  // Penutupan DataChannel melaporkan PEER_DISCONNECTED.
  sender.peers[0].channels[0].triggerClose();
  assert.equal(sender.state.phase, 'error');
  assert.equal(sender.state.outcomeCode, 'PEER_DISCONNECTED');

  // Retry memakai objek PeerConnection dan WebSocket yang benar-benar baru.
  sender.dispatch({ type: 'RESET', keepFile: true });
  sender.driver.start();
  const retryWs = sockets[2];
  assert.notEqual(retryWs, senderWs);
  retryWs.open();
  retryWs.receive({ v: 1, type: 'created', code: '999001', ttlSec: 300 });
  retryWs.receive({ v: 1, type: 'joined', role: 'sender' });
  await flushAsync();
  assert.equal(sender.peers.length, 2);
  assert.notEqual(sender.peers[1], sender.peers[0]);
  assert.equal(sender.peers[1].closed, false);

  // Cancel membersihkan seluruh sesi retry.
  sender.driver.cancel();
  receiver.driver.cancel();
  assert.equal(sender.state.phase, 'cancelled');
  assert.equal(sender.peers[1].closed, true);
  assert.equal(receiver.peers[0].closed, true);
});
