const SVG_NS = 'http://www.w3.org/2000/svg';

export type PixelPalette = Readonly<Record<string, string>>;

/**
 * Mengubah matriks karakter menjadi SVG pixel-art tajam (`shape-rendering="crispEdges"`)
 * menggunakan `document.createElementNS` (tanpa `innerHTML`, aman untuk CSP ketat).
 * Baris dengan piksel berurutan berwarna sama digabung secara horizontal (RLE)
 * agar jumlah node `<rect>` tetap sangat kecil dan efisien.
 */
export function renderPixelSprite(
  rows: ReadonlyArray<string>,
  palette: PixelPalette,
  options?: {
    className?: string;
    role?: string;
    ariaLabel?: string;
    flipX?: boolean;
  },
): SVGElement {
  const height = rows.length;
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('xmlns', SVG_NS);
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

  if (options?.className) {
    svg.setAttribute('class', options.className);
  }
  if (options?.ariaLabel) {
    svg.setAttribute('role', options.role ?? 'img');
    svg.setAttribute('aria-label', options.ariaLabel);
  } else {
    svg.setAttribute('aria-hidden', 'true');
  }

  const group = options?.flipX ? document.createElementNS(SVG_NS, 'g') : svg;
  if (options?.flipX && group !== svg) {
    group.setAttribute('transform', `translate(${width}, 0) scale(-1, 1)`);
    svg.appendChild(group);
  }

  for (let y = 0; y < height; y++) {
    const row = rows[y] ?? '';
    let x = 0;
    while (x < row.length) {
      const ch = row[x]!;
      const color = ch === '.' || ch === ' ' ? undefined : palette[ch];
      if (!color) {
        x += 1;
        continue;
      }
      let run = 1;
      while (x + run < row.length && row[x + run] === ch) {
        run += 1;
      }
      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('x', String(x));
      rect.setAttribute('y', String(y));
      rect.setAttribute('width', String(run));
      rect.setAttribute('height', '1');
      rect.setAttribute('fill', color);
      group.appendChild(rect);
      x += run;
    }
  }

  return svg;
}

export function svgEl(
  tag: string,
  attrs?: Readonly<Record<string, string | number>>,
  ...children: SVGElement[]
): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of children) {
    node.appendChild(child);
  }
  return node;
}
