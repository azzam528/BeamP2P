# Dokumentasi Container Frontend & Nginx — BeamP2P (Phase 11B)

Dokumen ini menjelaskan konfigurasi containerisasi frontend BeamP2P (`client/`), penyaringan build context (`client/.dockerignore`), serta konfigurasi web server dan reverse proxy Nginx (`client/nginx.conf`).

---

## 1. Arsitektur Build (`client/Dockerfile`)

`client/Dockerfile` memakai **multi-stage build** dengan dua tahap:

| Stage | Base Image | Fungsi | Ikut ke Image Akhir? |
| --- | --- | --- | --- |
| `builder` | `node:22-alpine` | Menjalankan `npm ci` dan `npm run build` (`tsc --noEmit && vite build`) | Tidak |
| `runtime` | `nginx:stable-alpine` | Menyajikan file statis `dist/` dan melakukan reverse proxy `/ws` serta `/healthz` | Ya |

### Keputusan Utama
- **Versi Node.js selaras dengan CI:** `.github/workflows/ci.yml` menggunakan `node-version: '22'`, sehingga stage `builder` memakai `node:22-alpine`.
- **Reproducible install:** Memakai `npm ci` (bukan `npm install`) agar versi paket selalu mengikuti `client/package-lock.json`.
- **Optimasi layer cache:** `package.json` dan `package-lock.json` disalin lebih dulu sebelum source code, sehingga `RUN npm ci` tidak dijalankan ulang bila hanya file di `client/src/` yang berubah.
- **Image akhir bebas tooling build:** Node.js, npm, TypeScript, Vite, Tailwind compiler, dan `devDependencies` tidak ikut masuk ke image runtime.
- **Tanpa Vite dev server:** Aplikasi dijalankan sebagai bundle statis di Nginx, bukan `vite dev` atau `vite preview`.
- **Pembersihan halaman bawaan:** `rm -rf /usr/share/nginx/html/*` menghapus halaman default Nginx (`index.html`, `50x.html`) sebelum menyalin hasil build BeamP2P.

> **Catatan pinning versi:** Tag `node:22-alpine` dan `nginx:stable-alpine` adalah floating tag resmi Docker Hub. Untuk lingkungan produksi yang menuntut reprodusibilitas jangka panjang, pertimbangkan menyematkan digest SHA-256 atau versi patch spesifik (misalnya `node:22.x.x-alpine3.x`).

---

## 2. Build Context (`client/.dockerignore`)

`client/.dockerignore` mencegah file yang tidak relevan, sensitif, atau berukuran besar terkirim ke Docker daemon saat build:

- Dependensi dan hasil build lokal: `node_modules`, `dist`, `.vite`, `coverage`
- File environment lokal dan kredensial: `.env`, `.env.*`, `*.pem`, `*.key`, `*.crt`, `*.p12`, `*.pfx`, `secrets`
- Log dan file sementara: `*.log`, `npm-debug.log*`, `*.tmp`, `*.swp`, `*.swo`, `*.bak`
- Metadata Git, editor, OS: `.git`, `.gitignore`, `.gitkeep`, `.idea`, `.vscode`, `.DS_Store`, `Thumbs.db`
- File container yang tidak diperlukan stage `builder`: `Dockerfile`, `.dockerignore`
- Pengujian lokal: `tests`

> **Penting:** `client/nginx.conf` sengaja **tidak** dimasukkan ke `.dockerignore` karena stage `runtime` menyalinnya dengan `COPY nginx.conf /etc/nginx/conf.d/default.conf`.

---

## 3. Konfigurasi Nginx (`client/nginx.conf`)

File ini menggantikan `/etc/nginx/conf.d/default.conf` di dalam container `nginx:stable-alpine`. File ini dimuat di dalam blok `http {}` utama Nginx, sehingga direktif `map` di bagian atas valid.

### Routing & Reverse Proxy

| Path | Penanganan | Tujuan | Catatan |
| --- | --- | --- | --- |
| `= /ws` | Reverse proxy WebSocket | `http://backend:8080` | `proxy_http_version 1.1`, `Upgrade`/`Connection` dinamis, `Host` & `Origin` diteruskan asli, `X-Real-IP` ditimpa `$remote_addr`, `X-Forwarded-For` dikosongkan, `proxy_buffering off`, `access_log off` |
| `= /healthz` | Reverse proxy HTTP | `http://backend:8080/healthz` | Timeout pendek (`5s`/`10s`), `Cache-Control: no-store`, `access_log off` |
| `^~ /assets/` | File statis ber-hash Vite | `/usr/share/nginx/html/assets/` | `try_files $uri =404` (tidak fallback ke HTML bila aset hilang), `Cache-Control: public, max-age=31536000, immutable` |
| `= /index.html` | HTML utama SPA | `/usr/share/nginx/html/index.html` | `Cache-Control: no-cache, must-revalidate` |
| `/` | SPA fallback | `try_files $uri /index.html` | `Cache-Control: no-cache, must-revalidate` |

### Header Keamanan & Kompatibilitas

| Header | Nilai | Alasan |
| --- | --- | --- |
| `server_tokens` | `off` | Menyembunyikan versi Nginx pada header `Server` dan halaman error |
| `Referrer-Policy` | `no-referrer` | Sesuai PRD bagian 6 (mencegah kebocoran URL/origin) |
| `X-Content-Type-Options` | `nosniff` | Mencegah browser menebak MIME type di luar header server |
| `X-Frame-Options` | `DENY` | Perlindungan clickjacking (pendamping `frame-ancestors 'none'`) |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=(), clipboard-read=()` | Mematikan API yang tidak dipakai BeamP2P tanpa mematikan `clipboard.writeText()` |
| `Content-Security-Policy` | `default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data: blob:; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none';` | Kompatibel dengan WebSocket same-origin HTTP/HTTPS, WebRTC, QR `<canvas>`, dan unduhan `blob:` |

Catatan pewarisan header di Nginx: jika sebuah blok `location` mendefinisikan `add_header` sendiri, header di level `server` **tidak** otomatis diwarisi. Oleh sebab itu header keamanan diulang secara eksplisit di blok `/assets/`, `= /index.html`, dan `/`.

### Proxy Timeouts pada `/ws`
Selaras dengan backend Go (`server/internal/websocket/handler.go`):
- Backend mengirim `ping` setiap `10s` dan memutus koneksi bila tidak ada `pong` selama `25s`.
- Nginx memakai `proxy_connect_timeout 5s`, `proxy_read_timeout 60s`, dan `proxy_send_timeout 15s` sehingga koneksi WebSocket yang sehat tidak diputus lebih awal oleh Nginx.

### Catatan Produksi (HTTPS / TLS)
Konfigurasi `client/nginx.conf` ditujukan untuk stack Docker Compose lokal HTTP (`http://127.0.0.1:8081`). Untuk produksi di belakang TLS/HTTPS:
1. Tambahkan `Strict-Transport-Security "max-age=31536000" always;` hanya pada server block HTTPS.
2. Persempit `connect-src` pada CSP menjadi `'self' wss://<domain-anda>`.
3. Perhatikan bahwa tag `<meta http-equiv="Content-Security-Policy">` di `client/index.html` masih menyertakan `ws://127.0.0.1:8080 ws://localhost:8080 wss:` untuk Vite dev; browser menerapkan irisan (nilai paling ketat) antara tag `<meta>` dan HTTP header.

### Catatan Keterbatasan Resolusi DNS Upstream
`proxy_pass http://backend:8080;` membuat Nginx menyelesaikan hostname `backend` satu kali saat startup menggunakan `/etc/resolv.conf` (DNS internal Docker `127.0.0.11`). Jika container `backend` dibuat ulang dengan IP baru sementara container `frontend` tidak ikut direstart, Nginx mungkin masih menyimpan IP lama sampai di-reload atau direstart. Untuk produksi dengan restart independen, pola `resolver 127.0.0.11 valid=30s;` + variabel upstream dapat dipertimbangkan.

---

## 4. Perintah Build & Validasi Mandiri

Jalankan dari akar repositori (jika Docker sudah terpasang):

```bash
# Build image frontend saja
docker build -t beamp2p-frontend:local ./client

# Uji sintaks Nginx di dalam container sementara
# Catatan: resolusi hostname `backend` hanya berhasil bila berada di network Compose
docker run --rm --entrypoint nginx beamp2p-frontend:local -t

# Lihat ukuran image dan isi /usr/share/nginx/html
docker images beamp2p-frontend:local
docker run --rm --entrypoint ls beamp2p-frontend:local -la /usr/share/nginx/html
```

---

## 5. Keterbatasan yang Tersisa

1. **Master process Nginx sebagai root:** Image resmi `nginx:stable-alpine` menjalankan master process sebagai root untuk bind ke port `80` (worker process berjalan sebagai user `nginx`). Migrasi ke `nginxinc/nginx-unprivileged` pada port non-privileged (misalnya `8080`) adalah peningkatan lanjutan yang memerlukan penyesuaian kontrak port.
2. **Tanpa TLS di dalam container:** Setup Compose ini melayani HTTP biasa di `127.0.0.1:8081`. Pengujian kamera/fitur yang mensyaratkan secure context atau produksi publik tetap membutuhkan reverse proxy TLS/HTTPS.
3. **Header COOP/COEP belum diaktifkan:** Sengaja tidak ditambahkan tanpa pengujian lintas browser (Chrome, Firefox, Safari) agar WebRTC, QR, dan unduhan Blob tidak terganggu.
4. **Satu nilai `style-src 'unsafe-inline'`:** Dipertahankan untuk kompatibilitas sebelum pengujian CSP ketat lintas browser dijalankan pada bundle `dist/`.
