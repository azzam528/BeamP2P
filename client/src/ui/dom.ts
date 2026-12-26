type AttrValue = string | number | boolean | null | undefined;
type Child = Node | string | null | undefined | false;

const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href']);
const UNSAFE_URL_SCHEME = /^\s*(?:(?:javascript|vbscript)\s*:|data\s*:\s*text\/html\b)/i;

function isSafeAttribute(key: string, value: string): boolean {
  const normalizedKey = key.toLowerCase();
  if (normalizedKey.startsWith('on')) {
    return false;
  }
  if (URL_ATTRS.has(normalizedKey) && UNSAFE_URL_SCHEME.test(value)) {
    return false;
  }
  return true;
}

/**
 * Helper pembuat elemen DOM aman: semua teks selalu dipasang sebagai TextNode
 * (`document.createTextNode`) untuk mencegah injeksi HTML dari nama file / MIME.
 * Atribut event inline (`on*`) dan skema URL berbahaya juga ditolak secara defensif.
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options?: {
    className?: string;
    text?: string;
    attrs?: Record<string, AttrValue>;
    on?: Partial<{
      [E in keyof HTMLElementEventMap]: (event: HTMLElementEventMap[E]) => void;
    }>;
  },
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options?.className) {
    node.className = options.className;
  }
  if (options?.text !== undefined) {
    node.textContent = options.text;
  }
  if (options?.attrs) {
    for (const [key, value] of Object.entries(options.attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (value === true) {
        if (!isSafeAttribute(key, '')) continue;
        node.setAttribute(key, '');
      } else {
        const stringValue = String(value);
        if (!isSafeAttribute(key, stringValue)) continue;
        node.setAttribute(key, stringValue);
      }
    }
  }
  if (options?.on) {
    for (const [event, handler] of Object.entries(options.on)) {
      if (typeof handler === 'function') {
        node.addEventListener(event, handler as EventListener);
      }
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string') {
      node.appendChild(document.createTextNode(child));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

export function clear(node: HTMLElement): void {
  node.replaceChildren();
}
