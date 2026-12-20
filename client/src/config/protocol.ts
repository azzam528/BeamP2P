export const PROTOCOL_VERSION = 1 as const;
export const DATA_CHANNEL_LABEL = 'beam-v1' as const;

/** Satuan biner untuk ukuran file dan buffer sesuai PRD bagian 3.1. */
export const KIB = 1_024;
export const MIB = 1_048_576;

/** Satuan desimal untuk laju transfer (1 MB/s = 1.000.000 byte/detik). */
export const MB_DECIMAL = 1_000_000;

export const CHUNK_SIZE_BYTES = 16 * KIB; // 16.384 byte
export const HIGH_WATERMARK_BYTES = MIB; // 1.048.576 byte
export const LOW_WATERMARK_BYTES = 256 * KIB; // 262.144 byte
export const CONTROL_RESERVE_BYTES = 4 * KIB; // 4.096 byte

/** Batas ukuran file MVP (akan diuji sesuai PRD bagian 3.1). */
export const MAX_SENDER_BYTES = 512 * MIB; // 536.870.912 byte
export const MAX_RECEIVER_DESKTOP_BYTES = 512 * MIB;
export const MAX_RECEIVER_MOBILE_BYTES = 64 * MIB; // 67.108.864 byte

/** Batas pesan WebSocket v1 (PRD bagian 7.3). */
export const MAX_WS_MESSAGE_BYTES = 64 * KIB; // 65.536 byte
export const MAX_SDP_BYTES = 49_152;
export const MAX_ICE_CANDIDATE_BYTES = 2_048;
export const MAX_SDP_MID_BYTES = 64;
export const MAX_USERNAME_FRAGMENT_BYTES = 256;
export const MAX_SDP_MLINE_INDEX = 65_535;
export const MAX_REMOTE_ICE_CANDIDATES = 128;

/** Batas pesan kontrol RTCDataChannel v1 (PRD bagian 7.4). */
export const MAX_CONTROL_MESSAGE_BYTES = 4 * KIB;
export const MAX_FILENAME_BYTES = 255;
export const MAX_MIME_LENGTH = 127;

/** Format kode room 6 digit ASCII (boleh diawali nol). */
export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_PATTERN = /^[0-9]{6}$/;

/** Timeout protokol dalam milidetik / detik (PRD bagian 4, 7.3–7.5, 8). */
export const DEFAULT_ROOM_TTL_SEC = 300;
export const CONNECT_TIMEOUT_MS = 20_000;
export const HELLO_TIMEOUT_MS = 5_000;
export const VERIFY_TIMEOUT_MS = 120_000;
export const APPROVAL_TIMEOUT_MS = 120_000;
export const STALL_TIMEOUT_MS = 30_000;
export const ACK_TIMEOUT_MS = 5_000;
export const RECONNECT_PAUSE_MS = 10_000;

/** Telemetry UI & perhitungan laju (PRD bagian 7.4). */
export const PROGRESS_UPDATE_INTERVAL_MS = 500;
export const RATE_WINDOW_MS = 3_000;

/** Kode penutupan WebSocket dari server signaling (PRD bagian 7.3). */
export const WS_CLOSE_CODE = {
  NORMAL: 1000,
  POLICY_VIOLATION: 1008,
  MESSAGE_TOO_BIG: 1009,
  TRY_AGAIN_LATER: 1013,
} as const;
