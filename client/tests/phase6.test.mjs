import assert from 'node:assert/strict';
import test from 'node:test';
import { RoomDriver } from '../src/app/roomDriver.ts';
import {
  APPROVAL_TIMEOUT_MS,
  CHUNK_SIZE_BYTES,
  DATA_CHANNEL_LABEL,
  HELLO_TIMEOUT_MS,
  MAX_RECEIVER_DESKTOP_BYTES,
  MAX_RECEIVER_MOBILE_BYTES,
  MAX_SENDER_BYTES,
  VERIFY_TIMEOUT_MS,
} from '../src/config/protocol.ts';
import { createInitialState, sessionReducer } from '../src/session/reducer.ts';
import { parseDcControlMessage } from '../src/transfer/dcProtocol.ts';
import { sanitizeFilename, sanitizeMimeType } from '../src/transfer/metadata.ts';
import {
  isSupportedSctpMessageSize,
  PeerHandshakeSession,
} from '../src/transport/handshake.ts';
import { WebSocketSignalingClient } from '../src/transport/signaling.ts';
import {
  computeVerificationCode,
  decodeSha256Fingerprint,
  extractEffectiveSha256Fingerprint,
} from '../src/transport/verification.ts';

const SENDER_FP =
  'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:10:20:30:40:50:60:70:80:90:A0:B0:C0:D0:E0:F0:01';
const RECEIVER_FP =
  '11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:01:02:03:04:05:06:07:08:09:0A:0B:0C:0D:0E:0F:10';

function makeMediaSdp(fingerprint, extraSessionLines = []) {
  return [
    'v=0',
    'o=- 1 1 IN IP4 127.0.0.1',
    's=-',
    ...extraSessionLines,
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    `a=fingerprint:sha-256 ${fingerprint}`,
    'a=sctp-port:5000',
    '',
  ].join('\r\n');
}

function makeSessionFallbackSdp(fingerprint) {
  return [
    'v=0',
    'o=- 1 1 IN IP4 127.0.0.1',
    's=-',
    `a=fingerprint:sha-256 ${fingerprint}`,
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'a=sctp-port:5000',
    '',
  ].join('\r\n');
}

async function flushAsync(ready = () => true) {
  // Tunggu hasil Web Crypto secara eksplisit jika pengujian memerlukan fingerprint.
  const deadline = performance.now() + 3000;
  do {
    await new Promise(resolve => setImmediate(resolve));
    if (ready()) return;
  } while (performance.now() < deadline);
  assert.fail('Callback asinkron belum selesai');
}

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

function createFakeChannel(overrides = {}) {
  const sent = [];
  const channel = {
    label: DATA_CHANNEL_LABEL,
    ordered: true,
    negotiated: false,
    maxRetransmits: null,
    maxPacketLifeTime: null,
    binaryType: 'blob',
    readyState: 'open',
    closed: false,
    sent,
    onopen: null,
    onclose: null,
    onerror: null,
    onmessage: null,
    send(payload) {
      sent.push(payload);
    },
    deliver(payload) {
      this.onmessage?.({ data: payload });
    },
    deliverJson(obj) {
      this.deliver(JSON.stringify(obj));
    },
    close() {
      this.closed = true;
      this.readyState = 'closed';
    },
    ...overrides,
  };
  return channel;
}

function createHandshakeHarness(options = {}) {
  const fakeClock = createFakeClock();
  const channel = options.channel ?? createFakeChannel();
  const events = {
    helloComplete: [],
    verificationReady: [],
    metadataSent: [],
    metadataReceived: [],
    accepted: 0,
    cancelled: [],
    errors: [],
  };

  const role = options.role ?? 'sender';
  const session = new PeerHandshakeSession({
    role,
    channel,
    localMaxBytes: options.localMaxBytes ?? MAX_SENDER_BYTES,
    selectedFile:
      options.selectedFile !== undefined
        ? options.selectedFile
        : role === 'sender'
          ? { name: 'foto.jpg', size: 20_000, mime: 'image/jpeg' }
          : null,
    getNegotiatedSdps:
      options.getNegotiatedSdps ??
      (() => ({
        localSdp: makeMediaSdp(role === 'sender' ? SENDER_FP : RECEIVER_FP),
        remoteSdp: makeMediaSdp(role === 'sender' ? RECEIVER_FP : SENDER_FP),
      })),
    sctpMaxMessageSize:
      options.sctpMaxMessageSize !== undefined ? options.sctpMaxMessageSize : 65536,
    clock: fakeClock.clock,
    calculateVerificationCode: options.calculateVerificationCode ?? computeVerificationCode,
    callbacks: {
      onHelloComplete: (maxBytes) => events.helloComplete.push(maxBytes),
      onVerificationReady: (code, maxBytes) =>
        events.verificationReady.push({ code, maxBytes }),
      onMetadataSent: (file) => events.metadataSent.push(file),
      onMetadataReceived: (file) => events.metadataReceived.push(file),
      onAccepted: () => {
        events.accepted += 1;
      },
      onCancelled: (code, message) => events.cancelled.push({ code, message }),
      onError: (code, message) => events.errors.push({ code, message }),
    },
  });

  return {
    session,
    channel,
    fakeClock,
    events,
    sentJson() {
      return channel.sent.map((item) => JSON.parse(item));
    },
  };
}

test('validasi konfigurasi channel dan batas ukuran pesan SCTP', () => {
  assert.equal(isSupportedSctpMessageSize(CHUNK_SIZE_BYTES), true);
  assert.equal(isSupportedSctpMessageSize(65536), true);
  assert.equal(isSupportedSctpMessageSize(Infinity), true);
  assert.equal(isSupportedSctpMessageSize(null), true);
  assert.equal(isSupportedSctpMessageSize(CHUNK_SIZE_BYTES - 1), false);
  assert.equal(isSupportedSctpMessageSize(0), false);
  assert.equal(isSupportedSctpMessageSize(NaN), false);

  const badLabel = createHandshakeHarness({
    channel: createFakeChannel({ label: 'wrong-label' }),
  });
  badLabel.session.start();
  assert.equal(badLabel.events.errors[0].code, 'UNSUPPORTED_CHANNEL');

  const unordered = createHandshakeHarness({
    channel: createFakeChannel({ ordered: false }),
  });
  unordered.session.start();
  assert.equal(unordered.events.errors[0].code, 'UNSUPPORTED_CHANNEL');

  const unreliable = createHandshakeHarness({
    channel: createFakeChannel({ maxRetransmits: 0 }),
  });
  unreliable.session.start();
  assert.equal(unreliable.events.errors[0].code, 'UNSUPPORTED_CHANNEL');

  const smallSctp = createHandshakeHarness({ sctpMaxMessageSize: 8192 });
  smallSctp.session.start();
  assert.equal(smallSctp.events.errors[0].code, 'UNSUPPORTED_CHANNEL');
});

test('pertukaran hello sukses menghitung batas efektif dan kode verifikasi identik', async () => {
  const sender = createHandshakeHarness({
    role: 'sender',
    localMaxBytes: MAX_SENDER_BYTES,
  });
  const receiver = createHandshakeHarness({
    role: 'receiver',
    localMaxBytes: MAX_RECEIVER_MOBILE_BYTES,
  });

  sender.session.start();
  receiver.session.start();

  assert.equal(sender.channel.binaryType, 'arraybuffer');
  assert.equal(receiver.channel.binaryType, 'arraybuffer');
  assert.deepEqual(sender.sentJson(), [
    { v: 1, type: 'hello', role: 'sender', maxBytes: MAX_SENDER_BYTES },
  ]);
  assert.deepEqual(receiver.sentJson(), [
    { v: 1, type: 'hello', role: 'receiver', maxBytes: MAX_RECEIVER_MOBILE_BYTES },
  ]);

  receiver.channel.deliver(sender.channel.sent[0]);
  sender.channel.deliver(receiver.channel.sent[0]);
  await flushAsync(() => sender.events.verificationReady.length && receiver.events.verificationReady.length);

  assert.deepEqual(sender.events.helloComplete, [MAX_RECEIVER_MOBILE_BYTES]);
  assert.deepEqual(receiver.events.helloComplete, [MAX_RECEIVER_MOBILE_BYTES]);
  assert.equal(sender.events.verificationReady.length, 1);
  assert.equal(receiver.events.verificationReady.length, 1);

  const senderCode = sender.events.verificationReady[0].code;
  const receiverCode = receiver.events.verificationReady[0].code;
  assert.match(senderCode, /^[0-9A-F]{4} · [0-9A-F]{4}$/);
  assert.equal(senderCode, receiverCode);

  // Belum ada metadata sebelum sender mengonfirmasi secara eksplisit.
  assert.equal(
    sender.sentJson().some((msg) => msg.type === 'meta'),
    false,
  );
  assert.equal(sender.session.getStage(), 'awaiting_verification');
  assert.equal(receiver.session.getStage(), 'awaiting_metadata');
});

test('hello menolak peran sama, format tidak valid, pesan >4 KiB, duplikasi, dan timeout 5 detik', async () => {
  // Peran sama
  const sameRole = createHandshakeHarness({ role: 'sender' });
  sameRole.session.start();
  sameRole.channel.deliverJson({
    v: 1,
    type: 'hello',
    role: 'sender',
    maxBytes: MAX_RECEIVER_MOBILE_BYTES,
  });
  assert.equal(sameRole.events.errors[0].code, 'PROTOCOL_ERROR');
  assert.deepEqual(sameRole.sentJson().at(-1), {
    v: 1,
    type: 'error',
    code: 'PROTOCOL_ERROR',
  });

  // Berbagai hello tidak valid
  const invalidPayloads = [
    '{rusak',
    JSON.stringify({ v: 2, type: 'hello', role: 'receiver', maxBytes: 100 }),
    JSON.stringify({ v: 1, type: 'hello', role: 'receiver', maxBytes: 0 }),
    JSON.stringify({ v: 1, type: 'hello', role: 'receiver', maxBytes: -10 }),
    JSON.stringify({ v: 1, type: 'hello', role: 'receiver', maxBytes: 1.5 }),
    JSON.stringify({
      v: 1,
      type: 'hello',
      role: 'receiver',
      maxBytes: MAX_SENDER_BYTES + 1,
    }),
    JSON.stringify({
      v: 1,
      type: 'hello',
      role: 'receiver',
      maxBytes: 1024,
      extra: true,
    }),
    ' '.repeat(4097),
  ];
  for (const payload of invalidPayloads) {
    const h = createHandshakeHarness({ role: 'sender' });
    h.session.start();
    h.channel.deliver(payload);
    assert.equal(h.events.errors[0].code, 'PROTOCOL_ERROR');
  }

  // Duplikasi hello setelah hello pertama berhasil
  const dup = createHandshakeHarness({ role: 'sender' });
  dup.session.start();
  dup.channel.deliverJson({
    v: 1,
    type: 'hello',
    role: 'receiver',
    maxBytes: MAX_RECEIVER_MOBILE_BYTES,
  });
  await flushAsync(() => dup.events.verificationReady.length);
  dup.channel.deliverJson({
    v: 1,
    type: 'hello',
    role: 'receiver',
    maxBytes: MAX_RECEIVER_MOBILE_BYTES,
  });
  assert.equal(dup.events.errors[0].code, 'PROTOCOL_ERROR');

  // Timeout hello 5 detik
  const timeoutH = createHandshakeHarness({ role: 'sender' });
  timeoutH.session.start();
  timeoutH.fakeClock.advance(HELLO_TIMEOUT_MS - 1);
  assert.equal(timeoutH.events.errors.length, 0);
  timeoutH.fakeClock.advance(1);
  assert.equal(timeoutH.events.errors[0].code, 'TIMEOUT');
  assert.deepEqual(timeoutH.sentJson().at(-1), {
    v: 1,
    type: 'error',
    code: 'TIMEOUT',
  });
});

test('batas ukuran file efektif: tepat di batas diterima, +1 byte ditolak TOO_LARGE, file kosong valid', async () => {
  // Tepat di batas (diterima)
  const exact = createHandshakeHarness({
    role: 'sender',
    localMaxBytes: MAX_SENDER_BYTES,
    selectedFile: {
      name: 'batas.bin',
      size: MAX_RECEIVER_MOBILE_BYTES,
      mime: 'application/octet-stream',
    },
  });
  exact.session.start();
  exact.channel.deliverJson({
    v: 1,
    type: 'hello',
    role: 'receiver',
    maxBytes: MAX_RECEIVER_MOBILE_BYTES,
  });
  await flushAsync(() => exact.events.verificationReady.length);
  assert.equal(exact.events.errors.length, 0);
  assert.equal(exact.session.getEffectiveMaxBytes(), MAX_RECEIVER_MOBILE_BYTES);

  // Batas + 1 byte (ditolak sebelum verifikasi dan tanpa membaca file)
  const oversize = createHandshakeHarness({
    role: 'sender',
    localMaxBytes: MAX_SENDER_BYTES,
    selectedFile: {
      name: 'terlalu-besar.bin',
      size: MAX_RECEIVER_MOBILE_BYTES + 1,
      mime: 'application/octet-stream',
    },
  });
  oversize.session.start();
  oversize.channel.deliverJson({
    v: 1,
    type: 'hello',
    role: 'receiver',
    maxBytes: MAX_RECEIVER_MOBILE_BYTES,
  });
  assert.equal(oversize.events.errors[0].code, 'TOO_LARGE');
  assert.equal(oversize.events.helloComplete.length, 0);
  assert.deepEqual(oversize.sentJson().at(-1), {
    v: 1,
    type: 'error',
    code: 'TOO_LARGE',
  });

  // File kosong (0 byte) valid
  const empty = createHandshakeHarness({
    role: 'sender',
    selectedFile: { name: 'kosong.txt', size: 0, mime: 'text/plain' },
  });
  empty.session.start();
  empty.channel.deliverJson({
    v: 1,
    type: 'hello',
    role: 'receiver',
    maxBytes: MAX_RECEIVER_DESKTOP_BYTES,
  });
  await flushAsync(() => empty.events.verificationReady.length);
  empty.session.confirmVerification();
  assert.deepEqual(empty.sentJson().at(-1), {
    v: 1,
    type: 'meta',
    name: 'kosong.txt',
    size: 0,
    mime: 'text/plain',
    chunkSize: CHUNK_SIZE_BYTES,
  });
});

test('algoritma verifikasi pasangan sesuai PRD 7.4 (domain separation, ordering, fallback, kasus ambigu)', async () => {
  const senderCode = await computeVerificationCode({
    role: 'sender',
    localSdp: makeMediaSdp(SENDER_FP.toLowerCase()),
    remoteSdp: makeMediaSdp(RECEIVER_FP.toUpperCase()),
  });
  const receiverCode = await computeVerificationCode({
    role: 'receiver',
    localSdp: makeMediaSdp(RECEIVER_FP),
    remoteSdp: makeMediaSdp(SENDER_FP),
  });
  assert.equal(senderCode, receiverCode);

  // Verifikasi independen rumus SHA-256(utf8("beam-v1") || senderFp32 || receiverFp32)
  const domain = new TextEncoder().encode('beam-v1');
  const sBytes = decodeSha256Fingerprint(SENDER_FP);
  const rBytes = decodeSha256Fingerprint(RECEIVER_FP);
  const raw = new Uint8Array(domain.length + sBytes.length + rBytes.length);
  raw.set(domain, 0);
  raw.set(sBytes, domain.length);
  raw.set(rBytes, domain.length + sBytes.length);
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', raw));
  const expectedHex = [...digest.slice(0, 4)]
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join('');
  assert.equal(senderCode, `${expectedHex.slice(0, 4)} · ${expectedHex.slice(4, 8)}`);

  // Menukar peran sender/receiver pada fingerprint yang sama harus menghasilkan kode berbeda.
  const swapped = await computeVerificationCode({
    role: 'sender',
    localSdp: makeMediaSdp(RECEIVER_FP),
    remoteSdp: makeMediaSdp(SENDER_FP),
  });
  assert.notEqual(swapped, senderCode);

  // Fallback session-level ketika media section data tidak punya a=fingerprint.
  assert.equal(
    extractEffectiveSha256Fingerprint(makeSessionFallbackSdp(SENDER_FP)),
    SENDER_FP,
  );
  // Media-level menimpa session-level.
  assert.equal(
    extractEffectiveSha256Fingerprint(
      makeMediaSdp(RECEIVER_FP, [`a=fingerprint:sha-256 ${SENDER_FP}`]),
    ),
    RECEIVER_FP,
  );

  // Missing & ambiguous fingerprints harus gagal aman.
  assert.throws(() => extractEffectiveSha256Fingerprint('v=0\r\ns=-\r\n'));
  assert.throws(() =>
    extractEffectiveSha256Fingerprint(
      [
        'v=0',
        'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
        `a=fingerprint:sha-256 ${SENDER_FP}`,
        'm=application 10 UDP/DTLS/SCTP webrtc-datachannel',
        `a=fingerprint:sha-256 ${RECEIVER_FP}`,
      ].join('\r\n'),
    ),
  );
  assert.throws(() =>
    extractEffectiveSha256Fingerprint(
      [
        'v=0',
        'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
        `a=fingerprint:sha-256 ${SENDER_FP}`,
        `a=fingerprint:sha-256 ${RECEIVER_FP}`,
      ].join('\r\n'),
    ),
  );
  assert.throws(() =>
    extractEffectiveSha256Fingerprint(
      [
        'v=0',
        'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
        'a=fingerprint:sha-256 AA:BB:ZZ',
      ].join('\r\n'),
    ),
  );
});

test('sanitasi nama file, MIME, dan validasi metadata tidak valid', () => {
  assert.equal(sanitizeFilename('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeFilename('C:\\Windows\\secret.txt'), 'secret.txt');
  assert.equal(sanitizeFilename('invoice\u202Efdp.exe'), 'invoice_fdp.exe');
  assert.equal(sanitizeFilename('halo\u200E\u0000dunia.pdf'), 'halo__dunia.pdf');
  assert.equal(sanitizeFilename('.'), 'download.bin');
  assert.equal(sanitizeFilename('..'), 'download.bin');
  assert.equal(sanitizeFilename('   '), 'download.bin');
  assert.equal(sanitizeFilename('a/b/'), 'download.bin');

  // Truncate UTF-8 multi-byte tanpa merusak surrogate pair.
  const longEmoji = '📷'.repeat(100);
  const sanitizedEmoji = sanitizeFilename(longEmoji);
  assert.ok(new TextEncoder().encode(sanitizedEmoji).byteLength <= 255);
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(sanitizedEmoji));

  assert.equal(sanitizeMimeType('image/jpeg'), 'image/jpeg');
  assert.equal(sanitizeMimeType('bukan-mime'), 'application/octet-stream');
  assert.equal(sanitizeMimeType('a/' + 'x'.repeat(130)), 'application/octet-stream');

  // Metadata valid dan tidak valid
  assert.deepEqual(
    parseDcControlMessage(
      JSON.stringify({
        v: 1,
        type: 'meta',
        name: 'foto.jpg',
        size: 20000,
        mime: 'image/jpeg',
        chunkSize: 16384,
      }),
    ),
    {
      v: 1,
      type: 'meta',
      name: 'foto.jpg',
      size: 20000,
      mime: 'image/jpeg',
      chunkSize: 16384,
    },
  );
  assert.equal(
    parseDcControlMessage(
      JSON.stringify({
        v: 1,
        type: 'meta',
        name: '',
        size: 10,
        mime: 'text/plain',
        chunkSize: 16384,
      }),
    ),
    null,
  );
  assert.equal(
    parseDcControlMessage(
      JSON.stringify({
        v: 1,
        type: 'meta',
        name: 'a'.repeat(256),
        size: 10,
        mime: 'text/plain',
        chunkSize: 16384,
      }),
    ),
    null,
  );
  assert.equal(
    parseDcControlMessage(
      JSON.stringify({
        v: 1,
        type: 'meta',
        name: 'file.bin',
        size: -1,
        mime: 'application/octet-stream',
        chunkSize: 16384,
      }),
    ),
    null,
  );
  assert.equal(
    parseDcControlMessage(
      JSON.stringify({
        v: 1,
        type: 'meta',
        name: 'file.bin',
        size: 10,
        mime: 'application/octet-stream',
        chunkSize: 8192,
      }),
    ),
    null,
  );
});

test('tidak ada metadata sebelum konfirmasi, verifikasi tidak cocok membatalkan dengan bersih', async () => {
  const sender = createHandshakeHarness({ role: 'sender' });
  sender.session.start();
  sender.channel.deliverJson({
    v: 1,
    type: 'hello',
    role: 'receiver',
    maxBytes: MAX_RECEIVER_DESKTOP_BYTES,
  });
  await flushAsync(() => sender.events.verificationReady.length);

  assert.equal(sender.sentJson().some((m) => m.type === 'meta'), false);

  sender.session.rejectVerification();
  assert.deepEqual(sender.sentJson().at(-1), {
    v: 1,
    type: 'cancel',
    reason: 'USER_CANCELLED',
  });
  assert.equal(sender.events.cancelled[0].code, 'VERIFICATION_MISMATCH');
  assert.equal(sender.sentJson().some((m) => m.type === 'meta'), false);
});

test('alur accept, decline, duplikasi keputusan, biner tak terduga, dan timeout verifikasi/approval', async () => {
  // --- Accept & duplikasi keputusan ---
  const sender = createHandshakeHarness({ role: 'sender' });
  const receiver = createHandshakeHarness({
    role: 'receiver',
    localMaxBytes: MAX_RECEIVER_MOBILE_BYTES,
  });
  sender.session.start();
  receiver.session.start();
  receiver.channel.deliver(sender.channel.sent[0]);
  sender.channel.deliver(receiver.channel.sent[0]);
  await flushAsync(() => sender.events.verificationReady.length && receiver.events.verificationReady.length);

  sender.session.confirmVerification();
  const metaFrame = sender.channel.sent.at(-1);
  receiver.channel.deliver(metaFrame);
  assert.equal(receiver.events.metadataReceived[0].name, 'foto.jpg');

  // Keputusan ganda pada receiver hanya mengirim satu pesan accept.
  receiver.session.acceptFile();
  receiver.session.acceptFile();
  receiver.session.declineFile();
  assert.equal(
    receiver.sentJson().filter((m) => m.type === 'accept').length,
    1,
  );
  assert.equal(receiver.events.accepted, 1);

  sender.channel.deliver(receiver.channel.sent.at(-1));
  assert.equal(sender.events.accepted, 1);
  assert.equal(sender.session.getStage(), 'approved');
  assert.equal(receiver.session.getStage(), 'approved');

  // Data biner tak terduga setelah accept harus ditolak PROTOCOL_ERROR.
  sender.channel.deliver(new ArrayBuffer(16));
  assert.equal(sender.events.errors[0].code, 'PROTOCOL_ERROR');

  // --- Decline ---
  const s2 = createHandshakeHarness({ role: 'sender' });
  const r2 = createHandshakeHarness({ role: 'receiver' });
  s2.session.start();
  r2.session.start();
  r2.channel.deliver(s2.channel.sent[0]);
  s2.channel.deliver(r2.channel.sent[0]);
  await flushAsync(() => s2.events.verificationReady.length && r2.events.verificationReady.length);
  s2.session.confirmVerification();
  r2.channel.deliver(s2.channel.sent.at(-1));
  r2.session.declineFile();
  assert.deepEqual(r2.sentJson().at(-1), {
    v: 1,
    type: 'decline',
    reason: 'USER_DECLINED',
  });
  assert.equal(r2.events.cancelled[0].code, 'USER_DECLINED');
  s2.channel.deliver(r2.channel.sent.at(-1));
  assert.equal(s2.events.cancelled[0].code, 'USER_DECLINED');

  // --- Timeout verifikasi 120 detik ---
  const vTimeout = createHandshakeHarness({ role: 'sender' });
  vTimeout.session.start();
  vTimeout.channel.deliverJson({
    v: 1,
    type: 'hello',
    role: 'receiver',
    maxBytes: MAX_RECEIVER_DESKTOP_BYTES,
  });
  await flushAsync(() => vTimeout.events.verificationReady.length);
  vTimeout.fakeClock.advance(VERIFY_TIMEOUT_MS - 1);
  assert.equal(vTimeout.events.errors.length, 0);
  vTimeout.fakeClock.advance(1);
  assert.equal(vTimeout.events.errors[0].code, 'TIMEOUT');
  assert.equal(vTimeout.events.errors[0].message, 'Waktu verifikasi habis.');

  // --- Timeout approval 120 detik ---
  const aTimeout = createHandshakeHarness({ role: 'receiver' });
  aTimeout.session.start();
  aTimeout.channel.deliverJson({
    v: 1,
    type: 'hello',
    role: 'sender',
    maxBytes: MAX_SENDER_BYTES,
  });
  await flushAsync(() => aTimeout.events.verificationReady.length);
  aTimeout.channel.deliverJson({
    v: 1,
    type: 'meta',
    name: 'doc.pdf',
    size: 1024,
    mime: 'application/pdf',
    chunkSize: 16384,
  });
  aTimeout.fakeClock.advance(APPROVAL_TIMEOUT_MS - 1);
  assert.equal(aTimeout.events.errors.length, 0);
  aTimeout.fakeClock.advance(1);
  assert.equal(aTimeout.events.errors[0].code, 'TIMEOUT');
  assert.equal(aTimeout.events.errors[0].message, 'Waktu persetujuan habis.');

  // --- Stale async callback setelah close() diabaikan ---
  let resolveLateCode;
  const stale = createHandshakeHarness({
    role: 'sender',
    calculateVerificationCode: () =>
      new Promise((resolve) => {
        resolveLateCode = resolve;
      }),
  });
  stale.session.start();
  stale.channel.deliverJson({
    v: 1,
    type: 'hello',
    role: 'receiver',
    maxBytes: MAX_RECEIVER_DESKTOP_BYTES,
  });
  stale.session.close();
  resolveLateCode('AAAA · BBBB');
  await flushAsync();
  assert.equal(stale.events.verificationReady.length, 0);
  assert.equal(stale.events.errors.length, 0);
});

test('integrasi RoomDriver: ready/detached, survival DataChannel setelah WS tutup, cancel dan retry', async (t) => {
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
    closed = false;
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
      this.closed = true;
      this.readyState = 2;
    }
  };

  function createDriverHarness(role, maxBytes) {
    const fakeClock = createFakeClock();
    const peers = [];
    let state = createInitialState(maxBytes, role, false);
    const dispatch = (action) => {
      state = sessionReducer(state, action);
    };
    if (role === 'sender') {
      dispatch({
        type: 'SET_SELECTED_FILE',
        file: { name: 'laporan.pdf', size: 20_000, mime: 'application/pdf' },
      });
    }

    const driver = new RoomDriver(
      dispatch,
      () => state,
      () => new WebSocketSignalingClient('ws://test/ws'),
      fakeClock.clock,
      {
        getFile: () => new File([new Uint8Array(20_000)], 'laporan.pdf'),
        createPeerConnection: (config) => {
          const pc = {
            config,
            iceConnectionState: 'new',
            connectionState: 'new',
            localDescription: null,
            remoteDescription: null,
            sctp: { maxMessageSize: 65536 },
            closed: false,
            channels: [],
            onicecandidate: null,
            oniceconnectionstatechange: null,
            onconnectionstatechange: null,
            ondatachannel: null,
            createDataChannel(label, options) {
              const ch = createFakeChannel({
                label,
                ordered: options?.ordered ?? true,
                readyState: 'connecting',
              });
              pc.channels.push(ch);
              return ch;
            },
            async createOffer() {
              return { type: 'offer', sdp: makeMediaSdp(SENDER_FP) };
            },
            async createAnswer() {
              return { type: 'answer', sdp: makeMediaSdp(RECEIVER_FP) };
            },
            async setLocalDescription(desc) {
              pc.localDescription = desc;
            },
            async setRemoteDescription(desc) {
              pc.remoteDescription = desc;
            },
            async addIceCandidate() {},
            close() {
              pc.closed = true;
            },
          };
          peers.push(pc);
          return pc;
        },
      },
    );

    return {
      driver,
      peers,
      dispatch,
      get state() {
        return state;
      },
    };
  }

  const sender = createDriverHarness('sender', MAX_SENDER_BYTES);
  const receiver = createDriverHarness('receiver', MAX_RECEIVER_MOBILE_BYTES);

  sender.driver.start();
  const sWs = sockets[0];
  sWs.open();
  sWs.receive({ v: 1, type: 'created', code: '042731', ttlSec: 300 });

  receiver.driver.start('042731');
  const rWs = sockets[1];
  rWs.open();
  rWs.receive({ v: 1, type: 'joined', role: 'receiver' });
  sWs.receive({ v: 1, type: 'joined', role: 'sender' });
  await flushAsync();

  const offer = sWs.sent.find((m) => m.type === 'offer');
  rWs.receive(offer);
  await flushAsync();
  const answer = rWs.sent.find((m) => m.type === 'answer');
  sWs.receive(answer);
  await flushAsync();

  // Buka DataChannel di kedua sisi.
  const sChannel = sender.peers[0].channels[0];
  const rChannel = createFakeChannel({ readyState: 'open' });
  receiver.peers[0].ondatachannel({ channel: rChannel });
  sChannel.readyState = 'open';
  sChannel.onopen();
  rChannel.onopen();

  // Sebelum hello selesai, `ready` belum dikirim.
  assert.equal(sWs.sent.some((m) => m.type === 'ready'), false);
  assert.equal(rWs.sent.some((m) => m.type === 'ready'), false);

  // Tukar hello.
  rChannel.deliver(sChannel.sent[0]);
  sChannel.deliver(rChannel.sent[0]);
  await flushAsync(() => sender.state.verificationCode && receiver.state.verificationCode);

  // Setelah hello valid, kedua peer wajib mengirim `ready`.
  assert.equal(sWs.sent.filter((m) => m.type === 'ready').length, 1);
  assert.equal(rWs.sent.filter((m) => m.type === 'ready').length, 1);

  // Server mengirim `detached`, lalu menutup WebSocket secara normal.
  sWs.receive({ v: 1, type: 'detached' });
  rWs.receive({ v: 1, type: 'detached' });
  assert.equal(sender.driver.isSignalingDetached(), true);
  assert.equal(receiver.driver.isSignalingDetached(), true);
  assert.equal(sWs.closed, true);
  assert.equal(rWs.closed, true);

  // DataChannel & PeerConnection tetap hidup, tidak masuk error.
  assert.equal(sender.state.phase, 'handshaking');
  assert.equal(receiver.state.phase, 'handshaking');
  assert.equal(sender.peers[0].closed, false);
  assert.equal(receiver.peers[0].closed, false);
  assert.equal(sender.state.verificationCode, receiver.state.verificationCode);

  // Alur verifikasi -> meta -> accept berjalan penuh walau signaling sudah detached.
  sender.driver.confirmVerification();
  assert.equal(sender.state.phase, 'waiting_approval');
  rChannel.deliver(sChannel.sent.at(-1));
  assert.equal(receiver.state.phase, 'waiting_approval');
  assert.equal(receiver.state.offeredFile.name, 'laporan.pdf');

  receiver.driver.acceptFile();
  sChannel.deliver(rChannel.sent.at(-1));
  assert.equal(sender.state.approvalAccepted, true);
  assert.equal(receiver.state.approvalAccepted, true);
  // Persetujuan memulai transfer, tetapi belum membuktikan penyelesaian.
  assert.equal(sender.state.phase, 'transferring');
  assert.equal(receiver.state.phase, 'transferring');

  const oldClose = sChannel.onclose;
  const pc = sender.peers[0];
  pc.iceConnectionState = 'disconnected';
  pc.oniceconnectionstatechange();
  assert.equal(sender.state.transfer.reconnecting, true);
  pc.iceConnectionState = 'completed';
  pc.oniceconnectionstatechange();
  assert.equal(sender.state.transfer.reconnecting, false);

  rChannel.close();
  rChannel.onclose();
  assert.equal(receiver.state.phase, 'error');
  assert.equal(receiver.peers[0].closed, true);
  assert.equal(rChannel.onmessage, null);

  // Tutup sesi & retry dengan objek baru.
  sender.driver.cancel();
  assert.equal(sender.state.phase, 'cancelled');
  assert.equal(sender.peers[0].closed, true);
  sender.dispatch({ type: 'RESET', keepFile: true });
  sender.driver.start();
  assert.equal(sockets.length, 3);
  assert.notEqual(sockets[2], sWs);
  oldClose();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sender.state.phase, 'waiting');
  assert.equal(sChannel.sent.some(data => data instanceof ArrayBuffer), false);
  sender.driver.stop();
  receiver.driver.stop();
});

test('penutupan WebSocket mendadak dan peer-left setelah hello tidak menjatuhkan DataChannel', async (t) => {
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
    closed = false;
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
      this.closed = true;
      this.readyState = 2;
    }
  };

  const fakeClock = createFakeClock();
  let state = createInitialState(MAX_SENDER_BYTES, 'sender', false);
  const dispatch = (action) => {
    state = sessionReducer(state, action);
  };
  dispatch({
    type: 'SET_SELECTED_FILE',
    file: { name: 'foto.jpg', size: 20_000, mime: 'image/jpeg' },
  });

  let pc;
  const driver = new RoomDriver(
    dispatch,
    () => state,
    () => new WebSocketSignalingClient('ws://test/ws'),
    fakeClock.clock,
    {
      createPeerConnection: (config) => {
        pc = {
          config,
          iceConnectionState: 'new',
          connectionState: 'new',
          localDescription: null,
          remoteDescription: null,
          sctp: { maxMessageSize: 65536 },
          closed: false,
          channels: [],
          onicecandidate: null,
          oniceconnectionstatechange: null,
          onconnectionstatechange: null,
          ondatachannel: null,
          createDataChannel(label, options) {
            const ch = createFakeChannel({
              label,
              ordered: options?.ordered ?? true,
              readyState: 'connecting',
            });
            pc.channels.push(ch);
            return ch;
          },
          async createOffer() {
            return { type: 'offer', sdp: makeMediaSdp(SENDER_FP) };
          },
          async createAnswer() {
            return { type: 'answer', sdp: makeMediaSdp(RECEIVER_FP) };
          },
          async setLocalDescription(desc) {
            pc.localDescription = desc;
          },
          async setRemoteDescription(desc) {
            pc.remoteDescription = desc;
          },
          async addIceCandidate() {},
          close() {
            pc.closed = true;
          },
        };
        return pc;
      },
    },
  );

  driver.start();
  const ws = sockets[0];
  ws.open();
  ws.receive({ v: 1, type: 'created', code: '042731', ttlSec: 300 });
  ws.receive({ v: 1, type: 'joined', role: 'sender' });
  await flushAsync();
  ws.receive({ v: 1, type: 'answer', sdp: makeMediaSdp(RECEIVER_FP) });
  await flushAsync();

  const ch = pc.channels[0];
  ch.readyState = 'open';
  ch.onopen();
  ch.deliverJson({
    v: 1,
    type: 'hello',
    role: 'receiver',
    maxBytes: MAX_RECEIVER_DESKTOP_BYTES,
  });
  await flushAsync(() => state.verificationCode);

  // Simulasikan peer-left lalu close abnormal (1006) dari server signaling setelah hello.
  ws.receive({ v: 1, type: 'peer-left', reason: 'timeout' });
  ws.onclose?.({ code: 1006, wasClean: false });

  // Koneksi P2P harus tetap sehat dan bisa menyelesaikan alur konfirmasi.
  assert.equal(state.phase, 'handshaking');
  assert.equal(pc.closed, false);
  driver.confirmVerification();
  assert.equal(state.phase, 'waiting_approval');
  driver.stop();
});
