# Panduan Pengujian End-to-End (E2E) BeamP2P — Phase 12B

Dokumen ini menjelaskan cara menyiapkan, menjalankan, men-debug, dan mengintegrasikan pengujian browser otomatis (**End-to-End / E2E**) BeamP2P menggunakan **Playwright** dan **Chromium**.

Semua pengujian dijalankan terhadap aplikasi **BeamP2P nyata** (stack Docker Compose: Nginx + Go signaling server + bundle produksi Vite/TypeScript) menggunakan dua browser context yang terisolasi dengan koneksi WebSocket signaling dan WebRTC DataChannel (`beam-v1`) asli.

---

## 1. Kontrak Integrasi Bersama

| Komponen | Nilai |
| --- | --- |
| URL aplikasi default | `http://127.0.0.1:8081` |
| Variabel environment URL | `E2E_BASE_URL` |
| Browser | Chromium (dikelola oleh Playwright) |
| Direktori tes E2E | `client/e2e/` |
| File konfigurasi Playwright | `client/playwright.config.ts` |
| Script npm utama | `test:e2e` |
| Perintah dari akar repositori | `npm --prefix client run test:e2e` |
| Folder laporan HTML | `client/playwright-report/` |
| Folder artefak gagal (screenshot & trace) | `client/test-results/` |

> **Penting:** Playwright **tidak** menyalakan server aplikasi sendiri (tidak ada blok `webServer` pada `client/playwright.config.ts`). Stack Docker Compose harus sudah berjalan sebelum tes E2E dieksekusi.

---

## 2. Daftar Skenario Pengujian

### Core CI Suite (`client/e2e/beamp2p.spec.ts` — project `chromium`)

| ID | Nama Skenario | Tujuan Verifikasi |
| --- | --- | --- |
| **TEST 01** | Application availability | Antarmuka utama mode Kirim & Terima tampil, kontrol aksi tersedia, tombol kirim/gabung nonaktif sebelum input valid. |
| **TEST 02** | Room creation | Memilih file fixture sintetis, membuat room nyata, memverifikasi kode 6 digit (`^[0-9]{6}$`), QR code lokal, TTL `MM:SS`, dan tombol batalkan. |
| **TEST 03** | Room pairing | Membuka context receiver independen, join dengan kode ruang, menunggu koneksi WebRTC DataChannel nyata dan pertukaran `hello`. |
| **TEST 04** | Peer verification | Membaca kode verifikasi DTLS (`XXXX · XXXX`) di kedua browser, memastikan identik, memastikan metadata belum terkirim sebelum konfirmasi, lalu melanjutkan verifikasi. |
| **TEST 05** | Receiver rejection | Mencapai tahap approval, menekan **Tolak**, memastikan status `File ditolak` (`USER_DECLINED`) di kedua sisi, tanpa tautan simpan dan 0 event download. |
| **TEST 06** | Successful file transfer | Mentransfer file sintetis deterministik 20.000 byte (contoh PRD 7.4), mengunduh lewat Playwright Download API, memverifikasi nama file, ukuran, dan **SHA-256**. |
| **TEST 07** | Chunk boundary conditions | Menguji 5 ukuran batas berdasarkan `CHUNK_SIZE_BYTES = 16.384` byte: `1 B`, `16.383 B`, `16.384 B`, `16.385 B`, dan `1 MiB` (64 chunk), seluruhnya diverifikasi dengan **SHA-256**. |
| **TEST 08** | Cancellation | Memulai transfer nyata 1 MiB (dengan perlambatan pembacaan chunk Blob deterministik hanya pada `senderContext` agar tidak kalah balap dengan kecepatan loopback lokal), menekan **Batalkan transfer**, memverifikasi status `USER_CANCELLED` di kedua sisi, tanpa tautan simpan dan 0 download. |
| **TEST 09** | Invalid room input | Memvalidasi input kosong, terlalu pendek (`0427`), dan karakter non-angka (`abcdef`) di UI penerima; memastikan `0` koneksi WebSocket `/ws` dibuka. |
| **TEST 10** | Session reset | Menyelesaikan satu transfer nyata, menekan **Kirim Lagi** & **Selesai**, memverifikasi tidak ada state lama yang tersisa, lalu memulai room dan koneksi baru dengan fixture baru. |

### Extended Suite (`client/e2e/extended.spec.ts` — project `extended`)

| Skenario | Tujuan Verifikasi |
| --- | --- |
| Transfer 16 MiB tanpa read pacing | Menguji transfer 1.024 chunk dengan backpressure nyata (`HIGH = 1 MiB`, `LOW = 256 KiB`) dan verifikasi **SHA-256**. Tidak dijalankan di `npm run test:e2e` default agar CI tetap ringan. |

---

## 3. Strategi Keandalan & Rate Limiting

### 3.1 Menghormati Rate Limit Bersama di Balik Nginx

Pada `compose.yaml`, `BEAM_TRUSTED_PROXY` sengaja tidak disetel sehingga semua browser di balik Nginx lokal berbagi satu kuota IP di backend Go (`server/internal/websocket/limits.go`):

- **`create`**: 10 permintaan/menit (1 token tiap 6.000 ms), kapasitas burst **5**.
- **`join`**: 30 permintaan/menit (1 token tiap 2.000 ms), kapasitas burst **10**.

Untuk menjaga pengujian tetap stabil tanpa melemahkan batas keamanan server:
1. `client/playwright.config.ts` menjalankan tes secara berurutan (`fullyParallel: false`, `workers: 1`).
2. `client/e2e/helpers/rateLimit.ts` memakai **token-bucket pacer sisi pengujian** dengan margin konservatif (`create`: burst 4 / refill 6.200 ms; `join`: burst 8 / refill 2.100 ms). State bucket disimpan di file sementara OS (`beamp2p-e2e-rate-limit.json` di `os.tmpdir()`) agar tetap akurat bila Playwright me-restart proses worker setelah kegagalan atau saat suite dijalankan berulang dalam waktu singkat.

> **Catatan:** Jika Anda baru me-restart container `backend` atau ingin mengulang suite dari kondisi kuota penuh, Anda dapat menghapus file `%TEMP%\beamp2p-e2e-rate-limit.json` di Windows PowerShell agar pacer kembali ke burst awal.

### 3.2 Pembatalan Deterministik pada TEST 08

Pada jaringan loopback (`127.0.0.1`), transfer file kecil selesai dalam hitungan milidetik. Jika Playwright hanya menebak waktu klik tombol **Batalkan transfer**, tes berisiko *flaky* (kadang lulus, kadang sudah keburu selesai).

Pada **TEST 08**, kita memasang `senderContext.addInitScript` yang hanya menambahkan jeda `40 ms` pada `Blob.prototype.arrayBuffer()` untuk potongan `<= 16.384` byte. Pendekatan ini:
- **Tidak** mengubah satu byte pun isi file.
- **Tidak** memakai mode mock.
- **Tidak** mencegat signaling WebSocket.
- **Tidak** mengganti WebRTC DataChannel.
- **Tidak** mematikan verifikasi DTLS maupun persetujuan penerima.

---

## 4. Menjalankan Pengujian di Windows PowerShell

### 4.1 Prasyarat

- Node.js (disarankan v22+ sesuai CI, juga kompatibel dengan `--experimental-strip-types`).
- Docker Desktop berjalan (`docker compose`).
- Browser Chromium milik Playwright sudah terpasang.

### 4.2 Langkah Eksekusi Lengkap

**Direktori kerja:** akar repositori `BeamP2P` (folder berisi `compose.yaml`).

```powershell
# 1. Jalankan stack BeamP2P (Nginx + Go backend) di latar belakang
docker compose up -d --build
```
- **Tujuan:** Membangun dan menyalakan container frontend (`127.0.0.1:8081`) dan backend Go internal.
- **Penjelasan flag:** `-d` (*detached*) menjalankan container di latar belakang; `--build` membangun ulang image dari kode lokal.
- **Hasil yang diharapkan:** Container `backend` berstatus `healthy` dan `frontend` berstatus `running`.

```powershell
# 2. Pasang dependensi frontend (jika belum) dan browser Chromium Playwright
npm --prefix client ci
npm --prefix client exec -- playwright install chromium
```
- **Tujuan:** Menginstal paket sesuai `client/package-lock.json` dan mengunduh binary Chromium yang dikelola Playwright.
- **Penjelasan flag:** `--prefix client` menjalankan perintah npm di dalam folder `client/` tanpa perlu `cd`; `--` meneruskan argumen `install chromium` ke Playwright.
- **Hasil yang diharapkan:** Paket terinstal tanpa error dan lokasi browser Chromium tercetak di terminal.

```powershell
# 3. Jalankan Core CI E2E suite (TEST 01 - TEST 10) secara headless
npm --prefix client run test:e2e
```
- **Tujuan:** Menjalankan seluruh skenario inti tanpa jendela browser terlihat.
- **Hasil yang diharapkan:** Seluruh tes dalam `client/e2e/beamp2p.spec.ts` berstatus lulus (`passed`).

```powershell
# (Opsional) Mengarahkan tes ke URL lain selain http://127.0.0.1:8081
$env:E2E_BASE_URL = "http://localhost:8081"
npm --prefix client run test:e2e
Remove-Item Env:E2E_BASE_URL
```
- **Tujuan:** Memverifikasi integrasi variabel environment `E2E_BASE_URL`.

### 4.3 Menonton Browser Bekerja & Membuka Laporan

**Direktori kerja:** akar repositori `BeamP2P`.

```powershell
# Menonton otomatisasi browser secara langsung (mode headed)
npm --prefix client run test:e2e:headed

# Menjalankan dengan Playwright Inspector (step-by-step debug)
npm --prefix client run test:e2e:debug

# Menjalankan suite tambahan (transfer 16 MiB tanpa read pacing)
npm --prefix client run test:e2e:extended

# Membuka laporan HTML hasil run terakhir
npm --prefix client run test:e2e:report
```

```powershell
# Setelah selesai, hentikan stack Docker Compose
docker compose down
```

---

## 5. Artefak & Privasi

- Semua file fixture dan unduhan dibuat di direktori sementara OS (`os.tmpdir()` dengan prefix `beamp2p-e2e-`) lalu dihapus otomatis pada `afterEach`.
- Hanya data **sintetis deterministik** yang digunakan — jangan pernah menguji dengan file pribadi.
- Folder berikut dikecualikan dari Git (`client/.gitignore`) dan build Docker (`client/.dockerignore`):
  - `client/playwright-report/`
  - `client/test-results/`
  - `client/blob-report/`
  - `client/e2e/.tmp/`

---

## 6. Catatan Integrasi GitHub Actions (CI)

Untuk agent CI atau pipeline `.github/workflows/`:

1. Jalankan `docker compose up -d --build` lalu tunggu endpoint `http://127.0.0.1:8081/healthz` mengembalikan HTTP `200`.
2. Di runner `ubuntu-latest`, pasang browser beserta library sistem:
   ```bash
   npm --prefix client ci
   npm --prefix client exec -- playwright install --with-deps chromium
   ```
3. Jalankan suite inti:
   ```bash
   E2E_BASE_URL=http://127.0.0.1:8081 npm --prefix client run test:e2e
   ```
4. Unggah artefak saat tes selesai/gagal (gunakan `if: ${{ !cancelled() }}` atau `if: failure()`):
   - `client/playwright-report/`
   - `client/test-results/`
5. Pastikan langkah pembersihan dijalankan (`if: always()`):
   ```bash
   docker compose down -v
   ```

---

## 7. Kegagalan Umum & Troubleshooting

| Gejala Error | Kemungkinan Penyebab | Solusi |
| --- | --- | --- |
| `net::ERR_CONNECTION_REFUSED at http://127.0.0.1:8081/` | Stack Docker Compose belum aktif atau port berbeda. | Jalankan `docker compose up -d --build`, lalu cek `docker compose ps` dan `http://127.0.0.1:8081/healthz`. |
| `Executable doesn't exist` | Browser Chromium Playwright belum diunduh. | Jalankan `npm --prefix client exec -- playwright install chromium`. |
| `RATE_LIMITED` / `Terlalu banyak percobaan` | Suite dijalankan berulang cepat atau ada sesi lain di IP yang sama. | Tunggu ~60 detik agar token bucket backend terisi ulang, atau jalankan `docker compose restart backend`. |
| Timeout pada tahap `Cocokkan kode verifikasi.` | Negosiasi WebRTC ICE/DataChannel gagal atau lambat. | Pastikan kedua container sehat, cek firewall/VPN lokal, lalu buka trace di `client/test-results/`. |
| Docker API pipe tidak ditemukan (`dockerDesktopLinuxEngine`) | Docker Desktop belum selesai startup atau belum dijalankan. | Buka Docker Desktop dan tunggu status engine *Running* sebelum menjalankan `docker compose`. |
| Mismatch `SHA-256` | Data terpotong, berubah, atau urutan chunk salah saat transfer. | **Blocker rilis.** Simpan trace/ID ukuran fixture yang gagal dan investigasi `client/src/transfer/engine.ts`. |
