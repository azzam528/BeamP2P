import type { WsClientMessage, WsServerMessage } from './wsProtocol.ts';

export type SignalingEventHandlers = {
  readonly onOpen: () => void;
  readonly onMessage: (message: WsServerMessage) => void;
  readonly onClose: (code: number, wasClean: boolean) => void;
  readonly onError: () => void;
};

/**
 * Kontrak adapter signaling WebSocket v1.
 *
 * Pada Phase 3 belum ada koneksi WebSocket aktif ke backend.
 * Saat backend room management selesai, cukup implementasikan interface ini
 * (mis. `WebSocketSignalingClient`) tanpa mengubah UI atau session reducer.
 */
export interface SignalingClient {
  connect(handlers: SignalingEventHandlers): void;
  send(message: WsClientMessage): void;
  close(code?: number, reason?: string): void;
}
