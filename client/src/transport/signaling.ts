import { MAX_WS_MESSAGE_BYTES, ROOM_CODE_PATTERN } from '../config/protocol.ts';
import { parseWsServerMessage, type WsClientMessage, type WsServerMessage } from './wsProtocol.ts';

export type SignalingEventHandlers = {
  readonly onOpen: () => void;
  readonly onMessage: (message: WsServerMessage) => void;
  readonly onClose: (code: number, wasClean: boolean) => void;
  readonly onError: () => void;
  readonly onProtocolError?: () => void;
};

export interface SignalingClient {
  connect(handlers: SignalingEventHandlers): void;
  send(message: WsClientMessage): void;
  close(code?: number, reason?: string): void;
}

export class WebSocketSignalingClient implements SignalingClient {
  private socket: WebSocket | null = null;
  private readonly url: string;

  constructor(url: string) {
    this.url = url;
  }

  connect(handlers: SignalingEventHandlers): void {
    this.close();
    const socket = new WebSocket(this.url);
    this.socket = socket;
    socket.onopen = () => {
      if (this.socket === socket) handlers.onOpen();
    };
    socket.onmessage = ({ data }) => {
      if (this.socket !== socket) return;
      const message = typeof data === 'string' ? parseWsServerMessage(data) : null;
      if (!message) {
        this.close();
        (handlers.onProtocolError ?? handlers.onError)();
        return;
      }
      handlers.onMessage(message);
    };
    socket.onerror = () => {
      if (this.socket === socket) handlers.onError();
    };
    socket.onclose = ({ code, wasClean }) => {
      if (this.socket !== socket) return;
      this.close();
      handlers.onClose(code, wasClean);
    };
  }

  send(message: WsClientMessage): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      throw new Error('WebSocket belum terbuka.');
    }
    if (message.type === 'join' &&
        (typeof message.code !== 'string' || !ROOM_CODE_PATTERN.test(message.code))) {
      throw new Error('Kode ruang tidak valid.');
    }
    const frame = JSON.stringify(message);
    if (new TextEncoder().encode(frame).byteLength > MAX_WS_MESSAGE_BYTES) {
      throw new Error('Pesan signaling terlalu besar.');
    }
    socket.send(frame);
  }

  close(code = 1000, reason = ''): void {
    const socket = this.socket;
    if (!socket) return;
    this.socket = null;
    socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
    if (socket.readyState < WebSocket.CLOSING) socket.close(code, reason);
  }
}
