import {
  ACK_TIMEOUT_MS, CHUNK_SIZE_BYTES, LOW_WATERMARK_BYTES, PROGRESS_UPDATE_INTERVAL_MS,
  RECONNECT_PAUSE_MS, STALL_TIMEOUT_MS, MAX_SENDER_BYTES,
} from '../config/protocol.ts';
import { TimerBag, type MonotonicClock } from '../session/timers.ts';
import type {
  FileSummary, PeerRole, ReceivedFileReady, SessionOutcomeCode, TransferMetrics,
} from '../session/types.ts';
import { createDcMessage, isInvalidErrorFrame, parseDcControlMessage, type DcErrorCode } from './dcProtocol.ts';
import { TransferRate } from './metrics.ts';
import type { ChannelWriter } from './writer.ts';

interface TransferOptions {
  role: PeerRole;
  metadata: FileSummary;
  maxBytes: number;
  file: File | null;
  writer: ChannelWriter;
  clock: MonotonicClock;
  isCurrent: () => boolean;
  onMetrics: (metrics: TransferMetrics) => void;
  onCompleted: (file: ReceivedFileReady | null) => void;
  onFailure: (code: SessionOutcomeCode) => void;
  onClose: () => void;
}

/** Satu objek per persetujuan. Semua penghitung dimulai dari nol saat retry. */
export class FileTransfer {
  private readonly options: TransferOptions;
  private readonly timers: TimerBag;
  private readonly reconnectTimer: TimerBag;
  private lastMetrics: TransferMetrics | null = null;
  private readonly abort = new AbortController();
  private readonly rate = new TransferRate();
  private readonly parts: ArrayBuffer[] = [];
  private started = false;
  private queued = 0;
  private confirmed = 0;
  private reported = 0;
  private awaitingConfirmation = false;
  private waitingForAck = false;
  private deadline = 0;
  private reconnectDeadline: number | null = null;
  private resume: (() => void) | null = null;

  constructor(options: TransferOptions) {
    this.options = options;
    this.reconnectTimer = new TimerBag(options.clock);
    this.timers = new TimerBag(options.clock);
  }

  /** RoomDriver hanya memanggil ini setelah accept sah pada channel yang sama. */
  start(disconnected = false): void {
    if (this.started || !this.active()) return;
    this.started = true;
    const { metadata, maxBytes, file, role, writer, clock } = this.options;
    if (!Number.isSafeInteger(metadata.size) || metadata.size < 0) return this.fail('SIZE_MISMATCH');
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) return this.fail('PROTOCOL_ERROR');
    if (metadata.size > Math.min(MAX_SENDER_BYTES, maxBytes)) return this.fail('TOO_LARGE');
    if (role === 'sender') {
      if (!file) return this.fail('READ_FAILED');
      if (file.size !== metadata.size) return this.fail('SIZE_MISMATCH');
    }
    if (writer.channel.readyState !== 'open') return this.fail('PEER_DISCONNECTED');
    writer.channel.bufferedAmountLowThreshold = LOW_WATERMARK_BYTES;
    this.deadline = clock.now() + STALL_TIMEOUT_MS;
    this.watchDeadline();
    this.rate.sample(clock.now(), 0, metadata.size, false);
    this.timers.every(PROGRESS_UPDATE_INTERVAL_MS, () => {
      if (!this.checkActive() || this.waitingForAck) return;
      if (role === 'receiver' && !this.reportProgress()) return;
      this.updateMetrics();
    });
    if (disconnected) this.setDisconnected(true);
    if (role === 'sender' && file) void this.sendFile(file);
  }

  private active(): boolean {
    return !this.abort.signal.aborted && this.options.isCurrent();
  }

  /** Periksa ulang saat tab aktif kembali karena browser bisa menunda timer. */
  checkActive(): boolean {
    if (!this.active()) return false;
    if (this.waitingForAck) return true;
    const now = this.options.clock.now();
    if (this.reconnectDeadline !== null && now >= this.reconnectDeadline) {
      this.fail('PEER_DISCONNECTED');
      return false;
    }
    if (now >= this.deadline) {
      this.fail('TIMEOUT');
      return false;
    }
    if (this.options.writer.channel.readyState !== 'open') {
      this.fail('PEER_DISCONNECTED');
      return false;
    }
    return true;
  }

  private watchDeadline(): void {
    // Cukup satu timer walau ribuan chunk memperpanjang deadline.
    this.timers.after(this.deadline - this.options.clock.now(), () => {
      if (this.checkActive() && !this.waitingForAck) this.watchDeadline();
    });
  }

  setDisconnected(disconnected: boolean): void {
    if (!this.checkActive() || this.waitingForAck) return;
    if (disconnected === (this.reconnectDeadline !== null)) return;
    if (disconnected) {
      this.reconnectDeadline = this.options.clock.now() + RECONNECT_PAUSE_MS;
      this.reconnectTimer.after(RECONNECT_PAUSE_MS, () => this.checkActive());
    } else {
      this.reconnectTimer.clearAll();
      this.reconnectDeadline = null;
      this.resume?.();
      this.resume = null;
    }
    this.updateMetrics();
  }

  /** await memberi kesempatan untuk Cancel. Periksa sesi lagi setelah setiap jeda. */
  private async sendFile(file: File): Promise<void> {
    const { writer, clock } = this.options;
    let chunks = 0;
    while (true) {
      if (!this.checkActive()) return;
      if (this.reconnectDeadline !== null) {
        await new Promise<void>((resolve) => { this.resume = resolve; });
        continue;
      }
      // fin juga harus menunggu ICE pulih, termasuk untuk file kosong.
      if (this.queued === file.size) break;
      const length = Math.min(CHUNK_SIZE_BYTES, file.size - this.queued);
      if (writer.needsDrain(length)) {
        const drained = await writer.waitUntilLow(clock, this.abort.signal);
        if (drained !== 'ready') return this.fail(drained);
        continue;
      }
      let part: ArrayBuffer;
      try {
        part = await file.slice(this.queued, this.queued + length).arrayBuffer();
      } catch {
        return this.fail('READ_FAILED');
      }
      if (!this.checkActive()) return;
      if (part.byteLength !== length) return this.fail('READ_FAILED');
      while (this.reconnectDeadline !== null) {
        await new Promise<void>((resolve) => { this.resume = resolve; });
        if (!this.checkActive()) return;
      }
      if (!writer.send(part)) return this.fail('BUFFER_FAILED');
      this.queued += length;
      chunks += 1;
      if (chunks % 32 === 0) {
        await new Promise<void>((resolve) => this.timers.after(0, resolve));
      }
    }
    if (!this.checkActive()) return;
    if (this.queued !== this.options.metadata.size) return this.fail('SIZE_MISMATCH');
    if (!writer.send(createDcMessage.fin(this.queued, chunks))) return this.fail('BUFFER_FAILED');
    this.awaitingConfirmation = true;
    this.deadline = clock.now() + STALL_TIMEOUT_MS;
    this.updateMetrics();
  }

  /** Memproses frame secara sinkron sesuai urutan SCTP. */
  receive(data: unknown): void {
    if (!this.started || !this.active()) return;
    const message = typeof data === 'string' ? parseDcControlMessage(data) : null;
    if (this.waitingForAck) {
      // Hanya ack yang sah. Abaikan frame terlambat tanpa memperpanjang timer.
      if (message?.type === 'ack') this.finishTransport();
      return;
    }
    if (message?.type === 'error') return this.fail(message.code, false);
    if (!message && typeof data === 'string' && isInvalidErrorFrame(data)) {
      return this.fail('PROTOCOL_ERROR', false);
    }
    if (message?.type === 'cancel') return this.cancel(false);
    if (!this.checkActive()) return;
    const { role, metadata, clock } = this.options;
    if (role === 'receiver' && data instanceof ArrayBuffer) {
      return this.receiveChunk(data);
    }
    if (role === 'sender' && message?.type === 'progress') {
      if (message.bytes <= this.confirmed || message.bytes > this.queued) {
        return this.fail('PROTOCOL_ERROR');
      }
      this.confirmed = message.bytes;
      if (!this.awaitingConfirmation) this.deadline = clock.now() + STALL_TIMEOUT_MS;
      return;
    }
    if (role === 'receiver' && message?.type === 'fin') {
      if (message.bytes !== metadata.size || this.confirmed !== metadata.size ||
          message.chunks !== this.parts.length || message.chunks !== Math.ceil(metadata.size / CHUNK_SIZE_BYTES)) {
        return this.fail('SIZE_MISMATCH');
      }
      return this.prepareDownload();
    }
    if (role === 'sender' && this.awaitingConfirmation && message?.type === 'complete') {
      if (message.bytes !== metadata.size || message.chunks !== Math.ceil(metadata.size / CHUNK_SIZE_BYTES)) {
        return this.fail('SIZE_MISMATCH');
      }
      if (!this.options.writer.send(createDcMessage.ack())) return this.fail('BUFFER_FAILED');
      this.stop();
      this.options.onCompleted(null);
      this.options.onClose();
      return;
    }
    this.fail('PROTOCOL_ERROR');
  }

  private receiveChunk(data: ArrayBuffer): void {
    const { metadata, clock } = this.options;
    const expected = Math.min(CHUNK_SIZE_BYTES, metadata.size - this.confirmed);
    if (expected <= 0 || data.byteLength !== expected) return this.fail('SIZE_MISMATCH');
    try {
      this.parts.push(data);
    } catch {
      return this.fail('BUFFER_FAILED');
    }
    this.confirmed += expected;
    this.deadline = clock.now() + STALL_TIMEOUT_MS;
    if (this.confirmed === metadata.size) this.reportProgress();
  }

  private reportProgress(): boolean {
    if (this.confirmed === this.reported) return true;
    if (!this.options.writer.send(createDcMessage.progress(this.confirmed))) {
      this.fail('BUFFER_FAILED');
      return false;
    }
    this.reported = this.confirmed;
    return true;
  }

  /** Blob memiliki salinan byte sendiri. Controller memegang URL sampai reset. */
  private prepareDownload(): void {
    const { metadata, writer } = this.options;
    const chunks = this.parts.length;
    const mime = 'application/octet-stream';
    let downloadUrl: string;
    try {
      const blob = new Blob(this.parts, { type: mime });
      this.parts.length = 0;
      if (blob.size !== metadata.size) return this.fail('SIZE_MISMATCH');
      downloadUrl = URL.createObjectURL(blob);
    } catch {
      return this.fail('BUFFER_FAILED');
    }
    if (!writer.send(createDcMessage.complete(metadata.size, chunks))) {
      URL.revokeObjectURL(downloadUrl);
      return this.fail('BUFFER_FAILED');
    }
    this.waitingForAck = true;
    this.timers.clearAll();
    this.reconnectTimer.clearAll();
    this.timers.after(ACK_TIMEOUT_MS, () => this.finishTransport());
    this.options.onCompleted({ name: metadata.name, size: metadata.size, mime, downloadUrl, isMock: false });
  }

  private updateMetrics(): void {
    const { clock, metadata } = this.options;
    const metrics: TransferMetrics = {
      bytesTransferred: this.confirmed,
      totalBytes: metadata.size,
      ...this.rate.sample(clock.now(), this.confirmed, metadata.size, this.awaitingConfirmation),
      awaitingConfirmation: this.awaitingConfirmation,
      reconnecting: this.reconnectDeadline !== null,
    };
    const prev = this.lastMetrics;
    if (prev && prev.bytesTransferred === metrics.bytesTransferred &&
        prev.bytesPerSecond === metrics.bytesPerSecond && prev.etaSeconds === metrics.etaSeconds &&
        prev.awaitingConfirmation === metrics.awaitingConfirmation &&
        prev.reconnecting === metrics.reconnecting) return;
    this.lastMetrics = metrics;
    this.options.onMetrics(metrics);
  }

  private finishTransport(): void {
    if (!this.active()) return;
    this.stop();
    this.options.onClose();
  }

  private fail(code: DcErrorCode | 'PEER_DISCONNECTED', notify = true): void {
    if (!this.active() || this.waitingForAck) return;
    this.stop();
    if (notify && code !== 'PEER_DISCONNECTED') this.options.writer.send(createDcMessage.error(code));
    this.options.onFailure(code === 'TIMEOUT' && this.awaitingConfirmation ? 'UNCONFIRMED_RECEIPT' : code);
  }

  cancel(notify = true): void {
    if (!this.active() || this.waitingForAck) return;
    this.stop();
    if (notify) this.options.writer.send(createDcMessage.cancel());
    this.options.onFailure('USER_CANCELLED');
  }

  stop(): void {
    if (this.abort.signal.aborted) return;
    this.abort.abort();
    this.reconnectTimer.clearAll();
    this.timers.clearAll();
    this.resume?.();
    this.resume = null;
    this.parts.length = 0;
  }
}
