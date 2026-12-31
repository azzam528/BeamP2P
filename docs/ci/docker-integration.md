# Operasi CI Docker BeamP2P

[Workflow](../../.github/workflows/ci.yml) melengkapi [panduan CI lama](../ci-pipeline.md). Baca juga [praktikum 12A](../learning/12a-docker-ci.md) dan [kontrak Compose](../docker/compose.md).

## Kriteria kelulusan

Pada PR menuju main, push ke main atau pemicu manual, job Docker integration + Chromium menunggu backend dan frontend lulus. Runner Ubuntu baru memakai Node 22 dan `compose.yaml` dari akar repo. Tidak perlu kredensial cloud, registry tujuan atau deployment.

1. Validasi daemon, plugin Compose dan konfigurasi. Build kedua image lokal. Tunggu maksimal 90 detik untuk startup.
2. [Skrip Node](../../scripts/ci/docker-check.mjs) memeriksa kedua service berjalan, backend healthy, UID efektif PID 1 bukan nol, serta tidak ada port backend yang dipublikasikan.
3. Jalankan `nginx -t` dan GET dari frontend ke `http://backend:8080/healthz`. Keberhasilan GET dengan nama service sekaligus membuktikan resolusi nama dan konektivitas.
4. Dari runner, GET `http://127.0.0.1:8081/healthz` harus menghasilkan 200 dan JSON `{"status":"ok"}`. GET halaman utama serta referensi JS/CSS Vite harus menghasilkan 200, tipe konten sesuai dan isi tidak kosong. Minimal satu JS wajib ada.
5. Instal paket dan Chromium lalu jalankan E2E pada stack yang sama. Hanya frontend menerbitkan port. Jalur WebSocket `/ws` memerlukan pengujian browser tersendiri. GET kesehatan tidak membuktikan upgrade WebSocket atau transfer P2P.

## Ketergantungan sebelum validasi akhir

Gabungkan cabang Playwright yang menyediakan `client/e2e/`, `client/playwright.config.ts`, dependensi lokal beserta lockfile dan skrip `test:e2e`. Konfigurasi harus membaca `E2E_BASE_URL`, memakai Chromium, menguji stack yang sudah hidup dan menghasilkan HTML di `client/playwright-report/` serta bukti kegagalan di `client/test-results/`. Gunakan data sintetis dan hindari rekaman payload, token, kode ruang atau data pribadi dalam laporan. Jangan pakai `--pass-with-no-tests`. Periksa bahwa daftar pengujian dan jumlah tes yang dijalankan sesuai suite.

Tanpa skrip tersebut langkah instalasi gagal eksplisit. Sesudah penggabungan, pastikan build image masih lulus dengan isi client baru. Lihat [batas keamanan backend](../security/backend-security.md) dan [klien](../security/client-security.md). Beberapa browser di balik proxy dapat berbagi kuota IP.

## Reproduksi di PowerShell

Gunakan checkout uji bersih, Node 22, npm dan Docker Desktop dalam mode Linux. Pastikan 8081 bebas. Jalankan dari akar repo dalam sesi PowerShell baru. Pilih nama proyek yang belum digunakan karena cleanup menghapus volume proyek itu.

```powershell
$env:COMPOSE_PROJECT_NAME = "beamtest$PID"
$env:COMPOSE_FILE = "compose.yaml"
$env:E2E_BASE_URL = "http://127.0.0.1:8081"
function Assert-BeamExit {
    if ($LASTEXITCODE -ne 0) { throw "Perintah gagal ($LASTEXITCODE)" }
}
docker version
Assert-BeamExit
docker compose version
Assert-BeamExit
docker compose config --quiet
Assert-BeamExit
docker compose build backend frontend
Assert-BeamExit
try {
    docker compose up --no-build --wait --wait-timeout 90
    Assert-BeamExit
    node scripts/ci/docker-check.mjs
    Assert-BeamExit
    # Sesudah cabang E2E digabung, jalankan juga blok E2E di bawah di sini.
} catch {
    node scripts/ci/docker-check.mjs --diagnose
    throw
} finally {
    docker compose down --volumes --remove-orphans
    if ($LASTEXITCODE -ne 0) { Write-Warning "Periksa sisa resource proyek" }
}
```

Blok E2E lokal untuk disisipkan sebelum `catch`. Instalasi pustaka Linux oleh `--with-deps` hanya diperlukan pada runner Ubuntu dalam prosedur ini.

```powershell
npm.cmd --prefix client ci
Assert-BeamExit
.\client\node_modules\.bin\playwright.cmd install chromium
Assert-BeamExit
npm.cmd --prefix client run test:e2e
Assert-BeamExit
```

## Saat run merah

Buka **Actions → CI → run → Docker integration + Chromium**. Cari langkah gagal pertama. Jika job dilewati, periksa dua job prasyarat. Jika build gagal, lihat output BuildKit sebelum mencari log container. Jika startup atau tes gagal, buka **Diagnose stack** untuk status, exit code, restart, kesehatan, kategori kejadian dari 80 baris log terakhir per service dan validasi Nginx. Container yang belum terbentuk tidak punya log.

Pada kegagalan langkah browser, unduh **playwright-failure** dari **Summary → Artifacts** dalam tiga hari. Ekstrak lalu buka laporan HTML lokal. Jika kosong, periksa reporter, direktori keluaran dan apakah browser sempat mulai. Berkas diunggah apa adanya. Batasi akses dan jangan membagikan trace mentah. Jangan mencetak environment, seluruh inspect atau log signaling.

Periksa **Stop stack** sekalipun tes gagal. Jika runner dihentikan paksa, langkah ini mungkin tidak sempat selesai. Runner hosted bersifat sementara. Untuk reproduksi lokal, ulangi `docker compose down --volumes --remove-orphans` dalam sesi proyek uji yang sama dan pastikan `docker compose ps -a` tidak memuat container.
