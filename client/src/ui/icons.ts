const SVG_NS = 'http://www.w3.org/2000/svg';

type SvgShapeSpec =
  | readonly ['path', string]
  | readonly ['circle', string, string, string, string?, string?]
  | readonly ['rect', string, string, string, string, string?];

/**
 * Membangun ikon SVG statis menggunakan `createElementNS` (tanpa `innerHTML`)
 * agar nol sink HTML di seluruh `client/src/` dan tetap kompatibel dengan
 * CSP ketat `default-src 'self'` maupun Trusted Types.
 */
function svgIcon(
  shapes: ReadonlyArray<SvgShapeSpec>,
  className = 'w-5 h-5',
  strokeWidth = 1.75,
): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('xmlns', SVG_NS);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', String(strokeWidth));
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');

  for (const spec of shapes) {
    const node = document.createElementNS(SVG_NS, spec[0]);
    if (spec[0] === 'path') {
      node.setAttribute('d', spec[1]);
    } else if (spec[0] === 'circle') {
      node.setAttribute('cx', spec[1]);
      node.setAttribute('cy', spec[2]);
      node.setAttribute('r', spec[3]);
      if (spec[4]) node.setAttribute('fill', spec[4]);
      if (spec[5]) node.setAttribute('stroke', spec[5]);
    } else {
      node.setAttribute('width', spec[1]);
      node.setAttribute('height', spec[2]);
      node.setAttribute('x', spec[3]);
      node.setAttribute('y', spec[4]);
      if (spec[5]) node.setAttribute('rx', spec[5]);
    }
    svg.appendChild(node);
  }

  return svg;
}

export const icons = {
  brand: (className = 'w-5 h-5') =>
    svgIcon(
      [
        ['path', 'M5 17 17 5'],
        ['path', 'M10 5h7v7'],
        ['circle', '6.5', '17.5', '2.5', 'currentColor', 'none'],
        ['path', 'M14 14l5 5'],
      ],
      className,
      2.1,
    ),
  upload: (className = 'w-5 h-5') =>
    svgIcon(
      [
        ['path', 'M12 16V4'],
        ['path', 'm7 9 5-5 5 5'],
        ['path', 'M4 17v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1'],
      ],
      className,
    ),
  download: (className = 'w-5 h-5') =>
    svgIcon(
      [
        ['path', 'M12 4v12'],
        ['path', 'm7 11 5 5 5-5'],
        ['path', 'M4 17v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1'],
      ],
      className,
    ),
  file: (className = 'w-5 h-5') =>
    svgIcon(
      [
        ['path', 'M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2Z'],
        ['path', 'M14 2v6h6'],
      ],
      className,
    ),
  close: (className = 'w-4 h-4') =>
    svgIcon(
      [
        ['path', 'M18 6 6 18'],
        ['path', 'm6 6 12 12'],
      ],
      className,
      2,
    ),
  copy: (className = 'w-4 h-4') =>
    svgIcon(
      [
        ['rect', '13', '13', '9', '9', '2'],
        ['path', 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1'],
      ],
      className,
    ),
  check: (className = 'w-5 h-5') =>
    svgIcon([['path', 'M20 6 9 17l-5-5']], className, 2.2),
  shield: (className = 'w-5 h-5') =>
    svgIcon(
      [
        ['path', 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z'],
        ['path', 'm9 12 2 2 4-4'],
      ],
      className,
    ),
  alert: (className = 'w-5 h-5') =>
    svgIcon(
      [
        ['path', 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z'],
        ['path', 'M12 9v4'],
        ['path', 'M12 17h.01'],
      ],
      className,
    ),
  clock: (className = 'w-4 h-4') =>
    svgIcon(
      [
        ['circle', '12', '12', '10'],
        ['path', 'M12 6v6l4 2'],
      ],
      className,
    ),
  info: (className = 'w-4 h-4') =>
    svgIcon(
      [
        ['circle', '12', '12', '10'],
        ['path', 'M12 16v-4'],
        ['path', 'M12 8h.01'],
      ],
      className,
    ),
  lock: (className = 'w-3.5 h-3.5') =>
    svgIcon(
      [
        ['rect', '18', '11', '3', '11', '2'],
        ['path', 'M7 11V7a5 5 0 0 1 10 0v4'],
      ],
      className,
    ),
  arrowRight: (className = 'w-4 h-4') =>
    svgIcon(
      [
        ['path', 'M5 12h14'],
        ['path', 'm12 5 7 7-7 7'],
      ],
      className,
      2,
    ),
  chevronDown: (className = 'w-4 h-4') =>
    svgIcon([['path', 'm6 9 6 6 6-6']], className, 2),
  wifiOff: (className = 'w-5 h-5') =>
    svgIcon(
      [
        ['path', 'M2 2 22 22'],
        ['path', 'M8.5 16.5a5 5 0 0 1 7 0'],
        ['path', 'M5 12.859a10 10 0 0 1 5.17-2.69'],
        ['path', 'M19 12.859a10 10 0 0 0-2.007-1.523'],
        ['path', 'M2 8.82a15 15 0 0 1 4.177-2.643'],
        ['path', 'M22 8.82a15 15 0 0 0-11.288-3.764'],
      ],
      className,
    ),
  loader: (className = 'w-5 h-5') =>
    svgIcon([['path', 'M21 12a9 9 0 1 1-6.219-8.56']], className, 2.2),
  sliders: (className = 'w-3.5 h-3.5') =>
    svgIcon(
      [
        ['path', 'M4 21v-7'],
        ['path', 'M4 10V3'],
        ['path', 'M12 21v-9'],
        ['path', 'M12 8V3'],
        ['path', 'M20 21v-5'],
        ['path', 'M20 12V3'],
        ['path', 'M1 14h6'],
        ['path', 'M9 8h6'],
        ['path', 'M17 16h6'],
      ],
      className,
      2,
    ),
  sendArrow: (className = 'w-4 h-4') =>
    svgIcon(
      [
        ['path', 'm22 2-7 20-4-9-9-4Z'],
        ['path', 'M22 2 11 13'],
      ],
      className,
    ),
  inboxArrow: (className = 'w-4 h-4') =>
    svgIcon(
      [
        ['path', 'M12 3v12'],
        ['path', 'm7 10 5 5 5-5'],
        ['path', 'M5 20h14'],
      ],
      className,
      2,
    ),
  refresh: (className = 'w-4 h-4') =>
    svgIcon(
      [
        ['path', 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8'],
        ['path', 'M21 3v5h-5'],
        ['path', 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16'],
        ['path', 'M8 16H3v5'],
      ],
      className,
      2,
    ),
  users: (className = 'w-5 h-5') =>
    svgIcon(
      [
        ['path', 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2'],
        ['circle', '9', '7', '4'],
        ['path', 'M22 21v-2a4 4 0 0 0-3-3.87'],
        ['path', 'M16 3.13a4 4 0 0 1 0 7.75'],
      ],
      className,
    ),
  link: (className = 'w-4 h-4') =>
    svgIcon(
      [
        ['path', 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71'],
        ['path', 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'],
      ],
      className,
      2,
    ),
  serverOff: (className = 'w-5 h-5') =>
    svgIcon(
      [
        ['path', 'M7 2h13a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-5'],
        ['path', 'M10 10 2.5 2.5C2 2 2 2.5 2 5v3a2 2 0 0 0 2 2h6z'],
        ['path', 'M22 17v-1a2 2 0 0 0-2-2h-1'],
        ['path', 'M4 14a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h16.5l1-.5.5.5-8-8H4z'],
        ['path', 'M6 18h.01'],
        ['path', 'm2 2 20 20'],
      ],
      className,
    ),
  searchX: (className = 'w-5 h-5') =>
    svgIcon(
      [
        ['path', 'm13.5 8.5-5 5'],
        ['path', 'm8.5 8.5 5 5'],
        ['circle', '11', '11', '8'],
        ['path', 'm21 21-4.3-4.3'],
      ],
      className,
    ),
  checkCircle: (className = 'w-4 h-4') =>
    svgIcon(
      [
        ['circle', '12', '12', '10'],
        ['path', 'm9 12 2 2 4-4'],
      ],
      className,
      2,
    ),
  clipboard: (className = 'w-4 h-4') =>
    svgIcon(
      [
        ['rect', '8', '2', '8', '4', '1'],
        ['path', 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2'],
      ],
      className,
      2,
    ),
};
