# Panduan Belajar Phase 12B — Automated E2E Testing dengan Playwright

Selamat datang di panduan belajar **Phase 12B**! Materi ini ditulis dalam Bahasa Indonesia untuk pemula yang sudah mengenal dasar **Python** dan sedang belajar **TypeScript**, **DevOps**, dan **pengujian perangkat lunak otomatis (*automated testing*)**.

---

## Bagian 1 — Dasar-Dasar Software Testing

### 1.1 Apa Itu Software Testing?

**Software testing** adalah proses memeriksa apakah program bekerja sesuai yang kita harapkan — baik pada kondisi normal (*happy path*) maupun saat pengguna melakukan kesalahan atau terjadi gangguan (*edge case*).

Pada aplikasi seperti **BeamP2P**, satu kesalahan kecil (misalnya 1 byte hilang saat memotong chunk 16 KiB) bisa merusak file pengguna. Karena itu kita butuh pengujian yang konsisten dan bisa diulang kapan saja.

### 1.2 Manual Testing vs Automated Testing

| Aspek | Manual Testing | Automated Testing |
| --- | --- | --- |
| Cara kerja | Manusia membuka dua tab browser, memilih file, mengetik kode, lalu mengecek hasil. | Skrip/program menjalankan langkah yang sama secara otomatis dan memverifikasi hasil dengan kode. |
| Kecepatan | Lambat jika harus diulang tiap ada perubahan kode. | Cepat, konsisten, dan bisa dijalankan otomatis di CI (GitHub Actions). |
| Kelebihan | Bagus untuk eksplorasi UX & tampilan visual. | Tidak lelah, tidak lupa mengecek checksum SHA-256 setiap kali. |
| Kekurangan | Rawan *human error* dan sulit diulang persis sama. | Butuh waktu awal untuk menulis dan menjaga tes agar tidak *flaky*. |

### 1.3 Piramida Pengujian: Unit, Integration, dan E2E

```mermaid
flowchart TD
    E2E["End-to-End (E2E) Testing<br/>Playwright + Browser Nyata<br/>Jumlah sedikit, mencakup alur penuh"]
    INT["Integration Testing<br/>Go server + WebSocket / modul saling terhubung<br/>Jumlah sedang"]
    UNIT["Unit Testing<br/>Fungsi kecil terisolasi (Vitest/Node test, go test)<br/>Jumlah banyak, sangat cepat"]
    E2E --- INT --- UNIT
```

1. **Unit Testing** menguji satu fungsi kecil secara terisolasi (contoh: `sanitizeFilename()`, fungsi pemotongan chunk 16.384 byte). Di BeamP2P ini dijalankan lewat `npm --prefix client test`.
2. **Integration Testing** menguji beberapa komponen yang bekerja bersama (contoh: handler WebSocket Go dengan room registry).
3. **End-to-End (E2E) Testing** menguji aplikasi **dari ujung ke ujung seperti pengguna sungguhan** — membuka browser asli, mengeklik tombol asli, menyambungkan dua peer lewat WebSocket dan WebRTC asli, hingga mengunduh file asli dan memeriksa hash SHA-256-nya.

---

## Bagian 2 — Mengenal Playwright

### 2.1 Apa Itu Playwright?

**Playwright** adalah kerangka kerja (*framework*) otomatisasi browser modern buatan Microsoft. Playwright bisa mengendalikan browser Chromium, Firefox, dan WebKit secara terprogram dari TypeScript/JavaScript (atau Python!).

### 2.2 Bagaimana Browser Automation Bekerja?

Ketika kamu menjalankan tes Playwright:
1. Skrip Node.js/TypeScript menjalankan test runner Playwright.
2. Playwright membuka browser Chromium miliknya sendiri (bukan Chrome pribadimu!).
3. Playwright mengirim perintah lewat protokol khusus (seperti CDP / Chrome DevTools Protocol): *"buka URL ini"*, *"isi input ini"*, *"klik tombol itu"*.
4. Browser merespons dengan status halaman, event jaringan, atau file unduhan.

### 2.3 Headless vs Headed Browser

- **Headless (`headless: true`)**: browser berjalan di latar belakang tanpa menampilkan jendela ke layar. Ini mode **default** dan ideal untuk server CI (GitHub Actions) yang tidak punya monitor.
- **Headed (`--headed`)**: jendela Chromium muncul nyata di layarmu sehingga kamu bisa melihat kursor dan tombol diklik secara langsung — sangat membantu saat belajar atau men-debug!

### 2.4 Hierarki: `Browser`, `Context`, dan `Page`

Bayangkan seperti ini:
- **`Browser`**: aplikasi Chromium itu sendiri (seperti membuka jendela aplikasi Chrome).
- **`BrowserContext`**: satu sesi *Incognito* yang benar-benar terisolasi — punya cookie, `localStorage`, cache, dan izin sendiri.
- **`Page`**: satu tab di dalam sebuah `BrowserContext`.

```text
Browser (Chromium)
 ├── senderContext  (Incognito A) ──► senderPage   (Tab Pengirim)
 └── receiverContext (Incognito B) ──► receiverPage (Tab Penerima)
```

### 2.5 Browser Context Isolation

Dalam BeamP2P, **pengirim dan penerima adalah dua perangkat terpisah**. Dengan membuat `senderContext` dan `receiverContext` yang berbeda:
- Tidak ada cookie, storage, atau state aplikasi yang bocor di antara keduanya.
- Kita tidak pernah menyentuh profil Chrome pribadi, sesi login pribadi, maupun cookies pengguna.
- Kedua browser benar-benar harus saling menemukan lewat server signaling Go dan membuka WebRTC DataChannel DTLS sendiri.

---

## Bagian 3 — Konsep TypeScript & Playwright Penting (Dengan Analogi Python)

### 3.1 `Promise`, `async`, dan `await`

Kalau di Python kamu pernah memakai `async def` dan `await` dari `asyncio`, konsepnya hampir persis sama!

- Di JavaScript/TypeScript, operasi yang butuh waktu (membuka halaman, menunggu tombol muncul, mengunduh file) mengembalikan sebuah **`Promise`**.
- `Promise` seperti "janji" bahwa sebuah hasil akan tersedia di masa depan (berhasil/*resolved* atau gagal/*rejected*).
- Kata kunci **`await`** menunggu sampai `Promise` tersebut selesai tanpa membekukan program.
- **`Promise.all([...])`** mirip `asyncio.gather(...)` di Python — menjalankan beberapa penungguan secara bersamaan.

Contoh di `client/e2e/helpers/session.ts`:
```ts
// Menunggu kedua tab masuk ke layar verifikasi secara paralel
await Promise.all([
  expect(senderPage.getByRole('heading', verifyHeading)).toBeVisible(),
  expect(receiverPage.getByRole('heading', verifyHeading)).toBeVisible(),
]);
```

### 3.2 Selectors dan Locators

**Locator** adalah cara Playwright menemukan elemen di halaman. Daripada memakai class CSS yang mudah berubah (seperti `.btn-blue-123`), kita mengutamakan **accessible selectors** yang meniru cara manusia dan *screen reader* membaca halaman:

- `page.getByRole('button', { name: 'Buat ruang' })` → cari tombol bernama "Buat ruang".
- `page.getByLabel('Kode ruang enam digit')` → cari input yang terhubung dengan `<label>` tersebut.
- `page.getByText('Kode verifikasi DTLS')` → cari teks yang bermakna bagi pengguna.

Keuntungan besar Locator Playwright: **auto-waiting**. Sebelum mengklik tombol, Playwright otomatis menunggu tombol itu muncul, terlihat, dan tidak tertutup elemen lain.

### 3.3 Assertions (`expect`)

**Assertion** memeriksa apakah kondisi yang diharapkan benar-benar terjadi. Jika gagal, tes langsung berhenti dan ditandai **FAILED**.

Di Playwright, assertion web seperti `await expect(locator).toBeVisible()` bersifat **retrying**: ia akan terus mengecek ulang sampai kondisi terpenuhi atau melewati batas `timeout` (pada konfigurasi kita: `20_000 ms`). Ini jauh lebih baik daripada menulis `sleep(5)`!

### 3.4 Event Listeners

Event listener adalah fungsi yang "mendengarkan" kejadian tak terduga di browser:

```ts
// Mencatat error JavaScript tak tertangani di halaman
senderPage.on('pageerror', (err) => pageErrors.push(`sender: ${err.message}`));

// Memastikan tidak ada file yang terunduh saat pengguna menolak file
let downloadCount = 0;
receiverPage.on('download', () => {
  downloadCount += 1;
});
```

Aturan emas untuk `waitForEvent`: **pasang listener SEBELUM melakukan aksi pemicunya**, agar event tidak keburu lewat!

```ts
// ✅ BENAR: dengarkan dulu, baru klik
const downloadPromise = receiverPage.waitForEvent('download');
await saveLink.click();
const download = await downloadPromise;
```

### 3.5 Test Fixtures, Setup (`beforeEach`), dan Teardown (`afterEach`)

- **Fixture** adalah data uji sintetis yang dibuat untuk pengujian (mis. file 20.000 byte berisi byte deterministik, bukan file pribadi).
- **`beforeEach`** berjalan **sebelum setiap tes** (mirip fixture *setup* di `pytest`): di BeamP2P kita membuat folder sementara baru di `os.tmpdir()`.
- **`afterEach`** berjalan **setelah setiap tes** (mirip *teardown* di `pytest`): menutup kedua browser context, memastikan tidak ada `pageerror`, dan menghapus folder sementara agar disk bersih dan tidak ada state bocor ke tes berikutnya.

### 3.6 File Upload & Download Otomatis

- **Upload**: `await page.getByLabel('Pilih satu file untuk dikirim').setInputFiles(filePath);` langsung mengisi elemen `<input type="file">` tanpa perlu membuka dialog sistem operasi.
- **Download**: Playwright menangkap event `download`, memberi nama file usulan (`download.suggestedFilename()`), lalu menyimpan file asli ke disk lewat `await download.saveAs(targetPath)`.

### 3.7 Verifikasi Integritas File dengan SHA-256

**SHA-256** adalah fungsi hash kriptografi yang menghasilkan "sidik jari" 64 digit heksadesimal dari isi file. Jika **1 bit saja** berubah atau hilang, hasil SHA-256 akan berubah total.

Perbandingan dengan Python:
```python
# Python
import hashlib
sha256 = hashlib.sha256(data).hexdigest()
```
```ts
// Node.js / TypeScript (client/e2e/helpers/fixtures.ts)
import { createHash } from 'node:crypto';
const hash = createHash('sha256');
stream.on('data', (chunk) => hash.update(chunk));
stream.on('end', () => resolve(hash.digest('hex')));
```

Kita memakai streaming (`createReadStream`) agar file besar pun bisa dihitung hash-nya tanpa memakan banyak RAM sekaligus.

---

## Bagian 4 — Tantangan Khusus Pengujian WebRTC

1. **Asinkron & multi-tahap:** Dua browser harus melewati WebSocket `create`/`join` → SDP Offer/Answer → ICE candidates → DTLS handshake → SCTP DataChannel open → `hello` → kode verifikasi → `meta` → `accept` → chunk biner → `fin` → `complete` → `ack`.
2. **Race conditions:** Peristiwa di dua browser datang bersamaan dalam urutan yang tidak selalu sama. Misalnya, pada **TEST 08**, transfer lokal di `127.0.0.1` sangat cepat sehingga selesai sebelum tombol Batal sempat diklik.
3. **Flaky tests:** Tes yang kadang lulus dan kadang gagal padahal kode tidak berubah. Penyebab umum: `sleep()` tetap, berebut kuota rate limit, atau race condition saat lokal transfer terlalu cepat.
4. **Rate limiting bersama di Docker lokal:** Karena semua koneksi lokal melalui Nginx tanpa `BEAM_TRUSTED_PROXY`, backend melihat semuanya sebagai 1 IP. Itu sebabnya kita memakai `workers: 1` dan pacer di `rateLimit.ts`.
5. **Timeouts & retries:**
   - `timeout: 60_000` (batas waktu satu tes).
   - `expect.timeout: 20_000` (selaras dengan batas negosiasi WebRTC di PRD).
   - `retries: process.env.CI ? 1 : 0` (lokal gagal cepat agar mudah di-debug; CI diberi 1 percobaan ulang untuk gangguan sesaat).
6. **Screenshots, Traces, & Laporan HTML:**
   - `screenshot: 'only-on-failure'` mengambil gambar layar hanya saat tes gagal.
   - `trace: 'retain-on-failure'` merekam rekaman kronologis DOM, jaringan, dan aksi agar bisa diputar ulang dengan Trace Viewer Playwright.
   - Laporan HTML disimpan di `client/playwright-report/`.

---

## Bagian 5 — Bedah Kode Baris demi Baris

### 5.1 Konfigurasi Utama (`client/playwright.config.ts`)

```ts
const baseURL = process.env.E2E_BASE_URL?.trim() || 'http://127.0.0.1:8081';
```
- Membaca variabel environment `E2E_BASE_URL` (mirip `os.environ.get("E2E_BASE_URL")` di Python). Jika tidak diisi, memakai `http://127.0.0.1:8081`.

```ts
fullyParallel: false,
workers: 1,
```
- Menjalankan satu tes pada satu waktu agar tidak membanjiri kuota rate limit `create` (10/menit, burst 5) di backend lokal.

```ts
projects: [
  {
    name: 'chromium',
    testIgnore: /extended\.spec\.ts/,
    use: { ...devices['Desktop Chrome'] },
  },
  {
    name: 'extended',
    testMatch: /extended\.spec\.ts/,
    use: { ...devices['Desktop Chrome'] },
  },
],
```
- Memisahkan **Core CI suite** (`chromium`, mencakup TEST 01–10) dari **Extended suite** (`extended`, transfer 16 MiB tanpa read pacing).

### 5.2 Generator Fixture (`client/e2e/helpers/fixtures.ts`)

Fungsi `buildDeterministicBytes(sizeBytes, seedText)`:
- Memakai PRNG **xorshift32** yang diberi *seed* dari ukuran file dan nama file.
- Mengapa bukan file berisi nol semua? Karena jika seluruh isi file adalah `0x00`, dua chunk yang tertukar urutannya tetap terlihat sama! Data semu-acak deterministik memastikan setiap korupsi langsung tertangkap oleh SHA-256.

### 5.3 Token-Bucket Pacer (`client/e2e/helpers/rateLimit.ts`)

```ts
const STATE_FILE = join(tmpdir(), 'beamp2p-e2e-rate-limit.json');

const CREATE_CONFIG = { capacity: 4, refillIntervalMs: 6_200 } as const;
const JOIN_CONFIG = { capacity: 8, refillIntervalMs: 2_100 } as const;
```
- Backend Go memberi `create` kapasitas burst `5` dan isi ulang 1 token tiap `6.000 ms`.
- Pacer kita memakai batas lebih aman (`4` token, isi ulang `6.200 ms`) sehingga suite tidak pernah menabrak `RATE_LIMITED` tanpa mengubah kode keamanan backend.
- **Pelajaran nyata:** Ketika sebuah tes gagal, Playwright akan me-restart proses worker Node.js. Jika state bucket hanya disimpan di memori, worker baru akan mengira kuota masih penuh dan memicu `RATE_LIMITED` pada tes berikutnya. Menyimpan state ke `os.tmpdir()` menyelesaikan masalah ini!

### 5.3b Scoping Locator & Elemen `.sr-only` (`appRegion`)

BeamP2P memiliki elemen tersembunyi untuk pembaca layar (*screen reader*): `<div class="sr-only" aria-live="polite">`. Saat pengguna memilih file atau membuat ruang, teks pengumuman seperti `"Ruang 3 9 1 4 8 6 dibuat. Menunggu penerima."` ikut ada di DOM.

Playwright memiliki **strict mode** — jika `getByText('Menunggu penerima')` menemukan **2 elemen** (badge terlihat + elemen `.sr-only`), tes langsung gagal! Solusinya adalah helper `appRegion(page)`:
```ts
export function appRegion(page: Page): Locator {
  return page.getByRole('region', { name: 'Area transfer file BeamP2P' });
}
```
Dengan mencari elemen hanya di dalam kartu utama aplikasi (`section[aria-label="Area transfer file BeamP2P"]`) dan memakai `{ exact: true }`, locator tetap aksesibel sekaligus bebas bentrok!

### 5.4 Pemisahan Pembacaan Chunk pada `TEST 08`

```ts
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
```
- `addInitScript` menyisipkan skrip kecil **hanya** ke dalam browser context sender milik TEST 08.
- Saat `FileTransfer` di aplikasi memanggil `file.slice(offset, offset + 16384).arrayBuffer()`, pembacaan itu tertunda 40 ms (simulasi disk lambat).
- Untuk file 1 MiB (64 chunk), transfer berjalan sekitar `64 × 40 ms ≈ 2,5 detik` melalui DataChannel WebRTC nyata — cukup lama bagi Playwright untuk memverifikasi layar `Mengirim file` / `Menerima file` lalu menekan tombol **Batalkan transfer** tanpa *race condition*!

---

## Bagian 6 — Guided Walkthrough: Satu Transfer Penuh (`TEST 06`)

Mari kita ikuti perjalanan **TEST 06 — Successful file transfer** dari awal sampai akhir:

1. **Setup (`beforeEach`)**: `createTempWorkspace()` membuat folder sementara unik di OS (mis. `C:\Users\...\AppData\Local\Temp\beamp2p-e2e-xyz`).
2. **Buat fixture**: `createDeterministicFixture(tempDir, 'test06-transfer.bin', 20_000)` menulis 20.000 byte non-uniform dan menghitung hash SHA-256 sumber.
3. **Buat dua browser terisolasi**: `createIsolatedPair(browser)` membuka `senderContext` dan `receiverContext` secara terpisah.
4. **Buka aplikasi paralel**: `Promise.all([openApp(senderPage), openApp(receiverPage)])` membuka `http://127.0.0.1:8081` di kedua browser.
5. **Sender memilih file**: `selectSenderFile()` mengisi `<input type="file">` lalu memastikan tombol **Buat ruang** aktif.
6. **Sender membuat room**: `createRoom()` menunggu slot pacer, menekan **Buat ruang**, menunggu halaman **Bagikan kode ruang**, dan membaca kode 6 digit dari atribut `aria-label`.
7. **Receiver bergabung**: `joinRoom()` membuka tab **Terima**, mengetik kode 6 digit, menunggu slot pacer join, dan menekan **Gabung ke ruang**.
8. **Negosiasi WebRTC nyata**: Di balik layar, server Go meneruskan SDP Offer/Answer dan ICE candidates sampai WebRTC DataChannel `beam-v1` terbuka.
9. **Verifikasi kode DTLS**: `readVerificationCodes()` membaca kode 8 hex (`XXXX · XXXX`) di kedua browser, memastikan keduanya **identik**, dan memastikan receiver belum melihat tawaran file.
10. **Konfirmasi sender**: Sender menekan **Kode cocok, lanjut**, sehingga pesan `meta` terkirim ke receiver.
11. **Approval receiver**: Receiver melihat nama file `test06-transfer.bin` dan menekan **Terima**.
12. **Transfer selesai di kedua sisi**:
    - Sender mengirim chunk 1 (`16.384` byte) lalu chunk 2 (`3.616` byte) + `fin`.
    - Receiver merakit `Blob`, membuat URL unduhan, lalu mengirim `complete`.
    - Sender mengirim `ack` dan menampilkan **Transfer berhasil**.
    - Receiver menampilkan **File siap disimpan** dengan tautan **Simpan File**.
13. **Download nyata**: Playwright memasang `waitForEvent('download')`, mengklik **Simpan File**, lalu menyimpan file asli ke folder sementara.
14. **Verifikasi integritas**:
    - Nama file cocok (`test06-transfer.bin`).
    - Ukuran file tepat `20.000` byte.
    - Hash SHA-256 file unduhan **persis sama** dengan hash SHA-256 file sumber!
15. **Teardown (`afterEach`)**: Menutup kedua browser context, memastikan `pageErrors` kosong, dan menghapus folder sementara.

---

## Bagian 7 — Perintah Windows PowerShell & Latihan Troubleshooting

### 7.1 Perintah Dasar

**Direktori kerja:** akar repositori `BeamP2P`.

```powershell
# Jalankan stack aplikasi BeamP2P
docker compose up -d --build
```
- **Tujuan:** Menjalankan frontend Nginx (`127.0.0.1:8081`) dan backend Go internal.
- **Flag:** `-d` berjalan di background; `--build` membangun ulang image dari source terbaru.
- **Hasil:** `docker compose ps` menunjukkan kedua service aktif (`backend` healthy).

```powershell
# Cek typecheck, unit test, dan build produksi
npm --prefix client run typecheck
npm --prefix client test
npm --prefix client run build
```
- **Tujuan:** Memastikan kode TypeScript dan unit test tetap hijau.
- **Flag:** `--prefix client` menargetkan `client/package.json`.

```powershell
# Jalankan Playwright E2E (headless)
npm --prefix client run test:e2e

# Jalankan Playwright E2E sambil menonton browser
npm --prefix client run test:e2e:headed

# Jalankan hanya satu tes tertentu (contoh: TEST 06)
npm --prefix client exec -- playwright test --project=chromium -g "TEST 06"

# Buka laporan HTML hasil pengujian
npm --prefix client run test:e2e:report
```
- **Flag `-g "TEST 06"`:** (*grep*) memfilter hanya tes yang judulnya cocok dengan pola `TEST 06`.

### 7.2 Latihan Troubleshooting untuk Pemula

1. **Latihan 1 — Mengenali kegagalan koneksi server:**
   - Hentikan stack dengan `docker compose down`, lalu jalankan `npm --prefix client exec -- playwright test --project=chromium -g "TEST 01"`.
   - Amati pesan error `ERR_CONNECTION_REFUSED`, lalu nyalakan lagi dengan `docker compose up -d` dan ulangi hingga lulus.
2. **Latihan 2 — Membuka HTML Report & Trace:**
   - Setelah sebuah tes gagal, jalankan `npm --prefix client run test:e2e:report`.
   - Klik tes yang gagal, lihat screenshot kegagalan, lalu buka **Trace** untuk melihat urutan DOM, event jaringan, dan langkah Playwright satu per satu.
3. **Latihan 3 — Menonton verifikasi WebRTC langsung:**
   - Jalankan `npm --prefix client exec -- playwright test --project=chromium --headed -g "TEST 06"`.
   - Amati bagaimana dua jendela Chromium terbuka berdampingan, bertukar kode 6 digit, mencocokkan kode DTLS, dan mengunduh file asli.
4. **Latihan 4 — Menguji ketahanan SHA-256 (konsep):**
   - Di `PowerShell`, hitung hash manual sebuah file dengan:
     ```powershell
     Get-FileHash -Algorithm SHA256 -LiteralPath .\PRD.md
     ```
   - Bandingkan hasilnya dengan output fungsi `computeFileSha256` di Node.js — keduanya sama-sama menggunakan standar SHA-256 64 digit hex!

---

## Bagian 8 — Menjalankan Tes E2E di GitHub Actions

Pada pipeline CI (GitHub Actions), komputer runner baru tidak memiliki layar maupun Docker container yang sudah menyala. Urutannya:

1. Checkout kode repositori.
2. `docker compose up -d --build` (menyalakan frontend + backend Go).
3. Tunggu sampai `http://127.0.0.1:8081/healthz` merespons HTTP `200`.
4. `npm --prefix client ci` dan `npm --prefix client exec -- playwright install --with-deps chromium` (flag `--with-deps` memasang library sistem Linux yang dibutuhkan Chromium).
5. `E2E_BASE_URL=http://127.0.0.1:8081 npm --prefix client run test:e2e`.
6. Simpan artefak `client/playwright-report/` dan `client/test-results/` bila perlu diinspeksi.
7. `docker compose down -v` untuk membersihkan container dan volume.
