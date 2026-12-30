import { expect, test } from '@playwright/test';
import { stat } from 'node:fs/promises';
import { MIB } from '../src/config/protocol.ts';
import {
  cleanupTempWorkspace,
  computeFileSha256,
  createDeterministicFixture,
  createTempWorkspace,
} from './helpers/fixtures.ts';
import {
  acceptWaitAndDownload,
  createIsolatedPair,
  establishVerifiedApproval,
  type IsolatedBrowserPair,
} from './helpers/session.ts';

/**
 * Suite E2E tambahan (Extended) untuk transfer file lebih besar tanpa read pacing.
 * Tidak dijalankan pada `npm run test:e2e` agar core CI suite tetap ringan dan cepat.
 * Jalankan secara eksplisit dengan: `npm run test:e2e:extended`
 */
test.describe('BeamP2P Extended Suite', () => {
  test.setTimeout(120_000);

  let tempDir: string | null = null;
  let pair: IsolatedBrowserPair | null = null;

  test.beforeEach(async () => {
    tempDir = await createTempWorkspace('beamp2p-e2e-ext-');
  });

  test.afterEach(async () => {
    if (pair) {
      const errors = pair.pageErrors;
      await pair.close();
      pair = null;
      expect(errors).toEqual([]);
    }
    await cleanupTempWorkspace(tempDir);
    tempDir = null;
  });

  test('transfers 16 MiB (1,024 chunks) unpaced with matching SHA-256', async ({ browser }) => {
    pair = await createIsolatedPair(browser);
    const { senderPage, receiverPage } = pair;

    const fixture = await createDeterministicFixture(tempDir!, 'extended-16mib.bin', 16 * MIB);

    await establishVerifiedApproval(senderPage, receiverPage, fixture.filePath, fixture.filename);

    const download = await acceptWaitAndDownload(senderPage, receiverPage, tempDir!);
    expect(download.suggestedFilename).toBe(fixture.filename);

    const savedStats = await stat(download.savedPath);
    expect(savedStats.size).toBe(fixture.sizeBytes);

    const downloadedSha256 = await computeFileSha256(download.savedPath);
    expect(downloadedSha256).toBe(fixture.sha256);
  });
});
