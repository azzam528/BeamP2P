import { DEFAULT_ROOM_TTL_SEC, MAX_RECEIVER_MOBILE_BYTES } from '../config/protocol.ts';
import type { FileSummary, PeerRole, SessionState } from '../session/types.ts';
import { describeOutcome } from '../app/messages.ts';

/**
 * Data contoh khusus untuk pratinjau UI Phase 3.
 * Modul ini TIDAK diimpor oleh logika produksi (`session/`, `transport/`, `transfer/`).
 */
export const MOCK_SAMPLE_FILES: Readonly<{
  photo: FileSummary;
  archive: FileSummary;
  pdf: FileSummary;
}> = {
  photo: {
    name: 'IMG_4821_liburan_bandung.jpg',
    size: 18_874_368, // 18 MiB
    mime: 'image/jpeg',
  },
  archive: {
    name: 'beamp2p-release-candidate.tar.gz',
    size: 134_217_728, // 128 MiB
    mime: 'application/gzip',
  },
  pdf: {
    name: 'Laporan_Semester_2026.pdf',
    size: 12_582_912, // 12 MiB
    mime: 'application/pdf',
  },
};

export const MOCK_ROOM_CODE = '042731';
export const MOCK_VERIFICATION_CODE = '8F3A · C19D';

export interface MockStatePreset {
  readonly id: string;
  readonly role: PeerRole;
  readonly label: string;
  readonly state: Partial<SessionState>;
}

/** Daftar preset seluruh state PRD bagian 4 untuk inspeksi UI cepat. */
export const MOCK_STATE_PRESETS: ReadonlyArray<MockStatePreset> = [
  /* ----------------------------- Sender presets ---------------------------- */
  {
    id: 'sender-idle',
    role: 'sender',
    label: 'Idle (kosong)',
    state: { role: 'sender', phase: 'idle', selectedFile: null },
  },
  {
    id: 'sender-selected',
    role: 'sender',
    label: 'File dipilih',
    state: {
      role: 'sender',
      phase: 'idle',
      selectedFile: MOCK_SAMPLE_FILES.photo,
    },
  },
  {
    id: 'sender-waiting',
    role: 'sender',
    label: 'Menunggu (QR)',
    state: {
      role: 'sender',
      phase: 'waiting',
      selectedFile: MOCK_SAMPLE_FILES.photo,
      roomCode: MOCK_ROOM_CODE,
      roomTtlSec: DEFAULT_ROOM_TTL_SEC - 18,
    },
  },
  {
    id: 'sender-connecting',
    role: 'sender',
    label: 'Menghubungkan',
    state: {
      role: 'sender',
      phase: 'connecting',
      selectedFile: MOCK_SAMPLE_FILES.photo,
      roomCode: MOCK_ROOM_CODE,
    },
  },
  {
    id: 'sender-handshaking',
    role: 'sender',
    label: 'Verifikasi',
    state: {
      role: 'sender',
      phase: 'handshaking',
      selectedFile: MOCK_SAMPLE_FILES.photo,
      roomCode: MOCK_ROOM_CODE,
      verificationCode: MOCK_VERIFICATION_CODE,
      effectiveMaxBytes: MAX_RECEIVER_MOBILE_BYTES,
    },
  },
  {
    id: 'sender-approval',
    role: 'sender',
    label: 'Tunggu izin',
    state: {
      role: 'sender',
      phase: 'waiting_approval',
      selectedFile: MOCK_SAMPLE_FILES.photo,
      offeredFile: MOCK_SAMPLE_FILES.photo,
      roomCode: MOCK_ROOM_CODE,
    },
  },
  {
    id: 'sender-transferring',
    role: 'sender',
    label: 'Mengirim (62%)',
    state: {
      role: 'sender',
      phase: 'transferring',
      selectedFile: MOCK_SAMPLE_FILES.archive,
      offeredFile: MOCK_SAMPLE_FILES.archive,
      roomCode: MOCK_ROOM_CODE,
      transfer: {
        bytesTransferred: 83_214_991,
        totalBytes: MOCK_SAMPLE_FILES.archive.size,
        bytesPerSecond: 6_420_000,
        etaSeconds: 8,
        awaitingConfirmation: false,
        reconnecting: false,
      },
    },
  },
  {
    id: 'sender-completed',
    role: 'sender',
    label: 'Berhasil',
    state: {
      role: 'sender',
      phase: 'completed',
      selectedFile: MOCK_SAMPLE_FILES.photo,
      offeredFile: MOCK_SAMPLE_FILES.photo,
      roomCode: MOCK_ROOM_CODE,
      transfer: {
        bytesTransferred: MOCK_SAMPLE_FILES.photo.size,
        totalBytes: MOCK_SAMPLE_FILES.photo.size,
        bytesPerSecond: null,
        etaSeconds: null,
        awaitingConfirmation: false,
        reconnecting: false,
      },
    },
  },
  {
    id: 'sender-error',
    role: 'sender',
    label: 'Error koneksi',
    state: {
      role: 'sender',
      phase: 'error',
      selectedFile: MOCK_SAMPLE_FILES.photo,
      outcomeCode: 'CONNECTION_FAILED',
      outcomeMessage: describeOutcome('CONNECTION_FAILED'),
    },
  },
  {
    id: 'sender-cancelled',
    role: 'sender',
    label: 'Dibatalkan',
    state: {
      role: 'sender',
      phase: 'cancelled',
      selectedFile: MOCK_SAMPLE_FILES.photo,
      outcomeCode: 'USER_CANCELLED',
      outcomeMessage: describeOutcome('USER_CANCELLED'),
    },
  },

  /* ---------------------------- Receiver presets --------------------------- */
  {
    id: 'receiver-idle',
    role: 'receiver',
    label: 'Idle (input)',
    state: { role: 'receiver', phase: 'idle', joinCodeInput: '' },
  },
  {
    id: 'receiver-waiting',
    role: 'receiver',
    label: 'Bergabung...',
    state: {
      role: 'receiver',
      phase: 'waiting',
      roomCode: MOCK_ROOM_CODE,
      joinCodeInput: MOCK_ROOM_CODE,
      isJoining: true,
    },
  },
  {
    id: 'receiver-connecting',
    role: 'receiver',
    label: 'Menghubungkan',
    state: {
      role: 'receiver',
      phase: 'connecting',
      roomCode: MOCK_ROOM_CODE,
    },
  },
  {
    id: 'receiver-handshaking',
    role: 'receiver',
    label: 'Verifikasi',
    state: {
      role: 'receiver',
      phase: 'handshaking',
      roomCode: MOCK_ROOM_CODE,
      verificationCode: MOCK_VERIFICATION_CODE,
      effectiveMaxBytes: MAX_RECEIVER_MOBILE_BYTES,
    },
  },
  {
    id: 'receiver-approval',
    role: 'receiver',
    label: 'Terima / Tolak',
    state: {
      role: 'receiver',
      phase: 'waiting_approval',
      roomCode: MOCK_ROOM_CODE,
      offeredFile: MOCK_SAMPLE_FILES.pdf,
    },
  },
  {
    id: 'receiver-transferring',
    role: 'receiver',
    label: 'Menerima (48%)',
    state: {
      role: 'receiver',
      phase: 'transferring',
      roomCode: MOCK_ROOM_CODE,
      offeredFile: MOCK_SAMPLE_FILES.archive,
      transfer: {
        bytesTransferred: 64_424_509,
        totalBytes: MOCK_SAMPLE_FILES.archive.size,
        bytesPerSecond: 5_180_000,
        etaSeconds: 14,
        awaitingConfirmation: false,
        reconnecting: false,
      },
    },
  },
  {
    id: 'receiver-completed',
    role: 'receiver',
    label: 'Siap simpan',
    state: {
      role: 'receiver',
      phase: 'completed',
      roomCode: MOCK_ROOM_CODE,
      offeredFile: MOCK_SAMPLE_FILES.pdf,
      transfer: {
        bytesTransferred: MOCK_SAMPLE_FILES.pdf.size,
        totalBytes: MOCK_SAMPLE_FILES.pdf.size,
        bytesPerSecond: null,
        etaSeconds: null,
        awaitingConfirmation: false,
        reconnecting: false,
      },
      receivedFile: {
        name: MOCK_SAMPLE_FILES.pdf.name,
        size: MOCK_SAMPLE_FILES.pdf.size,
        mime: MOCK_SAMPLE_FILES.pdf.mime,
        downloadUrl: null,
        isMock: true,
      },
    },
  },
  {
    id: 'receiver-error',
    role: 'receiver',
    label: 'Error ruang',
    state: {
      role: 'receiver',
      phase: 'error',
      outcomeCode: 'ROOM_UNAVAILABLE',
      outcomeMessage: describeOutcome('ROOM_UNAVAILABLE'),
    },
  },
  {
    id: 'receiver-declined',
    role: 'receiver',
    label: 'Ditolak',
    state: {
      role: 'receiver',
      phase: 'cancelled',
      outcomeCode: 'USER_DECLINED',
      outcomeMessage: describeOutcome('USER_DECLINED'),
    },
  },
];
