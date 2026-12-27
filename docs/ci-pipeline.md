# Panduan CI Pipeline (GitHub Actions) — BeamP2P

Dokumen ini menjelaskan cara kerja pipeline *Continuous Integration* (CI) BeamP2P pada [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), cara menjalankan pemeriksaan yang sama di komputer lokal, cara memeriksa job yang gagal, serta cara mengaktifkan *required status checks* di GitHub.

---

## 1. Cara Kerja Pipeline

Pipeline CI BeamP2P berjalan otomatis di server Linux milik GitHub (`ubuntu-latest`) setiap kali:

1. Ada **Pull Request** yang menargetkan branch `main`.
2. Ada **push** (commit baru / merge) ke branch `main`.
3. Dijalankan secara **manual** melalui tombol **Run workflow** di tab **Actions** (`workflow_dispatch`).

Pipeline memiliki **dua job yang berjalan paralel** (bersamaan) agar feedback lebih cepat:

| Job | Direktori | Lingkungan | Pemeriksaan |
| --- | --- | --- | --- |
| **Backend (Go)** | `server/` | Go dari `server/go.mod` + cache `server/go.sum` | `go mod download`, `go mod verify`, `go vet ./...`, `go test -v -race -cover -count=1 ./...`, `go build ./...` |
| **Frontend (Vite + TS)** | `client/` | Node.js `22` + cache `client/package-lock.json` | `npm ci`, `npm run typecheck`, `npm test`, `npm run build` |

### Prinsip Keamanan & Keandalan yang Diterapkan

- **Least privilege (`permissions: contents: read`)**: Token bawaan GitHub Actions hanya boleh membaca isi repositori, tidak bisa menulis, membuat tag, atau mengubah pengaturan.
- **`persist-credentials: false`**: Setelah kode di-checkout, kredensial token tidak disimpan di konfigurasi Git selama langkah berikutnya berjalan.
- **Timeout (`timeout-minutes: 10`)**: Mencegah job yang macet berjalan terus dan memboroskan kuota menit runner.
- **Concurrency (`cancel-in-progress: true`)**: Jika kamu push commit baru ke PR/branch yang sama saat run lama masih berjalan, run lama otomatis dibatalkan agar hasil yang tampil selalu versi terbaru.
- **Tidak ada test yang di-skip diam-diam**: Tidak ada `|| true` atau `continue-on-error: true`, sehingga setiap error langsung membuat job gagal (*fail-fast*).
- **Tanpa rahasia (secrets)**: Pipeline CI tidak membutuhkan API key, password, atau file `.env`.

> **Catatan tentang linting frontend:** Saat ini `client/package.json` belum memiliki konfigurasi linter (seperti ESLint atau Biome) dan belum memiliki script `lint`. Oleh karena itu pipeline hanya menjalankan `typecheck` (`tsc --noEmit`), `test`, dan `build`.

---

## 2. Cara Menjalankan Pemeriksaan Secara Lokal

Sebelum melakukan `git push` atau membuka PR, kamu bisa mereproduksi hampir seluruh langkah CI di komputer sendiri.

### Windows (PowerShell)

**Backend (`server/`):**

```powershell
Set-Location server
go mod download
go mod verify
go vet ./...
go test -v -race -cover -count=1 ./...
go build ./...
Set-Location ..
```

> **Catatan `-race` di Windows:** Flag `-race` membutuhkan CGO dan compiler C (seperti `gcc` dari MinGW/MSYS2). Jika `gcc` belum terpasang di Windows, jalankan `go test -v -cover -count=1 ./...` secara lokal dan biarkan GitHub Actions (`ubuntu-latest`, yang sudah memiliki GCC) menjalankan pemeriksaan `-race`.

**Frontend (`client/`):**

```powershell
Set-Location client
npm ci
npm run typecheck
npm test
npm run build
Set-Location ..
```

### Linux / macOS (Bash)

**Backend (`server/`):**

```bash
cd server
go mod download
go mod verify
go vet ./...
go test -v -race -cover -count=1 ./...
go build ./...
```

**Frontend (`client/`):**

```bash
cd client
npm ci
npm run typecheck
npm test
npm run build
```

---

## 3. Cara Memeriksa Job yang Gagal

Jika tanda silang merah (❌) muncul di Pull Request atau tab **Actions**:

1. Buka tab **Actions** di repositori GitHub, atau klik tautan **Details** di sebelah check yang gagal pada halaman Pull Request.
2. Pilih workflow run yang gagal.
3. Klik job yang berwarna merah (**Backend (Go)** atau **Frontend (Vite + TS)**).
4. Buka step (langkah) yang menampilkan ikon ❌ untuk membaca log error secara langsung.
5. Gunakan kotak pencarian log (`Ctrl+F` di browser) dengan kata kunci umum:
   - Backend: `FAIL:`, `DATA RACE`, `vet`, `undefined:`, `build failed`.
   - Frontend: `error TS`, `not ok`, `ERR!`, `Build failed`.
6. Reproduksi perintah step yang gagal tersebut di komputer lokal (lihat Bagian 2), perbaiki kodenya, uji ulang, lalu push commit perbaikan ke branch yang sama. CI akan otomatis berjalan ulang.

---

## 4. Cara Mengaktifkan Required Status Checks di GitHub

*Required status checks* memastikan Pull Request **tidak bisa di-merge ke `main`** sebelum semua check CI berwarna hijau (✅).

### Syarat Awal

Workflow `CI` harus **pernah berjalan minimal satu kali** di GitHub terlebih dahulu (misalnya setelah file `.github/workflows/ci.yml` di-merge ke `main` atau lewat PR pertama) supaya nama status check muncul di daftar pencarian GitHub.

### Langkah Menggunakan Branch Ruleset (Direkomendasikan)

1. Buka repositori di GitHub → klik tab **Settings**.
2. Di menu kiri, pilih **Rules** → **Rulesets**.
3. Klik **New ruleset** → **New branch ruleset**.
4. Isi **Ruleset Name** (misalnya: `Protect main`).
5. Ubah **Enforcement status** menjadi **Active**.
6. Pada bagian **Target branches**, klik **Add target** → **Include default branch** (atau ketik `main`).
7. Pada bagian **Branch rules**, centang:
   - **Require a pull request before merging** (opsional namun sangat disarankan untuk belajar alur PR).
   - **Require status checks to pass**.
8. Di bawahnya, klik **Add checks**, lalu cari dan tambahkan tepat dua nama ini:
   - `Backend (Go)`
   - `Frontend (Vite + TS)`
9. (Opsional) Centang **Require branches to be up to date before merging** agar PR selalu diuji terhadap `main` terbaru.
10. Klik **Create** untuk menyimpan aturan.

> **Alternatif klasik:** Jika tidak memakai Rulesets, kamu juga bisa mengaturnya di **Settings** → **Branches** → **Add classic branch protection rule** untuk pattern `main`.

---

## 5. Keterbatasan Saat Ini

- **Tidak ada cache `node_modules` langsung:** `actions/setup-node` menyimpan cache unduhan npm (`~/.npm`), bukan folder `node_modules/`, agar `npm ci` tetap bersih dan deterministik.
- **Belum ada linter & formatter otomatis:** Belum tersedia ESLint/Biome/Prettier di frontend maupun `gofmt` check di backend.
- **Belum ada pemindaian keamanan lanjutan:** Dependency/SAST/secret scanning (seperti `govulncheck`, `npm audit`, CodeQL, atau Gitleaks) serta pinning action ke commit SHA dapat ditambahkan pada tahap DevSecOps berikutnya.
- **Uji frontend memakai fake DOM:** `npm test` berjalan di Node.js dan tidak menggantikan pengujian manual di browser nyata (Chrome, Firefox, Safari).
