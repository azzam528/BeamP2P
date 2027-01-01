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
import {
  createCrtComputerSprite,
  createPixelPacket,
} from '../pixelArt/sprites.ts';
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
      className: 'pixel-btn pixel-btn-secondary w-full text-[15px]',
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
        'inline-flex items-center gap-1.5 border-2 border-line bg-surface-subtle px-2.5 py-1 font-mono text-xs font-bold text-ink tabular-nums',
      attrs: { 'aria-label': `Kode ruang ${spokenDigits(roomCode)}` },
    },
    el('span', { className: 'font-pixel text-[9.5px] text-ink-subtle uppercase', text: 'Ruang' }),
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
        'pixel-card flex items-center gap-2.5 px-3 py-2 text-xs text-ink-muted',
    },
    icons.file('h-4 w-4 shrink-0 text-accent'),
    el('span', {
      className: 'min-w-0 flex-1 truncate font-bold text-ink',
      text: safeName,
      attrs: { title: safeName },
    }),
    el('span', {
      className: 'shrink-0 font-mono font-semibold tabular-nums',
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
        className: 'animate-view-enter space-y-5 py-3 text-center',
        attrs: { role: 'status', 'aria-busy': 'true' },
      },
      el(
        'div',
        { className: 'mx-auto flex justify-center' },
        createCrtComputerSprite('waiting', { className: 'h-20 w-24 pixel-art' }),
      ),
      el(
        'div',
        { className: 'space-y-2' },
        el('h1', {
          className: 'font-display text-2xl font-bold text-ink',
          text: 'Bergabung ke ruang...',
        }),
        el('p', {
          className: 'mx-auto max-w-[36ch] text-[13px] leading-relaxed text-ink-muted',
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
        className: 'animate-view-enter space-y-5 py-3 text-center',
        attrs: { role: 'status', 'aria-busy': 'true' },
      },
      el(
        'div',
        { className: 'mx-auto flex justify-center' },
        createCrtComputerSprite('waiting', { className: 'h-20 w-24 pixel-art' }),
      ),
      el(
        'div',
        { className: 'space-y-1.5' },
        el('h1', {
          className: 'font-display text-2xl font-bold text-ink',
          text: 'Membuat ruang...',
        }),
        el('p', {
          className: 'mx-auto max-w-[36ch] text-[13px] leading-relaxed text-ink-muted',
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
        className: 'animate-view-enter space-y-5 py-3 text-center',
        attrs: { role: 'alert' },
      },
      el(
        'div',
        { className: 'mx-auto flex justify-center' },
        createCrtComputerSprite('error', { className: 'h-20 w-24 pixel-art' }),
      ),
      el(
        'div',
        { className: 'space-y-1.5' },
        el('h1', {
          className: 'font-display text-2xl font-bold text-ink',
          text: 'Kode ruang tidak tersedia',
        }),
        el('p', {
          className: 'text-[13px] leading-relaxed text-ink-muted',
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
      'font-mono text-[28px] leading-none font-bold tracking-[0.16em] text-ink tabular-nums sm:text-[36px] sm:tracking-[0.18em]',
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
      className: 'pixel-btn pixel-btn-primary min-h-[38px] px-3 py-1.5 text-[14px]',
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
            'text-center text-xs font-bold',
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
          className: 'pixel-btn pixel-btn-accent w-full text-[15px]',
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
    { className: 'animate-view-enter space-y-4' },
    el(
      'div',
      { className: 'flex flex-col items-center space-y-1.5 text-center' },
      el(
        'span',
        {
          className: 'pixel-badge bg-butter text-navy',
          attrs: { role: 'status' },
        },
        el('span', {
          className: 'animate-status-dot h-2 w-2 bg-navy',
          attrs: { 'aria-hidden': 'true' },
        }),
        el('span', { text: 'Menunggu penerima' }),
      ),
      el('h1', {
        className: 'font-display text-[26px] leading-tight font-bold text-ink',
        text: 'Bagikan kode ruang',
      }),
      el('p', {
        className: 'text-[13px] text-ink-muted',
        text: 'Pindai QR atau masukkan enam digit di tab Terima.',
      }),
    ),
    el(
      'div',
      { className: 'flex flex-col items-center gap-3.5' },
      createQrCodeElement(roomCode),
      el(
        'div',
        { className: 'pixel-card-inset w-full px-4 py-3 text-center' },
        codeTextNode,
      ),
      el(
        'div',
        { className: 'flex flex-wrap items-center justify-center gap-2' },
        copyBtn,
        el(
          'span',
          {
            className:
              'inline-flex min-h-[38px] items-center gap-1.5 border-2 border-line bg-surface px-3 py-1.5 font-mono text-xs font-bold text-ink tabular-nums shadow-[2px_2px_0_var(--shadow-color)]',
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
    renderSelectedFilePill(state),
    el(
      'div',
      { className: 'space-y-2 pt-0.5' },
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
      className: 'mx-auto grid w-full grid-cols-3 gap-2 text-center',
      attrs: {
        'aria-label': 'Tahap koneksi WebRTC',
        'data-connection-stages': 'true',
      },
    },
    ...steps.map((step) => {
      const chipClass =
        step.status === 'done'
          ? 'bg-[#8ED36A] text-[#171B4B]'
          : step.status === 'active'
            ? 'bg-butter text-navy'
            : 'bg-surface-subtle text-ink-subtle';
      const statusText =
        step.status === 'done'
          ? 'selesai'
          : step.status === 'active'
            ? 'berlangsung'
            : 'menunggu';
      return el(
        'li',
        {
          className: `min-w-0 border-2 border-line px-2 py-2 font-pixel text-[10px] font-bold uppercase ${chipClass}`,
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

  const computerMood = content.isConnected ? 'completed' : 'connecting';
  const visual = el(
    'div',
    { className: 'mini-transfer-strip' },
    createCrtComputerSprite(computerMood, {
      facing: 'right',
      className: 'h-12 w-14 pixel-art shrink-0',
    }),
    el(
      'div',
      { className: 'mini-transfer-track' },
      el('div', { className: 'mini-transfer-line' }),
      !content.isConnected
        ? el(
            'div',
            { className: 'mini-packet', attrs: { 'data-dir': 'send' } },
            createPixelPacket(),
          )
        : null,
    ),
    createCrtComputerSprite(computerMood, {
      facing: 'left',
      className: 'h-12 w-14 pixel-art shrink-0',
    }),
  );

  const badgeClass = content.isConnected
    ? 'pixel-badge bg-[#8ED36A] text-[#171B4B]'
    : 'pixel-badge bg-accent-soft text-ink';

  return el(
    'div',
    {
      className: 'animate-view-enter space-y-4 py-2 text-center',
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
        className: 'font-display text-2xl font-bold text-ink',
        text: content.heading,
      }),
      el('p', {
        className: 'max-w-[38ch] text-[13px] leading-relaxed text-ink-muted',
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
        className: 'pixel-btn pixel-btn-danger text-[15px]',
        attrs: { type: 'button' },
      },
      el('span', { text: 'Tidak cocok' }),
    );
    const approveBtn = el(
      'button',
      {
        className: 'pixel-btn pixel-btn-primary text-[15px]',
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
      { className: 'space-y-2.5' },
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
      { className: 'space-y-2.5' },
      el(
        'div',
        {
          className:
            'pixel-card px-3.5 py-2.5 text-center text-xs leading-relaxed text-ink-muted',
        },
        el('p', {
          className: 'font-bold text-ink',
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
    { className: 'animate-view-enter space-y-4' },
    el(
      'div',
      { className: 'flex flex-col items-center space-y-2 text-center' },
      el(
        'div',
        {
          className:
            'flex h-12 w-12 items-center justify-center border-3 border-line bg-accent text-white shadow-[3px_3px_0_var(--shadow-color)]',
        },
        icons.shield('w-6 h-6'),
      ),
      el('h1', {
        className: 'font-display text-[26px] leading-tight font-bold text-ink',
        text: 'Cocokkan kode verifikasi.',
      }),
      el('p', {
        className: 'max-w-[40ch] text-[13px] leading-relaxed text-ink-muted',
        text: 'Bandingkan kedua layar atau gunakan panggilan tepercaya. Kode ini berbeda dari kode ruang 6 digit.',
      }),
    ),
    el(
      'div',
      {
        className: 'pixel-card-inset px-4 py-4 text-center',
      },
      el('p', {
        className: 'font-pixel text-[10px] font-bold tracking-wider text-ink-subtle uppercase',
        text: 'Kode verifikasi DTLS',
      }),
      el('p', {
        className:
          'mt-2 font-mono text-[26px] font-bold tracking-[0.12em] text-ink tabular-nums sm:text-[32px] sm:tracking-[0.14em]',
        text: verifyCode,
      }),
      state.effectiveMaxBytes !== null
        ? el('p', {
            className: 'mt-2 text-xs font-medium text-ink-subtle tabular-nums',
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

  if (state.approvalAccepted) {
    return el(
      'div',
      {
        className: 'animate-view-enter space-y-4 text-center',
        attrs: { role: 'status' },
      },
      el(
        'div',
        { className: 'mx-auto flex justify-center' },
        createCrtComputerSprite('completed', { className: 'h-20 w-24 pixel-art' }),
      ),
      el(
        'div',
        { className: 'space-y-1.5' },
        el('h1', {
          className: 'font-display text-2xl font-bold text-ink',
          text: 'File diterima untuk ditransfer.',
        }),
        el('p', {
          className: 'mx-auto max-w-[38ch] text-[13px] leading-relaxed text-ink-muted',
          text: 'File telah disetujui. Menyiapkan transfer file...',
        }),
      ),
      file
        ? el(
            'div',
            {
              className: 'pixel-card flex items-center gap-3 px-3.5 py-2.5 text-left',
            },
            icons.file('h-4 w-4 shrink-0 text-success'),
            el(
              'div',
              { className: 'min-w-0 flex-1' },
              el('p', {
                className: 'break-words text-sm font-bold text-ink',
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
          className: 'pixel-btn pixel-btn-primary w-full',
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
      { className: 'animate-view-enter space-y-5 py-2 text-center' },
      el(
        'div',
        { className: 'mx-auto flex justify-center' },
        createCrtComputerSprite('waiting_approval', { className: 'h-20 w-24 pixel-art' }),
      ),
      el(
        'div',
        { className: 'space-y-1.5' },
        el('h1', {
          className: 'font-display text-2xl font-bold text-ink',
          text: 'Menunggu persetujuan penerima.',
        }),
        el('p', {
          className: 'text-[13px] leading-relaxed text-ink-muted',
          text: 'Pengiriman belum dimulai. Tidak ada byte isi file yang dikirim sebelum penerima menyetujui.',
        }),
      ),
      file
        ? el(
            'div',
            {
              className: 'pixel-card flex items-center gap-3 px-3.5 py-2.5 text-left',
            },
            icons.file('h-4 w-4 shrink-0 text-accent'),
            el('span', {
              className: 'min-w-0 flex-1 truncate text-sm font-bold text-ink',
              text: safeFileName ?? 'download.bin',
              attrs: { title: safeFileName ?? 'download.bin' },
            }),
            el('span', {
              className: 'shrink-0 font-mono text-xs font-semibold text-ink-muted tabular-nums',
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
      className: 'pixel-btn pixel-btn-danger text-[16px]',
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
      className: 'pixel-btn pixel-btn-success text-[16px]',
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
    { className: 'animate-view-enter space-y-4' },
    el(
      'div',
      { className: 'space-y-1 text-center' },
      el('h1', {
        className: 'font-display text-[26px] leading-tight font-bold text-ink',
        text: 'Terima file ini?',
      }),
      el('p', {
        className: 'text-[13px] text-ink-muted',
        text: 'Periksa nama, ukuran, dan jenis file sebelum menerima.',
      }),
    ),
    file
      ? el(
          'div',
          { className: 'pixel-card space-y-2.5 p-3.5' },
          el(
            'div',
            { className: 'flex items-start gap-3' },
            el(
              'div',
              {
                className:
                  'flex h-11 w-11 shrink-0 items-center justify-center border-2 border-line bg-butter text-navy',
              },
              icons.file('w-5 h-5'),
            ),
            el(
              'div',
              { className: 'min-w-0 flex-1' },
              el('p', {
                className:
                  'break-words [overflow-wrap:anywhere] text-sm font-bold text-ink',
                text: safeFileName ?? 'download.bin',
              }),
              el('p', {
                className: 'mt-1 text-xs font-medium text-ink-muted tabular-nums',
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
          'flex items-start gap-2.5 border-2 border-line bg-warning-soft px-3.5 py-2.5 text-xs leading-relaxed font-medium text-warning',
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
