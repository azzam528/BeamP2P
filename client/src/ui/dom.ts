type AttrValue = string | number | boolean | null | undefined;
type Child = Node | string | null | undefined | false;

/**
 * Helper pembuat elemen DOM aman: semua teks selalu dipasang sebagai TextNode
 * (`document.createTextNode`) untuk mencegah injeksi HTML dari nama file / MIME.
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
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, String(value));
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
