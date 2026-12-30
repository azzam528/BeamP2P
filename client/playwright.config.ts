import { defineConfig, devices } from '@playwright/test';

/**
 * Konfigurasi Playwright E2E untuk BeamP2P (Phase 12B).
 *
 * Catatan integrasi:
 * - Stack Docker Compose dijalankan secara eksternal oleh developer atau GitHub Actions.
 * - Tidak ada blok `webServer` di sini agar Playwright tidak menjalankan server aplikasi kedua.
 * - Backend saat ini berbagi satu kuota rate limit di balik Nginx lokal
 *   (create: 10/menit burst 5, join: 30/menit burst 10), sehingga eksekusi
 *   dibuat berurutan (1 worker) agar deterministik dan stabil.
 */
const baseURL = process.env.E2E_BASE_URL?.trim() || 'http://127.0.0.1:8081';

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',

  // Eksekusi deterministik: 1 worker menghindari balapan kuota rate limit bersama di Nginx lokal.
  fullyParallel: false,
  workers: 1,

  // Gagal cepat jika ada test.only tertinggal di CI.
  forbidOnly: Boolean(process.env.CI),

  // Kebijakan retry konservatif: 0 lokal agar kegagalan terlihat cepat, 1 di CI.
  retries: process.env.CI ? 1 : 0,

  // Batas waktu terukur: memberi ruang untuk pacing rate limit, negosiasi WebRTC, dan transfer.
  timeout: 60_000,
  expect: {
    // Selaras dengan timeout negosiasi WebRTC pada PRD (20 detik).
    timeout: 20_000,
  },

  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ],

  use: {
    baseURL,
    headless: true,
    acceptDownloads: true,
    actionTimeout: 15_000,
    navigationTimeout: 20_000,
    // Artefak hanya disimpan saat gagal; gunakan hanya fixture sintetis.
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'off',
  },

  projects: [
    {
      name: 'chromium',
      // Core CI suite (TEST 01–10), tidak menyertakan test berat `extended.spec.ts`.
      testIgnore: /extended\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
      },
    },
    {
      name: 'extended',
      // Suite tambahan untuk transfer file lebih besar tanpa read pacing.
      testMatch: /extended\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
      },
    },
  ],
});
