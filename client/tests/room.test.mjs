import assert from 'node:assert/strict';
import test from 'node:test';
import { RoomDriver } from '../src/app/roomDriver.ts';
import { createInitialState, sessionReducer } from '../src/session/reducer.ts';
import { WebSocketSignalingClient } from '../src/transport/signaling.ts';
import { WS_ERROR_CODES } from '../src/transport/wsProtocol.ts';

const created = { v: 1, type: 'created', code: '000042', ttlSec: 5 };
const joined = role => ({ v: 1, type: 'joined', role });
const nativeWebSocket = globalThis.WebSocket;

function setup(t, role = 'sender', mock = false) {
  let state = createInitialState(1024, role, mock);
  const dispatch = action => { state = sessionReducer(state, action); };
  if (role === 'sender') {
    dispatch({ type: 'SET_SELECTED_FILE', file: { name: 'private.txt', size: 0, mime: '' } });
  }
  const sockets = [];
  t.after(() => { globalThis.WebSocket = nativeWebSocket; });
  globalThis.WebSocket = class {
    static OPEN = 1;
    static CLOSING = 2;
    readyState = 0;
    frames = [];
    constructor(url) {
      assert.equal(url, 'ws://test/ws');
      sockets.push(this);
    }
    open() { this.readyState = 1; this.onopen(); }
    send(frame) { this.frames.push(JSON.parse(frame)); }
    receive(message) { this.onmessage({ data: JSON.stringify(message) }); }
    close() { this.readyState = 2; }
  };
  let now = 0;
  let id = 0;
  const timers = new Map();
  const schedule = (fn, delay) => {
    timers.set(++id, { fn, delay });
    return id;
  };
  const clock = {
    now: () => now,
    setTimeout: schedule, setInterval: schedule,
    clearTimeout: key => timers.delete(key), clearInterval: key => timers.delete(key),
  };
  const peers = [];
  const createPeerConnection = (config) => {
    const peer = {
      config,
      iceConnectionState: 'new',
      connectionState: 'new',
      localDescription: null,
      sctp: { maxMessageSize: 65536 },
      closed: false,
      onicecandidate: null,
      oniceconnectionstatechange: null,
      onconnectionstatechange: null,
      ondatachannel: null,
      createDataChannel(label, options) {
        return {
          label,
          ordered: options?.ordered ?? true,
          binaryType: 'blob',
          readyState: 'connecting',
          onopen: null,
          onclose: null,
          onerror: null,
          onmessage: null,
          close() { this.readyState = 'closed'; },
        };
      },
      async createOffer() { return { type: 'offer', sdp: 'v=0\r\noffer' }; },
      async setLocalDescription(desc) { this.localDescription = desc; },
      async setRemoteDescription() {},
      async createAnswer() { return { type: 'answer', sdp: 'v=0\r\nanswer' }; },
      async addIceCandidate() {},
      close() { this.closed = true; },
    };
    peers.push(peer);
    return peer;
  };
  const driver = new RoomDriver(
    dispatch,
    () => state,
    () => new WebSocketSignalingClient('ws://test/ws'),
    clock,
    { createPeerConnection },
  );
  return {
    driver, sockets, peers, timers, dispatch,
    get state() { return state; },
    // Jalankan satu callback meski tab tertunda beberapa detik.
    tick(ms) {
      const [timer] = timers.values();
      assert.ok(ms >= timer.delay);
      now += ms;
      timer.fn();
    },
    start() {
      driver.start(role === 'sender' ? undefined : created.code);
      const socket = sockets.at(-1);
      assert.deepEqual(socket.frames, []);
      socket.open();
      return socket;
    },
  };
}

test('create hanya sekali, TTL mengikuti jam, joined menghentikan hitung mundur', async t => {
  const h = setup(t);
  const s = h.start();
  h.driver.start();
  assert.equal(h.sockets.length, 1);
  assert.equal(h.state.roomCode, null);
  assert.deepEqual(s.frames, [{ v: 1, type: 'create' }]);
  s.receive(created);
  assert.equal(h.state.roomCode, '000042');
  h.tick(3100);
  assert.equal(h.state.roomTtlSec, 2);
  s.receive(joined('sender'));
  assert.equal(h.state.phase, 'connecting');
  assert.equal(h.state.roomTtlSec, null);
  // Di Phase 5, timer TTL digantikan oleh tepat satu timer timeout koneksi WebRTC (20 detik).
  assert.equal(h.timers.size, 1);
  assert.equal([...h.timers.values()][0].delay, 20000);
  // Beri kesempatan rantai Promise `signalQueue` menyelesaikan createOffer + setLocalDescription.
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(s.frames[0].type, 'create');
  assert.equal(s.frames[1].type, 'offer');
  s.receive({ v: 1, type: 'peer-left', reason: 'disconnect' });
  assert.equal(h.state.outcomeCode, 'PEER_DISCONNECTED');
  assert.equal(h.timers.size, 0);
  assert.equal(h.peers[0].closed, true);
});

test('join menolak format salah sebelum membuka socket dan mempertahankan nol awal', t => {
  const h = setup(t, 'receiver');
  for (const code of ['', '12345', '1234567', '12x456', '１２３４５６', 123456]) {
    h.driver.start(code);
  }
  assert.equal(h.sockets.length, 0);
  const s = h.start();
  assert.deepEqual(s.frames, [{ v: 1, type: 'join', code: '000042' }]);
  s.receive(joined('receiver'));
  assert.equal(h.state.phase, 'connecting');
  // Di Phase 5, timer timeout koneksi WebRTC (20 detik) aktif sampai DataChannel terbuka.
  assert.equal(h.timers.size, 1);
  assert.equal([...h.timers.values()][0].delay, 20000);
  s.receive({ v: 1, type: 'peer-left', reason: 'timeout' });
  assert.equal(h.state.outcomeCode, 'TIMEOUT');
  assert.equal(h.timers.size, 0);
  assert.equal(h.peers[0].closed, true);
});

test('cancel saat membuka socket, retry dan callback usang', t => {
  const h = setup(t);
  h.driver.start();
  const [old] = h.sockets;
  const late = [old.onopen, old.onerror, old.onclose, old.onmessage];
  const timeout = [...h.timers.values()][0].fn;
  h.driver.cancel();
  h.driver.stop();
  assert.equal(h.state.phase, 'cancelled');
  assert.equal(old.readyState, 2);
  assert.deepEqual([old.onopen, old.onerror, old.onclose, old.onmessage], [null, null, null, null]);
  assert.equal(h.timers.size, 0);
  h.dispatch({ type: 'RESET', keepFile: true });
  const next = h.start();
  assert.notEqual(next, old);
  for (const callback of late) callback({ code: 1013, data: JSON.stringify(created) });
  timeout();
  assert.equal(h.state.phase, 'waiting');
  assert.equal(h.state.roomCode, null);
  next.receive(created);
  h.tick(5000);
  assert.equal(h.state.outcomeCode, 'ROOM_EXPIRED');
  assert.equal(h.timers.size, 0);
  assert.equal(next.readyState, 2);
});

test('semua error server dipertahankan meski disusul close', t => {
  for (const code of WS_ERROR_CODES) {
    const h = setup(t);
    const s = h.start();
    const close = s.onclose;
    s.receive({ v: 1, type: 'error', code });
    close({ code: 1008 });
    assert.equal(h.state.outcomeCode, code);
    assert.equal(h.timers.size, 0);
  }
});

test('frame rusak, biner, terlalu besar, salah versi, peran atau urutan', t => {
  for (const data of ['{', new Uint8Array(), JSON.stringify({ ...created, v: 2 }),
    JSON.stringify({ ...created, code: 123456 }), JSON.stringify({ ...created, ttlSec: 301 }),
    JSON.stringify({ ...created, extra: 0 }), ' '.repeat(65536) + JSON.stringify(created),
    JSON.stringify(joined('sender')), JSON.stringify(joined('receiver'))]) {
    const h = setup(t);
    h.start().onmessage({ data });
    assert.equal(h.state.outcomeCode, 'PROTOCOL_ERROR');
  }
  const h = setup(t);
  const s = h.start();
  s.receive(created);
  s.receive(joined('receiver'));
  assert.equal(h.state.outcomeCode, 'PROTOCOL_ERROR');
});

test('timeout respons, kegagalan jaringan dan close tanpa JSON', t => {
  const h = setup(t);
  h.start();
  h.tick(10000);
  assert.equal(h.state.outcomeCode, 'TIMEOUT');
  const failed = setup(t);
  failed.start().onerror();
  assert.equal(failed.state.outcomeCode, 'CONNECTION_FAILED');
  for (const [code, expected] of [[1008, 'INVALID_STATE'], [1009, 'BAD_MESSAGE'],
    [1013, 'SERVER_BUSY'], [1006, 'CONNECTION_FAILED']]) {
    const other = setup(t);
    other.start().onclose({ code });
    assert.equal(other.state.outcomeCode, expected);
  }
});

test('gagal membuka atau mengirim tidak meninggalkan timer dan listener', t => {
  const h = setup(t);
  globalThis.WebSocket = class {
    constructor() { throw new Error('URL tidak valid'); }
  };
  h.driver.start();
  assert.equal(h.state.outcomeCode, 'CONNECTION_FAILED');
  assert.equal(h.timers.size, 0);

  const other = setup(t);
  other.driver.start();
  const [socket] = other.sockets;
  socket.send = () => { throw new Error('Gagal mengirim'); };
  socket.open();
  assert.equal(other.state.outcomeCode, 'CONNECTION_FAILED');
  assert.equal(other.timers.size, 0);
  assert.equal(socket.onmessage, null);
});

test('mode mock tetap terpisah setelah reset dan pergantian peran', t => {
  const h = setup(t, 'sender', true);
  h.dispatch({ type: 'RESET', keepFile: true });
  h.driver.start();
  h.dispatch({ type: 'SWITCH_ROLE', role: 'receiver' });
  h.driver.start('000042');
  assert.equal(h.state.isMockMode, true);
  assert.equal(h.sockets.length, 0);
});
