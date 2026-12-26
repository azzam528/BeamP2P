import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_RECEIVER_MOBILE_BYTES } from '../src/config/protocol.ts';
import { createInitialState } from '../src/session/reducer.ts';
import {
  canOfferRealDownload,
  formatReadableEta,
  getSafeDisplayFilename,
  isSafeBlobDownloadUrl,
  normalizeTransferMetrics,
  sanitizeByteValue,
  sanitizeEtaSeconds,
  sanitizeSpeedBytesPerSec,
} from '../src/ui/utils/transferFormat.ts';
import { createActiveView, getConnectingStageSteps } from '../src/ui/views/activeViews.ts';
import {
  createCompletedView,
  createTerminalErrorView,
  getOutcomeInfo,
} from '../src/ui/views/terminalViews.ts';
import {
  createTransferringView,
  resetTransferUiContinuity,
} from '../src/ui/views/transferView.ts';

/* -------------------------------------------------------------------------- */
/* Minimal zero-dependency fake DOM for testing UI view rendering in Node.js   */
/* -------------------------------------------------------------------------- */

function installFakeDom() {
  const prevDocument = globalThis.document;
  const prevWindow = globalThis.window;
  const prevNavigator = globalThis.navigator;

  class FakeNode {
    constructor(nodeType) {
      this.nodeType = nodeType;
      this.parentNode = null;
      this.childNodes = [];
    }
    get isConnected() {
      let curr = this;
      while (curr.parentNode) curr = curr.parentNode;
      return curr === fakeDocument.body || curr === fakeDocument.documentElement;
    }
    appendChild(child) {
      if (child.parentNode) {
        const idx = child.parentNode.childNodes.indexOf(child);
        if (idx >= 0) child.parentNode.childNodes.splice(idx, 1);
      }
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const old of this.childNodes) old.parentNode = null;
      this.childNodes = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.childNodes.indexOf(this);
      if (idx >= 0) this.parentNode.childNodes.splice(idx, 1);
      this.parentNode = null;
    }
  }

  class FakeText extends FakeNode {
    constructor(text) {
      super(3);
      this.data = String(text);
    }
    get textContent() {
      return this.data;
    }
    set textContent(v) {
      this.data = String(v);
    }
  }

  class FakeElement extends FakeNode {
    constructor(tagName) {
      super(1);
      this.tagName = String(tagName).toUpperCase();
      this.attributes = new Map();
      this.listeners = new Map();
      this.style = {};
      this.disabled = false;
      this._className = '';
    }
    get className() {
      return this._className;
    }
    set className(val) {
      this._className = String(val);
      this.attributes.set('class', this._className);
    }
    get classList() {
      const split = () => this._className.split(/\s+/).filter(Boolean);
      return {
        add: (...names) => {
          const set = new Set(split());
          for (const n of names) set.add(n);
          this.className = [...set].join(' ');
        },
        remove: (...names) => {
          const set = new Set(split());
          for (const n of names) set.delete(n);
          this.className = [...set].join(' ');
        },
        toggle: (name, force) => {
          const set = new Set(split());
          const shouldAdd = force !== undefined ? Boolean(force) : !set.has(name);
          if (shouldAdd) set.add(name);
          else set.delete(name);
          this.className = [...set].join(' ');
          return shouldAdd;
        },
        contains: (name) => split().includes(name),
      };
    }
    get textContent() {
      return this.childNodes.map((c) => c.textContent).join('');
    }
    set textContent(val) {
      this.replaceChildren(new FakeText(val));
    }
    set innerHTML(html) {
      // Icons use static SVG markup; parse only root tag name for testing.
      const match = /^<([a-zA-Z0-9]+)/.exec(String(html).trim());
      const child = new FakeElement(match ? match[1] : 'svg');
      child.rawMarkup = String(html);
      this.replaceChildren(child);
    }
    get firstElementChild() {
      return this.childNodes.find((c) => c.nodeType === 1) ?? null;
    }
    setAttribute(name, value) {
      const str = String(value);
      this.attributes.set(name, str);
      if (name === 'disabled') this.disabled = true;
      if (name === 'class') this._className = str;
    }
    getAttribute(name) {
      return this.attributes.has(name) ? this.attributes.get(name) : null;
    }
    hasAttribute(name) {
      return this.attributes.has(name);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    dispatchEvent(event) {
      const evt = {
        target: this,
        currentTarget: this,
        relatedTarget: null,
        preventDefault() {},
        ...event,
      };
      for (const fn of this.listeners.get(evt.type) ?? []) {
        fn(evt);
      }
      return true;
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click' });
    }
    focus() {
      fakeDocument.activeElement = this;
      this.dispatchEvent({ type: 'focus' });
    }
    blur(relatedTarget = null) {
      if (fakeDocument.activeElement === this) {
        fakeDocument.activeElement = fakeDocument.body;
      }
      this.dispatchEvent({ type: 'blur', relatedTarget });
    }
    findAll(predicate, out = []) {
      for (const child of this.childNodes) {
        if (child.nodeType === 1) {
          if (predicate(child)) out.push(child);
          child.findAll(predicate, out);
        }
      }
      return out;
    }
    findFirst(predicate) {
      for (const child of this.childNodes) {
        if (child.nodeType === 1) {
          if (predicate(child)) return child;
          const nested = child.findFirst(predicate);
          if (nested) return nested;
        }
      }
      return null;
    }
    byAttr(name, value) {
      return this.findFirst((el) =>
        value === undefined ? el.hasAttribute(name) : el.getAttribute(name) === String(value),
      );
    }
  }

  const fakeDocument = {
    documentElement: new FakeElement('html'),
    body: new FakeElement('body'),
    activeElement: null,
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag),
    createTextNode: (text) => new FakeText(text),
  };
  fakeDocument.documentElement.appendChild(fakeDocument.body);
  fakeDocument.activeElement = fakeDocument.body;

  const fakeWindow = {
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (cb) => {
      cb(0);
      return 1;
    },
    setTimeout,
    clearTimeout,
  };

  const fakeNavigator = {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/135.0',
    platform: 'Win32',
    maxTouchPoints: 0,
  };

  globalThis.document = fakeDocument;
  globalThis.window = fakeWindow;
  Object.defineProperty(globalThis, 'navigator', {
    value: fakeNavigator,
    configurable: true,
    writable: true,
  });

  return {
    document: fakeDocument,
    window: fakeWindow,
    setUserAgent(ua, platform = 'iPhone', maxTouchPoints = 5) {
      fakeNavigator.userAgent = ua;
      fakeNavigator.platform = platform;
      fakeNavigator.maxTouchPoints = maxTouchPoints;
    },
    restore() {
      globalThis.document = prevDocument;
      globalThis.window = prevWindow;
      Object.defineProperty(globalThis, 'navigator', {
        value: prevNavigator,
        configurable: true,
        writable: true,
      });
    },
  };
}

function makeState(overrides = {}) {
  return {
    ...createInitialState(MAX_RECEIVER_MOBILE_BYTES, overrides.role ?? 'sender', overrides.isMockMode ?? false),
    ...overrides,
  };
}

const noopActiveCallbacks = {
  onCancel: () => {},
  onMockPeerJoined: () => {},
  onApproveVerification: () => {},
  onRejectVerification: () => {},
  onAcceptFile: () => {},
  onDeclineFile: () => {},
  onCloseAccepted: () => {},
};

const noopTerminalCallbacks = {
  onReset: () => {},
  onMockSaveFile: () => {},
};

/* -------------------------------------------------------------------------- */
/* 1. Pure metric & URL formatting tests                                      */
/* -------------------------------------------------------------------------- */

test('sanitasi angka menolak NaN, Infinity, dan nilai negatif', () => {
  assert.equal(sanitizeByteValue(-10), 0);
  assert.equal(sanitizeByteValue(NaN), 0);
  assert.equal(sanitizeByteValue(Infinity), 0);
  assert.equal(sanitizeByteValue(12.9), 12);

  assert.equal(sanitizeSpeedBytesPerSec(null), null);
  assert.equal(sanitizeSpeedBytesPerSec(0), null);
  assert.equal(sanitizeSpeedBytesPerSec(-500), null);
  assert.equal(sanitizeSpeedBytesPerSec(Infinity), null);
  assert.equal(sanitizeSpeedBytesPerSec(2_000_000), 2_000_000);

  assert.equal(sanitizeEtaSeconds(null), null);
  assert.equal(sanitizeEtaSeconds(-1), null);
  assert.equal(sanitizeEtaSeconds(NaN), null);
  assert.equal(sanitizeEtaSeconds(Infinity), null);
  assert.equal(sanitizeEtaSeconds(0), 0);
});

test('formatReadableEta memformat durasi Bahasa Indonesia dan kasus khusus', () => {
  assert.equal(formatReadableEta(null), '—');
  assert.equal(formatReadableEta(NaN), '—');
  assert.equal(formatReadableEta(-3), '—');
  assert.equal(formatReadableEta(0), 'Kurang dari 1 detik');
  assert.equal(formatReadableEta(2.1), '3 detik');
  assert.equal(formatReadableEta(60), '1 menit');
  assert.equal(formatReadableEta(125), '2 menit 5 detik');
  assert.equal(formatReadableEta(3600), '1 jam');
  assert.equal(formatReadableEta(3660), '1 jam 1 menit');
});

test('normalizeTransferMetrics mengunci 99% saat aktif, menangani 0 byte, reconnect, dan awaitingConfirmation', () => {
  // Normal 50%
  const mid = normalizeTransferMetrics(
    makeState({
      phase: 'transferring',
      offeredFile: { name: 'a.bin', size: 1000, mime: 'application/octet-stream' },
      transfer: {
        bytesTransferred: 500,
        totalBytes: 1000,
        bytesPerSecond: 2_000_000,
        etaSeconds: 3,
        awaitingConfirmation: false,
        reconnecting: false,
      },
    }),
    false,
  );
  assert.equal(mid.percent, 50);
  assert.equal(mid.speedText, '2,00 MB/s');
  assert.equal(mid.etaText, '3 detik');
  assert.equal(mid.speedCaption, null);
  assert.equal(mid.etaCaption, null);

  // Full bytes while NOT completed -> capped at 99%
  const capped = normalizeTransferMetrics(
    makeState({
      phase: 'transferring',
      transfer: {
        bytesTransferred: 1200, // clamped to 1000
        totalBytes: 1000,
        bytesPerSecond: 2_000_000,
        etaSeconds: 0,
        awaitingConfirmation: true,
        reconnecting: false,
      },
    }),
    false,
  );
  assert.equal(capped.bytesTransferred, 1000);
  assert.equal(capped.percent, 99);
  assert.equal(capped.etaText, '—');
  assert.equal(capped.etaCaption, 'Menunggu konfirmasi');

  // Reconnecting hides speed and ETA honestly
  const reconnecting = normalizeTransferMetrics(
    makeState({
      phase: 'transferring',
      transfer: {
        bytesTransferred: 400,
        totalBytes: 1000,
        bytesPerSecond: 1_500_000,
        etaSeconds: 4,
        awaitingConfirmation: false,
        reconnecting: true,
      },
    }),
    false,
  );
  assert.equal(reconnecting.percent, 40);
  assert.equal(reconnecting.speedText, '—');
  assert.equal(reconnecting.etaText, '—');
  assert.equal(reconnecting.speedCaption, 'Dijeda sementara');
  assert.equal(reconnecting.etaCaption, 'Dijeda sementara');

  // 0-byte file stays 0% during transferring and becomes 100% when completed
  const zeroActive = normalizeTransferMetrics(
    makeState({
      phase: 'transferring',
      offeredFile: { name: 'kosong.txt', size: 0, mime: 'text/plain' },
      transfer: {
        bytesTransferred: 0,
        totalBytes: 0,
        bytesPerSecond: null,
        etaSeconds: null,
        awaitingConfirmation: false,
        reconnecting: false,
      },
    }),
    false,
  );
  assert.equal(zeroActive.isZeroByteFile, true);
  assert.equal(zeroActive.percent, 0);
  assert.equal(zeroActive.speedText, '—');
  assert.equal(zeroActive.etaText, '—');
  assert.equal(zeroActive.speedCaption, 'File kosong');

  const zeroDone = normalizeTransferMetrics(
    makeState({
      phase: 'completed',
      offeredFile: { name: 'kosong.txt', size: 0, mime: 'text/plain' },
      transfer: null,
    }),
    true,
  );
  assert.equal(zeroDone.percent, 100);
  assert.equal(zeroDone.speedCaption, null);

  // Null transfer metrics while transferring shows honest pending state
  const pending = normalizeTransferMetrics(
    makeState({
      phase: 'transferring',
      offeredFile: { name: 'a.bin', size: 2048, mime: 'application/octet-stream' },
      transfer: null,
    }),
    false,
  );
  assert.equal(pending.isMetricsPending, true);
  assert.equal(pending.percent, 0);
  assert.equal(pending.speedText, '—');
  assert.equal(pending.etaText, '—');
  assert.equal(pending.speedCaption, 'Menyiapkan...');
});

test('isSafeBlobDownloadUrl dan canOfferRealDownload menegakkan validasi ketat', () => {
  assert.equal(isSafeBlobDownloadUrl('blob:https://beam.example/1234'), true);
  assert.equal(isSafeBlobDownloadUrl('blob:'), false);
  assert.equal(isSafeBlobDownloadUrl('blob:invalid space'), false);
  assert.equal(isSafeBlobDownloadUrl('javascript:alert(1)'), false);
  assert.equal(isSafeBlobDownloadUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeBlobDownloadUrl('https://evil.example/file.bin'), false);
  assert.equal(isSafeBlobDownloadUrl(null), false);

  const validState = makeState({
    role: 'receiver',
    phase: 'completed',
    outcomeCode: null,
    transfer: {
      bytesTransferred: 1024,
      totalBytes: 1024,
      bytesPerSecond: null,
      etaSeconds: null,
      awaitingConfirmation: false,
      reconnecting: false,
    },
    receivedFile: {
      name: 'ok.pdf',
      size: 1024,
      mime: 'application/octet-stream',
      downloadUrl: 'blob:https://beam.example/abc-123',
      isMock: false,
    },
  });
  assert.equal(canOfferRealDownload(validState), true);

  // 0-byte completed real download is allowed
  const zeroValid = makeState({
    role: 'receiver',
    phase: 'completed',
    transfer: {
      bytesTransferred: 0,
      totalBytes: 0,
      bytesPerSecond: null,
      etaSeconds: null,
      awaitingConfirmation: false,
      reconnecting: false,
    },
    receivedFile: {
      name: 'empty.txt',
      size: 0,
      mime: 'application/octet-stream',
      downloadUrl: 'blob:https://beam.example/empty',
      isMock: false,
    },
  });
  assert.equal(canOfferRealDownload(zeroValid), true);

  // Rejected variations
  assert.equal(canOfferRealDownload({ ...validState, role: 'sender' }), false);
  assert.equal(canOfferRealDownload({ ...validState, phase: 'transferring' }), false);
  assert.equal(canOfferRealDownload({ ...validState, outcomeCode: 'TIMEOUT' }), false);
  assert.equal(
    canOfferRealDownload({
      ...validState,
      receivedFile: { ...validState.receivedFile, isMock: true },
    }),
    false,
  );
  assert.equal(
    canOfferRealDownload({
      ...validState,
      receivedFile: { ...validState.receivedFile, downloadUrl: 'data:text/plain,hi' },
    }),
    false,
  );
  assert.equal(
    canOfferRealDownload({
      ...validState,
      transfer: { ...validState.transfer, awaitingConfirmation: true },
    }),
    false,
  );
  assert.equal(
    canOfferRealDownload({
      ...validState,
      transfer: { ...validState.transfer, bytesTransferred: 512 },
    }),
    false,
  );
  assert.equal(
    getSafeDisplayFilename('../evil\u202Etxt.exe'),
    'evil_txt.exe',
  );
});

/* -------------------------------------------------------------------------- */
/* 2. Pure outcome & connection stage helpers                                 */
/* -------------------------------------------------------------------------- */

test('getOutcomeInfo menyediakan pesan Bahasa Indonesia dan tips pemulihan untuk seluruh kode hasil', () => {
  const allCodes = [
    'USER_CANCELLED',
    'USER_DECLINED',
    'VERIFICATION_MISMATCH',
    'ROOM_UNAVAILABLE',
    'ROOM_FULL',
    'ROOM_EXPIRED',
    'RATE_LIMITED',
    'SERVER_BUSY',
    'BAD_MESSAGE',
    'UNSUPPORTED_VERSION',
    'INVALID_STATE',
    'CONNECTION_FAILED',
    'PEER_DISCONNECTED',
    'TOO_LARGE',
    'SIZE_MISMATCH',
    'READ_FAILED',
    'BUFFER_FAILED',
    'TIMEOUT',
    'PROTOCOL_ERROR',
    'UNSUPPORTED_CHANNEL',
    'UNCONFIRMED_RECEIPT',
  ];

  for (const role of ['sender', 'receiver']) {
    for (const code of allCodes) {
      const info = getOutcomeInfo(
        makeState({ role, phase: code === 'USER_CANCELLED' ? 'cancelled' : 'error', outcomeCode: code }),
      );
      assert.ok(info.title.length > 0, `title kosong untuk ${role}:${code}`);
      assert.ok(info.fallbackMessage.length > 0, `fallback kosong untuk ${role}:${code}`);
      assert.ok(info.actionLabel.length > 0, `actionLabel kosong untuk ${role}:${code}`);
      assert.ok(Array.isArray(info.recoveryTips), `tips harus array untuk ${role}:${code}`);
    }
  }

  // Specific checks
  assert.equal(
    getOutcomeInfo(makeState({ phase: 'error', outcomeCode: 'TIMEOUT', outcomeMessage: 'Waktu verifikasi habis.' })).title,
    'Waktu verifikasi habis',
  );
  assert.equal(
    getOutcomeInfo(makeState({ phase: 'error', outcomeCode: 'TIMEOUT', outcomeMessage: 'Waktu persetujuan habis.' })).title,
    'Waktu persetujuan habis',
  );
  assert.equal(
    getOutcomeInfo(makeState({ role: 'sender', phase: 'error', outcomeCode: 'TOO_LARGE' })).actionLabel,
    'Kembali & pilih file',
  );
  assert.match(
    getOutcomeInfo(makeState({ role: 'sender', phase: 'cancelled', outcomeCode: 'USER_CANCELLED' })).fallbackMessage,
    /Anda atau perangkat lawan/,
  );
  assert.ok(
    getOutcomeInfo(makeState({ phase: 'error', outcomeCode: 'CONNECTION_FAILED' })).recoveryTips.length >= 2,
  );
  assert.ok(
    getOutcomeInfo(makeState({ phase: 'error', outcomeCode: 'PEER_DISCONNECTED' })).recoveryTips.length >= 1,
  );
});

test('getConnectingStageSteps hanya mengembalikan langkah dari state nyata', () => {
  assert.deepEqual(getConnectingStageSteps(null), []);
  assert.deepEqual(
    getConnectingStageSteps('peer_found').map((s) => s.status),
    ['active', 'pending', 'pending'],
  );
  assert.deepEqual(
    getConnectingStageSteps('connecting').map((s) => s.status),
    ['done', 'active', 'pending'],
  );
  assert.deepEqual(
    getConnectingStageSteps('negotiating').map((s) => s.status),
    ['done', 'active', 'pending'],
  );
  assert.deepEqual(
    getConnectingStageSteps('connected').map((s) => s.status),
    ['done', 'done', 'done'],
  );
});

/* -------------------------------------------------------------------------- */
/* 3. DOM rendering & interaction tests                                       */
/* -------------------------------------------------------------------------- */

test('transferView merender metrik akurat, menjaga fokus batal, dan mencegah klik ganda', async (t) => {
  const dom = installFakeDom();
  t.after(() => {
    resetTransferUiContinuity();
    dom.restore();
  });

  const longName = 'a'.repeat(120) + '.tar.gz';
  let cancelCount = 0;

  const firstState = makeState({
    generationId: 10,
    role: 'sender',
    phase: 'transferring',
    offeredFile: { name: longName, size: 10_485_760, mime: 'application/gzip' },
    transfer: {
      bytesTransferred: 5_242_880,
      totalBytes: 10_485_760,
      bytesPerSecond: 2_500_000,
      etaSeconds: 3,
      awaitingConfirmation: false,
      reconnecting: false,
    },
  });

  const view1 = createTransferringView(firstState, {
    ...noopActiveCallbacks,
    onCancel: () => {
      cancelCount += 1;
    },
  });
  dom.document.body.replaceChildren(view1);

  assert.equal(view1.byAttr('data-transfer-percent').textContent, '50%');
  assert.equal(view1.byAttr('data-transfer-speed').textContent, '2,50 MB/s');
  assert.equal(view1.byAttr('data-transfer-eta').textContent, '3 detik');
  assert.equal(view1.byAttr('data-transfer-filename').textContent, longName);
  assert.equal(view1.byAttr('role', 'progressbar').getAttribute('aria-valuenow'), '50');
  assert.equal(view1.byAttr('data-connection-status').getAttribute('data-connection-status'), 'connected');

  // Simulate keyboard focus on Cancel button, then full DOM re-render (blur with relatedTarget === null)
  const cancelBtn1 = view1.byAttr('data-transfer-cancel');
  cancelBtn1.focus();
  cancelBtn1.blur(null);

  const reconnectingState = makeState({
    generationId: 10,
    role: 'sender',
    phase: 'transferring',
    offeredFile: { name: longName, size: 10_485_760, mime: 'application/gzip' },
    transfer: {
      bytesTransferred: 5_242_880,
      totalBytes: 10_485_760,
      bytesPerSecond: 2_500_000,
      etaSeconds: 3,
      awaitingConfirmation: false,
      reconnecting: true,
    },
  });

  const view2 = createTransferringView(reconnectingState, {
    ...noopActiveCallbacks,
    onCancel: () => {
      cancelCount += 1;
    },
  });
  dom.document.body.replaceChildren(view2);
  await Promise.resolve(); // flush queueMicrotask for focus restoration

  const cancelBtn2 = view2.byAttr('data-transfer-cancel');
  assert.equal(dom.document.activeElement, cancelBtn2);
  assert.equal(view2.byAttr('data-connection-status').getAttribute('data-connection-status'), 'reconnecting');
  assert.equal(view2.byAttr('data-transfer-banner').getAttribute('role'), 'status');
  assert.equal(view2.byAttr('data-transfer-speed').textContent, '—');
  assert.equal(view2.byAttr('data-transfer-eta').textContent, '—');

  // Repeated reconnecting update should NOT re-announce role="status"
  const view3 = createTransferringView(reconnectingState, {
    ...noopActiveCallbacks,
    onCancel: () => {
      cancelCount += 1;
    },
  });
  dom.document.body.replaceChildren(view3);
  assert.equal(view3.byAttr('data-transfer-banner').getAttribute('role'), null);

  // Double-click guard on cancel button
  const cancelBtn3 = view3.byAttr('data-transfer-cancel');
  cancelBtn3.click();
  cancelBtn3.click();
  assert.equal(cancelCount, 1);
  assert.equal(cancelBtn3.disabled, true);
  assert.equal(cancelBtn3.getAttribute('aria-busy'), 'true');
});

test('completedView membedakan sender vs receiver, real download vs mock, dan menjaga guard URL', (t) => {
  const dom = installFakeDom();
  t.after(() => dom.restore());

  // 1. Sender completed
  let sendAgainCount = 0;
  const senderView = createCompletedView(
    makeState({
      role: 'sender',
      phase: 'completed',
      offeredFile: { name: 'doc.pdf', size: 2048, mime: 'application/pdf' },
    }),
    {
      ...noopTerminalCallbacks,
      onReset: () => {
        sendAgainCount += 1;
      },
    },
  );
  assert.equal(senderView.getAttribute('data-completed-view'), 'sender');
  assert.equal(senderView.byAttr('data-completed-role-badge').textContent, 'Pengirim · Terkonfirmasi');
  assert.equal(senderView.byAttr('data-real-download-link'), null);
  const sendAgainBtn = senderView.byAttr('data-send-again-button');
  sendAgainBtn.click();
  sendAgainBtn.click();
  assert.equal(sendAgainCount, 1);
  assert.equal(sendAgainBtn.disabled, true);

  // 2. Receiver real download (with Safari iOS guidance)
  dom.setUserAgent(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
  );
  let finishCount = 0;
  const receiverReal = createCompletedView(
    makeState({
      role: 'receiver',
      phase: 'completed',
      offeredFile: { name: 'foto.jpg', size: 1024, mime: 'image/jpeg' },
      receivedFile: {
        name: 'foto.jpg',
        size: 1024,
        mime: 'application/octet-stream',
        downloadUrl: 'blob:https://beam.example/uuid-1',
        isMock: false,
      },
      transfer: {
        bytesTransferred: 1024,
        totalBytes: 1024,
        bytesPerSecond: null,
        etaSeconds: null,
        awaitingConfirmation: false,
        reconnecting: false,
      },
    }),
    {
      ...noopTerminalCallbacks,
      onReset: () => {
        finishCount += 1;
      },
    },
  );
  assert.equal(receiverReal.getAttribute('data-completed-view'), 'receiver');
  assert.equal(receiverReal.byAttr('data-completed-role-badge').textContent, 'Penerima · Siap disimpan');
  const dlLink = receiverReal.byAttr('data-real-download-link');
  assert.equal(dlLink.tagName, 'A');
  assert.equal(dlLink.getAttribute('href'), 'blob:https://beam.example/uuid-1');
  assert.equal(dlLink.getAttribute('download'), 'foto.jpg');
  assert.ok(receiverReal.byAttr('data-ios-safari-guidance'));
  assert.match(receiverReal.textContent, /Klaim tipe pengirim: image\/jpeg/);
  assert.match(receiverReal.textContent, /application\/octet-stream/);

  // Real download stays re-clickable
  dlLink.click();
  dlLink.click();
  assert.equal(dlLink.disabled, false);

  // Finish button guards against double clicks
  const finishBtn = receiverReal.byAttr('data-finish-button');
  finishBtn.click();
  finishBtn.click();
  assert.equal(finishCount, 1);

  // 3. Receiver mock download
  const receiverMock = createCompletedView(
    makeState({
      role: 'receiver',
      phase: 'completed',
      isMockMode: true,
      receivedFile: {
        name: 'demo.pdf',
        size: 0,
        mime: 'application/pdf',
        downloadUrl: null,
        isMock: true,
      },
    }),
    noopTerminalCallbacks,
  );
  assert.equal(receiverMock.byAttr('data-real-download-link'), null);
  assert.ok(receiverMock.byAttr('data-mock-download-button'));
  assert.match(receiverMock.textContent, /File kosong/);
  assert.match(receiverMock.textContent, /Simulasi lokal/);

  // 4. Receiver real mode with missing URL -> warning guard, NO fake link
  const receiverMissing = createCompletedView(
    makeState({
      role: 'receiver',
      phase: 'completed',
      isMockMode: false,
      receivedFile: null,
    }),
    noopTerminalCallbacks,
  );
  assert.equal(receiverMissing.byAttr('data-real-download-link'), null);
  assert.equal(receiverMissing.byAttr('data-mock-download-button'), null);
  assert.ok(receiverMissing.byAttr('data-download-unavailable'));
});

test('terminalErrorView dan connectingView menerapkan ARIA, tips pemulihan, dan stage nyata', (t) => {
  const dom = installFakeDom();
  t.after(() => dom.restore());

  let resetCount = 0;
  const errView = createTerminalErrorView(
    makeState({
      role: 'sender',
      phase: 'error',
      outcomeCode: 'TOO_LARGE',
      selectedFile: { name: '../bigfile.zip', size: 100_000_000, mime: 'application/zip' },
    }),
    {
      ...noopTerminalCallbacks,
      onReset: () => {
        resetCount += 1;
      },
    },
  );
  assert.equal(errView.getAttribute('role'), 'alert');
  assert.ok(errView.byAttr('data-recovery-tips'));
  assert.match(errView.textContent, /bigfile\.zip/);
  assert.ok(!errView.textContent.includes('../bigfile.zip'));
  assert.match(errView.textContent, /memilih file lebih kecil/);

  const actionBtn = errView.findFirst((el) => el.tagName === 'BUTTON');
  actionBtn.click();
  actionBtn.click();
  assert.equal(resetCount, 1);

  const cancelView = createTerminalErrorView(
    makeState({
      role: 'receiver',
      phase: 'cancelled',
      outcomeCode: 'USER_CANCELLED',
    }),
    noopTerminalCallbacks,
  );
  assert.equal(cancelView.getAttribute('role'), 'status');

  // Connecting view shows stages in real mode, hides in mock mode
  const connReal = createActiveView(
    makeState({
      phase: 'connecting',
      roomCode: '042731',
      connectionStage: 'negotiating',
      isMockMode: false,
    }),
    noopActiveCallbacks,
  );
  assert.ok(connReal.byAttr('data-connection-stages'));
  assert.equal(
    connReal.findFirst((el) => el.getAttribute('data-stage-id') === 'negotiation').getAttribute('data-stage-status'),
    'active',
  );

  const connMock = createActiveView(
    makeState({
      phase: 'connecting',
      roomCode: '042731',
      connectionStage: null,
      isMockMode: true,
    }),
    noopActiveCallbacks,
  );
  assert.equal(connMock.byAttr('data-connection-stages'), null);
});
