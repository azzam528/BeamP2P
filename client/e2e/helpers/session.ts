import { expect, type Browser, type BrowserContext, type Download, type Locator, type Page } from '@playwright/test';
import { join } from 'node:path';
import { acquireCreateSlot, acquireJoinSlot } from './rateLimit.ts';

export const ROOM_CODE_REGEX = /^[0-9]{6}$/;
export const VERIFICATION_CODE_REGEX = /^[0-9A-F]{4}\s*·\s*[0-9A-F]{4}$/;

export interface IsolatedBrowserPair {
  readonly senderContext: BrowserContext;
  readonly receiverContext: BrowserContext;
  readonly senderPage: Page;
  readonly receiverPage: Page;
  readonly pageErrors: string[];
  close: () => Promise<void>;
}

export interface DownloadResult {
  readonly suggestedFilename: string;
  readonly savedPath: string;
}

/**
 * Mengembalikan region kartu utama aplikasi agar locator tidak bertabrakan
 * dengan elemen `.sr-only` (`aria-live="polite"`) milik screen reader.
 */
export function appRegion(page: Page): Locator {
  return page.getByRole('region', { name: 'Area transfer file BeamP2P' });
}

/**
 * Membuat dua browser context Playwright yang sepenuhnya terisolasi untuk sender dan receiver.
 * Tidak memakai profil pribadi, cookies eksternal, atau koneksi browser eksisting.
 */
export async function createIsolatedPair(browser: Browser): Promise<IsolatedBrowserPair> {
  const senderContext = await browser.newContext({ acceptDownloads: true });
  const receiverContext = await browser.newContext({ acceptDownloads: true });

  const senderPage = await senderContext.newPage();
  const receiverPage = await receiverContext.newPage();

  const pageErrors: string[] = [];
  senderPage.on('pageerror', (err) => pageErrors.push(`sender: ${err.message}`));
  receiverPage.on('pageerror', (err) => pageErrors.push(`receiver: ${err.message}`));

  const close = async (): Promise<void> => {
    await Promise.allSettled([senderContext.close(), receiverContext.close()]);
  };

  return {
    senderContext,
    receiverContext,
    senderPage,
    receiverPage,
    pageErrors,
    close,
  };
}

/**
 * Membuka halaman utama BeamP2P dan memastikan antarmuka mode Kirim siap digunakan.
 */
export async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  const card = appRegion(page);
  await expect(card.getByRole('tablist', { name: 'Pilih mode transfer' })).toBeVisible();
  await expect(card.getByRole('tab', { name: 'Kirim' })).toBeVisible();
  await expect(card.getByRole('tab', { name: 'Terima' })).toBeVisible();
  await expect(card.getByRole('heading', { name: 'Kirim file langsung' })).toBeVisible();
}

/**
 * Memilih file fixture pada input file tersembunyi milik sender melalui accessible label.
 */
export async function selectSenderFile(senderPage: Page, filePath: string): Promise<void> {
  const card = appRegion(senderPage);
  const fileInput = card.getByLabel('Pilih satu file untuk dikirim');
  await fileInput.setInputFiles(filePath);
  await expect(card.getByRole('button', { name: 'Buat ruang' })).toBeEnabled();
}

/**
 * Membuat room nyata lewat tombol "Buat ruang" dan membaca kode 6 digit dari accessible label.
 * Memverifikasi pula bahwa sender masuk ke state menunggu penerima.
 */
export async function createRoom(senderPage: Page): Promise<string> {
  const card = appRegion(senderPage);
  await acquireCreateSlot();
  await card.getByRole('button', { name: 'Buat ruang' }).click();

  await expect(card.getByRole('heading', { name: 'Bagikan kode ruang' })).toBeVisible();
  await expect(card.getByText('Menunggu penerima', { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Batalkan ruang' })).toBeVisible();

  const codeElement = card.locator('p[aria-label^="Kode ruang "]');
  await expect(codeElement).toBeVisible();
  const ariaLabel = await codeElement.getAttribute('aria-label');
  const roomCode = (ariaLabel ?? '').replace(/^Kode ruang\s+/i, '').replace(/\s+/g, '');

  expect(roomCode).toMatch(ROOM_CODE_REGEX);
  return roomCode;
}

/**
 * Membuka tab Terima di browser receiver, mengisi kode 6 digit, lalu menekan "Gabung ke ruang".
 */
export async function joinRoom(receiverPage: Page, roomCode: string): Promise<void> {
  const card = appRegion(receiverPage);
  await card.getByRole('tab', { name: 'Terima' }).click();
  await expect(card.getByRole('heading', { name: 'Terima file' })).toBeVisible();

  const codeInput = card.getByLabel('Kode ruang enam digit');
  await codeInput.fill(roomCode);

  const joinBtn = card.getByRole('button', { name: 'Gabung ke ruang' });
  await expect(joinBtn).toBeEnabled();

  await acquireJoinSlot();
  await joinBtn.click();
}

/**
 * Menunggu kedua browser menyelesaikan negosiasi WebRTC nyata, membuka DataChannel,
 * bertukar pesan `hello`, dan menampilkan kode verifikasi DTLS.
 */
export async function readVerificationCodes(
  senderPage: Page,
  receiverPage: Page,
): Promise<{ senderCode: string; receiverCode: string }> {
  const senderCard = appRegion(senderPage);
  const receiverCard = appRegion(receiverPage);
  const verifyHeading = { name: 'Cocokkan kode verifikasi.' };

  await Promise.all([
    expect(senderCard.getByRole('heading', verifyHeading)).toBeVisible(),
    expect(receiverCard.getByRole('heading', verifyHeading)).toBeVisible(),
  ]);

  const codePattern = /^[0-9A-F]{4}\s*·\s*[0-9A-F]{4}$/;
  const senderCodeNode = senderCard.getByText(codePattern);
  const receiverCodeNode = receiverCard.getByText(codePattern);

  await Promise.all([expect(senderCodeNode).toBeVisible(), expect(receiverCodeNode).toBeVisible()]);

  const senderCode = (await senderCodeNode.textContent())?.trim() ?? '';
  const receiverCode = (await receiverCodeNode.textContent())?.trim() ?? '';

  expect(senderCode).toMatch(VERIFICATION_CODE_REGEX);
  expect(receiverCode).toMatch(VERIFICATION_CODE_REGEX);

  return { senderCode, receiverCode };
}

/**
 * Menjalankan alur penuh: pilih file -> buat room -> join -> verifikasi DTLS -> sampai layar approval.
 */
export async function establishVerifiedApproval(
  senderPage: Page,
  receiverPage: Page,
  filePath: string,
  expectedFilename: string,
): Promise<{ roomCode: string; verificationCode: string }> {
  const senderCard = appRegion(senderPage);
  const receiverCard = appRegion(receiverPage);

  await Promise.all([openApp(senderPage), openApp(receiverPage)]);
  await selectSenderFile(senderPage, filePath);
  const roomCode = await createRoom(senderPage);
  await joinRoom(receiverPage, roomCode);

  const { senderCode, receiverCode } = await readVerificationCodes(senderPage, receiverPage);
  expect(senderCode).toBe(receiverCode);

  // Pastikan metadata file belum tampil sebelum pengirim menyetujui kode verifikasi.
  await expect(receiverCard.getByRole('heading', { name: 'Terima file ini?' })).toHaveCount(0);

  await senderCard.getByRole('button', { name: 'Kode cocok, lanjut' }).click();

  await Promise.all([
    expect(senderCard.getByRole('heading', { name: 'Menunggu persetujuan penerima.' })).toBeVisible(),
    expect(receiverCard.getByRole('heading', { name: 'Terima file ini?' })).toBeVisible(),
  ]);

  await expect(receiverCard.getByText(expectedFilename, { exact: true })).toBeVisible();
  await expect(receiverCard.getByRole('button', { name: 'Tolak' })).toBeEnabled();
  await expect(receiverCard.getByRole('button', { name: 'Terima' })).toBeEnabled();

  return { roomCode, verificationCode: senderCode };
}

/**
 * Menerima file pada receiver, menunggu penyelesaian terkonfirmasi di kedua sisi,
 * lalu mengunduh file asli memakai Playwright Download API ke direktori sementara.
 */
export async function acceptWaitAndDownload(
  senderPage: Page,
  receiverPage: Page,
  downloadDir: string,
): Promise<DownloadResult> {
  const senderCard = appRegion(senderPage);
  const receiverCard = appRegion(receiverPage);

  await receiverCard.getByRole('button', { name: 'Terima' }).click();

  await Promise.all([
    expect(senderCard.getByRole('heading', { name: 'Transfer berhasil' })).toBeVisible(),
    expect(receiverCard.getByRole('heading', { name: 'File siap disimpan' })).toBeVisible(),
  ]);

  const saveLink = receiverCard.getByRole('link', { name: 'Simpan File' });
  await expect(saveLink).toBeVisible();

  // Pasang listener download SEBELUM mengklik tautan agar event tidak terlewat.
  const downloadPromise: Promise<Download> = receiverPage.waitForEvent('download');
  await saveLink.click();
  const download = await downloadPromise;

  const suggestedFilename = download.suggestedFilename();
  const savedPath = join(downloadDir, suggestedFilename);
  await download.saveAs(savedPath);

  return { suggestedFilename, savedPath };
}
