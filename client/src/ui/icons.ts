/**
 * Ikon SVG statis lokal (nol dependensi eksternal, 100% sesuai CSP `default-src 'self'`).
 */
function svgIcon(inner: string, className = 'w-5 h-5', strokeWidth = 1.75): SVGElement {
  const wrapper = document.createElement('span');
  wrapper.className = 'inline-flex shrink-0 items-center justify-center';
  wrapper.setAttribute('aria-hidden', 'true');
  wrapper.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" class="${className}">${inner}</svg>`;
  return wrapper.firstElementChild as SVGElement;
}

export const icons = {
  brand: (className = 'w-5 h-5') =>
    svgIcon(
      '<path d="M5 17 17 5"/><path d="M10 5h7v7"/><circle cx="6.5" cy="17.5" r="2.5" fill="currentColor" stroke="none"/><path d="M14 14l5 5"/>',
      className,
      2.1,
    ),
  upload: (className = 'w-5 h-5') =>
    svgIcon(
      '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 17v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1"/>',
      className,
    ),
  download: (className = 'w-5 h-5') =>
    svgIcon(
      '<path d="M12 4v12"/><path d="m7 11 5 5 5-5"/><path d="M4 17v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1"/>',
      className,
    ),
  file: (className = 'w-5 h-5') =>
    svgIcon(
      '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2Z"/><path d="M14 2v6h6"/>',
      className,
    ),
  close: (className = 'w-4 h-4') =>
    svgIcon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', className, 2),
  copy: (className = 'w-4 h-4') =>
    svgIcon(
      '<rect width="13" height="13" x="9" y="9" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
      className,
    ),
  check: (className = 'w-5 h-5') =>
    svgIcon('<path d="M20 6 9 17l-5-5"/>', className, 2.2),
  shield: (className = 'w-5 h-5') =>
    svgIcon(
      '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
      className,
    ),
  alert: (className = 'w-5 h-5') =>
    svgIcon(
      '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
      className,
    ),
  clock: (className = 'w-4 h-4') =>
    svgIcon('<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>', className),
  info: (className = 'w-4 h-4') =>
    svgIcon(
      '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
      className,
    ),
  lock: (className = 'w-3.5 h-3.5') =>
    svgIcon(
      '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
      className,
    ),
  arrowRight: (className = 'w-4 h-4') =>
    svgIcon('<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>', className, 2),
  chevronDown: (className = 'w-4 h-4') =>
    svgIcon('<path d="m6 9 6 6 6-6"/>', className, 2),
  wifiOff: (className = 'w-5 h-5') =>
    svgIcon(
      '<path d="M2 2 22 22"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M5 12.859a10 10 0 0 1 5.17-2.69"/><path d="M19 12.859a10 10 0 0 0-2.007-1.523"/><path d="M2 8.82a15 15 0 0 1 4.177-2.643"/><path d="M22 8.82a15 15 0 0 0-11.288-3.764"/>',
      className,
    ),
  loader: (className = 'w-5 h-5') =>
    svgIcon('<path d="M21 12a9 9 0 1 1-6.219-8.56"/>', className, 2.2),
  sliders: (className = 'w-3.5 h-3.5') =>
    svgIcon(
      '<path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M1 14h6"/><path d="M9 8h6"/><path d="M17 16h6"/>',
      className,
      2,
    ),
  sendArrow: (className = 'w-4 h-4') =>
    svgIcon('<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>', className),
  inboxArrow: (className = 'w-4 h-4') =>
    svgIcon(
      '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>',
      className,
      2,
    ),
  refresh: (className = 'w-4 h-4') =>
    svgIcon(
      '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
      className,
      2,
    ),
  users: (className = 'w-5 h-5') =>
    svgIcon(
      '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
      className,
    ),
  link: (className = 'w-4 h-4') =>
    svgIcon(
      '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
      className,
      2,
    ),
  serverOff: (className = 'w-5 h-5') =>
    svgIcon(
      '<path d="M7 2h13a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-5"/><path d="M10 10 2.5 2.5C2 2 2 2.5 2 5v3a2 2 0 0 0 2 2h6z"/><path d="M22 17v-1a2 2 0 0 0-2-2h-1"/><path d="M4 14a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h16.5l1-.5.5.5-8-8H4z"/><path d="M6 18h.01"/><path d="m2 2 20 20"/>',
      className,
    ),
  searchX: (className = 'w-5 h-5') =>
    svgIcon(
      '<path d="m13.5 8.5-5 5"/><path d="m8.5 8.5 5 5"/><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
      className,
    ),
  checkCircle: (className = 'w-4 h-4') =>
    svgIcon(
      '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
      className,
      2,
    ),
  clipboard: (className = 'w-4 h-4') =>
    svgIcon(
      '<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
      className,
      2,
    ),
};
