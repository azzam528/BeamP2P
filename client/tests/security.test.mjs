import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { releaseDownload } from '../src/app/controller.ts';
import { MAX_CONTROL_MESSAGE_BYTES, MAX_FILENAME_BYTES, MAX_RECEIVER_MOBILE_BYTES } from '../src/config/protocol.ts';
import { createInitialState, sessionReducer } from '../src/session/reducer.ts';
import { isInvalidErrorFrame, parseDcControlMessage } from '../src/transfer/dcProtocol.ts';
import { sanitizeFilename, sanitizeMimeType } from '../src/transfer/metadata.ts';
import { parseWsServerMessage } from '../src/transport/wsProtocol.ts';
import { el } from '../src/ui/dom.ts';
import { icons } from '../src/ui/icons.ts';
import { buildJoinUrl, consumeJoinCodeFragment } from '../src/ui/utils/joinFragment.ts';
import { canOfferRealDownload, isSafeBlobDownloadUrl } from '../src/ui/utils/transferFormat.ts';
import { createActiveView } from '../src/ui/views/activeViews.ts';
import { createCompletedView, createTerminalErrorView } from '../src/ui/views/terminalViews.ts';

function collectSourceFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.js')) {
      results.push(fullPath);
    }
  }
  return results;
}

function installMinimalDom(origin = 'https://beam.example') {
  const prevDocument = globalThis.document;
  const prevWindow = globalThis.window;
  const prevNavigator = globalThis.navigator;

  class FakeNode {
    constructor(nodeType) {
      this.nodeType = nodeType;
      this.parentNode = null;
      this.childNodes = [];
    }
    appendChild(child) {
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const old of this.childNodes) old.parentNode = null;
      this.childNodes = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {}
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
      this.style = {};
      this.listeners = new Map();
      this.disabled = false;
    }
    get className() {
      return this.attributes.get('class') ?? '';
    }
    set className(val) {
      this.attributes.set('class', String(val));
    }
    get textContent() {
      return this.childNodes.map((c) => c.textContent).join('');
    }
    set textContent(val) {
      this.replaceChildren(new FakeText(val));
    }
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
      if (name === 'disabled') this.disabled = true;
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
    findAll(predicate, out = []) {
      for (const child of this.childNodes) {
        if (child.nodeType === 1) {
          if (predicate(child)) out.push(child);
          child.findAll(predicate, out);
        }
      }
      return out;
    }
  }

  const historyCalls = [];
  const fakeWindow = {
    location: {
      origin,
      pathname: '/',
      search: '',
      hash: '',
    },
    history: {
      replaceState: (_state, _title, url) => {
        historyCalls.push(url);
        fakeWindow.location.hash = '';
      },
    },
    matchMedia: () => ({ matches: false }),
    setTimeout,
    clearTimeout,
  };

  globalThis.document = {
    documentElement: new FakeElement('html'),
    body: new FakeElement('body'),
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag),
    createTextNode: (text) => new FakeText(text),
  };
  globalThis.window = fakeWindow;
  Object.defineProperty(globalThis, 'navigator', {
    value: { userAgent: 'Chrome/135.0', platform: 'Win32', maxTouchPoints: 0 },
    configurable: true,
    writable: true,
  });

  return {
    window: fakeWindow,
    historyCalls,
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

test('audit statis: client/src bebas dari sink DOM XSS, storage persisten, console log, dan telemetry', () => {
  const srcRoot = new URL('../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  const files = collectSourceFiles(srcRoot);
  assert.ok(files.length > 10);

  const forbiddenPatterns = [
    ['innerHTML', /\binnerHTML\b/],
    ['outerHTML', /\bouterHTML\b/],
    ['insertAdjacentHTML', /\binsertAdjacentHTML\b/],
    ['document.write', /\bdocument\.write\b/],
    ['eval()', /\beval\s*\(/],
    ['new Function', /\bnew\s+Function\b/],
    ['localStorage', /\blocalStorage\b/],
    ['sessionStorage', /\bsessionStorage\b/],
    ['indexedDB', /\bindexedDB\b/],
    ['document.cookie', /\bdocument\.cookie\b/],
    ['console.*', /\bconsole\.(?:log|warn|error|info|debug)\s*\(/],
    ['fetch()', /\bfetch\s*\(/],
    ['XMLHttpRequest', /\bXMLHttpRequest\b/],
    ['sendBeacon', /\bsendBeacon\b/],
  ];

  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    // Hapus komentar blok/baris agar catatan dokumentasi tidak memicu false positive.
    const stripped = content
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    const isThemeModule = file.replace(/\\/g, '/').endsWith('/src/ui/utils/theme.ts');
    for (const [label, regex] of forbiddenPatterns) {
      if (isThemeModule && label === 'localStorage') {
        // Phase 13: hanya preferensi tema ('day' | 'night') dengan satu kunci tetap yang diizinkan.
        assert.match(stripped, /const THEME_STORAGE_KEY = 'beamp2p-theme';/);
        assert.match(stripped, /return value === 'day' \|\| value === 'night';/);
        assert.equal(/localStorage\.(?:setItem|getItem)\s*\(\s*['"](?!beamp2p-theme['"])/.test(stripped), false);
        assert.equal(/\.clear\s*\(/.test(stripped), false);
        continue;
      }
      assert.equal(
        regex.test(stripped),
        false,
        `Pola terlarang ${label} ditemukan di ${file}`,
      );
    }
  }
});

test('el() dan icons.ts aman dari injeksi atribut event, URL berbahaya, dan innerHTML', (t) => {
  const dom = installMinimalDom();
  t.after(() => dom.restore());

  const anchor = el('a', {
    text: '<img src=x onerror=alert(1)>',
    attrs: {
      href: 'javascript:alert(1)',
      onclick: 'alert(1)',
      ONMOUSEOVER: 'alert(2)',
      'data-safe': 'ok',
    },
  });

  assert.equal(anchor.getAttribute('href'), null);
  assert.equal(anchor.getAttribute('onclick'), null);
  assert.equal(anchor.getAttribute('ONMOUSEOVER'), null);
  assert.equal(anchor.getAttribute('data-safe'), 'ok');
  assert.equal(anchor.textContent, '<img src=x onerror=alert(1)>');
  assert.equal(anchor.findAll((n) => n.tagName === 'IMG').length, 0);

  const dataHtmlAnchor = el('a', {
    attrs: { href: 'data:text/html,<script>alert(1)</script>' },
  });
  assert.equal(dataHtmlAnchor.getAttribute('href'), null);

  const validBlobAnchor = el('a', {
    attrs: { href: 'blob:https://beam.example/1234', download: 'aman.bin' },
  });
  assert.equal(validBlobAnchor.getAttribute('href'), 'blob:https://beam.example/1234');

  const icon = icons.shield('w-5 h-5');
  assert.equal(icon.tagName, 'SVG');
  assert.equal(icon.getAttribute('aria-hidden'), 'true');
  assert.ok(icon.childNodes.length >= 2);
});

test('view merender payload XSS pada nama file, MIME, dan error sebagai teks biasa', (t) => {
  const dom = installMinimalDom();
  t.after(() => dom.restore());

  const xssName = '"><img src=x onerror=alert(1)>.pdf';
  const xssMime = 'text/html"><script>alert(1)</script>';
  const xssError = '<script>alert("xss")</script>';

  const approvalState = {
    ...createInitialState(MAX_RECEIVER_MOBILE_BYTES, 'receiver', false),
    phase: 'waiting_approval',
    offeredFile: { name: xssName, size: 128, mime: xssMime },
  };
  const approvalView = createActiveView(approvalState, {
    onCancel: () => {},
    onMockPeerJoined: () => {},
    onApproveVerification: () => {},
    onRejectVerification: () => {},
    onAcceptFile: () => {},
    onDeclineFile: () => {},
    onCloseAccepted: () => {},
  });

  assert.equal(approvalView.findAll((n) => n.tagName === 'IMG').length, 0);
  assert.equal(approvalView.findAll((n) => n.tagName === 'SCRIPT').length, 0);
  // MIME berbahaya jatuh kembali ke application/octet-stream.
  assert.ok(approvalView.textContent.includes('application/octet-stream'));
  assert.ok(!approvalView.textContent.includes('<script>'));

  const errorState = {
    ...createInitialState(MAX_RECEIVER_MOBILE_BYTES, 'receiver', false),
    phase: 'error',
    outcomeCode: 'PROTOCOL_ERROR',
    outcomeMessage: xssError,
  };
  const errorView = createTerminalErrorView(errorState, {
    onReset: () => {},
    onMockSaveFile: () => {},
  });
  assert.equal(errorView.findAll((n) => n.tagName === 'SCRIPT').length, 0);
  assert.ok(errorView.textContent.includes(xssError));

  const completedState = {
    ...createInitialState(MAX_RECEIVER_MOBILE_BYTES, 'receiver', false),
    phase: 'completed',
    offeredFile: { name: xssName, size: 16, mime: xssMime },
    receivedFile: {
      name: xssName,
      size: 16,
      mime: 'application/octet-stream',
      downloadUrl: 'blob:https://beam.example/safe-uuid',
      isMock: false,
    },
    transfer: {
      bytesTransferred: 16,
      totalBytes: 16,
      bytesPerSecond: null,
      etaSeconds: null,
      awaitingConfirmation: false,
      reconnecting: false,
    },
  };
  const completedView = createCompletedView(completedState, {
    onReset: () => {},
    onMockSaveFile: () => {},
  });
  assert.equal(completedView.findAll((n) => n.tagName === 'IMG').length, 0);
  assert.equal(completedView.findAll((n) => n.tagName === 'SCRIPT').length, 0);
  assert.ok(!completedView.textContent.includes('<script>'));
});

test('sanitasi metadata menangani input non-string, bidi, path traversal, UTF-8 255 byte, dan MIME ketat', () => {
  assert.equal(sanitizeFilename(null), 'download.bin');
  assert.equal(sanitizeFilename(12345), 'download.bin');
  assert.equal(sanitizeFilename('..\\..\\system32\\cmd.exe'), 'cmd.exe');
  assert.equal(sanitizeFilename('laporan\u202Egpj.exe'), 'laporan_gpj.exe');
  assert.equal(sanitizeFilename('a\u2066b\u2069c.txt'), 'a_b_c.txt');
  assert.equal(sanitizeFilename('file\u0000name.txt'), 'file_name.txt');
  assert.equal(sanitizeFilename('.'), 'download.bin');
  assert.equal(sanitizeFilename('..'), 'download.bin');

  const multiByte = 'é'.repeat(200);
  const truncated = sanitizeFilename(multiByte);
  assert.ok(new TextEncoder().encode(truncated).byteLength <= MAX_FILENAME_BYTES);

  assert.equal(sanitizeMimeType(undefined), 'application/octet-stream');
  assert.equal(sanitizeMimeType('image/svg+xml'), 'image/svg+xml');
  assert.equal(sanitizeMimeType('application/vnd.ms-excel'), 'application/vnd.ms-excel');
  assert.equal(sanitizeMimeType('text/html"><script>'), 'application/octet-stream');
  assert.equal(sanitizeMimeType('text/plain;charset=utf-8'), 'application/octet-stream');
  assert.equal(sanitizeMimeType('a/b/c'), 'application/octet-stream');
  assert.equal(sanitizeMimeType('////'), 'application/octet-stream');
  assert.equal(sanitizeMimeType('text/plain\r\n'), 'text/plain');
  assert.equal(sanitizeMimeType('a/' + 'x'.repeat(126)), 'application/octet-stream');
});

test('isSafeBlobDownloadUrl memeriksa origin browser dan menolak URL berbahaya/bersarang', (t) => {
  const dom = installMinimalDom('https://beam.example');
  t.after(() => dom.restore());

  assert.equal(isSafeBlobDownloadUrl('blob:https://beam.example/550e8400-e29b'), true);
  assert.equal(isSafeBlobDownloadUrl('blob:https://evil.example/550e8400-e29b'), false);
  assert.equal(isSafeBlobDownloadUrl(' blob:https://beam.example/550e8400'), false);
  assert.equal(isSafeBlobDownloadUrl('blob:https://beam.example/550e8400 '), false);
  assert.equal(isSafeBlobDownloadUrl('blob:javascript:alert(1)'), false);
  assert.equal(isSafeBlobDownloadUrl('blob:data:text/html,hi'), false);
  assert.equal(isSafeBlobDownloadUrl('javascript:alert(1)'), false);
  assert.equal(isSafeBlobDownloadUrl('data:text/html,<script>alert(1)</script>'), false);

  const crossOriginState = {
    ...createInitialState(MAX_RECEIVER_MOBILE_BYTES, 'receiver', false),
    phase: 'completed',
    receivedFile: {
      name: 'ok.pdf',
      size: 10,
      mime: 'application/octet-stream',
      downloadUrl: 'blob:https://evil.example/fake',
      isMock: false,
    },
  };
  assert.equal(canOfferRealDownload(crossOriginState), false);

  // releaseDownload hanya mencabut URL blob valid non-mock.
  let revoked = 0;
  const origRevoke = URL.revokeObjectURL;
  URL.revokeObjectURL = () => {
    revoked += 1;
  };
  t.after(() => {
    URL.revokeObjectURL = origRevoke;
  });

  releaseDownload({ name: 'a', size: 1, mime: 'application/octet-stream', downloadUrl: 'javascript:alert(1)', isMock: false });
  releaseDownload({ name: 'a', size: 1, mime: 'application/octet-stream', downloadUrl: 'blob:https://evil.example/1', isMock: false });
  releaseDownload({ name: 'a', size: 1, mime: 'application/octet-stream', downloadUrl: 'blob:https://beam.example/1', isMock: true });
  assert.equal(revoked, 0);

  releaseDownload({ name: 'a', size: 1, mime: 'application/octet-stream', downloadUrl: 'blob:https://beam.example/1', isMock: false });
  assert.equal(revoked, 1);
});

test('validator runtime WebSocket & DataChannel menolak prototype pollution, oversize UTF-8, dan SDP kosong', () => {
  assert.equal(parseWsServerMessage('{"__proto__":{"polluted":true},"v":1,"type":"detached"}'), null);
  assert.equal(parseWsServerMessage('{"v":1,"type":"offer","sdp":"   \\r\\n  "}'), null);
  assert.equal(parseWsServerMessage('{"v":1,"type":"created","code":"042731","ttlSec":0}'), null);
  assert.equal(parseWsServerMessage('{"v":1,"type":"error","code":"CUSTOM_ERROR"}'), null);

  assert.equal(parseDcControlMessage('{"__proto__":{"polluted":true},"v":1,"type":"ack"}'), null);
  assert.equal(parseDcControlMessage('{"v":1,"type":"error","code":"UNKNOWN"}'), null);
  assert.equal(parseDcControlMessage('{"v":1,"type":"progress","bytes":-1}'), null);
  assert.equal(parseDcControlMessage('{"v":1,"type":"meta","name":"a.txt","size":10,"mime":"text/plain","chunkSize":1024}'), null);

  // Payload multi-byte UTF-8 < 4096 unit UTF-16 tetapi > 4096 byte UTF-8.
  const oversizeUtf8Error = JSON.stringify({
    v: 1,
    type: 'error',
    code: '🚀'.repeat(1100),
  });
  assert.ok(oversizeUtf8Error.length < MAX_CONTROL_MESSAGE_BYTES);
  assert.ok(new TextEncoder().encode(oversizeUtf8Error).byteLength > MAX_CONTROL_MESSAGE_BYTES);
  assert.equal(parseDcControlMessage(oversizeUtf8Error), null);
  assert.equal(isInvalidErrorFrame(oversizeUtf8Error), false);
});

test('reducer menolak transisi state tidak sah dan event terlambat setelah terminal state', () => {
  const idle = createInitialState(MAX_RECEIVER_MOBILE_BYTES, 'receiver', false);
  assert.equal(sessionReducer(idle, { type: 'ENTER_COMPLETED' }), idle);
  assert.equal(sessionReducer(idle, { type: 'ENTER_TRANSFERRING', totalBytes: 10 }), idle);
  assert.equal(sessionReducer(idle, { type: 'LOCK_APPROVAL_DECISION' }), idle);
  assert.equal(
    sessionReducer(idle, { type: 'ROOM_CREATED', roomCode: '042731', ttlSec: 300 }),
    idle,
  );
  assert.equal(
    sessionReducer(idle, {
      type: 'ENTER_HANDSHAKING',
      verificationCode: 'AAAA · BBBB',
      effectiveMaxBytes: 1024,
    }),
    idle,
  );

  // Terminal state `completed` tidak boleh tertimpa error/cancel terlambat.
  let s = idle;
  s = sessionReducer(s, { type: 'START_JOINING_RECEIVER', roomCode: '042731' });
  s = sessionReducer(s, { type: 'ENTER_CONNECTING', roomCode: '042731' });
  s = sessionReducer(s, {
    type: 'ENTER_HANDSHAKING',
    verificationCode: 'AAAA · BBBB',
    effectiveMaxBytes: 1024,
  });
  s = sessionReducer(s, {
    type: 'ENTER_WAITING_APPROVAL',
    offeredFile: { name: 'a.txt', size: 10, mime: 'text/plain' },
  });
  s = sessionReducer(s, { type: 'ENTER_TRANSFERRING', totalBytes: 10 });
  s = sessionReducer(s, { type: 'ENTER_COMPLETED' });
  assert.equal(s.phase, 'completed');

  const afterLateError = sessionReducer(s, {
    type: 'ENTER_ERROR',
    code: 'TIMEOUT',
    message: 'terlambat',
  });
  const afterLateCancel = sessionReducer(s, {
    type: 'ENTER_CANCELLED',
    code: 'USER_CANCELLED',
    message: 'terlambat',
  });
  assert.equal(afterLateError.phase, 'completed');
  assert.equal(afterLateCancel.phase, 'completed');
});

test('joinFragment membersihkan URL dan buildJoinUrl menolak kode ruang tidak valid', (t) => {
  const dom = installMinimalDom('https://beam.example');
  t.after(() => dom.restore());

  dom.window.location.hash = '#join=invalid';
  assert.equal(consumeJoinCodeFragment(), null);
  assert.deepEqual(dom.historyCalls, ['/']);

  dom.window.location.hash = '#join=042731';
  assert.equal(consumeJoinCodeFragment(), '042731');
  assert.deepEqual(dom.historyCalls, ['/', '/']);

  assert.equal(buildJoinUrl('042731'), 'https://beam.example/#join=042731');
  assert.throws(() => buildJoinUrl('12345'));
  assert.throws(() => buildJoinUrl('042731&x=1'));
});

test('client/index.html menetapkan meta CSP defensif dan no-referrer yang kompatibel dengan Vite', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<meta\s+name="referrer"\s+content="no-referrer"/i);
  assert.match(html, /default-src\s+'self'/);
  assert.match(html, /object-src\s+'none'/);
  assert.match(html, /base-uri\s+'none'/);
  assert.match(html, /form-action\s+'self'/);
  assert.match(html, /img-src\s+'self'\s+data:\s+blob:/);
  // frame-ancestors tidak berlaku di <meta> dan harus dikirim sebagai HTTP header.
  const cspMetaMatch = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i.exec(html);
  assert.ok(cspMetaMatch);
  assert.equal(cspMetaMatch[1].includes('frame-ancestors'), false);
});
