import {
  DEFAULT_ROOM_TTL_SEC,
  PROTOCOL_VERSION,
  ROOM_CODE_LENGTH,
} from '../config/protocol.ts';
import type {
  ConnectionStage,
  PeerRole,
  SessionAction,
  SessionState,
} from './types.ts';

function describeConnectionStage(stage: ConnectionStage): string {
  switch (stage) {
    case 'peer_found':
      return 'Perangkat ditemukan.';
    case 'connecting':
      return 'Menghubungkan perangkat.';
    case 'negotiating':
      return 'Negosiasi WebRTC sedang berlangsung.';
    case 'connected':
      return 'Koneksi P2P berhasil. DataChannel terbuka.';
  }
}

export function createInitialState(
  maxReceiverBytes: number,
  role: PeerRole = 'sender',
  isMockMode = false,
): SessionState {
  return {
    protocolVersion: PROTOCOL_VERSION,
    generationId: 1,
    role,
    phase: 'idle',
    maxReceiverBytes,
    isMockMode,
    selectedFile: null,
    joinCodeInput: '',
    roomCode: null,
    roomTtlSec: null,
    isJoining: false,
    connectionStage: null,
    verificationCode: null,
    offeredFile: null,
    approvalDecisionLocked: false,
    approvalAccepted: false,
    effectiveMaxBytes: null,
    transfer: null,
    receivedFile: null,
    outcomeCode: null,
    outcomeMessage: null,
    localNotice: null,
    announcement:
      role === 'sender'
        ? 'Mode Kirim aktif. Pilih satu file untuk memulai.'
        : 'Mode Terima aktif. Masukkan kode ruang enam digit.',
    activePresetId: null,
  };
}

/** Sanitasi input kode room: hanya digit ASCII, maksimal 6 karakter. */
export function sanitizeJoinCodeInput(raw: string): string {
  return raw.replace(/[^0-9]/g, '').slice(0, ROOM_CODE_LENGTH);
}

/**
 * Reducer murni untuk mengelola 8 tahap state UI BeamP2P (PRD bagian 4).
 * Tidak ada side effect DOM, timer, atau jaringan di dalam fungsi ini.
 */
export function sessionReducer(
  state: SessionState,
  action: SessionAction,
): SessionState {
  switch (action.type) {
    case 'SWITCH_ROLE': {
      if (state.role === action.role && state.phase === 'idle') {
        return state;
      }
      // Berpindah peran hanya mereset sesi aktif jika diperlukan, naikkan generationId.
      return {
        ...createInitialState(state.maxReceiverBytes, action.role, state.isMockMode),
        generationId: state.generationId + 1,
      };
    }

    case 'SET_MAX_RECEIVER_BYTES':
      return {
        ...state,
        maxReceiverBytes: action.bytes,
        localNotice: null,
      };

    case 'SET_SELECTED_FILE':
      return {
        ...state,
        selectedFile: action.file,
        localNotice: null,
        activePresetId: null,
        announcement: action.file
          ? `File dipilih: ${action.file.name}. Siap membuat ruang.`
          : 'Pilihan file dibersihkan.',
      };

    case 'SET_JOIN_CODE_INPUT': {
      const cleaned = sanitizeJoinCodeInput(action.value);
      return {
        ...state,
        joinCodeInput: cleaned,
        localNotice: null,
        activePresetId: null,
      };
    }

    case 'SET_LOCAL_NOTICE':
      return {
        ...state,
        localNotice: action.notice,
        announcement: action.notice ? action.notice.message : state.announcement,
      };

    case 'START_CREATING':
      if (state.phase !== 'idle') {
        return state;
      }
      return {
        ...state,
        generationId: state.generationId + 1,
        phase: 'waiting',
        roomCode: null,
        roomTtlSec: null,
        localNotice: null,
        connectionStage: null,
        announcement: 'Membuat ruang…',
      };

    case 'ROOM_CREATED':
      if (
        state.phase !== 'waiting' ||
        state.role !== 'sender' ||
        state.roomCode !== null
      ) {
        return state;
      }
      return {
        ...state,
        role: 'sender',
        phase: 'waiting',
        roomCode: action.roomCode,
        roomTtlSec: action.ttlSec,
        isJoining: false,
        connectionStage: null,
        verificationCode: null,
        offeredFile: null,
        approvalDecisionLocked: false,
        approvalAccepted: false,
        transfer: null,
        receivedFile: null,
        outcomeCode: null,
        outcomeMessage: null,
        localNotice: null,
        activePresetId: null,
        announcement: `Ruang ${action.roomCode.split('').join(' ')} dibuat. Menunggu penerima.`,
      };

    case 'START_WAITING_SENDER':
      if (state.phase !== 'idle') {
        return state;
      }
      return {
        ...state,
        generationId: state.generationId + 1,
        role: 'sender',
        phase: 'waiting',
        roomCode: action.roomCode,
        roomTtlSec: action.ttlSec,
        isJoining: false,
        connectionStage: null,
        verificationCode: null,
        offeredFile: null,
        approvalDecisionLocked: false,
        approvalAccepted: false,
        transfer: null,
        receivedFile: null,
        outcomeCode: null,
        outcomeMessage: null,
        localNotice: null,
        activePresetId: null,
        announcement: `Ruang ${action.roomCode.split('').join(' ')} dibuat. Menunggu penerima.`,
      };

    case 'START_JOINING_RECEIVER':
      if (state.phase !== 'idle') {
        return state;
      }
      return {
        ...state,
        generationId: state.generationId + 1,
        role: 'receiver',
        phase: 'waiting',
        roomCode: action.roomCode,
        joinCodeInput: action.roomCode,
        roomTtlSec: state.isMockMode ? DEFAULT_ROOM_TTL_SEC : null,
        isJoining: true,
        verificationCode: null,
        offeredFile: null,
        approvalDecisionLocked: false,
        approvalAccepted: false,
        transfer: null,
        receivedFile: null,
        outcomeCode: null,
        outcomeMessage: null,
        localNotice: null,
        activePresetId: null,
        announcement: 'Menghubungkan ke ruang. Mohon tunggu.',
      };

    case 'TICK_ROOM_TTL': {
      if (state.phase !== 'waiting' || state.roomTtlSec === null) {
        return state;
      }
      const next = Math.max(0, action.remainingSec ?? state.roomTtlSec - 1);
      return { ...state, roomTtlSec: next };
    }

    case 'ENTER_CONNECTING': {
      if (state.phase !== 'waiting') {
        return state;
      }
      const stage: ConnectionStage = action.connectionStage ?? 'peer_found';
      return {
        ...state,
        phase: 'connecting',
        roomCode: action.roomCode,
        isJoining: false,
        roomTtlSec: null,
        connectionStage: stage,
        localNotice: null,
        announcement: state.isMockMode
          ? 'Kedua perangkat bergabung. Membuka koneksi langsung.'
          : describeConnectionStage(stage),
      };
    }

    case 'UPDATE_CONNECTION_STAGE': {
      if (state.phase !== 'connecting') {
        return state;
      }
      return {
        ...state,
        connectionStage: action.stage,
        announcement: describeConnectionStage(action.stage),
      };
    }

    case 'ENTER_HANDSHAKING':
      if (state.phase !== 'connecting') {
        return state;
      }
      return {
        ...state,
        phase: 'handshaking',
        connectionStage: null,
        verificationCode: action.verificationCode,
        effectiveMaxBytes: action.effectiveMaxBytes,
        approvalAccepted: false,
        announcement: `Koneksi terbuka. Cocokkan kode verifikasi ${action.verificationCode}.`,
      };

    case 'ENTER_WAITING_APPROVAL':
      if (state.phase !== 'handshaking') {
        return state;
      }
      return {
        ...state,
        phase: 'waiting_approval',
        offeredFile: action.offeredFile,
        approvalDecisionLocked: false,
        approvalAccepted: false,
        announcement:
          state.role === 'sender'
            ? 'Menunggu persetujuan penerima.'
            : `Penawaran file masuk: ${action.offeredFile.name}. Pilih Terima atau Tolak.`,
      };

    case 'LOCK_APPROVAL_DECISION':
      if (state.phase !== 'waiting_approval') {
        return state;
      }
      return {
        ...state,
        approvalDecisionLocked: true,
      };

    case 'APPROVAL_ACCEPTED':
      if (state.phase !== 'waiting_approval') {
        return state;
      }
      return {
        ...state,
        approvalDecisionLocked: true,
        approvalAccepted: true,
        announcement:
          'File telah disetujui.',
      };

    case 'ENTER_TRANSFERRING':
      if (state.phase !== 'waiting_approval') {
        return state;
      }
      return {
        ...state,
        phase: 'transferring',
        transfer: {
          bytesTransferred: 0,
          totalBytes: action.totalBytes,
          bytesPerSecond: null,
          etaSeconds: null,
          awaitingConfirmation: false,
          reconnecting: false,
        },
        announcement: 'Transfer file dimulai.',
      };

    case 'UPDATE_TRANSFER': {
      if (state.phase !== 'transferring') {
        return state;
      }
      return {
        ...state,
        transfer: action.metrics,
        announcement: action.metrics.awaitingConfirmation
          ? 'Semua data terkirim. Menunggu konfirmasi penerima.'
          : state.announcement,
      };
    }

    case 'ENTER_COMPLETED': {
      if (state.phase !== 'transferring') {
        return state;
      }
      const total =
        state.transfer?.totalBytes ??
        state.offeredFile?.size ??
        state.selectedFile?.size ??
        0;
      return {
        ...state,
        phase: 'completed',
        transfer: {
          bytesTransferred: total,
          totalBytes: total,
          bytesPerSecond: null,
          etaSeconds: null,
          awaitingConfirmation: false,
          reconnecting: false,
        },
        receivedFile: action.receivedFile ?? state.receivedFile,
        outcomeCode: null,
        outcomeMessage: null,
        announcement:
          state.role === 'sender'
            ? 'Transfer selesai. File telah diterima perangkat tujuan.'
            : 'File siap disimpan ke perangkat Anda.',
      };
    }

    case 'ENTER_ERROR':
      if (
        state.phase === 'completed' ||
        state.phase === 'error' ||
        state.phase === 'cancelled'
      ) {
        return state;
      }
      return {
        ...state,
        phase: 'error',
        isJoining: false,
        roomTtlSec: null,
        connectionStage: null,
        outcomeCode: action.code,
        outcomeMessage: action.message,
        receivedFile: null,
        announcement: `Terjadi kesalahan: ${action.message}`,
      };

    case 'ENTER_CANCELLED':
      if (
        state.phase === 'completed' ||
        state.phase === 'error' ||
        state.phase === 'cancelled'
      ) {
        return state;
      }
      return {
        ...state,
        phase: 'cancelled',
        isJoining: false,
        roomTtlSec: null,
        connectionStage: null,
        outcomeCode: action.code,
        outcomeMessage: action.message,
        receivedFile: null,
        announcement: `Sesi dibatalkan: ${action.message}`,
      };

    case 'APPLY_SNAPSHOT': {
      const nextRole = action.state.role ?? state.role;
      if (!state.isMockMode) return state;
      const base = createInitialState(state.maxReceiverBytes, nextRole, true);
      return {
        ...base,
        ...action.state,
        generationId: state.generationId + 1,
        activePresetId: action.presetId,
      };
    }

    case 'RESET': {
      const keepRole = action.keepRole ?? true;
      const nextRole = keepRole ? state.role : 'sender';
      const base = createInitialState(state.maxReceiverBytes, nextRole, state.isMockMode);
      return {
        ...base,
        generationId: state.generationId + 1,
        selectedFile: action.keepFile ? state.selectedFile : null,
      };
    }
  }
}
