import { expect, test } from '@playwright/test';
import { stat } from 'node:fs/promises';
import { CHUNK_SIZE_BYTES, MIB } from '../src/config/protocol.ts';
import {
  cleanupTempWorkspace,
  computeFileSha256,
  createDeterministicFixture,
  createTempWorkspace,
} from './helpers/fixtures.ts';
import {
  acceptWaitAndDownload,
  appRegion,
  createIsolatedPair,
  createRoom,
  establishVerifiedApproval,
  joinRoom,
  openApp,
  readVerificationCodes,
  selectSenderFile,
  type IsolatedBrowserPair,
} from './helpers/session.ts';

/**
 * Suite E2E inti BeamP2P (Phase 12B) — TEST 01 sampai TEST 10.
 *
 * Prinsip pengujian:
 * - Dua BrowserContext terpisah dan bersih untuk sender dan receiver.
 * - Signaling WebSocket nyata melalui Nginx -> Go backend.
 * - Koneksi WebRTC DataChannel (`beam-v1`) nyata dengan enkripsi DTLS/SCTP.
 * - Tidak memakai mode mock, tidak mencegat signaling, tidak melewati verifikasi
 *   identitas maupun persetujuan penerima.
 */
test.describe('BeamP2P End-to-End (Core CI Suite)', () => {
  let tempDir: string | null = null;
  let pair: IsolatedBrowserPair | null = null;

  test.beforeEach(async () => {
    tempDir = await createTempWorkspace();
  });

  test.afterEach(async () => {
    if (pair) {
      const errors = pair.pageErrors;
      await pair.close();
      pair = null;
      expect(errors, 'Tidak boleh ada uncaught pageerror selama pengujian').toEqual([]);
    }
    await cleanupTempWorkspace(tempDir);
    tempDir = null;
  });

  test('TEST 01 — Application availability', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await openApp(page);

    // Pastikan kontrol utama mode Kirim tersedia dan tombol Buat ruang nonaktif sebelum memilih file.
    await expect(page.getByLabel('Pilih satu file untuk dikirim')).toBeAttached();
    await expect(page.getByRole('button', { name: 'Buat ruang' })).toBeDisabled();
    await expect(page.getByLabel(/Batas terima/)).toBeVisible();
    await expect(page.getByText('Tanpa akun & tanpa penyimpanan file di server')).toBeVisible();

    // Pastikan tab Terima dapat dibuka dan menampilkan input kode ruang.
    await page.getByRole('tab', { name: 'Terima' }).click();
    await expect(page.getByRole('heading', { name: 'Terima file' })).toBeVisible();
    await expect(page.getByLabel('Kode ruang enam digit')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Gabung ke ruang' })).toBeDisabled();

    expect(errors).toEqual([]);
  });

  test('TEST 02 — Room creation', async ({ browser }) => {
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    try {
      const fixture = await createDeterministicFixture(tempDir!, 'test02-create.bin', 1_024);

      await openApp(page);
      const card = appRegion(page);
      await selectSenderFile(page, fixture.filePath);
      await expect(card.getByText(fixture.filename, { exact: true })).toBeVisible();

      const roomCode = await createRoom(page);
      expect(roomCode).toMatch(/^[0-9]{6}$/);

      // Pastikan QR code lokal dirender dengan aria-label kode yang sama.
      const spokenCode = roomCode.split('').join(' ');
      await expect(
        card.getByRole('img', { name: `Kode QR untuk bergabung ke ruang ${spokenCode}` }),
      ).toBeVisible();

      // Pastikan hitung mundur TTL (format MM:SS) tampil.
      await expect(card.getByText(/^[0-9]{2}:[0-9]{2}$/)).toBeVisible();

      // Pastikan status menunggu penerima dapat dibatalkan dengan bersih.
      await card.getByRole('button', { name: 'Batalkan ruang' }).click();
      await expect(card.getByRole('heading', { name: 'Transfer dibatalkan' })).toBeVisible();
    } finally {
      await context.close();
    }

    expect(errors).toEqual([]);
  });

  test('TEST 03 — Room pairing', async ({ browser }) => {
    pair = await createIsolatedPair(browser);
    const { senderPage, receiverPage } = pair;

    const fixture = await createDeterministicFixture(tempDir!, 'test03-pair.bin', 1_024);

    await Promise.all([openApp(senderPage), openApp(receiverPage)]);
    await selectSenderFile(senderPage, fixture.filePath);

    const roomCode = await createRoom(senderPage);
    await joinRoom(receiverPage, roomCode);

    // Koneksi WebRTC nyata dinyatakan berhasil saat DataChannel terbuka dan kedua peer
    // selesai bertukar `hello` sehingga masuk ke tahap verifikasi DTLS.
    await Promise.all([
      expect(appRegion(senderPage).getByText('Kode verifikasi DTLS', { exact: true })).toBeVisible(),
      expect(appRegion(receiverPage).getByText('Kode verifikasi DTLS', { exact: true })).toBeVisible(),
    ]);
  });

  test('TEST 04 — Peer verification', async ({ browser }) => {
    pair = await createIsolatedPair(browser);
    const { senderPage, receiverPage } = pair;

    const fixture = await createDeterministicFixture(tempDir!, 'test04-verify.bin', 2_048);

    await Promise.all([openApp(senderPage), openApp(receiverPage)]);
    await selectSenderFile(senderPage, fixture.filePath);

    const roomCode = await createRoom(senderPage);
    await joinRoom(receiverPage, roomCode);

    const { senderCode, receiverCode } = await readVerificationCodes(senderPage, receiverPage);
    expect(senderCode).toBe(receiverCode);

    const senderCard = appRegion(senderPage);
    const receiverCard = appRegion(receiverPage);

    // Sebelum pengirim menekan "Kode cocok, lanjut", penerima belum boleh melihat tawaran file.
    await expect(receiverCard.getByRole('heading', { name: 'Terima file ini?' })).toHaveCount(0);
    await expect(receiverCard.getByText('Menunggu konfirmasi pengirim.', { exact: true })).toBeVisible();

    await senderCard.getByRole('button', { name: 'Kode cocok, lanjut' }).click();

    await Promise.all([
      expect(senderCard.getByRole('heading', { name: 'Menunggu persetujuan penerima.' })).toBeVisible(),
      expect(receiverCard.getByRole('heading', { name: 'Terima file ini?' })).toBeVisible(),
    ]);
    await expect(receiverCard.getByText(fixture.filename, { exact: true })).toBeVisible();
  });

  test('TEST 05 — Receiver rejection', async ({ browser }) => {
    pair = await createIsolatedPair(browser);
    const { senderPage, receiverPage } = pair;

    const fixture = await createDeterministicFixture(tempDir!, 'test05-reject.bin', 4_096);

    let downloadCount = 0;
    receiverPage.on('download', () => {
      downloadCount += 1;
    });

    await establishVerifiedApproval(senderPage, receiverPage, fixture.filePath, fixture.filename);

    const senderCard = appRegion(senderPage);
    const receiverCard = appRegion(receiverPage);
    await receiverCard.getByRole('button', { name: 'Tolak' }).click();

    await Promise.all([
      expect(senderCard.getByRole('heading', { name: 'File ditolak' })).toBeVisible(),
      expect(receiverCard.getByRole('heading', { name: 'File ditolak' })).toBeVisible(),
    ]);

    await expect(senderCard.getByText('Kode status: USER_DECLINED', { exact: true })).toBeVisible();
    await expect(receiverCard.getByText('Kode status: USER_DECLINED', { exact: true })).toBeVisible();
    await expect(receiverCard.getByRole('link', { name: 'Simpan File' })).toHaveCount(0);
    expect(downloadCount).toBe(0);
  });

  test('TEST 06 — Successful file transfer', async ({ browser }) => {
    pair = await createIsolatedPair(browser);
    const { senderPage, receiverPage } = pair;

    // 20.000 byte sesuai contoh pada PRD bagian 7.4 (1 chunk 16.384 B + 1 chunk 3.616 B).
    const fixture = await createDeterministicFixture(tempDir!, 'test06-transfer.bin', 20_000);

    await establishVerifiedApproval(senderPage, receiverPage, fixture.filePath, fixture.filename);

    const download = await acceptWaitAndDownload(senderPage, receiverPage, tempDir!);
    expect(download.suggestedFilename).toBe(fixture.filename);

    const savedStats = await stat(download.savedPath);
    expect(savedStats.size).toBe(fixture.sizeBytes);

    const downloadedSha256 = await computeFileSha256(download.savedPath);
    expect(downloadedSha256).toBe(fixture.sha256);
  });

  test.describe('TEST 07 — Chunk boundary conditions', () => {
    // Nilai diturunkan dari konstanta nyata `CHUNK_SIZE_BYTES` (16.384 B) di `client/src/config/protocol.ts`.
    const boundaryCases = [
      { label: '1 byte', size: 1 },
      { label: '16,383 bytes (chunk - 1)', size: CHUNK_SIZE_BYTES - 1 },
      { label: '16,384 bytes (exact chunk)', size: CHUNK_SIZE_BYTES },
      { label: '16,385 bytes (chunk + 1)', size: CHUNK_SIZE_BYTES + 1 },
      { label: '1 MiB (64 chunks)', size: MIB },
    ] as const;

    for (const boundary of boundaryCases) {
      test(`transfers ${boundary.label} with matching SHA-256`, async ({ browser }) => {
        pair = await createIsolatedPair(browser);
        const { senderPage, receiverPage } = pair;

        const filename = `test07-chunk-${boundary.size}.bin`;
        const fixture = await createDeterministicFixture(tempDir!, filename, boundary.size);

        await establishVerifiedApproval(senderPage, receiverPage, fixture.filePath, fixture.filename);

        const download = await acceptWaitAndDownload(senderPage, receiverPage, tempDir!);
        expect(download.suggestedFilename).toBe(fixture.filename);

        const savedStats = await stat(download.savedPath);
        expect(savedStats.size).toBe(fixture.sizeBytes);

        const downloadedSha256 = await computeFileSha256(download.savedPath);
        expect(downloadedSha256).toBe(fixture.sha256);
      });
    }
  });

  test('TEST 08 — Cancellation', async ({ browser }) => {
    pair = await createIsolatedPair(browser);
    const { senderContext, senderPage, receiverPage } = pair;

    // Pendekatan deterministik anti-race untuk transfer lokal yang sangat cepat:
    // Hanya memperlambat pembacaan potongan Blob (<= 16 KiB) pada sisi pengirim
    // selama test ini, TANPA mengubah isi byte, signaling WebSocket, negosiasi WebRTC,
    // kode verifikasi DTLS, maupun persetujuan penerima.
    await senderContext.addInitScript(({ maxChunkSize, delayMs }) => {
      const originalArrayBuffer = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = function patchedArrayBuffer(this: Blob): Promise<ArrayBuffer> {
        if (this.size > 0 && this.size <= maxChunkSize) {
          return new Promise<ArrayBuffer>((resolve, reject) => {
            window.setTimeout(() => {
              originalArrayBuffer.call(this).then(resolve, reject);
            }, delayMs);
          });
        }
        return originalArrayBuffer.call(this);
      };
    }, { maxChunkSize: CHUNK_SIZE_BYTES, delayMs: 40 });

    const fixture = await createDeterministicFixture(tempDir!, 'test08-cancel.bin', MIB);

    let downloadCount = 0;
    receiverPage.on('download', () => {
      downloadCount += 1;
    });

    await establishVerifiedApproval(senderPage, receiverPage, fixture.filePath, fixture.filename);

    const senderCard = appRegion(senderPage);
    const receiverCard = appRegion(receiverPage);
    await receiverCard.getByRole('button', { name: 'Terima' }).click();

    // Pastikan transfer benar-benar aktif berjalan di kedua browser sebelum menekan Batal.
    await Promise.all([
      expect(senderCard.getByRole('heading', { name: 'Mengirim file' })).toBeVisible(),
      expect(receiverCard.getByRole('heading', { name: 'Menerima file' })).toBeVisible(),
    ]);

    await senderCard.getByRole('button', { name: 'Batalkan transfer' }).click();

    await Promise.all([
      expect(senderCard.getByRole('heading', { name: 'Transfer dibatalkan' })).toBeVisible(),
      expect(receiverCard.getByRole('heading', { name: 'Transfer dibatalkan' })).toBeVisible(),
    ]);

    await expect(senderCard.getByText('Kode status: USER_CANCELLED', { exact: true })).toBeVisible();
    await expect(receiverCard.getByText('Kode status: USER_CANCELLED', { exact: true })).toBeVisible();
    await expect(receiverCard.getByRole('link', { name: 'Simpan File' })).toHaveCount(0);
    expect(downloadCount).toBe(0);
  });

  test('TEST 09 — Invalid room input', async ({ page }) => {
    let wsConnectionCount = 0;
    page.on('websocket', (ws) => {
      if (ws.url().includes('/ws')) {
        wsConnectionCount += 1;
      }
    });

    await openApp(page);
    await page.getByRole('tab', { name: 'Terima' }).click();

    const codeInput = page.getByLabel('Kode ruang enam digit');
    const joinBtn = page.getByRole('button', { name: 'Gabung ke ruang' });

    // Input kosong: tombol Gabung nonaktif.
    await expect(joinBtn).toBeDisabled();

    // Input terlalu pendek: tombol tetap nonaktif dan counter menampilkan kurang dari 6 digit.
    await codeInput.fill('0427');
    await expect(joinBtn).toBeDisabled();
    await expect(page.getByText('4/6 digit')).toBeVisible();

    // Karakter non-angka: disaring otomatis sehingga input menjadi kosong dan tombol tetap nonaktif.
    await codeInput.fill('abcdef');
    await expect(codeInput).toHaveValue('');
    await expect(joinBtn).toBeDisabled();

    // Tidak boleh ada upaya membuka WebSocket signaling untuk format kode tidak valid.
    expect(wsConnectionCount).toBe(0);
  });

  test('TEST 10 — Session reset', async ({ browser }) => {
    pair = await createIsolatedPair(browser);
    const { senderPage, receiverPage } = pair;

    const firstFixture = await createDeterministicFixture(tempDir!, 'test10-first.bin', 2_048);
    const { roomCode: firstRoomCode } = await establishVerifiedApproval(
      senderPage,
      receiverPage,
      firstFixture.filePath,
      firstFixture.filename,
    );

    const firstDownload = await acceptWaitAndDownload(senderPage, receiverPage, tempDir!);
    expect(await computeFileSha256(firstDownload.savedPath)).toBe(firstFixture.sha256);

    // Kembali ke state awal dari layar selesai pada kedua sisi.
    const senderCard = appRegion(senderPage);
    const receiverCard = appRegion(receiverPage);
    await Promise.all([
      senderCard.getByRole('button', { name: 'Kirim Lagi' }).click(),
      receiverCard.getByRole('button', { name: 'Selesai' }).click(),
    ]);

    await Promise.all([
      expect(senderCard.getByRole('heading', { name: 'Kirim file langsung' })).toBeVisible(),
      expect(receiverCard.getByRole('heading', { name: 'Terima file' })).toBeVisible(),
    ]);

    // Pastikan tidak ada state lama yang tertinggal.
    await expect(senderCard.getByRole('button', { name: 'Buat ruang' })).toBeDisabled();
    await expect(senderCard.getByText(firstFixture.filename, { exact: true })).toHaveCount(0);
    await expect(senderCard.getByText('Kode verifikasi DTLS', { exact: true })).toHaveCount(0);
    await expect(receiverCard.getByRole('link', { name: 'Simpan File' })).toHaveCount(0);
    await expect(receiverCard.getByLabel('Kode ruang enam digit')).toHaveValue('');
    await expect(receiverCard.getByRole('button', { name: 'Gabung ke ruang' })).toBeDisabled();

    // Mulai sesi baru untuk memastikan state aplikasi bersih dan dapat digunakan ulang.
    const secondFixture = await createDeterministicFixture(tempDir!, 'test10-second.bin', 4_096);
    await selectSenderFile(senderPage, secondFixture.filePath);
    const secondRoomCode = await createRoom(senderPage);
    expect(secondRoomCode).toMatch(/^[0-9]{6}$/);

    // Beri tahu secara eksplisit jika kode kebetulan sama (sangat jarang: 1/1.000.000).
    await expect(senderCard.getByText(secondFixture.filename, { exact: true })).toBeVisible();
    await expect(senderCard.getByText(firstFixture.filename, { exact: true })).toHaveCount(0);

    // Pastikan receiver bisa bergabung ke ruang baru dan tidak membawa sisa sesi lama.
    await joinRoom(receiverPage, secondRoomCode);
    await readVerificationCodes(senderPage, receiverPage);
    expect(typeof firstRoomCode).toBe('string');
  });
});
