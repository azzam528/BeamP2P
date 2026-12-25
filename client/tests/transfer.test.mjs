import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { resolveObjectURL } from 'node:buffer';
import { releaseDownload } from '../src/app/controller.ts';
import { FileTransfer } from '../src/transfer/engine.ts';
import { ChannelWriter } from '../src/transfer/writer.ts';
import { TransferRate, computeDisplayPercent } from '../src/transfer/metrics.ts';
import { createDcMessage as dc } from '../src/transfer/dcProtocol.ts';
import { PeerHandshakeSession } from '../src/transport/handshake.ts';

const flush = () => new Promise(resolve => setImmediate(resolve));

function fakeClock() {
  let now = 0;
  let id = 0;
  const tasks = new Map();
  function schedule(fn, delay, repeat = 0) {
    tasks.set(++id, { fn, at: now + delay, repeat });
    return id;
  }
  return {
    now: () => now,
    tasks,
    setTimeout: schedule,
    setInterval: (fn, delay) => schedule(fn, delay, delay),
    clearTimeout: key => tasks.delete(key),
    clearInterval: key => tasks.delete(key),
    advance(ms) {
      const end = now + ms;
      while (tasks.size) {
        const [key, task] = [...tasks].sort((a, b) => a[1].at - b[1].at)[0];
        if (task.at > end) break;
        now = task.at;
        if (task.repeat) task.at += task.repeat;
        else tasks.delete(key);
        task.fn();
      }
      now = end;
    },
  };
}

function peer(role, size, overrides = {}) {
  const clock = fakeClock();
  const sent = [];
  const channel = Object.assign(new EventTarget(), {
    readyState: 'open', bufferedAmount: 0, send: data => sent.push(data),
  });
  const result = { closed: 0, errors: [], completed: [], metrics: [] };
  const engine = new FileTransfer({
    clock, role, writer: new ChannelWriter(channel),
    metadata: { name: 'aman.bin', size, mime: 'image/jpeg' },
    maxBytes: 512 * 1024 ** 2,
    file: null, isCurrent: () => true,
    onMetrics: value => result.metrics.push(value),
    onFailure: code => result.errors.push(code),
    onCompleted: value => result.completed.push(value),
    onClose: () => result.closed++,
    ...overrides,
  });
  return { engine, clock, channel, sent, result,
    control: message => engine.receive(JSON.stringify(message)),
    messages: () => sent.filter(x => typeof x === 'string').map(x => JSON.parse(x)),
  };
}

for (const size of [0, 1, 16383, 16384, 16385, 20000, 32768]) {
  test('Dua peer dan Blob identik untuk ' + size + ' byte', async () => {
    const bytes = Uint8Array.from({ length: size }, (_, i) => (i * 37 + (i >> 14)) % 256);
    const file = new File([bytes], 'aman.bin');
    const sender = peer('sender', size, { file });
    const receiver = peer('receiver', size);
    receiver.engine.start();
    sender.engine.start();
    await flush();
    const count = Math.ceil(size / 16384);
    assert.deepEqual(sender.messages(), [dc.fin(size, count)]);
    assert.equal(sender.result.completed.length, 0);
    assert.equal(sender.result.metrics.at(-1).awaitingConfirmation, true);
    assert.equal(sender.result.metrics.at(-1).bytesTransferred, 0);
    for (const [i, data] of sender.sent.entries()) {
      if (i < count) assert.equal(data.byteLength, Math.min(16384, size - i * 16384));
      receiver.engine.receive(data);
    }
    assert.deepEqual(receiver.messages(), [...(size ? [dc.progress(size)] : []), dc.complete(size, count)]);
    for (const data of receiver.sent) sender.engine.receive(data);
    assert.deepEqual(sender.result.completed, [null]);
    assert.deepEqual(sender.messages().at(-1), dc.ack());
    receiver.engine.receive(sender.sent.at(-1));
    assert.equal(receiver.result.closed, 1);
    assert.equal(sender.clock.tasks.size + receiver.clock.tasks.size, 0);
    const ready = receiver.result.completed[0];
    assert.equal(ready.name, 'aman.bin');
    assert.equal(ready.isMock, false);
    const blob = resolveObjectURL(ready.downloadUrl);
    assert.equal(blob.type, 'application/octet-stream');
    assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), bytes);
    releaseDownload(ready);
    assert.equal(resolveObjectURL(ready.downloadUrl), undefined);
  });
}

test('Biner ditolak sebelum persetujuan', () => {
  const channel = { label: 'beam-v1', ordered: true, readyState: 'open', send() {} };
  const errors = [];
  const handshake = new PeerHandshakeSession({
    role: 'receiver', channel, clock: fakeClock(), localMaxBytes: 100, selectedFile: null,
    callbacks: { onError: code => errors.push(code), onTransferData: () => assert.fail() },
  });
  handshake.start();
  channel.onmessage({ data: new ArrayBuffer(1) });
  assert.deepEqual(errors, ['PROTOCOL_ERROR']);
  assert.equal(channel.onmessage, null);
});

for (const maxBytes of [16, 64, 512].map(mib => mib * 1024 ** 2)) {
  test('Batas sintetis ' + maxBytes + ' dan satu byte di atasnya', () => {
    let reads = 0;
    for (const size of [maxBytes, maxBytes + 1]) {
      const file = { size, slice(start, end) {
        reads++;
        assert.deepEqual([start, end], [0, 16384]);
        return new Blob([new ArrayBuffer(16384)]);
      } };
      const p = peer('sender', size, { maxBytes, file });
      p.engine.start();
      assert.deepEqual(p.result.errors, size === maxBytes ? [] : ['TOO_LARGE']);
      p.engine.stop();
    }
    assert.equal(reads, 1);
  });
}

function blockedSender() {
  let reads = 0;
  const file = { size: 1, slice() { reads++; return new Blob(['a']); } };
  const p = peer('sender', 1, { file });
  p.channel.bufferedAmount = 1048576 - 4096;
  return { ...p, reads: () => reads };
}

for (const event of ['bufferedamountlow', 'cancel', 'timeout', 'close', 'error', 'missed']) {
  test('Backpressure dan cleanup saat ' + event, async () => {
    const p = blockedSender();
    if (event === 'missed') {
      const add = p.channel.addEventListener.bind(p.channel);
      p.channel.addEventListener = (name, fn) => {
        if (name === 'bufferedamountlow') p.channel.bufferedAmount = 0;
        add(name, fn);
      };
    }
    p.engine.start();
    assert.equal(p.channel.bufferedAmountLowThreshold, 262144);
    assert.equal(p.reads(), 0);
    if (event === 'timeout') p.clock.advance(30000);
    else if (event === 'cancel') p.engine.cancel();
    else if (event !== 'missed') {
      p.channel.bufferedAmount = 262144;
      if (event === 'close') p.channel.readyState = 'closed';
      p.channel.dispatchEvent(new Event(event));
    }
    await flush();
    const drained = ['bufferedamountlow', 'missed'].includes(event);
    assert.equal(p.reads(), drained ? 1 : 0);
    if (!drained) assert.equal(p.result.errors.length, 1);
    for (const name of ['bufferedamountlow', 'close', 'error']) {
      assert.equal(getEventListeners(p.channel, name).length, 0);
    }
    p.engine.stop();
    assert.equal(p.clock.tasks.size, 0);
  });
}

test('Cancel saat read dan retry mulai nol, hasil read lama diabaikan', async () => {
  const pending = Promise.withResolvers();
  const offsets = [];
  const file = { size: 1, slice(start) {
    offsets.push(start);
    return { arrayBuffer: () => pending.promise };
  } };
  const old = peer('sender', 1, { file });
  old.engine.start();
  old.engine.cancel();
  const retry = peer('sender', 1, { file });
  retry.engine.start();
  pending.resolve(new ArrayBuffer(1));
  await flush();
  assert.deepEqual(offsets, [0, 0]);
  assert.deepEqual(old.messages(), [dc.cancel()]);
  assert.equal(old.sent.length, 1);
  assert.deepEqual(retry.messages(), [dc.fin(1, 1)]);
  retry.engine.stop();
});

test('Bacaan pendek, exception dan kegagalan send menghentikan loop', async () => {
  for (const mode of ['short', 'throw', 'send']) {
    let reads = 0;
    const file = { size: 20000, slice() {
      reads++;
      if (mode === 'throw') throw Error();
      return new Blob([new ArrayBuffer(mode === 'short' ? 2 : 16384)]);
    } };
    const p = peer('sender', file.size, { file });
    if (mode === 'send') p.channel.send = () => { throw Error(); };
    p.engine.start();
    await flush();
    assert.deepEqual(p.result.errors, [mode === 'send' ? 'BUFFER_FAILED' : 'READ_FAILED']);
    assert.equal(reads, 1);
    assert.equal(p.clock.tasks.size, 0);
  }
});

test('Ukuran salah, fin prematur, jumlah chunk salah, data berlebih dan kontrol ilegal', () => {
  const one = new ArrayBuffer(1);
  for (const frames of [[new ArrayBuffer(0)], [new ArrayBuffer(2)], [one, one],
    [dc.fin(1, 1)], [one, dc.fin(1, 2)], [one, dc.fin(0, 1)], [dc.accept()], ['{'], [dc.ack()]]) {
    const p = peer('receiver', 1);
    p.engine.start();
    for (const frame of frames) {
      if (frame instanceof ArrayBuffer || typeof frame === 'string') p.engine.receive(frame);
      else p.control(frame);
    }
    assert.equal(p.result.errors.length, 1);
    assert.equal(p.result.completed.length, 0);
    assert.equal(p.clock.tasks.size, 0);
  }
});

test('Progress kumulatif hanya saat berubah, terakhir langsung', () => {
  const p = peer('receiver', 20000);
  p.engine.start();
  p.engine.receive(new ArrayBuffer(16384));
  p.clock.advance(499);
  assert.equal(p.sent.length, 0);
  p.clock.advance(501);
  assert.deepEqual(p.messages(), [dc.progress(16384)]);
  assert.equal(p.result.metrics.at(-1).bytesTransferred, 16384);
  p.engine.receive(new ArrayBuffer(3616));
  assert.deepEqual(p.messages().at(-1), dc.progress(20000));
  p.engine.stop();
});

test('Progress mundur, duplikat, terlalu besar dan complete salah ditolak', async () => {
  for (const invalid of [dc.progress(1), dc.progress(16384), dc.progress(20001),
    dc.complete(20000, 1), dc.complete(16384, 2)]) {
    const p = peer('sender', 20000, { file: new Blob([new ArrayBuffer(20000)]) });
    p.engine.start();
    await flush();
    p.control(dc.progress(16384));
    p.clock.advance(500);
    assert.equal(p.result.metrics.at(-1).bytesTransferred, 16384);
    p.control(invalid);
    assert.equal(p.result.errors.length, 1);
    assert.equal(p.result.completed.length, 0);
  }
});

test('Timeout complete tidak diperpanjang oleh progress, timeout penerima tanpa chunk', async () => {
  const p = peer('sender', 1, { file: new Blob(['a']) });
  p.engine.start();
  await flush();
  p.clock.advance(29000);
  p.control(dc.progress(1));
  p.clock.advance(1000);
  assert.deepEqual(p.result.errors, ['UNCONFIRMED_RECEIPT']);
  assert.equal(p.result.completed.length, 0);
  const r = peer('receiver', 1);
  r.engine.start();
  r.clock.advance(30000);
  assert.deepEqual(r.result.errors, ['TIMEOUT']);
});

test('Ack hilang dan cancel terlambat tidak membuang Blob', () => {
  const p = peer('receiver', 0);
  p.engine.start();
  p.control(dc.fin(0, 0));
  p.control(dc.cancel());
  p.clock.advance(4999);
  assert.equal(p.result.closed, 0);
  p.clock.advance(1);
  assert.equal(p.result.closed, 1);
  const ready = p.result.completed[0];
  assert.equal(resolveObjectURL(ready.downloadUrl).size, 0);
  releaseDownload(ready);
});

test('Pemulihan ICE pada channel sama dan batas 10 detik', async () => {
  for (const pause of [9999, 10000]) {
    const p = blockedSender();
    p.channel.bufferedAmount = 0;
    p.engine.start(true);
    p.clock.advance(pause);
    assert.equal(p.reads(), 0);
    p.engine.setDisconnected(false);
    await flush();
    assert.equal(p.reads(), pause === 9999 ? 1 : 0);
    if (pause === 10000) assert.deepEqual(p.result.errors, ['PEER_DISCONNECTED']);
    p.engine.stop();
  }
});

test('Error dan cancel peer menghentikan transfer tanpa balasan', () => {
  for (const message of [dc.error('READ_FAILED'), { v: 1, type: 'error', code: '?' }, dc.cancel()]) {
    const p = peer('receiver', 10);
    p.engine.start();
    p.control(message);
    assert.equal(p.sent.length, 0);
    assert.equal(p.clock.tasks.size, 0);
  }
});

test('Jendela tiga detik, ETA dan persentase sebelum selesai', () => {
  const rate = new TransferRate();
  assert.equal(rate.sample(0, 0, 8000000, false).bytesPerSecond, null);
  assert.deepEqual(rate.sample(1000, 2000000, 8000000, false), { bytesPerSecond: 2000000, etaSeconds: 3 });
  assert.equal(rate.sample(2000, 4000000, 8000000, true).etaSeconds, null);
  assert.equal(rate.sample(4000, 5000000, 8000000, false).bytesPerSecond, 1000000);
  assert.equal(rate.sample(7000, 5000000, 8000000, false).etaSeconds, null);
  assert.equal(computeDisplayPercent(0, 0, false), 0);
  assert.equal(computeDisplayPercent(1, 1, false), 99);
  assert.equal(computeDisplayPercent(0, 0, true), 100);
});

test('Satu read aktif dan jeda setelah 32 chunk', async () => {
  let pending = false;
  const file = { size: 33 * 16384, slice(start, end) {
    assert.equal(pending, false);
    pending = true;
    return { async arrayBuffer() {
      await Promise.resolve();
      pending = false;
      return new ArrayBuffer(end - start);
    } };
  } };
  const p = peer('sender', file.size, { file });
  p.engine.start();
  await flush();
  assert.equal(p.sent.length, 32);
  p.clock.advance(0);
  await flush();
  assert.deepEqual(p.messages(), [dc.fin(file.size, 33)]);
  p.engine.stop();
});

test('Generasi usang tidak dapat mengirim hasil read', async () => {
  let current = true;
  const p = peer('sender', 1, { file: new Blob(['x']), isCurrent: () => current });
  p.engine.start();
  current = false;
  await flush();
  assert.equal(p.sent.length, 0);
  p.engine.stop();
});

test('Transfer macet sebelum fin dan complete prematur', () => {
  for (const premature of [false, true]) {
    const file = { size: 1, slice: () => ({ arrayBuffer: () => new Promise(() => {}) }) };
    const p = peer('sender', 1, { file });
    p.engine.start();
    if (premature) p.control(dc.complete(1, 1));
    else p.clock.advance(30000);
    assert.deepEqual(p.result.errors, [premature ? 'PROTOCOL_ERROR' : 'TIMEOUT']);
    assert.equal(p.clock.tasks.size, 0);
  }
});

test('Blob gagal dibuat atau ukurannya keliru tidak menghasilkan tautan', () => {
  const original = globalThis.Blob;
  try {
    for (const code of ['BUFFER_FAILED', 'SIZE_MISMATCH']) {
      globalThis.Blob = class {
        constructor() {
          if (code === 'BUFFER_FAILED') throw new RangeError();
          this.size = 2;
        }
      };
      const p = peer('receiver', 0);
      p.engine.start();
      p.control(dc.fin(0, 0));
      assert.deepEqual(p.messages(), [dc.error(code)]);
      assert.equal(p.result.completed.length, 0);
      assert.equal(p.clock.tasks.size, 0);
    }
  } finally {
    globalThis.Blob = original;
  }
});

test('Penerima lambat menahan pembacaan hingga LOW dan hanya progress menaikkan metrik', async () => {
  const size = 70 * 16384;
  let reads = 0;
  const file = { size, slice(start, end) {
    reads++;
    return { arrayBuffer: async () => new ArrayBuffer(end - start) };
  } };
  const p = peer('sender', size, { file });
  const send = p.channel.send;
  p.channel.send = data => {
    p.channel.bufferedAmount += typeof data === 'string' ? Buffer.byteLength(data) : data.byteLength;
    send(data);
  };
  p.engine.start();
  await flush();
  p.clock.advance(0);
  await flush();
  assert.equal(reads, 63);
  assert.equal(p.channel.bufferedAmount, 63 * 16384);
  p.clock.advance(5000);
  assert.equal(p.result.metrics.length, 1);
  assert.equal(p.result.metrics[0].bytesTransferred, 0);
  p.control(dc.progress(16384));
  p.clock.advance(500);
  assert.equal(p.result.metrics.at(-1).bytesTransferred, 16384);
  for (const amount of [262145, 262144]) {
    p.channel.bufferedAmount = amount;
    p.channel.dispatchEvent(new Event('bufferedamountlow'));
    await flush();
    assert.equal(reads, amount === 262145 ? 63 : 64);
  }
  p.clock.advance(0);
  await flush();
  assert.equal(reads, 70);
  assert.deepEqual(p.messages(), [dc.fin(size, 70)]);
  assert.equal(p.result.completed.length, 0);
  p.engine.stop();
});

test('Drain terlambat tetap timeout jika timer tab tertunda', async () => {
  const p = blockedSender();
  const writer = new ChannelWriter(p.channel);
  const wait = writer.waitUntilLow(p.clock, new AbortController().signal);
  p.clock.now = () => 30001;
  p.channel.bufferedAmount = 0;
  p.channel.dispatchEvent(new Event('bufferedamountlow'));
  assert.equal(await wait, 'TIMEOUT');
  assert.equal(p.clock.tasks.size, 0);
});

test('ICE putus berulang menahan fin dan hanya menyimpan satu timer pemulihan', async () => {
  const p = peer('sender', 0, { file: new Blob() });
  p.engine.start(true);
  for (let i = 0; i < 5; i++) {
    p.engine.setDisconnected(false);
    assert.equal(p.clock.tasks.size, 2);
    p.engine.setDisconnected(true);
    assert.equal(p.clock.tasks.size, 3);
    await flush();
    assert.equal(p.sent.length, 0);
  }
  p.engine.setDisconnected(false);
  await flush();
  assert.deepEqual(p.messages(), [dc.fin(0, 0)]);
  p.engine.stop();
});

test('Cancel penerima membuang data parsial dan mengabaikan sisa sesi saat retry', () => {
  const p = peer('receiver', 16385);
  p.engine.start();
  p.engine.receive(new ArrayBuffer(16384));
  p.engine.cancel();
  p.engine.cancel();
  p.engine.stop();
  p.engine.stop();
  const retry = peer('receiver', 16385);
  retry.engine.start();
  p.engine.receive(new ArrayBuffer(1));
  p.control(dc.fin(16385, 2));
  assert.deepEqual(p.result.errors, ['USER_CANCELLED']);
  assert.deepEqual(p.messages(), [dc.cancel()]);
  assert.equal(p.result.completed.length + p.clock.tasks.size, 0);
  retry.clock.advance(500);
  assert.equal(retry.result.metrics[0].bytesTransferred, 0);
  retry.engine.stop();
});

test('Channel tertutup saat membaca atau menunggu fin menghasilkan satu kegagalan', async () => {
  for (const role of ['sender', 'receiver']) {
    const p = peer(role, 1, { file: role === 'sender' ? new Blob(['a']) : null });
    p.engine.start();
    if (role === 'receiver') p.engine.receive(new ArrayBuffer(1));
    p.channel.readyState = 'closed';
    await flush();
    p.clock.advance(30000);
    p.control(dc.fin(1, 1));
    assert.deepEqual(p.result.errors, ['PEER_DISCONNECTED']);
    assert.equal(p.result.completed.length + p.clock.tasks.size, 0);
    assert.equal(p.sent.some(data => data instanceof ArrayBuffer), false);
  }
});

test('Gagal mengirim complete melepaskan URL dan tidak melaporkan sukses', t => {
  const create = t.mock.method(URL, 'createObjectURL');
  const p = peer('receiver', 0);
  p.channel.send = () => { throw Error(); };
  p.engine.start();
  p.control(dc.fin(0, 0));
  assert.equal(create.mock.callCount(), 1);
  assert.equal(resolveObjectURL(create.mock.calls[0].result), undefined);
  assert.deepEqual(p.result.errors, ['BUFFER_FAILED']);
  assert.equal(p.result.completed.length + p.clock.tasks.size, 0);
});

test('Penerima memeriksa batas efektif dan batas absolut sebelum alokasi', () => {
  for (const limit of [64, 512].map(n => n * 1024 ** 2)) {
    for (const size of [limit - 1, limit, limit + 1]) {
      const p = peer('receiver', size, { maxBytes: limit });
      p.engine.start();
      assert.deepEqual(p.result.errors, size > limit ? ['TOO_LARGE'] : []);
      p.engine.stop();
    }
  }
  const invalid = peer('receiver', 1, { maxBytes: NaN });
  invalid.engine.start();
  assert.deepEqual(invalid.result.errors, ['PROTOCOL_ERROR']);
});
