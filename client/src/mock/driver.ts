import {
  DEFAULT_ROOM_TTL_SEC,
  PROGRESS_UPDATE_INTERVAL_MS,
} from '../config/protocol.ts';
import { TimerBag } from '../session/timers.ts';
import type { FileSummary, SessionAction } from '../session/types.ts';
import { describeOutcome } from '../app/messages.ts';
import { MOCK_SAMPLE_FILES } from './presets.ts';

/** Menghasilkan kode 6 digit acak dengan nol di depan untuk simulasi lokal. */
function generateMockRoomCode(): string {
  const random = Math.floor(Math.random() * 1_000_000);
  return String(random).padStart(6, '0');
}

/** Menghasilkan kode verifikasi 8 hex (`XXXX · XXXX`) untuk simulasi UI. */
function generateMockVerificationCode(): string {
  const hex = () =>
    Math.floor(Math.random() * 0xffff)
      .toString(16)
      .toUpperCase()
      .padStart(4, '0');
  return `${hex()} · ${hex()}`;
}

/**
 * Driver simulasi alur UI tanpa WebSocket maupun WebRTC sungguhan.
 * Sepenuhnya terpisah agar nanti mudah diganti dengan adapter produksi.
 */
export class MockSessionDriver {
  private readonly timers = new TimerBag();
  private readonly dispatch: (action: SessionAction) => void;
  private readonly getGenerationId: () => number;

  constructor(
    dispatch: (action: SessionAction) => void,
    getGenerationId: () => number,
  ) {
    this.dispatch = dispatch;
    this.getGenerationId = getGenerationId;
  }

  stop(): void {
    this.timers.clearAll();
  }

  /** Jalankan callback hanya bila generasi sesi belum berubah. */
  private guarded(gen: number, fn: () => void): void {
    if (this.getGenerationId() === gen) {
      fn();
    }
  }

  startSenderWaiting(file: FileSummary, maxReceiverBytes: number): void {
    this.stop();
    const code = generateMockRoomCode();
    this.dispatch({
      type: 'START_WAITING_SENDER',
      roomCode: code,
      ttlSec: DEFAULT_ROOM_TTL_SEC,
    });
    const gen = this.getGenerationId();

    this.timers.every(1_000, () => {
      this.guarded(gen, () => {
        this.dispatch({ type: 'TICK_ROOM_TTL' });
      });
    });

    // Simpan konteks simulasi untuk tombol "Simulasikan perangkat bergabung".
    void file;
    void maxReceiverBytes;
  }

  simulatePeerJoinedAsSender(roomCode: string, maxReceiverBytes: number): void {
    this.stop();
    const gen = this.getGenerationId();
    this.dispatch({ type: 'ENTER_CONNECTING', roomCode });

    this.timers.after(1_100, () => {
      this.guarded(gen, () => {
        this.dispatch({
          type: 'ENTER_HANDSHAKING',
          verificationCode: generateMockVerificationCode(),
          effectiveMaxBytes: maxReceiverBytes,
        });
      });
    });
  }

  startReceiverJoin(roomCode: string, maxReceiverBytes: number): void {
    this.stop();
    this.dispatch({ type: 'START_JOINING_RECEIVER', roomCode });
    const gen = this.getGenerationId();

    this.timers.after(900, () => {
      this.guarded(gen, () => {
        this.dispatch({ type: 'ENTER_CONNECTING', roomCode });
      });
    });

    this.timers.after(2_000, () => {
      this.guarded(gen, () => {
        this.dispatch({
          type: 'ENTER_HANDSHAKING',
          verificationCode: generateMockVerificationCode(),
          effectiveMaxBytes: maxReceiverBytes,
        });
      });
    });

    // Di receiver, setelah peer sender memverifikasi, penawaran file tiba.
    this.timers.after(4_200, () => {
      this.guarded(gen, () => {
        this.dispatch({
          type: 'ENTER_WAITING_APPROVAL',
          offeredFile: MOCK_SAMPLE_FILES.pdf,
        });
      });
    });
  }

  senderApproveVerification(file: FileSummary): void {
    this.stop();
    const gen = this.getGenerationId();
    this.dispatch({ type: 'ENTER_WAITING_APPROVAL', offeredFile: file });

    // Simulasi penerima menekan Accept setelah 2 detik.
    this.timers.after(2_000, () => {
      this.guarded(gen, () => {
        this.runSimulatedTransfer(file, 'sender');
      });
    });
  }

  receiverAccept(file: FileSummary): void {
    this.stop();
    this.dispatch({ type: 'LOCK_APPROVAL_DECISION' });
    this.runSimulatedTransfer(file, 'receiver');
  }

  receiverDecline(): void {
    this.stop();
    this.dispatch({ type: 'LOCK_APPROVAL_DECISION' });
    this.dispatch({
      type: 'ENTER_CANCELLED',
      code: 'USER_DECLINED',
      message: describeOutcome('USER_DECLINED'),
    });
  }

  verificationMismatch(): void {
    this.stop();
    this.dispatch({
      type: 'ENTER_CANCELLED',
      code: 'VERIFICATION_MISMATCH',
      message: describeOutcome('VERIFICATION_MISMATCH'),
    });
  }

  cancel(): void {
    this.stop();
    this.dispatch({
      type: 'ENTER_CANCELLED',
      code: 'USER_CANCELLED',
      message: describeOutcome('USER_CANCELLED'),
    });
  }

  private runSimulatedTransfer(
    file: FileSummary,
    role: 'sender' | 'receiver',
  ): void {
    const totalBytes = file.size;
    this.dispatch({ type: 'ENTER_TRANSFERRING', totalBytes });
    const gen = this.getGenerationId();

    // File 0 byte langsung menunggu konfirmasi singkat lalu Completed (PRD 7.4).
    if (totalBytes === 0) {
      this.timers.after(500, () => {
        this.guarded(gen, () => {
          this.dispatch({
            type: 'ENTER_COMPLETED',
            receivedFile:
              role === 'receiver'
                ? {
                    name: file.name,
                    size: 0,
                    mime: file.mime,
                    downloadUrl: null,
                    isMock: true,
                  }
                : null,
          });
        });
      });
      return;
    }

    const durationMs = 4_500;
    const ticks = Math.ceil(durationMs / PROGRESS_UPDATE_INTERVAL_MS);
    let step = 0;

    this.timers.every(PROGRESS_UPDATE_INTERVAL_MS, () => {
      this.guarded(gen, () => {
        step += 1;
        const progress = Math.min(1, step / ticks);
        const transferred = Math.floor(totalBytes * progress);
        const speed = totalBytes / (durationMs / 1_000);
        const remainingBytes = Math.max(0, totalBytes - transferred);
        const eta = speed > 0 ? Math.ceil(remainingBytes / speed) : null;

        if (step >= ticks) {
          this.stop();
          if (role === 'sender') {
            // Tampilkan "Menunggu konfirmasi" sesaat sebelum `complete`.
            this.dispatch({
              type: 'UPDATE_TRANSFER',
              metrics: {
                bytesTransferred: totalBytes,
                totalBytes,
                bytesPerSecond: speed,
                etaSeconds: null,
                awaitingConfirmation: true,
                reconnecting: false,
              },
            });
            this.timers.after(700, () => {
              this.guarded(gen, () => {
                this.dispatch({ type: 'ENTER_COMPLETED', receivedFile: null });
              });
            });
          } else {
            this.dispatch({
              type: 'ENTER_COMPLETED',
              receivedFile: {
                name: file.name,
                size: file.size,
                mime: file.mime,
                downloadUrl: null,
                isMock: true,
              },
            });
          }
          return;
        }

        this.dispatch({
          type: 'UPDATE_TRANSFER',
          metrics: {
            bytesTransferred: transferred,
            totalBytes,
            bytesPerSecond: speed,
            etaSeconds: eta,
            awaitingConfirmation: false,
            reconnecting: false,
          },
        });
      });
    });
  }
}
