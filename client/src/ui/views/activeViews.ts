import { ROOM_CODE_PATTERN } from '../../config/protocol.ts';
import type { SessionState } from '../../session/types.ts';
import { sanitizeMimeType } from '../../transfer/metadata.ts';
import {
  formatBinarySize,
  formatCountdown,
} from '../../transfer/metrics.ts';
import { createQrCodeElement } from '../components/qrCode.ts';
import { el } from '../dom.ts';
import { icons } from '../icons.ts';
import { copyWithFallback } from '../utils/clipboard.ts';
import { getSafeDisplayFilename } from '../utils/transferFormat.ts';
import {
  createTransferringView,
  resetTransferUiContinuity,
} from './transferView.ts';

export interface ActiveViewCallbacks {
  readonly onCancel: () => void;
  readonly onMockPeerJoined: () => void;
  readonly onApproveVerification: () => void;
  readonly onRejectVerification: () => void;
  readonly onAcceptFile: () => void;
  readonly onDeclineFile: () => void;
  readonly onCloseAccepted: () => void;
}

function formatCodeDisplay(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

function spokenDigits(code: string): string {
  return code.split('').join(' ');
}

function ttlStateFor(seconds: number | null): 'normal' | 'warning' | 'urgent' | 'expired' {
  if (seconds === null) return 'normal';
  if (seconds <= 0) return 'expired';
  if (seconds <= 15) return 'urgent';
  if (seconds <= 60) return 'warning';
  return 'normal';
}

function createCancelButton(onCancel: () => void, label = 'Batalkan'): HTMLElement {
  let cancelled = false;
  const labelNode = el('span', { text: label });
  const btn = el(
    'button',
    {
      className:
        'flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:border-line-strong hover:bg-surface-subtle hover:text-ink disabled:cursor-not-allowed disabled:opacity-60',
      attrs: { type: 'button' },
      on: {
        click: () => {
          if (cancelled) return;
          cancelled = true;
          btn.disabled = true;
          btn.setAttribute('aria-busy', 'true');
          labelNode.textContent = 'Membatalkan...';
          onCancel();
        },
      },
    },
    labelNode,
  );
  return btn;
}

function renderRoomCodePill(roomCode: string): HTMLElement {
  return el(
    'span',
    {
      className:
        'inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-subtle px-2.5 py-1 font-mono text-xs font-semibold text-ink tabular-nums',
      attrs: { 'aria-label': `Kode ruang ${spokenDigits(roomCode)}` },
    },
    el('span', { className: 'font-sans font-normal text-ink-subtle', text: 'Ruang' }),
    el('span', { text: formatCodeDisplay(roomCode) }),
  );
}

function renderSelectedFilePill(state: SessionState): HTMLElement | null {
  if (!state.selectedFile) return null;
  const safeName = getSafeDisplayFilename(state.selectedFile.name);
  return el(
    'div',
    {
      className:
        'flex items-center gap-2 rounded-xl border border-line bg-surface-subtle/60 px-3 py-2 text-xs text-ink-muted',
    },
    icons.file('h-3.5 w-3.5 shrink-0 text-ink-subtle'),
    el('span', {
      className: 'min-w-0 flex-1 truncate font-medium text-ink',
      text: safeName,
      attrs: { title: safeName },
    }),
    el('span', {
      className: 'shrink-0 tabular-nums',
      text: formatBinarySize(state.selectedFile.size),
    }),
  );
}

function createWaitingView(
  state: SessionState,
  callbacks: ActiveViewCallbacks,
): HTMLElement {
  /* ---------------- Receiver: bergabung ke ruang (loading) ---------------- */
  if (state.role === 'receiver' || state.isJoining) {
    const hasValidCode =
      state.roomCode !== null && ROOM_CODE_PATTERN.test(state.roomCode);

    return el(
      'div',
      {
        className: 'animate-view-enter space-y-6 py-4 text-center',
        attrs: { role: 'status', 'aria-busy': 'true' },
      },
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
        { className: 'space-y-2' },
        el('h1', {
          className: 'text-xl font-semibold tracking-tight text-ink',
          text: 'Bergabung ke ruang...',
        }),
        el('p', {
          className: 'mx-auto max-w-[36ch] text-sm leading-relaxed text-ink-muted',
          text: hasValidCode
            ? 'Menghubungkan ke server signaling dan menunggu konfirmasi ketersediaan ruang.'
            : 'Menunggu konfirmasi server untuk ruang yang dipilih.',
        }),
        hasValidCode && state.roomCode
          ? el('div', { className: 'pt-1' }, renderRoomCodePill(state.roomCode))
          : null,
      ),
      createCancelButton(callbacks.onCancel, 'Batalkan bergabung'),
    );
  }

  /* -------------- Sender: sedang membuat ruang (belum ada kode) ----------- */
  if (!state.roomCode) {
    return el(
      'div',
      {
        className: 'animate-view-enter space-y-6 py-4 text-center',
        attrs: { role: 'status', 'aria-busy': 'true' },
      },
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
          text: 'Membuat ruang...',
        }),
        el('p', {
          className: 'mx-auto max-w-[36ch] text-sm leading-relaxed text-ink-muted',
          text: 'Menghubungi server signaling untuk membuat kode ruang enam digit yang unik.',
        }),
      ),
      renderSelectedFilePill(state),
      createCancelButton(callbacks.onCancel, 'Batalkan pembuatan ruang'),
    );
  }

  /* --------- Guard: kode room tidak valid (hindari kode/QR palsu) --------- */
  if (!ROOM_CODE_PATTERN.test(state.roomCode)) {
    return el(
      'div',
      {
        className: 'animate-view-enter space-y-5 py-4 text-center',
        attrs: { role: 'alert' },
      },
      el(
        'div',
        {
          className:
            'mx-auto flex h-13 w-13 items-center justify-center rounded-2xl bg-danger-soft text-danger',
        },
        icons.alert('w-6 h-6'),
      ),
      el(
        'div',
        { className: 'space-y-1.5' },
        el('h1', {
          className: 'text-xl font-semibold tracking-tight text-ink',
          text: 'Kode ruang tidak tersedia',
        }),
        el('p', {
          className: 'text-sm leading-relaxed text-ink-muted',
          text: 'Server mengembalikan kode ruang yang tidak valid. Batalkan lalu buat ruang baru.',
        }),
      ),
      createCancelButton(callbacks.onCancel, 'Kembali & buat ruang baru'),
    );
  }

  /* -------------- Sender: menunggu perangkat penerima bergabung ----------- */
  const roomCode = state.roomCode;
  const codeTextNode = el('p', {
    className:
      'font-mono text-[28px] leading-none font-bold tracking-[0.18em] text-ink tabular-nums sm:text-[36px] sm:tracking-[0.2em]',
    text: formatCodeDisplay(roomCode),
    attrs: { 'aria-label': `Kode ruang ${spokenDigits(roomCode)}` },
  });

  const copyLabel = el('span', { text: 'Salin kode' });
  const copyStatus = el('span', {
    className: 'sr-only',
    attrs: { 'aria-live': 'polite' },
  });
  let copyTimer: number | null = null;
  const copyBtn = el(
    'button',
    {
      className:
        'inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-line-strong hover:text-ink',
      attrs: { type: 'button' },
      on: {
        click: async () => {
          const result = await copyWithFallback(roomCode, codeTextNode);
          const message =
            result === 'copied'
              ? 'Kode ruang berhasil disalin'
              : 'Kode ruang diseleksi untuk disalin manual';
          copyLabel.textContent =
            result === 'copied' ? 'Kode disalin' : 'Teks diseleksi';
          copyStatus.textContent = message;
          if (copyTimer !== null) window.clearTimeout(copyTimer);
          copyTimer = window.setTimeout(() => {
            copyLabel.textContent = 'Salin kode';
            copyStatus.textContent = '';
            copyTimer = null;
          }, 1_800);
        },
      },
    },
    icons.copy('w-3.5 h-3.5'),
    copyLabel,
    copyStatus,
  );

  const ttlSeconds = state.roomTtlSec;
  const ttlState = ttlStateFor(ttlSeconds);
  const ttlDisplay = ttlSeconds !== null ? formatCountdown(ttlSeconds) : '—';
  const ttlWarningNote =
    ttlSeconds !== null && ttlSeconds <= 60
      ? el('p', {
          className: [
            'text-center text-xs font-medium',
            ttlSeconds <= 15 ? 'text-danger' : 'text-warning',
          ].join(' '),
          text:
            ttlSeconds === 0
              ? 'Waktu tunggu ruang telah habis.'
              : 'Segera bagikan kode sebelum ruang kedaluwarsa.',
          attrs: { role: 'status' },
        })
      : null;

  let mockJoinClicked = false;
  const mockJoinBtn = state.isMockMode
    ? el(
        'button',
        {
          className:
            'flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-accent-soft px-4 py-2.5 text-sm font-medium text-accent transition-colors hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-60',
          attrs: { type: 'button' },
          on: {
            click: (event) => {
              if (mockJoinClicked) return;
              mockJoinClicked = true;
              const target = event.currentTarget as HTMLButtonElement;
              target.disabled = true;
              callbacks.onMockPeerJoined();
            },
          },
        },
        el('span', { text: 'Simulasikan perangkat bergabung' }),
        icons.arrowRight('w-4 h-4'),
      )
    : null;

  return el(
    'div',
    { className: 'animate-view-enter space-y-5' },
    el(
      'div',
      { className: 'flex flex-col items-center space-y-2 text-center' },
      el(
        'span',
        {
          className:
            'inline-flex items-center gap-2 rounded-full border border-accent/20 bg-accent-soft px-3 py-1 text-[11.5px] font-medium text-accent',
          attrs: { role: 'status' },
        },
        el('span', {
          className: 'animate-status-dot h-2 w-2 rounded-full bg-accent',
          attrs: { 'aria-hidden': 'true' },
        }),
        el('span', { text: 'Menunggu penerima' }),
      ),
      el('h1', {
        className: 'text-[22px] font-semibold tracking-tight text-ink',
        text: 'Bagikan kode ruang',
      }),
      el('p', {
        className: 'text-sm text-ink-muted',
        text: 'Pindai QR atau masukkan enam digit di tab Terima.',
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
          { className: 'flex flex-wrap items-center justify-center gap-2' },
          copyBtn,
          el(
            'span',
            {
              className:
                'inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-transparent bg-surface-subtle px-2.5 py-1.5 text-xs font-medium text-ink-muted tabular-nums transition-colors',
              attrs: {
                'data-ttl-badge': 'true',
                'data-ttl-state': ttlState,
                'aria-label': 'Sisa waktu kedaluwarsa ruang',
              },
            },
            icons.clock('w-3.5 h-3.5 shrink-0'),
            el('span', { className: 'sr-only', text: 'Berlaku selama ' }),
            el('span', {
              text: ttlDisplay,
              attrs: { 'data-ttl-value': 'true' },
            }),
          ),
        ),
        ttlWarningNote,
      ),
    ),
    renderSelectedFilePill(state),
    el(
      'div',
      { className: 'space-y-2.5 pt-1' },
      mockJoinBtn,
      createCancelButton(callbacks.onCancel, 'Batalkan ruang'),
    ),
  );
}

export interface ConnectingStageStep {
  readonly id: 'peer' | 'negotiation' | 'channel';
  readonly label: string;
  readonly status: 'done' | 'active' | 'pending';
}

/**
 * Menghasilkan daftar langkah ringkas dari `state.connectionStage` yang nyata.
 * Mengembalikan array kosong bila tahap tidak tersedia (mis. mode mock) agar UI
 * tidak pernah mengarang progres koneksi.
 */
export function getConnectingStageSteps(
  stage: SessionState['connectionStage'],
): ReadonlyArray<ConnectingStageStep> {
  if (stage === null) {
    return [];
  }
  switch (stage) {
    case 'peer_found':
      return [
        { id: 'peer', label: 'Perangkat', status: 'active' },
        { id: 'negotiation', label: 'Negosiasi', status: 'pending' },
        { id: 'channel', label: 'Channel', status: 'pending' },
      ];
    case 'connecting':
    case 'negotiating':
      return [
        { id: 'peer', label: 'Perangkat', status: 'done' },
        { id: 'negotiation', label: 'Negosiasi', status: 'active' },
        { id: 'channel', label: 'Channel', status: 'pending' },
      ];
    case 'connected':
      return [
        { id: 'peer', label: 'Perangkat', status: 'done' },
        { id: 'negotiation', label: 'Negosiasi', status: 'done' },
        { id: 'channel', label: 'Channel', status: 'done' },
      ];
  }
}

function renderConnectingStageList(
  steps: ReadonlyArray<ConnectingStageStep>,
): HTMLElement | null {
  if (steps.length === 0) {
    return null;
  }
  return el(
    'ol',
    {
      className:
        'mx-auto grid w-full max-w-[360px] grid-cols-3 gap-2 text-center',
      attrs: {
        'aria-label': 'Tahap koneksi WebRTC',
        'data-connection-stages': 'true',
      },
    },
    ...steps.map((step) => {
      const chipClass =
        step.status === 'done'
          ? 'border-success/25 bg-success-soft text-success'
          : step.status === 'active'
            ? 'border-accent/25 bg-accent-soft text-accent'
            : 'border-line bg-surface-subtle/60 text-ink-subtle';
      const statusText =
        step.status === 'done'
          ? 'selesai'
          : step.status === 'active'
            ? 'berlangsung'
            : 'menunggu';
      return el(
        'li',
        {
          className: `min-w-0 rounded-xl border px-2 py-2 text-[11px] font-medium ${chipClass}`,
          attrs: {
            'aria-current': step.status === 'active' ? 'step' : undefined,
            'data-stage-id': step.id,
            'data-stage-status': step.status,
          },
        },
        el('span', { className: 'block truncate', text: step.label }),
        el('span', { className: 'sr-only', text: ` (${statusText})` }),
      );
    }),
  );
}

function getConnectingContent(state: SessionState): {
  readonly badge: string;
  readonly heading: string;
  readonly description: string;
  readonly isConnected: boolean;
  readonly cancelLabel: string;
} {
  if (state.isMockMode) {
    return {
      badge: 'Perangkat ditemukan',
      heading: 'Menghubungkan perangkat',
      description:
        'Kedua perangkat telah terhubung ke ruang. Menyiapkan jalur WebRTC DataChannel yang terenkripsi.',
      isConnected: false,
      cancelLabel: 'Batalkan koneksi',
    };
  }

  switch (state.connectionStage) {
    case 'peer_found':
      return {
        badge: 'Perangkat ditemukan',
        heading: 'Perangkat ditemukan',
        description:
          'Kedua perangkat sudah berada di ruang yang sama. Memulai sambungan WebRTC.',
        isConnected: false,
        cancelLabel: 'Batalkan koneksi',
      };
    case 'negotiating':
      return {
        badge: 'Negosiasi WebRTC',
        heading: 'Negosiasi WebRTC',
        description:
          'Bertukar Offer/Answer SDP dan kandidat jaringan ICE untuk mencari jalur langsung antar browser.',
        isConnected: false,
        cancelLabel: 'Batalkan koneksi',
      };
    case 'connected':
      return {
        badge: 'Koneksi P2P terbuka',
        heading: 'Memverifikasi perangkat',
        description:
          'DataChannel langsung telah terbuka. Bertukar pesan hello dan menghitung kode verifikasi DTLS.',
        isConnected: true,
        cancelLabel: 'Batalkan sesi',
      };
    case 'connecting':
    default:
      return {
        badge: 'Perangkat ditemukan',
        heading: 'Menghubungkan perangkat',
        description:
          'Menyiapkan RTCPeerConnection dan saluran WebRTC DataChannel yang terenkripsi.',
        isConnected: false,
        cancelLabel: 'Batalkan koneksi',
      };
  }
}

function createConnectingView(
  state: SessionState,
  callbacks: ActiveViewCallbacks,
): HTMLElement {
  const hasValidCode =
    state.roomCode !== null && ROOM_CODE_PATTERN.test(state.roomCode);
  const content = getConnectingContent(state);
  const stageSteps = state.isMockMode
    ? []
    : getConnectingStageSteps(state.connectionStage);

  const visual = content.isConnected
    ? el(
        'div',
        {
          className:
            'mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-success-soft text-success',
        },
        icons.checkCircle('h-7 w-7'),
      )
    : el(
        'div',
        { className: 'relative mx-auto flex h-16 w-16 items-center justify-center' },
        el('div', {
          className: 'animate-pulse-ring absolute inset-0 rounded-full bg-accent/15',
          attrs: { 'aria-hidden': 'true' },
        }),
        el(
          'div',
          {
            className:
              'relative flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent',
          },
          el('div', { className: 'animate-spin-slow' }, icons.loader('w-5 h-5')),
        ),
      );

  const badgeClass = content.isConnected
    ? 'inline-flex items-center gap-1.5 rounded-full border border-success/25 bg-success-soft px-3 py-1 text-[11.5px] font-medium text-success'
    : 'inline-flex items-center gap-1.5 rounded-full border border-accent/20 bg-accent-soft px-3 py-1 text-[11.5px] font-medium text-accent';

  return el(
    'div',
    {
      className: 'animate-view-enter space-y-5 py-3 text-center',
      attrs: { role: 'status', 'aria-busy': content.isConnected ? 'false' : 'true' },
    },
    visual,
    el(
      'div',
      { className: 'flex flex-col items-center space-y-2' },
      el(
        'span',
        { className: badgeClass },
        content.isConnected ? icons.checkCircle('h-3.5 w-3.5') : null,
        el('span', { text: content.badge }),
      ),
      el('h1', {
        className: 'text-xl font-semibold tracking-tight text-ink',
        text: content.heading,
      }),
      el('p', {
        className: 'max-w-[38ch] text-sm leading-relaxed text-ink-muted',
        text: content.description,
      }),
      hasValidCode && state.roomCode
        ? el('div', { className: 'pt-1' }, renderRoomCodePill(state.roomCode))
        : null,
    ),
    renderConnectingStageList(stageSteps),
    !content.isConnected
      ? el('p', {
          className: 'mx-auto max-w-[38ch] text-[11.5px] leading-relaxed text-ink-subtle',
          text: 'Proses koneksi langsung dapat memerlukan hingga 20 detik tergantung kondisi jaringan.',
        })
      : null,
    createCancelButton(callbacks.onCancel, content.cancelLabel),
  );
}

function createHandshakingView(
  state: SessionState,
  callbacks: ActiveViewCallbacks,
): HTMLElement {
  const verifyCode = state.verificationCode ?? '0000 · 0000';
  let decisionLocked = false;

  const lockActions = (btnA: HTMLButtonElement, btnB: HTMLButtonElement): void => {
    decisionLocked = true;
    btnA.disabled = true;
    btnB.disabled = true;
  };

  let actions: HTMLElement;
  if (state.role === 'sender') {
    const rejectBtn = el(
      'button',
      {
        className:
          'min-h-[44px] rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:border-danger/30 hover:bg-danger-soft hover:text-danger disabled:cursor-not-allowed disabled:opacity-50',
        attrs: { type: 'button' },
      },
      el('span', { text: 'Tidak cocok' }),
    );
    const approveBtn = el(
      'button',
      {
        className:
          'min-h-[44px] rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white shadow-button transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50',
        attrs: { type: 'button' },
      },
      el('span', { text: 'Kode cocok, lanjut' }),
    );

    rejectBtn.addEventListener('click', () => {
      if (decisionLocked) return;
      rejectBtn.setAttribute('aria-busy', 'true');
      lockActions(rejectBtn, approveBtn);
      callbacks.onRejectVerification();
    });
    approveBtn.addEventListener('click', () => {
      if (decisionLocked) return;
      approveBtn.setAttribute('aria-busy', 'true');
      lockActions(rejectBtn, approveBtn);
      callbacks.onApproveVerification();
    });

    actions = el(
      'div',
      { className: 'space-y-3' },
      el(
        'div',
        { className: 'grid grid-cols-1 gap-2.5 sm:grid-cols-2' },
        rejectBtn,
        approveBtn,
      ),
      createCancelButton(callbacks.onCancel, 'Batalkan sesi'),
    );
  } else {
    actions = el(
      'div',
      { className: 'space-y-3' },
      el(
        'div',
        {
          className:
            'rounded-xl bg-surface-subtle px-3.5 py-2.5 text-center text-xs leading-relaxed text-ink-muted',
        },
        el('p', {
          className: 'font-medium text-ink',
          text: 'Menunggu konfirmasi pengirim.',
        }),
        el('p', {
          className: 'mt-1',
          text: 'Bandingkan layar secara langsung atau bacakan kode melalui telepon atau saluran komunikasi tepercaya.',
        }),
      ),
      createCancelButton(callbacks.onCancel),
    );
  }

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
        text: 'Cocokkan kode verifikasi.',
      }),
      el('p', {
        className: 'max-w-[40ch] text-sm leading-relaxed text-ink-muted',
        text: 'Bandingkan kedua layar atau gunakan panggilan tepercaya. Kode verifikasi ini berbeda dari kode ruang 6 digit dan tidak melewati server signaling.',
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
          'mt-2 font-mono text-[24px] font-bold tracking-[0.12em] text-ink tabular-nums sm:text-[32px] sm:tracking-[0.14em]',
        text: verifyCode,
      }),
      state.effectiveMaxBytes !== null
        ? el('p', {
            className: 'mt-2 text-xs text-ink-subtle tabular-nums',
            text: `Batas efektif sesi: ${formatBinarySize(state.effectiveMaxBytes)}`,
          })
        : null,
    ),
    state.role === 'sender'
      ? el('p', {
          className: 'text-center text-xs leading-relaxed text-ink-subtle',
          text: 'Metadata file baru akan dikirim setelah Anda menekan tombol “Kode cocok, lanjut”.',
        })
      : null,
    actions,
  );
}

function createWaitingApprovalView(
  state: SessionState,
  callbacks: ActiveViewCallbacks,
): HTMLElement {
  const file = state.offeredFile ?? state.selectedFile;
  const safeFileName = file ? getSafeDisplayFilename(file.name) : null;
  const safeFileMime = file ? sanitizeMimeType(file.mime) : null;

  // Phase 6B: setelah Accept, tampilkan status disetujui tanpa simulasi transfer atau progress palsu.
  if (state.approvalAccepted) {
    return el(
      'div',
      {
        className: 'animate-view-enter space-y-5 text-center',
        attrs: { role: 'status' },
      },
      el(
        'div',
        {
          className:
            'mx-auto flex h-13 w-13 items-center justify-center rounded-2xl bg-success-soft text-success',
        },
        icons.checkCircle('h-7 w-7'),
      ),
      el(
        'div',
        { className: 'space-y-1.5' },
        el('h1', {
          className: 'text-[22px] font-semibold tracking-tight text-ink',
          text: 'File diterima untuk ditransfer.',
        }),
        el('p', {
          className: 'mx-auto max-w-[38ch] text-sm leading-relaxed text-ink-muted',
          text: 'File telah disetujui. Menyiapkan transfer file...',
        }),
      ),
      file
        ? el(
            'div',
            {
              className:
                'mx-auto flex max-w-full items-center gap-3 rounded-xl border border-line bg-surface-subtle/60 px-3.5 py-2.5 text-left',
            },
            icons.file('h-4 w-4 shrink-0 text-success'),
            el(
              'div',
              { className: 'min-w-0 flex-1' },
              el('p', {
                className: 'break-words text-sm font-medium text-ink',
                text: safeFileName ?? 'download.bin',
              }),
              el('p', {
                className: 'mt-0.5 text-xs text-ink-muted tabular-nums',
                text: `${formatBinarySize(file.size)} · Tipe yang diklaim: ${safeFileMime ?? 'application/octet-stream'}`,
              }),
            ),
          )
        : null,
      el(
        'button',
        {
          className:
            'flex min-h-[46px] w-full items-center justify-center rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white shadow-button transition-colors hover:bg-accent-hover',
          attrs: { type: 'button' },
          on: { click: callbacks.onCloseAccepted },
        },
        el('span', { text: 'Selesai & tutup sesi' }),
      ),
    );
  }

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
          text: 'Menunggu persetujuan penerima.',
        }),
        el('p', {
          className: 'text-sm leading-relaxed text-ink-muted',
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
              text: safeFileName ?? 'download.bin',
              attrs: { title: safeFileName ?? 'download.bin' },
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

  let localLocked = state.approvalDecisionLocked;
  const declineBtn = el(
    'button',
    {
      className:
        'min-h-[46px] rounded-xl border border-line bg-surface px-4 py-3 text-sm font-medium text-ink transition-colors hover:border-danger/30 hover:bg-danger-soft hover:text-danger disabled:cursor-not-allowed disabled:opacity-50',
      attrs: {
        type: 'button',
        disabled: localLocked ? true : undefined,
      },
    },
    el('span', { text: 'Tolak' }),
  );
  const acceptBtn = el(
    'button',
    {
      className:
        'min-h-[46px] rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white shadow-button transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50',
      attrs: {
        type: 'button',
        disabled: localLocked ? true : undefined,
      },
    },
    el('span', { text: 'Terima' }),
  );

  declineBtn.addEventListener('click', () => {
    if (localLocked) return;
    localLocked = true;
    declineBtn.setAttribute('aria-busy', 'true');
    declineBtn.disabled = true;
    acceptBtn.disabled = true;
    callbacks.onDeclineFile();
  });
  acceptBtn.addEventListener('click', () => {
    if (localLocked) return;
    localLocked = true;
    acceptBtn.setAttribute('aria-busy', 'true');
    declineBtn.disabled = true;
    acceptBtn.disabled = true;
    callbacks.onAcceptFile();
  });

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
                className:
                  'break-words [overflow-wrap:anywhere] text-sm font-semibold text-ink',
                text: safeFileName ?? 'download.bin',
              }),
              el('p', {
                className: 'mt-1 text-xs text-ink-muted tabular-nums',
                text: `${formatBinarySize(file.size)} · Tipe yang diklaim: ${safeFileMime ?? 'application/octet-stream'}`,
              }),
              el('p', {
                className: 'mt-1 text-[11px] text-ink-subtle',
                text: 'Tipe file merupakan klaim pengirim dan belum diverifikasi oleh aplikasi.',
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
        attrs: { role: 'note' },
      },
      icons.alert('mt-0.5 h-4 w-4 shrink-0'),
      el('span', {
        text: 'Hanya terima file dari pengirim yang Anda kenali. BeamP2P tidak memindai isi file.',
      }),
    ),
    el(
      'div',
      { className: 'grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2' },
      declineBtn,
      acceptBtn,
    ),
  );
}

export function createActiveView(
  state: SessionState,
  callbacks: ActiveViewCallbacks,
): HTMLElement {
  // Bersihkan pelacak kontinuitas layar transfer ketika tidak sedang di fase `transferring`.
  if (state.phase !== 'transferring') {
    resetTransferUiContinuity();
  }

  switch (state.phase) {
    case 'waiting':
      return createWaitingView(state, callbacks);
    case 'connecting':
      return createConnectingView(state, callbacks);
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
