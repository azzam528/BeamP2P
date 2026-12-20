import type { SessionState } from '../../session/types.ts';
import {
  computeDisplayPercent,
  formatBinarySize,
  formatCountdown,
  formatEta,
  formatSpeedMb,
} from '../../transfer/metrics.ts';
import { createQrCodeElement } from '../components/qrCode.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';
import { copyWithFallback } from '../utils/clipboard.ts';

export interface ActiveViewCallbacks {
  readonly onCancel: () => void;
  readonly onMockPeerJoined: () => void;
  readonly onApproveVerification: () => void;
  readonly onRejectVerification: () => void;
  readonly onAcceptFile: () => void;
  readonly onDeclineFile: () => void;
}

function formatCodeDisplay(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

function createCancelButton(onCancel: () => void, label = 'Batalkan'): HTMLElement {
  return el(
    'button',
    {
      className:
        'w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:border-line-strong hover:bg-surface-subtle hover:text-ink',
      attrs: { type: 'button' },
      on: { click: onCancel },
    },
    el('span', { text: label }),
  );
}

function createWaitingView(
  state: SessionState,
  callbacks: ActiveViewCallbacks,
): HTMLElement {
  if (state.role === 'receiver' || state.isJoining) {
    return el(
      'div',
      { className: 'animate-view-enter space-y-6 py-4 text-center' },
      el(
        'div',
        {
          className:
            'mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent',
        },
        el('div', { className: 'animate-spin-slow' }, icons.loader('w-6 h-6')),
      ),
      el(
        'div',
        { className: 'space-y-1.5' },
        el('h1', {
          className: 'text-xl font-semibold tracking-tight text-ink',
          text: 'Bergabung ke ruang...',
        }),
        el('p', {
          className: 'text-sm text-ink-muted',
          text: `Menunggu konfirmasi untuk kode ${formatCodeDisplay(state.roomCode ?? '000000')}.`,
        }),
      ),
      createCancelButton(callbacks.onCancel),
    );
  }

  const roomCode = state.roomCode ?? '000000';
  const codeTextNode = el('p', {
    className:
      'font-mono text-[32px] leading-none font-bold tracking-[0.2em] text-ink tabular-nums sm:text-[36px]',
    text: formatCodeDisplay(roomCode),
    attrs: { 'aria-label': `Kode ruang ${roomCode.split('').join(' ')}` },
  });

  const copyLabel = el('span', { text: 'Salin kode' });
  const copyBtn = el(
    'button',
    {
      className:
        'inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-line-strong hover:text-ink',
      attrs: { type: 'button' },
      on: {
        click: async () => {
          const result = await copyWithFallback(roomCode, codeTextNode);
          copyLabel.textContent =
            result === 'copied' ? 'Kode disalin' : 'Teks diseleksi';
          window.setTimeout(() => {
            copyLabel.textContent = 'Salin kode';
          }, 1_800);
        },
      },
    },
    icons.copy('w-3.5 h-3.5'),
    copyLabel,
  );

  const ttlDisplay =
    state.roomTtlSec !== null ? formatCountdown(state.roomTtlSec) : '05:00';

  const filePill = state.selectedFile
    ? el(
        'div',
        {
          className:
            'flex items-center gap-2 rounded-xl border border-line bg-surface-subtle/60 px-3 py-2 text-xs text-ink-muted',
        },
        icons.file('h-3.5 w-3.5 shrink-0 text-ink-subtle'),
        el('span', {
          className: 'min-w-0 flex-1 truncate font-medium text-ink',
          text: state.selectedFile.name,
        }),
        el('span', {
          className: 'shrink-0 tabular-nums',
          text: formatBinarySize(state.selectedFile.size),
        }),
      )
    : null;

  return el(
    'div',
    { className: 'animate-view-enter space-y-5' },
    el(
      'div',
      { className: 'space-y-1 text-center' },
      el('h1', {
        className: 'text-[22px] font-semibold tracking-tight text-ink',
        text: 'Menunggu perangkat penerima',
      }),
      el('p', {
        className: 'text-sm text-ink-muted',
        text: 'Pindai QR atau masukkan kode di halaman Terima.',
      }),
    ),
    el(
      'div',
      { className: 'flex flex-col items-center gap-4' },
      createQrCodeElement(roomCode),
      el(
        'div',
        { className: 'flex flex-col items-center gap-2.5' },
        codeTextNode,
        el(
          'div',
          { className: 'flex items-center gap-2.5' },
          copyBtn,
          el(
            'span',
            {
              className:
                'inline-flex items-center gap-1 rounded-lg bg-surface-subtle px-2.5 py-1.5 text-xs font-medium text-ink-muted tabular-nums',
              attrs: { 'data-ttl-badge': 'true' },
            },
            icons.clock('w-3.5 h-3.5 text-ink-subtle'),
            el('span', {
              text: ttlDisplay,
              attrs: { 'data-ttl-value': 'true' },
            }),
          ),
        ),
      ),
    ),
    filePill,
    el(
      'div',
      { className: 'space-y-2.5 pt-1' },
      el(
        'button',
        {
          className:
            'flex w-full items-center justify-center gap-2 rounded-xl bg-accent-soft px-4 py-2.5 text-sm font-medium text-accent transition-colors hover:bg-accent/15',
          attrs: { type: 'button' },
          on: { click: callbacks.onMockPeerJoined },
        },
        el('span', { text: 'Simulasikan perangkat bergabung' }),
        icons.arrowRight('w-4 h-4'),
      ),
      createCancelButton(callbacks.onCancel, 'Batalkan ruang'),
    ),
  );
}

function createConnectingView(callbacks: ActiveViewCallbacks): HTMLElement {
  return el(
    'div',
    { className: 'animate-view-enter space-y-6 py-4 text-center' },
    el(
      'div',
      { className: 'relative mx-auto flex h-16 w-16 items-center justify-center' },
      el('div', {
        className: 'animate-pulse-ring absolute inset-0 rounded-full bg-accent/15',
      }),
      el(
        'div',
        {
          className:
            'relative flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent',
        },
        el('div', { className: 'animate-spin-slow' }, icons.loader('w-5 h-5')),
      ),
    ),
    el(
      'div',
      { className: 'space-y-1.5' },
      el('h1', {
        className: 'text-xl font-semibold tracking-tight text-ink',
        text: 'Membuka koneksi langsung',
      }),
      el('p', {
        className: 'text-sm leading-relaxed text-ink-muted',
        text: 'Kedua perangkat telah terhubung ke ruang. Menyiapkan jalur WebRTC DataChannel yang terenkripsi.',
      }),
    ),
    createCancelButton(callbacks.onCancel),
  );
}

function createHandshakingView(
  state: SessionState,
  callbacks: ActiveViewCallbacks,
): HTMLElement {
  const verifyCode = state.verificationCode ?? '0000 · 0000';

  const actions =
    state.role === 'sender'
      ? el(
          'div',
          { className: 'grid grid-cols-1 gap-2.5 sm:grid-cols-2' },
          el(
            'button',
            {
              className:
                'rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:border-danger/30 hover:bg-danger-soft hover:text-danger',
              attrs: { type: 'button' },
              on: { click: callbacks.onRejectVerification },
            },
            el('span', { text: 'Tidak cocok' }),
          ),
          el(
            'button',
            {
              className:
                'rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white shadow-button transition-colors hover:bg-accent-hover',
              attrs: { type: 'button' },
              on: { click: callbacks.onApproveVerification },
            },
            el('span', { text: 'Kode cocok, lanjut' }),
          ),
        )
      : el(
          'div',
          { className: 'space-y-3' },
          el(
            'p',
            {
              className:
                'rounded-xl bg-surface-subtle px-3.5 py-2.5 text-center text-xs text-ink-muted',
              text: 'Bacakan kode di atas kepada pengirim atau cocokkan kedua layar. Menunggu pengirim melanjutkan.',
            },
          ),
          createCancelButton(callbacks.onCancel),
        );

  return el(
    'div',
    { className: 'animate-view-enter space-y-5' },
    el(
      'div',
      { className: 'flex flex-col items-center space-y-2 text-center' },
      el(
        'div',
        {
          className:
            'flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent',
        },
        icons.shield('w-6 h-6'),
      ),
      el('h1', {
        className: 'text-[22px] font-semibold tracking-tight text-ink',
        text: 'Verifikasi pasangan',
      }),
      el('p', {
        className: 'max-w-[38ch] text-sm leading-relaxed text-ink-muted',
        text: 'Pastikan kode keamanan berikut identik di kedua layar sebelum informasi file dikirim.',
      }),
    ),
    el(
      'div',
      {
        className:
          'rounded-2xl border border-line bg-surface-subtle/65 px-4 py-5 text-center',
      },
      el('p', {
        className: 'text-[11px] font-semibold tracking-wider text-ink-subtle uppercase',
        text: 'Kode verifikasi DTLS',
      }),
      el('p', {
        className:
          'mt-2 font-mono text-[28px] font-bold tracking-[0.14em] text-ink tabular-nums sm:text-[32px]',
        text: verifyCode,
      }),
      state.effectiveMaxBytes !== null
        ? el('p', {
            className: 'mt-2 text-xs text-ink-subtle tabular-nums',
            text: `Batas efektif sesi: ${formatBinarySize(state.effectiveMaxBytes)}`,
          })
        : null,
    ),
    actions,
  );
}

function createWaitingApprovalView(
  state: SessionState,
  callbacks: ActiveViewCallbacks,
): HTMLElement {
  const file = state.offeredFile ?? state.selectedFile;

  if (state.role === 'sender') {
    return el(
      'div',
      { className: 'animate-view-enter space-y-6 py-3 text-center' },
      el(
        'div',
        {
          className:
            'mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-warning-soft text-warning',
        },
        el('div', { className: 'animate-spin-slow' }, icons.loader('w-5 h-5')),
      ),
      el(
        'div',
        { className: 'space-y-1.5' },
        el('h1', {
          className: 'text-xl font-semibold tracking-tight text-ink',
          text: 'Menunggu persetujuan',
        }),
        el('p', {
          className: 'text-sm text-ink-muted',
          text: 'Pengiriman belum dimulai. Tidak ada byte isi file yang dikirim sebelum penerima menyetujui.',
        }),
      ),
      file
        ? el(
            'div',
            {
              className:
                'mx-auto flex max-w-full items-center gap-3 rounded-xl border border-line bg-surface-subtle/60 px-3.5 py-2.5 text-left',
            },
            icons.file('h-4 w-4 shrink-0 text-ink-subtle'),
            el('span', {
              className: 'min-w-0 flex-1 truncate text-sm font-medium text-ink',
              text: file.name,
            }),
            el('span', {
              className: 'shrink-0 text-xs text-ink-muted tabular-nums',
              text: formatBinarySize(file.size),
            }),
          )
        : null,
      createCancelButton(callbacks.onCancel),
    );
  }

  return el(
    'div',
    { className: 'animate-view-enter space-y-5' },
    el(
      'div',
      { className: 'space-y-1' },
      el('h1', {
        className: 'text-[22px] font-semibold tracking-tight text-ink',
        text: 'Terima file ini?',
      }),
      el('p', {
        className: 'text-sm text-ink-muted',
        text: 'Periksa nama, ukuran, dan jenis file sebelum menerima.',
      }),
    ),
    file
      ? el(
          'div',
          {
            className:
              'space-y-3 rounded-2xl border border-line bg-surface-subtle/65 p-4',
          },
          el(
            'div',
            { className: 'flex items-start gap-3' },
            el(
              'div',
              {
                className:
                  'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-accent',
              },
              icons.file('w-5 h-5'),
            ),
            el(
              'div',
              { className: 'min-w-0 flex-1' },
              el('p', {
                className: 'break-words text-sm font-semibold text-ink',
                text: file.name,
              }),
              el('p', {
                className: 'mt-1 text-xs text-ink-muted tabular-nums',
                text: `${formatBinarySize(file.size)} · ${file.mime}`,
              }),
            ),
          ),
        )
      : null,
    el(
      'div',
      {
        className:
          'flex items-start gap-2.5 rounded-xl border border-warning/20 bg-warning-soft px-3.5 py-2.5 text-xs leading-relaxed text-warning',
      },
      icons.alert('mt-0.5 h-4 w-4 shrink-0'),
      el('span', {
        text: 'Hanya terima file dari pengirim yang Anda kenali. BeamP2P tidak memindai isi file.',
      }),
    ),
    el(
      'div',
      { className: 'grid grid-cols-2 gap-2.5 pt-1' },
      el(
        'button',
        {
          className:
            'rounded-xl border border-line bg-surface px-4 py-3 text-sm font-medium text-ink transition-colors hover:border-danger/30 hover:bg-danger-soft hover:text-danger disabled:cursor-not-allowed disabled:opacity-50',
          attrs: {
            type: 'button',
            disabled: state.approvalDecisionLocked ? true : undefined,
          },
          on: { click: callbacks.onDeclineFile },
        },
        el('span', { text: 'Tolak' }),
      ),
      el(
        'button',
        {
          className:
            'rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white shadow-button transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50',
          attrs: {
            type: 'button',
            disabled: state.approvalDecisionLocked ? true : undefined,
          },
          on: { click: callbacks.onAcceptFile },
        },
        el('span', { text: 'Terima' }),
      ),
    ),
  );
}

function createTransferringView(
  state: SessionState,
  callbacks: ActiveViewCallbacks,
): HTMLElement {
  const file = state.offeredFile ?? state.selectedFile;
  const metrics = state.transfer ?? {
    bytesTransferred: 0,
    totalBytes: file?.size ?? 0,
    bytesPerSecond: null,
    etaSeconds: null,
    awaitingConfirmation: false,
    reconnecting: false,
  };
  const percent = computeDisplayPercent(
    metrics.bytesTransferred,
    metrics.totalBytes,
    false,
  );
  const heading = metrics.awaitingConfirmation
    ? 'Menunggu konfirmasi'
    : state.role === 'sender'
      ? 'Mengirim file'
      : 'Menerima file';

  const statusPill = metrics.reconnecting
    ? el(
        'span',
        {
          className:
            'inline-flex items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-1 text-[11px] font-medium text-warning',
        },
        el('span', { className: 'h-1.5 w-1.5 rounded-full bg-warning' }),
        el('span', { text: 'Menghubungkan kembali' }),
      )
    : null;

  return el(
    'div',
    { className: 'animate-view-enter space-y-5' },
    el(
      'div',
      { className: 'flex items-start justify-between gap-3' },
      el(
        'div',
        { className: 'min-w-0 space-y-1' },
        el('h1', {
          className: 'text-[22px] font-semibold tracking-tight text-ink',
          text: heading,
        }),
        file
          ? el('p', {
              className: 'truncate text-sm text-ink-muted',
              text: file.name,
              attrs: { title: file.name },
            })
          : null,
      ),
      el('span', {
        className: 'shrink-0 font-mono text-2xl font-bold text-ink tabular-nums',
        text: `${percent}%`,
      }),
    ),
    statusPill,
    el(
      'div',
      { className: 'space-y-2' },
      el(
        'div',
        {
          className: 'h-2.5 w-full overflow-hidden rounded-full bg-surface-subtle',
          attrs: {
            role: 'progressbar',
            'aria-valuemin': 0,
            'aria-valuemax': 100,
            'aria-valuenow': percent,
            'aria-label': `Progres transfer ${percent} persen`,
          },
        },
        el('div', {
          className:
            'h-full rounded-full bg-accent transition-[width] duration-300 ease-out',
          attrs: { style: `width: ${percent}%` },
        }),
      ),
      el(
        'div',
        { className: 'flex items-center justify-between text-xs text-ink-muted tabular-nums' },
        el('span', {
          text: `${formatBinarySize(metrics.bytesTransferred)} dari ${formatBinarySize(metrics.totalBytes)}`,
        }),
        metrics.awaitingConfirmation
          ? el('span', { text: 'Memverifikasi penerima...' })
          : null,
      ),
    ),
    el(
      'div',
      { className: 'grid grid-cols-2 gap-3' },
      el(
        'div',
        { className: 'rounded-xl border border-line bg-surface-subtle/50 px-3.5 py-2.5' },
        el('p', {
          className: 'text-[11px] font-medium text-ink-subtle',
          text: 'Kecepatan',
        }),
        el('p', {
          className: 'mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums',
          text: formatSpeedMb(metrics.bytesPerSecond),
        }),
      ),
      el(
        'div',
        { className: 'rounded-xl border border-line bg-surface-subtle/50 px-3.5 py-2.5' },
        el('p', {
          className: 'text-[11px] font-medium text-ink-subtle',
          text: 'Estimasi sisa',
        }),
        el('p', {
          className: 'mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums',
          text: metrics.awaitingConfirmation
            ? '—'
            : formatEta(metrics.etaSeconds),
        }),
      ),
    ),
    el(
      'p',
      {
        className: 'text-center text-xs text-ink-subtle',
        text: 'Biarkan tab ini tetap aktif selama proses transfer berlangsung.',
      },
    ),
    createCancelButton(callbacks.onCancel, 'Batalkan transfer'),
  );
}

export function createActiveView(
  state: SessionState,
  callbacks: ActiveViewCallbacks,
): HTMLElement {
  switch (state.phase) {
    case 'waiting':
      return createWaitingView(state, callbacks);
    case 'connecting':
      return createConnectingView(callbacks);
    case 'handshaking':
      return createHandshakingView(state, callbacks);
    case 'waiting_approval':
      return createWaitingApprovalView(state, callbacks);
    case 'transferring':
      return createTransferringView(state, callbacks);
    default:
      return el('div');
  }
}
