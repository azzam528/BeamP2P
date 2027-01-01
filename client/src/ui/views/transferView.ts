import type { SessionState } from '../../session/types.ts';
import { formatBinarySize } from '../../transfer/metrics.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';
import {
  createCrtComputerSprite,
  createPixelPacket,
} from '../pixelArt/sprites.ts';
import {
  getSafeDisplayFilename,
  normalizeTransferMetrics,
  prefersReducedMotion,
  type NormalizedTransferDisplay,
} from '../utils/transferFormat.ts';
import type { ActiveViewCallbacks } from './activeViews.ts';

interface TransferUiContinuity {
  generationId: number | null;
  hasMountedView: boolean;
  lastPercent: number;
  lastBannerKind: 'none' | 'reconnecting' | 'awaiting-confirmation';
  cancelButtonFocused: boolean;
}

const uiContinuity: TransferUiContinuity = {
  generationId: null,
  hasMountedView: false,
  lastPercent: 0,
  lastBannerKind: 'none',
  cancelButtonFocused: false,
};

function syncContinuityForSession(generationId: number): boolean {
  if (uiContinuity.generationId !== generationId) {
    uiContinuity.generationId = generationId;
    uiContinuity.hasMountedView = true;
    uiContinuity.lastPercent = 0;
    uiContinuity.lastBannerKind = 'none';
    uiContinuity.cancelButtonFocused = false;
    return true;
  }
  return false;
}

export function resetTransferUiContinuity(): void {
  uiContinuity.generationId = null;
  uiContinuity.hasMountedView = false;
  uiContinuity.lastPercent = 0;
  uiContinuity.lastBannerKind = 'none';
  uiContinuity.cancelButtonFocused = false;
}

function getTransferHeading(
  state: SessionState,
  metrics: NormalizedTransferDisplay,
): string {
  if (metrics.awaitingConfirmation) {
    return state.role === 'sender'
      ? 'Menunggu konfirmasi penerima'
      : 'Menyiapkan file untuk disimpan';
  }
  return state.role === 'sender' ? 'Mengirim file' : 'Menerima file';
}

function renderDirectionBadge(role: SessionState['role']): HTMLElement {
  const isSender = role === 'sender';
  const label = isSender ? 'Mengirim' : 'Menerima';
  const icon = isSender
    ? icons.arrowRight('h-3 w-3')
    : icons.arrowLeft('h-3 w-3');

  return el(
    'span',
    { className: 'pixel-badge bg-butter text-navy' },
    icon,
    el('span', { text: label }),
  );
}

function renderConnectionStatusPill(
  state: SessionState,
  metrics: NormalizedTransferDisplay,
): HTMLElement {
  if (metrics.reconnecting) {
    return el(
      'span',
      {
        className: 'pixel-badge bg-warning-soft text-warning',
        attrs: { 'data-connection-status': 'reconnecting' },
      },
      el('span', {
        className: 'animate-status-dot h-2 w-2 bg-warning',
        attrs: { 'aria-hidden': 'true' },
      }),
      el('span', { text: 'Menghubungkan kembali' }),
    );
  }

  if (metrics.awaitingConfirmation) {
    return el(
      'span',
      {
        className: 'pixel-badge bg-accent-soft text-ink',
        attrs: { 'data-connection-status': 'awaiting-confirmation' },
      },
      el('span', { className: 'animate-spin-slow' }, icons.loader('h-3 w-3')),
      el('span', { text: 'Menunggu konfirmasi' }),
    );
  }

  if (state.isMockMode) {
    return el(
      'span',
      {
        className: 'pixel-badge bg-warning-soft text-warning',
        attrs: { 'data-connection-status': 'mock' },
      },
      el('span', { text: 'Simulasi lokal' }),
    );
  }

  return el(
    'span',
    {
      className: 'pixel-badge bg-[#8ED36A] text-[#171B4B]',
      attrs: { 'data-connection-status': 'connected' },
    },
    el('span', {
      className: 'h-2 w-2 bg-[#171B4B]',
      attrs: { 'aria-hidden': 'true' },
    }),
    el('span', { text: 'Koneksi P2P aktif' }),
  );
}

function renderStatusBanner(
  state: SessionState,
  metrics: NormalizedTransferDisplay,
  shouldAnnounce: boolean,
): HTMLElement | null {
  if (metrics.reconnecting) {
    return el(
      'div',
      {
        className:
          'flex items-start gap-2.5 border-2 border-line bg-warning-soft px-3 py-2.5 text-xs leading-relaxed text-warning',
        attrs: {
          role: shouldAnnounce ? 'status' : undefined,
          'data-transfer-banner': 'reconnecting',
        },
      },
      el('span', { className: 'mt-0.5 shrink-0' }, icons.wifiOff('h-4 w-4')),
      el(
        'div',
        { className: 'min-w-0 space-y-0.5' },
        el('p', {
          className: 'font-bold',
          text: 'Koneksi sedang terganggu sementara',
        }),
        el('p', {
          text: 'Menunggu sambungan langsung pulih. Progres tetap dipertahankan—biarkan tab ini aktif. Jika tidak pulih, sesi akan dihentikan aman agar Anda bisa memulai ulang.',
        }),
      ),
    );
  }

  if (metrics.awaitingConfirmation) {
    const title =
      state.role === 'sender'
        ? 'Semua data telah dikirim. Menunggu konfirmasi penerima.'
        : 'Seluruh data telah diterima. Menyiapkan file di browser.';
    const detail =
      state.role === 'sender'
        ? 'Jangan tutup tab ini. Status berhasil hanya ditampilkan setelah perangkat penerima mengirim konfirmasi.'
        : 'Tautan simpan akan muncul setelah ukuran dan jumlah data selesai divalidasi.';

    return el(
      'div',
      {
        className:
          'flex items-start gap-2.5 border-2 border-line bg-accent-soft px-3 py-2.5 text-xs leading-relaxed text-ink-muted',
        attrs: {
          role: shouldAnnounce ? 'status' : undefined,
          'data-transfer-banner': 'awaiting-confirmation',
        },
      },
      el(
        'span',
        { className: 'mt-0.5 shrink-0 text-accent' },
        el('span', { className: 'animate-spin-slow block' }, icons.loader('h-4 w-4')),
      ),
      el(
        'div',
        { className: 'min-w-0 space-y-0.5' },
        el('p', { className: 'font-bold text-ink', text: title }),
        el('p', { text: detail }),
      ),
    );
  }

  return null;
}

function renderMiniDeliveryStrip(
  state: SessionState,
  metrics: NormalizedTransferDisplay,
): HTMLElement {
  const activePacket = !metrics.reconnecting && !metrics.awaitingConfirmation && !metrics.isZeroByteFile;
  const mood = metrics.reconnecting ? 'error' : 'transferring';

  return el(
    'div',
    { className: 'mini-transfer-strip', attrs: { 'aria-hidden': 'true' } },
    createCrtComputerSprite(mood, {
      facing: 'right',
      className: 'h-10 w-12 pixel-art shrink-0',
    }),
    el(
      'div',
      { className: 'mini-transfer-track' },
      el('div', { className: 'mini-transfer-line' }),
      activePacket
        ? el(
            'div',
            {
              className: 'mini-packet',
              attrs: { 'data-dir': state.role === 'sender' ? 'send' : 'receive' },
            },
            createPixelPacket(),
          )
        : null,
    ),
    createCrtComputerSprite(mood, {
      facing: 'left',
      className: 'h-10 w-12 pixel-art shrink-0',
    }),
  );
}

function renderTransferFileCard(
  safeFilename: string,
  totalBytes: number,
  isZeroByteFile: boolean,
): HTMLElement {
  return el(
    'div',
    { className: 'pixel-card flex items-start gap-3 px-3.5 py-2.5' },
    el(
      'div',
      {
        className:
          'flex h-10 w-10 shrink-0 items-center justify-center border-2 border-line bg-butter text-navy',
      },
      icons.file('h-5 w-5'),
    ),
    el(
      'div',
      { className: 'min-w-0 flex-1' },
      el('p', {
        className:
          'break-words [overflow-wrap:anywhere] text-sm font-bold leading-snug text-ink',
        text: safeFilename,
        attrs: { title: safeFilename, 'data-transfer-filename': 'true' },
      }),
      el('p', {
        className: 'mt-0.5 text-xs font-medium text-ink-muted tabular-nums',
        text: isZeroByteFile
          ? `${formatBinarySize(totalBytes)} · File kosong`
          : formatBinarySize(totalBytes),
      }),
    ),
  );
}

function renderProgressSection(
  metrics: NormalizedTransferDisplay,
  previousPercent: number,
  isFirstMount: boolean,
): HTMLElement {
  const valueText = metrics.awaitingConfirmation
    ? `${metrics.percent} persen, menunggu konfirmasi penerima`
    : metrics.reconnecting
      ? `${metrics.percent} persen, menghubungkan kembali`
      : `${metrics.percent} persen, ${metrics.sizeProgressText}`;

  const barFill = el('div', {
    className: [
      'pixel-progress-fill',
      metrics.awaitingConfirmation && !metrics.reconnecting
        ? 'transfer-bar-awaiting'
        : '',
    ]
      .filter(Boolean)
      .join(' '),
    attrs: {
      'data-transfer-bar-fill': 'true',
      'data-reconnecting': metrics.reconnecting ? 'true' : undefined,
    },
  });
  barFill.style.width = `${metrics.percent}%`;

  const shouldAnimateStep =
    !isFirstMount &&
    !prefersReducedMotion() &&
    previousPercent !== metrics.percent &&
    typeof window !== 'undefined' &&
    typeof window.requestAnimationFrame === 'function';

  if (shouldAnimateStep) {
    barFill.style.width = `${previousPercent}%`;
    window.requestAnimationFrame(() => {
      if (barFill.isConnected) {
        barFill.style.width = `${metrics.percent}%`;
      }
    });
  }

  let rightHintText: string | null = null;
  if (metrics.awaitingConfirmation) {
    rightHintText = 'Menunggu konfirmasi penerima...';
  } else if (metrics.reconnecting) {
    rightHintText = 'Progres dijeda sementara';
  } else if (metrics.isMetricsPending) {
    rightHintText = 'Menyiapkan transfer...';
  } else if (metrics.isZeroByteFile) {
    rightHintText = 'File kosong (0 B)';
  }

  return el(
    'div',
    { className: 'space-y-2' },
    el(
      'div',
      { className: 'flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1' },
      el('span', {
        className: 'min-w-0 text-xs font-bold text-ink tabular-nums sm:text-[13px]',
        text: metrics.sizeProgressText,
        attrs: { 'data-transfer-bytes': 'true' },
      }),
      el('span', {
        className:
          'shrink-0 font-mono text-[26px] leading-none font-bold tracking-tight text-ink tabular-nums sm:text-[30px]',
        text: `${metrics.percent}%`,
        attrs: { 'data-transfer-percent': 'true' },
      }),
    ),
    el(
      'div',
      {
        className: 'pixel-progress-track',
        attrs: {
          role: 'progressbar',
          'aria-valuemin': 0,
          'aria-valuemax': 100,
          'aria-valuenow': metrics.percent,
          'aria-valuetext': valueText,
          'aria-label': 'Progres transfer file',
        },
      },
      barFill,
    ),
    rightHintText
      ? el('p', {
          className: [
            'text-right text-xs font-bold',
            metrics.reconnecting ? 'text-warning' : 'text-ink-muted',
          ].join(' '),
          text: rightHintText,
        })
      : null,
  );
}

function renderMetricTile(
  label: string,
  value: string,
  caption: string | null,
  dataAttr: string,
): HTMLElement {
  return el(
    'div',
    { className: 'pixel-card-inset min-w-0 px-3 py-2.5' },
    el('p', {
      className: 'font-pixel text-[9.5px] font-bold text-ink-subtle uppercase',
      text: label,
    }),
    el('p', {
      className:
        'mt-1 break-words font-mono text-[13px] leading-snug font-bold text-ink tabular-nums sm:text-sm',
      text: value,
      attrs: {
        [dataAttr]: 'true',
        title: caption ? `${value} (${caption})` : value,
      },
    }),
    caption
      ? el('p', {
          className: 'mt-0.5 text-[11px] leading-snug text-ink-subtle',
          text: caption,
          attrs: { [`${dataAttr}-caption`]: 'true' },
        })
      : null,
  );
}

function renderTelemetryGrid(metrics: NormalizedTransferDisplay): HTMLElement {
  return el(
    'div',
    { className: 'grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2' },
    renderMetricTile(
      'Kecepatan',
      metrics.speedText,
      metrics.speedCaption,
      'data-transfer-speed',
    ),
    renderMetricTile(
      'Sisa waktu',
      metrics.etaText,
      metrics.etaCaption,
      'data-transfer-eta',
    ),
  );
}

function createTransferCancelButton(onCancel: () => void): HTMLButtonElement {
  let cancelled = false;
  const labelNode = el('span', { text: 'Batalkan transfer' });

  const button = el(
    'button',
    {
      className: 'pixel-btn pixel-btn-danger w-full text-[15px]',
      attrs: {
        type: 'button',
        'data-transfer-cancel': 'true',
      },
      on: {
        focus: () => {
          uiContinuity.cancelButtonFocused = true;
        },
        blur: (event) => {
          if (event.relatedTarget !== null) {
            uiContinuity.cancelButtonFocused = false;
          }
        },
        click: () => {
          if (cancelled) return;
          cancelled = true;
          uiContinuity.cancelButtonFocused = false;
          button.disabled = true;
          button.setAttribute('aria-busy', 'true');
          labelNode.textContent = 'Membatalkan...';
          onCancel();
        },
      },
    },
    labelNode,
  );

  if (uiContinuity.cancelButtonFocused) {
    queueMicrotask(() => {
      if (
        button.isConnected &&
        (document.activeElement === document.body ||
          document.activeElement === null)
      ) {
        button.focus({ preventScroll: true });
      }
    });
  }

  return button;
}

export function createTransferringView(
  state: SessionState,
  callbacks: ActiveViewCallbacks,
): HTMLElement {
  const isFirstMount = syncContinuityForSession(state.generationId);
  const previousPercent = uiContinuity.lastPercent;

  const file = state.offeredFile ?? state.selectedFile;
  const safeFilename = getSafeDisplayFilename(file?.name);
  const metrics = normalizeTransferMetrics(state, false);

  uiContinuity.lastPercent = metrics.percent;

  const nextBannerKind: TransferUiContinuity['lastBannerKind'] =
    metrics.reconnecting
      ? 'reconnecting'
      : metrics.awaitingConfirmation
        ? 'awaiting-confirmation'
        : 'none';
  const shouldAnnounceBanner =
    nextBannerKind !== 'none' && nextBannerKind !== uiContinuity.lastBannerKind;
  uiContinuity.lastBannerKind = nextBannerKind;

  const heading = getTransferHeading(state, metrics);
  const containerClass = isFirstMount
    ? 'animate-view-enter space-y-4'
    : 'space-y-4';

  return el(
    'div',
    {
      className: containerClass,
      attrs: { 'data-transfer-view': 'true' },
    },
    el(
      'div',
      { className: 'space-y-2' },
      el(
        'div',
        { className: 'flex flex-wrap items-center justify-between gap-2' },
        renderDirectionBadge(state.role),
        renderConnectionStatusPill(state, metrics),
      ),
      el('h1', {
        className: 'font-display text-[26px] leading-tight font-bold text-ink',
        text: heading,
      }),
    ),
    renderMiniDeliveryStrip(state, metrics),
    renderTransferFileCard(
      safeFilename,
      metrics.totalBytes,
      metrics.isZeroByteFile,
    ),
    renderStatusBanner(state, metrics, shouldAnnounceBanner),
    renderProgressSection(metrics, previousPercent, isFirstMount),
    renderTelemetryGrid(metrics),
    el('p', {
      className: 'text-center text-xs leading-relaxed text-ink-subtle',
      text: 'Biarkan tab ini tetap aktif selama proses transfer berlangsung.',
    }),
    createTransferCancelButton(callbacks.onCancel),
  );
}
