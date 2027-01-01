import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_RECEIVER_MOBILE_BYTES } from '../src/config/protocol.ts';
import { createInitialState } from '../src/session/reducer.ts';
import { createHeader, GITHUB_REPO_URL } from '../src/ui/components/header.ts';
import { createHelpDialog } from '../src/ui/components/helpDialog.ts';
import { createLandscape, resolveSceneMood } from '../src/ui/components/landscape.ts';
import { createWindowFrame } from '../src/ui/components/windowFrame.ts';
import { icons } from '../src/ui/icons.ts';
import { renderPixelSprite } from '../src/ui/pixelArt/sprite.ts';
import {
  createCrtComputerSprite,
  createPixelFolderSprite,
  createWingedEnvelopeLogo,
} from '../src/ui/pixelArt/sprites.ts';
import {
  applyTheme,
  readStoredTheme,
  resolveInitialTheme,
  saveTheme,
  toggleTheme,
} from '../src/ui/utils/theme.ts';

function installFakeDom(options = {}) {
  const prevDocument = globalThis.document;
  const prevWindow = globalThis.window;
  const storageMap = new Map(Object.entries(options.initialStorage ?? {}));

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
      this.listeners = new Map();
      this.style = {
        setProperty(k, v) {
          this[k] = String(v);
        },
      };
      this.open = false;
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
      if (name === 'open') this.open = true;
    }
    getAttribute(name) {
      return this.attributes.has(name) ? this.attributes.get(name) : null;
    }
    removeAttribute(name) {
      this.attributes.delete(name);
      if (name === 'open') this.open = false;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    focus() {
      fakeDocument.activeElement = this;
    }
    showModal() {
      this.open = true;
      this.attributes.set('open', '');
    }
    close() {
      this.open = false;
      this.attributes.delete('open');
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
  }

  const fakeDocument = {
    documentElement: new FakeElement('html'),
    body: new FakeElement('body'),
    activeElement: null,
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag),
    createTextNode: (text) => new FakeText(text),
  };

  const fakeWindow = {
    localStorage: {
      getItem: (key) => (storageMap.has(key) ? storageMap.get(key) : null),
      setItem: (key, val) => storageMap.set(key, String(val)),
      removeItem: (key) => storageMap.delete(key),
    },
    matchMedia: () => ({ matches: Boolean(options.prefersDark) }),
  };

  globalThis.document = fakeDocument;
  globalThis.window = fakeWindow;

  return {
    document: fakeDocument,
    storageMap,
    restore() {
      globalThis.document = prevDocument;
      globalThis.window = prevWindow;
    },
  };
}

test('theme helper hanya menyimpan nilai valid day/night pada kunci beamp2p-theme', (t) => {
  const dom = installFakeDom();
  t.after(() => dom.restore());

  assert.equal(resolveInitialTheme(), 'day');

  saveTheme('night');
  assert.equal(dom.storageMap.get('beamp2p-theme'), 'night');
  assert.equal(dom.storageMap.size, 1);
  assert.equal(dom.document.documentElement.getAttribute('data-theme'), 'night');

  const next = toggleTheme('night');
  assert.equal(next, 'day');
  assert.equal(dom.storageMap.get('beamp2p-theme'), 'day');

  // Nilai korup/asing diabaikan dengan aman.
  dom.storageMap.set('beamp2p-theme', 'invalid-value');
  assert.equal(readStoredTheme(), null);
  applyTheme('day');
  assert.equal(dom.document.documentElement.getAttribute('data-theme'), 'day');
});

test('theme helper menghormati prefers-color-scheme saat belum ada preferensi tersimpan', (t) => {
  const dom = installFakeDom({ prefersDark: true });
  t.after(() => dom.restore());
  assert.equal(resolveInitialTheme(), 'night');
});

test('pixel sprite renderer membangun SVG crispEdges dengan RLE tanpa innerHTML', (t) => {
  const dom = installFakeDom();
  t.after(() => dom.restore());

  const svg = renderPixelSprite(
    ['KK..', '.YY.'],
    { K: '#171B4B', Y: '#FFD54A' },
    { className: 'pixel-art' },
  );
  assert.equal(svg.tagName, 'SVG');
  assert.equal(svg.getAttribute('viewBox'), '0 0 4 2');
  assert.equal(svg.getAttribute('shape-rendering'), 'crispEdges');
  assert.equal(svg.getAttribute('aria-hidden'), 'true');
  // Baris 1 "KK" digabung jadi 1 rect, baris 2 "YY" jadi 1 rect.
  assert.equal(svg.childNodes.length, 2);

  assert.equal(createWingedEnvelopeLogo().tagName, 'SVG');
  assert.equal(createPixelFolderSprite('closed').tagName, 'SVG');
  assert.equal(createPixelFolderSprite('open').tagName, 'SVG');
  assert.equal(createCrtComputerSprite('completed').tagName, 'SVG');
  assert.equal(icons.sun().tagName, 'SVG');
  assert.equal(icons.moon().tagName, 'SVG');
  assert.equal(icons.floppyDisk().tagName, 'SVG');
});

test('header menautkan ke repo GitHub yang tepat dan menyediakan tombol bantuan serta tema', (t) => {
  const dom = installFakeDom();
  t.after(() => dom.restore());

  let helpOpened = 0;
  let themeToggled = 0;
  const header = createHeader(() => {}, {
    theme: 'day',
    onOpenHelp: () => {
      helpOpened += 1;
    },
    onToggleTheme: () => {
      themeToggled += 1;
    },
  });

  const ghLink = header.findFirst((n) => n.tagName === 'A');
  assert.ok(ghLink);
  assert.equal(ghLink.getAttribute('href'), 'https://github.com/zamabd/BeamP2P');
  assert.equal(GITHUB_REPO_URL, 'https://github.com/zamabd/BeamP2P');
  assert.equal(ghLink.getAttribute('rel'), 'noopener noreferrer');

  const helpBtn = header.findFirst((n) => n.getAttribute('data-open-help') === 'true');
  const themeBtn = header.findFirst((n) => n.getAttribute('data-theme-toggle') === 'true');
  assert.ok(helpBtn);
  assert.ok(themeBtn);
  assert.equal(themeBtn.getAttribute('aria-pressed'), 'false');

  for (const fn of helpBtn.listeners.get('click') ?? []) fn({});
  for (const fn of themeBtn.listeners.get('click') ?? []) fn({});
  assert.equal(helpOpened, 1);
  assert.equal(themeToggled, 1);
});

test('windowFrame tidak memiliki tombol window control palsu', (t) => {
  const dom = installFakeDom();
  t.after(() => dom.restore());

  const frame = createWindowFrame({ phase: 'idle', isMockMode: false });
  assert.equal(frame.getAttribute('aria-label'), 'Area transfer file BeamP2P');
  assert.ok(frame.textContent.includes('BeamP2P.exe'));
  assert.ok(frame.textContent.includes('Langsung antarperangkat'));
  assert.equal(frame.findAll((n) => n.tagName === 'BUTTON').length, 0);
});

test('helpDialog dapat dibuka dan ditutup dengan semantik dialog', (t) => {
  const dom = installFakeDom();
  t.after(() => dom.restore());

  const help = createHelpDialog();
  assert.equal(help.element.tagName, 'DIALOG');
  assert.equal(help.element.open, false);

  help.open();
  assert.equal(help.element.open, true);
  assert.ok(help.element.textContent.includes('Cara mengirim file di BeamP2P'));

  help.close();
  assert.equal(help.element.open, false);
});

test('landscape memperbarui ekspresi CRT berdasarkan state tanpa membuat ulang root', (t) => {
  const dom = installFakeDom();
  t.after(() => dom.restore());

  const scene = createLandscape();
  assert.equal(scene.element.getAttribute('aria-hidden'), 'true');

  const base = createInitialState(MAX_RECEIVER_MOBILE_BYTES, 'sender', false);
  scene.update({ ...base, phase: 'idle' });
  assert.equal(scene.element.getAttribute('data-scene-mood'), 'idle');

  scene.update({ ...base, phase: 'transferring' });
  assert.equal(scene.element.getAttribute('data-scene-mood'), 'transferring');
  assert.equal(scene.element.getAttribute('data-scene-reconnecting'), 'false');

  scene.update({
    ...base,
    phase: 'completed',
  });
  assert.equal(resolveSceneMood({ ...base, phase: 'completed' }), 'completed');
  assert.equal(scene.element.getAttribute('data-scene-mood'), 'completed');
});
