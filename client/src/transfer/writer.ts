import {
  CONTROL_RESERVE_BYTES, HIGH_WATERMARK_BYTES, LOW_WATERMARK_BYTES, STALL_TIMEOUT_MS,
} from '../config/protocol.ts';
import type { MonotonicClock } from '../session/timers.ts';
import { serializeDcMessage, type DcControlMessage } from './dcProtocol.ts';

type DrainResult = 'ready' | 'TIMEOUT' | 'PEER_DISCONNECTED';

/** Satu jalur send sinkron untuk handshake dan transfer. Hanya satu loop membaca file. */
export class ChannelWriter {
  readonly channel: RTCDataChannel;

  constructor(channel: RTCDataChannel) {
    this.channel = channel;
  }

  needsDrain(length: number): boolean {
    // Antrean lokal harus menyisakan ruang untuk cancel atau error.
    return this.channel.bufferedAmount + length > HIGH_WATERMARK_BYTES - CONTROL_RESERVE_BYTES;
  }

  send(message: DcControlMessage | ArrayBuffer): boolean {
    if (this.channel.readyState !== 'open') return false;
    try {
      if (message instanceof ArrayBuffer) {
        if (this.needsDrain(message.byteLength)) return false;
        this.channel.send(message);
      } else {
        const text = serializeDcMessage(message);
        const length = new TextEncoder().encode(text).byteLength;
        const limit = message.type === 'progress'
          ? HIGH_WATERMARK_BYTES - CONTROL_RESERVE_BYTES
          : HIGH_WATERMARK_BYTES;
        if (this.channel.bufferedAmount + length > limit) return false;
        this.channel.send(text);
      }
      return true;
    } catch {
      return false;
    }
  }

  /** Tunggu event agar browser sempat mengosongkan antrean tanpa polling. */
  waitUntilLow(clock: MonotonicClock, signal: AbortSignal): Promise<DrainResult> {
    const channel = this.channel;
    return new Promise((resolve) => {
      const deadline = clock.now() + STALL_TIMEOUT_MS;
      const timeout = clock.setTimeout(() => finish('TIMEOUT'), STALL_TIMEOUT_MS);
      function finish(result: DrainResult): void {
        clock.clearTimeout(timeout);
        channel.removeEventListener('bufferedamountlow', check);
        channel.removeEventListener('close', stop);
        channel.removeEventListener('error', stop);
        signal.removeEventListener('abort', stop);
        resolve(result);
      }
      function stop(): void {
        finish('PEER_DISCONNECTED');
      }
      function check(): void {
        if (signal.aborted || channel.readyState !== 'open') stop();
        else if (clock.now() >= deadline) finish('TIMEOUT');
        else if (channel.bufferedAmount <= LOW_WATERMARK_BYTES) finish('ready');
      }
      channel.addEventListener('close', stop);
      channel.addEventListener('error', stop);
      signal.addEventListener('abort', stop);
      channel.addEventListener('bufferedamountlow', check);
      // Bisa saja antrean sudah turun sebelum listener terpasang.
      check();
    });
  }
}
