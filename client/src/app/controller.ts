import { detectDeviceProfile, type DeviceProfile } from '../config/deviceProfile.ts';
import {
  MAX_SENDER_BYTES,
  ROOM_CODE_PATTERN,
} from '../config/protocol.ts';
import { MockSessionDriver } from '../mock/driver.ts';
import { MOCK_SAMPLE_FILES, MOCK_STATE_PRESETS } from '../mock/presets.ts';
import {
  createInitialState,
  sessionReducer,
} from '../session/reducer.ts';
import type { SessionAction, SessionState } from '../session/types.ts';
import { sanitizeFilename, sanitizeMimeType } from '../transfer/metadata.ts';
import { formatBinarySize, formatCountdown } from '../transfer/metrics.ts';
import { createHeader } from '../ui/components/header.ts';
import { createHelpDialog, type HelpDialogController } from '../ui/components/helpDialog.ts';
import { createLandscape, type LandscapeController } from '../ui/components/landscape.ts';
import { createMockDrawer } from '../ui/components/mockDrawer.ts';
import { createModeSwitch } from '../ui/components/modeSwitch.ts';
import { createPrivacyNote } from '../ui/components/privacyNote.ts';
import { createFlowStepper } from '../ui/components/stepper.ts';
import { createWindowFrame } from '../ui/components/windowFrame.ts';
import { clear, el } from '../ui/dom.ts';
import { consumeJoinCodeFragment } from '../ui/utils/joinFragment.ts';
import {
  applyTheme,
  initSceneVisibilityPause,
  resolveInitialTheme,
  toggleTheme,
  type BeamTheme,
} from '../ui/utils/theme.ts';
import { isSafeBlobDownloadUrl } from '../ui/utils/transferFormat.ts';
import { createActiveView } from '../ui/views/activeViews.ts';
import { createIdleView } from '../ui/views/idleView.ts';
import {
  createCompletedView,
  createTerminalErrorView,
} from '../ui/views/terminalViews.ts';
import { describeOutcome } from './messages.ts';
import { resolveEnv } from '../config/env.ts';
import { WebSocketSignalingClient } from '../transport/signaling.ts';
import { RoomDriver } from './roomDriver.ts';

export class BeamAppController {
  // File asli tetap lokal. Reducer dan UI hanya memerlukan ringkasan.
  private sourceFile: File | null = null;
  private readonly root: HTMLElement;
  private readonly profile: DeviceProfile;
  private readonly liveRegion: HTMLElement;
  private readonly landscape: LandscapeController;
  private readonly helpDialog: HelpDialogController;
  private readonly foregroundShell: HTMLElement;
  private readonly driver: MockSessionDriver | RoomDriver;
  private state: SessionState;
  private theme: BeamTheme;
  private isMockDrawerOpen = false;

  constructor(root: HTMLElement) {
    this.root = root;
    this.profile = detectDeviceProfile();
    this.theme = resolveInitialTheme();
    applyTheme(this.theme);
    initSceneVisibilityPause();

    const env = resolveEnv();
    this.state = createInitialState(this.profile.defaultMaxBytes, 'sender', env.mockMode);
    const dispatch = (action: SessionAction) => this.dispatch(action);
    this.driver = env.mockMode
      ? new MockSessionDriver(dispatch, () => this.state.generationId)
      : new RoomDriver(
          dispatch,
          () => this.state,
          () => new WebSocketSignalingClient(env.wsUrl),
          undefined,
          { stunUrl: env.stunUrl, getFile: () => this.sourceFile },
        );
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.driver instanceof RoomDriver) this.driver.checkTransfer();
    });
    window.addEventListener('pagehide', () => {
      this.sourceFile = null;
      if (this.state.receivedFile && !this.state.isMockMode) {
        this.driver.stop();
        this.dispatch({ type: 'RESET' });
        return;
      }
      if (
        this.state.phase === 'waiting' ||
        this.state.phase === 'connecting' ||
        this.state.phase === 'handshaking' ||
        this.state.phase === 'waiting_approval' ||
        this.state.phase === 'transferring'
      ) {
        this.driver.cancel();
      } else {
        this.driver.stop();
      }
    });

    this.liveRegion = el('div', {
      className: 'sr-only',
      attrs: { 'aria-live': 'polite', 'aria-atomic': 'true' },
    });

    // Bangun latar lanskap pixel-art & dialog bantuan SEKALI saja agar
    // pembaruan progres transfer (~500 ms) tidak pernah membangun ulang lanskap.
    this.landscape = createLandscape();
    this.helpDialog = createHelpDialog();
    this.foregroundShell = el('div', { className: 'app-shell' });

    clear(this.root);
    this.root.appendChild(this.landscape.element);
    this.root.appendChild(this.foregroundShell);
    this.root.appendChild(this.helpDialog.element);
    this.root.appendChild(this.liveRegion);

    // Baca tautan QR `#join=XXXXXX` sekali dan bersihkan URL (PRD 7.1).
    const initialJoinCode = consumeJoinCodeFragment();
    if (initialJoinCode) {
      this.state = {
        ...this.state,
        role: 'receiver',
        joinCodeInput: initialJoinCode,
        announcement: `Kode ruang ${initialJoinCode.split('').join(' ')} dimuat dari tautan. Tekan Gabung untuk melanjutkan.`,
      };
    }

    this.render();
  }

  private dispatch(action: SessionAction): void {
    const prev = this.state;
    this.state = sessionReducer(prev, action);
    if (!this.state.selectedFile) this.sourceFile = null;
    if (
      prev.receivedFile?.downloadUrl &&
      prev.receivedFile.downloadUrl !== this.state.receivedFile?.downloadUrl
    ) {
      releaseDownload(prev.receivedFile);
    }

    if (this.state.announcement !== prev.announcement) {
      this.liveRegion.textContent = this.state.announcement;
    }

    if (action.type === 'SET_JOIN_CODE_INPUT') {
      return;
    }
    if (action.type === 'TICK_ROOM_TTL') {
      this.patchTtlDisplay();
      if (this.state.roomTtlSec === 0) {
        this.driver.stop();
        this.dispatch({
          type: 'ENTER_ERROR',
          code: 'ROOM_EXPIRED',
          message: describeOutcome('ROOM_EXPIRED'),
        });
      }
      return;
    }

    this.render();
  }

  private patchTtlDisplay(): void {
    const node = this.foregroundShell.querySelector<HTMLElement>('[data-ttl-value="true"]');
    if (node && this.state.roomTtlSec !== null) {
      node.textContent = formatCountdown(this.state.roomTtlSec);
    }
  }

  private handlePickFiles(files: FileList | null): void {
    if (!files || files.length === 0) return;

    if (files.length > 1) {
      this.dispatch({
        type: 'SET_LOCAL_NOTICE',
        notice: {
          tone: 'error',
          message:
            'Pilih tepat satu file per ruang. Pengiriman multi-file belum tersedia pada MVP.',
        },
      });
      return;
    }

    const file = files.item(0);
    if (!file) return;

    if (!Number.isSafeInteger(file.size) || file.size < 0) {
      this.dispatch({
        type: 'SET_LOCAL_NOTICE',
        notice: {
          tone: 'error',
          message: 'Ukuran file tidak valid. Pilih ulang file dari perangkat.',
        },
      });
      return;
    }

    if (file.size > MAX_SENDER_BYTES) {
      this.dispatch({
        type: 'SET_LOCAL_NOTICE',
        notice: {
          tone: 'error',
          message: `Ukuran file (${formatBinarySize(file.size)}) melebihi batas pengirim ${formatBinarySize(MAX_SENDER_BYTES)}.`,
        },
      });
      return;
    }

    if (!this.state.isMockMode) this.sourceFile = file;
    this.dispatch({
      type: 'SET_SELECTED_FILE',
      file: {
        name: sanitizeFilename(file.name),
        size: file.size,
        mime: sanitizeMimeType(file.type),
        lastModified: file.lastModified,
      },
    });
  }

  private handleCreateRoom(): void {
    if (this.state.phase !== 'idle' || this.state.role !== 'sender') return;
    if (!this.state.selectedFile) {
      this.dispatch({
        type: 'SET_LOCAL_NOTICE',
        notice: {
          tone: 'warning',
          message: 'Pilih satu file terlebih dahulu sebelum membuat ruang.',
        },
      });
      return;
    }
    if (this.driver instanceof RoomDriver) return this.driver.start();
    this.driver.startSenderWaiting(
      this.state.selectedFile,
      this.state.maxReceiverBytes,
    );
  }

  private handleJoinRoom(rawCode: string): void {
    if (this.state.phase !== 'idle' || this.state.role !== 'receiver') return;
    const code = rawCode;
    if (!ROOM_CODE_PATTERN.test(code)) {
      this.dispatch({
        type: 'SET_LOCAL_NOTICE',
        notice: {
          tone: 'error',
          message: 'Masukkan tepat enam angka (contoh: 042731).',
        },
      });
      return;
    }
    if (this.driver instanceof RoomDriver) return this.driver.start(code);
    this.driver.startReceiverJoin(code, this.state.maxReceiverBytes);
  }

  private handleToggleTheme(): void {
    this.theme = toggleTheme(this.theme);
    this.render();
  }

  private renderMainContent(): HTMLElement {
    const state = this.state;
    const driver = this.driver;

    switch (state.phase) {
      case 'idle':
        return createIdleView(state, this.profile, {
          onPickFiles: (files) => this.handlePickFiles(files),
          onClearFile: () =>
            this.dispatch({ type: 'SET_SELECTED_FILE', file: null }),
          onCreateRoom: () => this.handleCreateRoom(),
          onJoinCodeChange: (value) =>
            this.dispatch({ type: 'SET_JOIN_CODE_INPUT', value }),
          onJoinRoom: (code) => this.handleJoinRoom(code),
          onLimitChange: (bytes) =>
            this.dispatch({ type: 'SET_MAX_RECEIVER_BYTES', bytes }),
        });

      case 'waiting':
      case 'connecting':
      case 'handshaking':
      case 'waiting_approval':
      case 'transferring': {
        const view = createActiveView(state, {
          onCancel: () => this.driver.cancel(),
          onMockPeerJoined: () => {
            if (driver instanceof MockSessionDriver && state.roomCode) {
              driver.simulatePeerJoinedAsSender(
                state.roomCode,
                state.maxReceiverBytes,
              );
            }
          },
          onApproveVerification: () => {
            if (driver instanceof RoomDriver) {
              driver.confirmVerification();
              return;
            }
            const file = state.selectedFile ?? MOCK_SAMPLE_FILES.photo;
            driver.senderApproveVerification(file);
          },
          onRejectVerification: () => {
            if (driver instanceof RoomDriver) {
              driver.rejectVerification();
              return;
            }
            driver.verificationMismatch();
          },
          onAcceptFile: () => {
            if (driver instanceof RoomDriver) {
              driver.acceptFile();
              return;
            }
            const file = state.offeredFile ?? MOCK_SAMPLE_FILES.pdf;
            driver.receiverAccept(file);
          },
          onDeclineFile: () => {
            if (driver instanceof RoomDriver) {
              driver.declineFile();
              return;
            }
            driver.receiverDecline();
          },
          onCloseAccepted: () => {
            this.driver.stop();
            this.dispatch({ type: 'RESET', keepRole: true, keepFile: false });
          },
        });
        if (!state.isMockMode) {
          for (const button of view.querySelectorAll('button')) {
            if (button.textContent?.includes('Simulasikan perangkat bergabung')) button.remove();
          }
        }
        return view;
      }

      case 'completed':
        return createCompletedView(state, {
          onReset: () => {
            this.driver.stop();
            this.dispatch({ type: 'RESET', keepRole: true, keepFile: false });
          },
          onMockSaveFile: () => {
            // Pada mode nyata, tautan `<a download>` memicu unduhan Blob.
          },
        });

      case 'error':
      case 'cancelled':
        return createTerminalErrorView(state, {
          onReset: () => {
            this.driver.stop();
            this.dispatch({
              type: 'RESET',
              keepRole: true,
              keepFile: state.role === 'sender',
            });
          },
          onMockSaveFile: () => undefined,
        });
    }
  }

  private render(): void {
    const state = this.state;

    // Sinkronkan ekspresi CRT & status paket pada lanskap tanpa membangun ulang DOM-nya.
    this.landscape.update(state);

    const header = createHeader(
      () => {
        this.driver.stop();
        this.dispatch({ type: 'RESET', keepRole: false, keepFile: false });
      },
      {
        isMockMode: state.isMockMode,
        theme: this.theme,
        onOpenHelp: () => this.helpDialog.open(),
        onToggleTheme: () => this.handleToggleTheme(),
      },
    );

    const showModeSwitch = state.phase === 'idle';
    const showStepper =
      state.phase === 'waiting' ||
      state.phase === 'connecting' ||
      state.phase === 'handshaking' ||
      state.phase === 'waiting_approval' ||
      state.phase === 'transferring';

    const mainView = this.renderMainContent();

    const windowContent = showModeSwitch
      ? el(
          'div',
          {},
          createModeSwitch(state.role, (role) => {
            this.driver.stop();
            this.dispatch({ type: 'SWITCH_ROLE', role });
          }),
          el('div', { className: 'pixel-tab-panel' }, mainView),
        )
      : el(
          'div',
          {},
          showStepper ? createFlowStepper(state.phase) : null,
          mainView,
        );

    const appWindow = createWindowFrame(
      {
        phase: state.phase,
        isMockMode: state.isMockMode,
      },
      windowContent,
    );

    const privacyNote = state.phase === 'idle' ? createPrivacyNote() : null;

    const mockDrawer =
      state.isMockMode &&
      createMockDrawer(
        MOCK_STATE_PRESETS,
        state.activePresetId,
        this.isMockDrawerOpen,
        () => {
          this.isMockDrawerOpen = !this.isMockDrawerOpen;
          this.render();
        },
        (preset) => {
          this.driver.stop();
          this.dispatch({
            type: 'APPLY_SNAPSHOT',
            state: preset.state,
            presetId: preset.id,
          });
        },
      );

    clear(this.foregroundShell);
    this.foregroundShell.appendChild(header);
    this.foregroundShell.appendChild(
      el('main', { className: 'app-main' }, appWindow, privacyNote, mockDrawer),
    );
  }
}

/** URL tetap hidup setelah klik Simpan dan setelah koneksi ditutup. */
export function releaseDownload(file: SessionState['receivedFile']): void {
  if (file?.downloadUrl && !file.isMock && isSafeBlobDownloadUrl(file.downloadUrl)) {
    URL.revokeObjectURL(file.downloadUrl);
  }
}
