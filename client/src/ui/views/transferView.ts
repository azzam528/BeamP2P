import type { SessionState } from '../../session/types.ts';
import { formatBinarySize } from '../../transfer/metrics.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';
import {
  getSafeDisplayFilename,
  normalizeTransferMetrics,
  prefersReducedMotion,
  type NormalizedTransferDisplay,
} from '../utils/transferFormat.ts';
import type { ActiveViewCallbacks } from './activeViews.ts';

/**
 * Penyimpanan ringan khusus lapisan UI untuk menjaga kenyamanan selama
 * `BeamAppController` melakukan re-render penuh tiap pembaruan progres (~500 ms).
 *
 * State ini TIDAK menyimpan data file atau logika transfer—hanya metadata tampilan
 * agar animasi masuk tidak berkedip dan fokus keyboard pada tombol batal tetap terjaga.
 */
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

/**
 * Menyelaraskan pelacak tampilan saat berpindah sesi baru (`generationId` berubah).
 */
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

/**
 * Mereset pelacak kontinuitas UI ketika aplikasi keluar dari fase `transferring`.
 * Dipanggil dari `activeViews.ts` atau `terminalViews.ts` bila dibutuhkan.
 */
export function resetTransferUiContinuity(): void {
  uiContinuity.generationId = null;
  uiContinuity.hasMountedView = false;
  uiContinuity.lastPercent = 0;
  uiContinuity.lastBannerKind = 'none';
  uiContinuity.cancelButtonFocused = false;
}

/**
 * Menghasilkan judul utama yang sesuai dengan peran dan status transfer aktif.
 */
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

/**
 * Menampilkan lencana arah transfer yang ringkas (Mengirim / Menerima).
 */
function renderDirectionBadge(role: SessionState['role']): HTMLElement {
  const isSender = role === 'sender';
  const label = isSender ? 'Mengirim' : 'Menerima';
  const icon = isSender
    ? icons.sendArrow('h-3.5 w-3.5')
    : icons.inboxArrow('h-3.5 w-3.5');

  return el(
    'span',
    {
      className:
        'inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-subtle px-2.5 py-1 text-[11.5px] font-medium text-ink-muted',
    },
    icon,
    el('span', { text: label }),
  );
}

/**
 * Menampilkan indikator status koneksi saat transfer aktif.
 * Status ini mencerminkan flag `reconnecting` dan `awaitingConfirmation`
 * tanpa mengklaim koneksi sehat ketika sedang pulih.
 */
function renderConnectionStatusPill(
  state: SessionState,
  metrics: NormalizedTransferDisplay,
): HTMLElement {
  if (metrics.reconnecting) {
    return el(
      'span',
      {
        className:
          'inline-flex items-center gap-1.5 rounded-full border border-warning/25 bg-warning-soft px-2.5 py-1 text-[11.5px] font-medium text-warning',
        attrs: { 'data-connection-status': 'reconnecting' },
      },
      el('span', {
        className: 'animate-status-dot h-1.5 w-1.5 rounded-full bg-warning',
        attrs: { 'aria-hidden': 'true' },
      }),
      el('span', { text: 'Menghubungkan kembali' }),
    );
  }

  if (metrics.awaitingConfirmation) {
    return el(
      'span',
      {
        className:
          'inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent-soft px-2.5 py-1 text-[11.5px] font-medium text-accent',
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
        className:
          'inline-flex items-center gap-1.5 rounded-full border border-warning/20 bg-warning-soft/70 px-2.5 py-1 text-[11.5px] font-medium text-warning',
        attrs: { 'data-connection-status': 'mock' },
      },
      el('span', {
        className: 'h-1.5 w-1.5 rounded-full bg-warning',
        attrs: { 'aria-hidden': 'true' },
      }),
      el('span', { text: 'Simulasi lokal' }),
    );
  }

  return el(
    'span',
    {
      className:
        'inline-flex items-center gap-1.5 rounded-full border border-success/20 bg-success-soft px-2.5 py-1 text-[11.5px] font-medium text-success',
      attrs: { 'data-connection-status': 'connected' },
    },
    el('span', {
      className: 'h-1.5 w-1.5 rounded-full bg-success',
      attrs: { 'aria-hidden': 'true' },
    }),
    el('span', { text: 'Koneksi P2P aktif' }),
  );
}

/**
 * Panel informasi kontekstual ketika koneksi sedang dipulihkan atau sedang
 * menunggu konfirmasi akhir (`complete`) dari perangkat penerima.
 */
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
          'flex items-start gap-2.5 rounded-xl border border-warning/25 bg-warning-soft px-3.5 py-3 text-xs leading-relaxed text-warning',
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
          className: 'font-semibold',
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
          'flex items-start gap-2.5 rounded-xl border border-accent/20 bg-accent-soft px-3.5 py-3 text-xs leading-relaxed text-ink-muted',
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
        el('p', { className: 'font-semibold text-ink', text: title }),
        el('p', { text: detail }),
      ),
    );
  }

  return null;
}

/**
 * Kartu ringkasan file (nama tersanitasi + ukuran eksplisit) yang tahan terhadap
 * nama file sangat panjang pada layar mobile kecil.
 */
function renderTransferFileCard(
  safeFilename: string,
  totalBytes: number,
  isZeroByteFile: boolean,
): HTMLElement {
  return el(
    'div',
    {
      className:
        'flex items-start gap-3 rounded-2xl border border-line bg-surface-subtle/60 px-3.5 py-3',
    },
    el(
      'div',
      {
        className:
          'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-accent',
      },
      icons.file('h-5 w-5'),
    ),
    el(
      'div',
      { className: 'min-w-0 flex-1' },
      el('p', {
        className:
          'break-words [overflow-wrap:anywhere] text-sm font-semibold leading-snug text-ink',
        text: safeFilename,
        attrs: { title: safeFilename, 'data-transfer-filename': 'true' },
      }),
      el('p', {
        className: 'mt-0.5 text-xs text-ink-muted tabular-nums',
        text: isZeroByteFile
          ? `${formatBinarySize(totalBytes)} · File kosong`
          : formatBinarySize(totalBytes),
      }),
    ),
  );
}

/**
 * Membangun progress bar aksesibel dengan transisi lebar yang halus.
 *
 * Catatan penting aksesibilitas:
 * - Tidak memasang `aria-live` pada angka persen/byte agar screen reader tidak
 *   membacakan pembaruan terus-menerus setiap 500 ms.
 * - Menggunakan `role="progressbar"` lengkap dengan `aria-valuemin`,
 *   `aria-valuemax`, `aria-valuenow`, dan `aria-valuetext`.
 */
function renderProgressSection(
  metrics: NormalizedTransferDisplay,
  previousPercent: number,
  isFirstMount: boolean,
): HTMLElement {
  const barColorClass = metrics.reconnecting
    ? 'bg-warning'
    : 'bg-accent';

  const valueText = metrics.awaitingConfirmation
    ? `${metrics.percent} persen, menunggu konfirmasi penerima`
    : metrics.reconnecting
      ? `${metrics.percent} persen, menghubungkan kembali`
      : `${metrics.percent} persen, ${metrics.sizeProgressText}`;

  const barFill = el('div', {
    className: [
      'relative h-full rounded-full transition-[width,background-color] duration-300 ease-out',
      barColorClass,
      metrics.awaitingConfirmation && !metrics.reconnecting
        ? 'transfer-bar-awaiting'
        : '',
    ]
      .filter(Boolean)
      .join(' '),
    attrs: {
      'data-transfer-bar-fill': 'true',
    },
  });
  barFill.style.width = `${metrics.percent}%`;

  // Bila DOM dibuat ulang di antara dua angka progres berbeda, mulai sesaat
  // dari lebar sebelumnya lalu pindahkan ke lebar baru di frame berikutnya
  // supaya transisi CSS terlihat halus (dihormati jika prefers-reduced-motion aktif).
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
    { className: 'space-y-2.5' },
    el(
      'div',
      { className: 'flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1' },
      el('span', {
        className: 'min-w-0 text-sm font-medium text-ink tabular-nums',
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
        className: 'h-2.5 w-full overflow-hidden rounded-full bg-surface-subtle',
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
            'text-right text-xs font-medium',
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
    {
      className:
        'min-w-0 rounded-xl border border-line bg-surface-subtle/50 px-3.5 py-2.5',
    },
    el('p', {
      className: 'text-[11px] font-medium text-ink-subtle',
      text: label,
    }),
    el('p', {
      className:
        'mt-0.5 break-words font-mono text-[13px] leading-snug font-semibold text-ink tabular-nums sm:text-sm',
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

/**
 * Menampilkan kartu kecepatan dan estimasi sisa waktu dengan lebar stabil
 * (`tabular-nums`) agar angka tidak bergeser/bergetar saat berubah.
 */
function renderTelemetryGrid(metrics: NormalizedTransferDisplay): HTMLElement {
  return el(
    'div',
    { className: 'grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2 sm:gap-3' },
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

/**
 * Tombol pembatalan transfer yang mempertahankan fokus keyboard meskipun
 * `BeamAppController` melakukan re-render setiap pembaruan progres.
 */
function createTransferCancelButton(onCancel: () => void): HTMLButtonElement {
  let cancelled = false;
  const labelNode = el('span', { text: 'Batalkan transfer' });

  const button = el(
    'button',
    {
      className:
        'flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:border-danger/30 hover:bg-danger-soft hover:text-danger disabled:cursor-not-allowed disabled:opacity-60',
      attrs: {
        type: 'button',
        'data-transfer-cancel': 'true',
      },
      on: {
        focus: () => {
          uiContinuity.cancelButtonFocused = true;
        },
        blur: (event) => {
          // Saat DOM diganti oleh controller, browser mengirim blur dengan relatedTarget === null.
          // Jangan hapus penanda fokus dalam kasus tersebut agar fokus dapat dikembalikan.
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

  // Kembalikan fokus ke tombol batal setelah elemen baru terpasang ke DOM.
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

/**
 * Merender layar transfer file aktif (tahap 6 pada PRD bagian 4).
 *
 * Komponen ini murni membaca `state.transfer`, `state.role`, `state.offeredFile`,
 * dan `state.selectedFile`—tidak pernah mengakses WebRTC, WebSocket, maupun
 * membuat timer progres buatan.
 */
export function createTransferringView(
  state: SessionState,
  callbacks: ActiveViewCallbacks,
): HTMLElement {
  const isFirstMount = syncContinuityForSession(state.generationId);
  const previousPercent = uiContinuity.lastPercent;

  const file = state.offeredFile ?? state.selectedFile;
  const safeFilename = getSafeDisplayFilename(file?.name);
  const metrics = normalizeTransferMetrics(state, false);

  // Simpan persen terakhir untuk transisi halus pada pembaruan berikutnya.
  uiContinuity.lastPercent = metrics.percent;

  // Umumkan perubahan status banner hanya saat berpindah kondisi agar screen
  // reader tidak mengulangi pengumuman setiap 500 ms.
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
    ? 'animate-view-enter space-y-5'
    : 'space-y-5';

  return el(
    'div',
    {
      className: containerClass,
      attrs: { 'data-transfer-view': 'true' },
    },
    el(
      'div',
      { className: 'space-y-2.5' },
      el(
        'div',
        { className: 'flex flex-wrap items-center justify-between gap-2' },
        renderDirectionBadge(state.role),
        renderConnectionStatusPill(state, metrics),
      ),
      el('h1', {
        className: 'text-[22px] font-semibold tracking-tight text-ink',
        text: heading,
      }),
    ),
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
