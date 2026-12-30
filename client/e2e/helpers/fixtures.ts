import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface GeneratedFixture {
  readonly filePath: string;
  readonly filename: string;
  readonly sizeBytes: number;
  readonly sha256: string;
}

/**
 * Membuat direktori sementara terisolasi di luar repositori untuk fixture & hasil unduhan.
 * Dihapus otomatis di `afterEach` agar tidak meninggalkan artefak di disk.
 */
export async function createTempWorkspace(prefix = 'beamp2p-e2e-'): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

/**
 * Menghapus direktori sementara beserta seluruh isinya secara idempoten.
 */
export async function cleanupTempWorkspace(dirPath: string | null): Promise<void> {
  if (!dirPath) return;
  await rm(dirPath, { recursive: true, force: true });
}

/**
 * Menghitung digest SHA-256 (64 digit hex huruf kecil) dari file di disk
 * secara streaming menggunakan modul bawaan Node.js `node:crypto`.
 */
export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * Menghasilkan buffer deterministik (bukan seluruhnya nol) menggunakan PRNG xorshift32
 * yang di-seed dari ukuran file dan nama file. Dengan data non-uniform seperti ini,
 * korupsi, pemotongan, atau pertukaran urutan chunk langsung terdeteksi oleh SHA-256.
 */
function buildDeterministicBytes(sizeBytes: number, seedText: string): Buffer {
  let state = 0x811c9dc5 ^ sizeBytes;
  for (let i = 0; i < seedText.length; i += 1) {
    state ^= seedText.charCodeAt(i);
    state = Math.imul(state, 0x01000193) >>> 0;
  }
  if (state === 0) {
    state = 0x6d2b79f5;
  }

  const buffer = Buffer.allocUnsafe(sizeBytes);
  for (let i = 0; i < sizeBytes; i += 1) {
    // xorshift32 menghasilkan urutan byte semu-acak yang cepat dan deterministik.
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    buffer[i] = state & 0xff;
  }
  return buffer;
}

/**
 * Membuat file fixture sintetis deterministik di `dirPath` dan langsung menghitung SHA-256-nya.
 */
export async function createDeterministicFixture(
  dirPath: string,
  filename: string,
  sizeBytes: number,
): Promise<GeneratedFixture> {
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0) {
    throw new Error(`Ukuran fixture tidak valid: ${sizeBytes}`);
  }

  const bytes = buildDeterministicBytes(sizeBytes, filename);
  const filePath = join(dirPath, filename);
  await writeFile(filePath, bytes);
  const sha256 = createHash('sha256').update(bytes).digest('hex');

  return {
    filePath,
    filename,
    sizeBytes,
    sha256,
  };
}
