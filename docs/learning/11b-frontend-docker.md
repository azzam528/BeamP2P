# Panduan Belajar Phase 11B — Frontend Docker, Nginx, dan Docker Compose

Panduan ini ditulis dalam Bahasa Indonesia yang mudah diikuti pemula untuk memahami setiap file infrastruktur frontend BeamP2P:
- [`client/Dockerfile`](../../client/Dockerfile)
- [`client/.dockerignore`](../../client/.dockerignore)
- [`client/nginx.conf`](../../client/nginx.conf)
- [`compose.yaml`](../../compose.yaml)

Untuk panduan jaringan container dan laboratorium perintah CLI, lanjutkan ke [`11c-docker-networking.md`](./11c-docker-networking.md).

---

## Bagian 1 — Frontend Docker

### 1.1 Bagaimana Proses Build Node.js Bekerja?

Source code frontend BeamP2P ditulis dalam **TypeScript** (`client/src/*.ts`) dan **Tailwind CSS v4** (`client/src/styles.css`). Browser tidak bisa menjalankan file `.ts` secara langsung atau memproses `@import "tailwindcss"`.

Karena itu, saat kita membangun aplikasi frontend:
1. **Node.js** menjalankan **TypeScript compiler (`tsc --noEmit`)** untuk memeriksa kesalahan tipe (*type checking*).
2. **Node.js** menjalankan **Vite (`vite build`)** untuk menggabungkan modul, mengubah TypeScript menjadi JavaScript standar browser (`es2022`), memproses Tailwind CSS menjadi CSS biasa, dan memberi hash unik pada nama file hasil build.
3. Setelah semua selesai, hasil akhirnya hanya berupa **file statis** (HTML, CSS, JS) di folder `client/dist/`. Node.js tidak lagi dibutuhkan untuk melayani pengguna akhir!

### 1.2 `npm ci` vs `npm install`

| Aspek | `npm install` | `npm ci` (*Clean Install*) |
| --- | --- | --- |
| Tujuan utama | Menambah/mengubah paket saat pengembangan | Memasang dependensi secara persis & deterministik (CI / Docker) |
| Sumber versi | Membaca `package.json` dan dapat memperbarui `package-lock.json` | Wajib membaca `package-lock.json` apa adanya |
| Jika lockfile tidak cocok | Diam-diam memperbarui lockfile | Langsung gagal (*error*) agar masalah ketahuan |
| Folder `node_modules` | Mengubah isi yang sudah ada | Menghapus `node_modules` lama lalu memasang ulang dari nol |
| Kecepatan & keamanan | Bisa tidak konsisten antar mesin | Lebih cepat dan menjamin hasil build sama di semua komputer |

**Kesimpulan:** Di Dockerfile dan CI pipeline, selalu gunakan `npm ci`!

### 1.3 Vite Development vs Production Build

- **Mode Development (`npm run dev`):**
  - Menjalankan server pengembangan Vite di `http://127.0.0.1:5173`.
  - Melayani file `.ts` satu per satu secara dinamis (*on-the-fly*) dengan fitur *Hot Module Replacement* (HMR).
  - Sangat nyaman untuk coding, **tetapi tidak aman, lambat, dan tidak dirancang untuk produksi**.
- **Mode Production Build (`npm run build`):**
  - Menghasilkan file statis terkompresi dan terminifikasi (*minified*) di `client/dist/`.
  - Tidak ada HMR, tidak ada compiler yang berjalan terus-menerus.
  - Hasilnya sangat ringan dan siap disajikan oleh web server profesional seperti **Nginx**.

### 1.4 Apa Isi Folder `dist/`?

Setelah `npm run build` selesai, folder `client/dist/` berisi:
- `index.html`: halaman HTML utama yang sudah menunjuk ke file JS dan CSS ber-hash.
- `assets/`: folder berisi bundle JavaScript (mis. `index-<hash>.js`) dan CSS (mis. `index-<hash>.css`).
- **Mengapa ada hash di nama file?** Misalnya `index-a1b2c3d4.js`. Jika kode berubah, hash ikut berubah. Artinya browser boleh meng-cache file di `/assets/` selama 1 tahun penuh tanpa takut memakai versi lama!

### 1.5 Apa Itu Static File Serving?

*Static file serving* berarti web server hanya membaca file yang sudah jadi di disk (`index.html`, `.js`, `.css`, gambar) lalu mengirimkannya ke browser melalui HTTP. Server **tidak** mengeksekusi kode TypeScript/JavaScript itu di server — browser pengguna yang mengunduh dan menjalankannya.

### 1.6 Apa Itu Multi-Stage Build?

Bayangkan kamu membangun rumah. Saat membangun, kamu butuh truk semen, perancah (*scaffolding*), gergaji, dan gerobak. Setelah rumah selesai, apakah semua alat tukang itu ditinggal di ruang tamu? Tentu tidak!

**Multi-stage build** di Docker menerapkan prinsip yang sama:
1. **Stage 1 (`builder`):** Berisi Node.js, npm, `node_modules`, TypeScript, Vite — seperti *alat tukang* untuk menghasilkan `dist/`.
2. **Stage 2 (`runtime`):** Image baru yang bersih berbasis **Nginx** (`nginx:stable-alpine`). Kita hanya menyalin hasil jadi (`/app/dist`) dari Stage 1. Semua `node_modules` dan Node.js dibuang!

Manfaatnya:
- Ukuran image jauh lebih kecil (puluhan MB dibanding ratusan MB).
- Permukaan serangan (*attack surface*) jauh lebih kecil karena tidak ada binary Node.js atau `devDependencies` di container produksi.

### 1.7 Bedah Setiap Baris `client/Dockerfile`

```dockerfile
FROM node:22-alpine AS builder
```
Memulai Stage 1 dengan image resmi Node.js versi 22 (cocok dengan `.github/workflows/ci.yml`) berbasis Alpine Linux yang ringan. `AS builder` memberi nama stage ini agar bisa dirujuk di tahap berikutnya.

```dockerfile
WORKDIR /app
```
Menetapkan folder kerja aktif di dalam container menjadi `/app` (dibuat otomatis jika belum ada). Semua perintah `COPY` dan `RUN` berikutnya berjalan relatif terhadap `/app`.

```dockerfile
COPY package.json package-lock.json ./
RUN npm ci
```
Menyalin daftar dependensi lebih dulu, lalu memasangnya. Docker menyimpan setiap instruksi sebagai **layer cache**. Jika kita hanya mengedit file di `src/`, Docker mendeteksi `package.json` dan `package-lock.json` tidak berubah sehingga layer `npm ci` dipakai ulang (*cache hit*) — proses build menjadi jauh lebih cepat!

```dockerfile
COPY . .
```
Menyalin seluruh isi build context (`./client`) ke `/app`, kecuali file/folder yang tercantum di `client/.dockerignore` (seperti `node_modules`, `dist`, `.env`, rahasia).

```dockerfile
RUN npm run build
```
Menjalankan script `build` dari `client/package.json` (`tsc --noEmit && vite build`). Jika ada error TypeScript, build Docker langsung gagal. Jika sukses, hasil produksi tersimpan di `/app/dist`.

```dockerfile
FROM nginx:stable-alpine AS runtime
```
Memulai **Stage 2** dari image resmi Nginx versi stabil berbasis Alpine. Semua yang ada di Stage 1 tidak otomatis ikut masuk.

```dockerfile
RUN rm -rf /usr/share/nginx/html/*
```
Menghapus file halaman sambutan bawaan Nginx (`index.html`, `50x.html`) agar folder web root benar-benar bersih sebelum diisi aset BeamP2P.

```dockerfile
COPY --from=builder /app/dist /usr/share/nginx/html
```
Menyalin hanya folder `/app/dist` dari Stage 1 (`--from=builder`) ke folder document root standar Nginx (`/usr/share/nginx/html`).

```dockerfile
COPY nginx.conf /etc/nginx/conf.d/default.conf
```
Mengganti konfigurasi virtual host default Nginx dengan konfigurasi custom BeamP2P (`client/nginx.conf`).

```dockerfile
EXPOSE 80
```
Mendokumentasikan bahwa container mendengarkan koneksi HTTP di port internal `80`. Instruksi ini **tidak** otomatis membuka port ke komputer host (port publishing diatur di `compose.yaml` atau `docker run -p`).

```dockerfile
CMD ["nginx", "-g", "daemon off;"]
```
Perintah utama saat container dijalankan. Opsi `-g "daemon off;"` membuat Nginx berjalan di **foreground** (bukan pindah ke background). Di Docker, jika proses utama PID 1 berhenti atau pindah ke background, container akan langsung dianggap selesai (*exit*).

---

## Bagian 2 — Nginx

### 2.1 Apa Itu Web Server?

**Web server** adalah program yang menunggu permintaan HTTP/HTTPS dari browser (misalnya `GET /index.html`), mencari atau meneruskan permintaan tersebut, lalu mengembalikan respons berupa status code (`200 OK`, `404 Not Found`), header, dan isi file (body).

Nginx dikenal sangat cepat, hemat memori, dan andal untuk menyajikan file statis sekaligus menjadi *reverse proxy*.

### 2.2 Forward Proxy vs Reverse Proxy

- **Forward Proxy** berdiri **di depan klien (pengguna)**. Contoh: VPN atau proxy kantor. Server tujuan melihat permintaan datang dari proxy, bukan langsung dari laptop pengguna.
- **Reverse Proxy** berdiri **di depan server (backend)**. Contoh: Nginx di BeamP2P. Browser tidak langsung bicara ke server Go (`backend:8080`), melainkan ke Nginx (`127.0.0.1:8081`). Nginx lalu meneruskan permintaan tertentu (`/ws`, `/healthz`) ke backend Go.

### 2.3 Bagaimana Nginx Melayani HTML, CSS, dan JavaScript?

1. Browser meminta `GET /`.
2. Nginx melihat blok `location /`, tidak menemukan file bernama `/`, lalu mengalihkannya secara internal ke `/index.html`.
3. Nginx membaca `/usr/share/nginx/html/index.html`, menambahkan header `Content-Type: text/html`, header keamanan, dan `Cache-Control`, lalu mengirimkannya.
4. Browser membaca `index.html`, melihat tag `<script src="/assets/index-xxxx.js">` dan `<link href="/assets/index-yyyy.css">`, lalu meminta keduanya.
5. Nginx melayani keduanya dari `/usr/share/nginx/html/assets/` dengan `Content-Type` yang sesuai (`application/javascript` / `text/css`) dan cache jangka panjang.

### 2.4 Apa Itu WebSocket Upgrade?

Koneksi **WebSocket** (`ws://` atau `wss://`) selalu dimulai sebagai permintaan **HTTP/1.1 biasa** dengan header khusus:
```http
GET /ws HTTP/1.1
Host: localhost:8081
Upgrade: websocket
Connection: upgrade
Origin: http://localhost:8081
```
Jika backend Go setuju, backend menjawab `HTTP/1.1 101 Switching Protocols`. Sejak saat itu, koneksi TCP tersebut berubah menjadi saluran dua arah (*full-duplex*) untuk bertukar JSON signaling secara instan.

Tanpa `proxy_http_version 1.1`, `Upgrade`, dan `Connection`, reverse proxy Nginx akan memperlakukan permintaan `/ws` seperti HTTP biasa dan **handshake WebSocket akan gagal**.

### 2.5 HTTP Headers Penting di `client/nginx.conf`

- `Host`: memberi tahu backend domain/port tujuan asli yang diminta browser (`localhost:8081` atau `127.0.0.1:8081`).
- `Origin`: memberi tahu backend halaman asal browser. Backend Go **wajib** memeriksanya terhadap `BEAM_ALLOWED_ORIGINS` untuk mencegah pembajakan WebSocket lintas situs (*Cross-Site WebSocket Hijacking*).
- `X-Real-IP`: ditimpa Nginx menggunakan `$remote_addr` (alamat koneksi TCP asli yang diterima Nginx) agar pengguna tidak bisa memalsukan header `X-Real-IP`.
- `X-Forwarded-For ""`: dikosongkan sehingga header palsu dari klien tidak diteruskan.
- `X-Content-Type-Options: nosniff`: melarang browser menebak tipe file sendiri.
- `X-Frame-Options: DENY` & CSP `frame-ancestors 'none'`: melarang BeamP2P disematkan di dalam `<iframe>` situs lain (*clickjacking*).
- `Referrer-Policy: no-referrer`: mencegah kebocoran URL/origin saat navigasi keluar.

### 2.6 Proxy Timeout

Saat Nginx menunggu balasan dari backend Go, Nginx tidak boleh menunggu selamanya:
- `proxy_connect_timeout 5s`: batas waktu membuka koneksi TCP ke `backend:8080`.
- `proxy_read_timeout 60s` (pada `/ws`): batas waktu tanpa data dari backend. Backend Go mengirim `ping` tiap 10 detik (timeout `pong` 25 detik), jadi 60 detik memberi ruang aman agar koneksi WebSocket aktif tidak terputus prematur.
- `proxy_send_timeout 15s` (pada `/ws`): batas waktu mengirim data ke backend.

### 2.7 Cache Control

- **HTML (`index.html`):** `Cache-Control: no-cache, must-revalidate`. Artinya browser selalu bertanya ke server apakah `index.html` sudah berubah. Jika belum berubah, server bisa menjawab ringan `304 Not Modified`. Jika ada rilis baru, browser langsung mengunduh `index.html` baru yang menunjuk hash aset terbaru!
- **Aset ber-hash (`/assets/*`):** `Cache-Control: public, max-age=31536000, immutable`. Artinya file boleh disimpan di cache browser hingga 1 tahun (31.536.000 detik) dan tidak perlu dicek ulang karena nama file berubah setiap kali isinya berubah.
- **Healthcheck (`/healthz`):** `Cache-Control: no-store`. Status kesehatan server tidak boleh di-cache.

### 2.8 Bedah Setiap Direktif di `client/nginx.conf`

| Direktif | Penjelasan |
| --- | --- |
| `map $http_upgrade $connection_upgrade { ... }` | Membuat variabel `$connection_upgrade`: bernilai `upgrade` jika browser mengirim header `Upgrade`, atau `close` jika kosong. Lebih bersih daripada memaksa `"upgrade"` untuk request HTTP biasa. |
| `server { ... }` | Blok virtual host yang mengatur bagaimana satu situs dilayani. |
| `listen 80;` | Menerima koneksi HTTP di port `80` di dalam container. |
| `server_name _;` | Menangkap semua nama host (seperti `localhost` atau `127.0.0.1`). |
| `server_tokens off;` | Menyembunyikan nomor versi Nginx agar tidak memberi petunjuk teknis kepada penyerang. |
| `root /usr/share/nginx/html;` | Lokasi folder dasar tempat Nginx mencari file statis. |
| `index index.html;` | Nama file default bila direktori diminta. |
| `add_header <Nama> "<Nilai>" always;` | Menambahkan HTTP response header. Kata `always` memastikan header tetap dikirim bahkan pada respons error (`404`, `500`, dll.). |
| `location = /ws { ... }` | Pencocokan **eksak** (*exact match*) untuk path `/ws` saja. |
| `location ^~ /assets/ { ... }` | Pencocokan awalan prioritas tinggi untuk semua file di bawah `/assets/`. |
| `location = /index.html { ... }` | Pencocokan eksak untuk file `index.html`. |
| `location / { ... }` | Pencocokan default untuk semua path lain. |
| `proxy_pass http://backend:8080;` | Meneruskan request ke service `backend` di port `8080`. Nama `backend` diselesaikan oleh DNS internal Docker. |
| `proxy_http_version 1.1;` | Memaksa koneksi proxy ke backend memakai HTTP/1.1 (syarat WebSocket). |
| `proxy_set_header <Nama> <Nilai>;` | Mengatur atau menimpa header yang dikirim ke backend. Nilai `""` menghapus header tersebut. |
| `proxy_buffering off;` | Mematikan penampungan sementara di Nginx agar pesan WebSocket diteruskan langsung tanpa jeda. |
| `try_files $uri =404;` | Cek apakah file fisik `$uri` ada; jika tidak ada, langsung kembalikan `404` (cocok untuk `/assets/`). |
| `try_files $uri /index.html;` | Cek apakah file fisik `$uri` ada; jika tidak ada, layani `/index.html` (*SPA fallback*). |
| `access_log off;` | Mematikan pencatatan akses di `/ws` dan `/healthz` demi privasi (PRD NFR-01) dan kebersihan log. |

---

## Bagian 3 — Docker Compose

### 3.1 Apa Itu Docker Compose?

Jika aplikasi hanya punya satu container, perintah `docker run` sudah cukup. Namun BeamP2P memiliki **dua container** (`backend` dan `frontend`) yang harus saling terhubung, dimulai dalam urutan tertentu, dan memiliki konfigurasi masing-masing.

**Docker Compose** memungkinkan kita mendefinisikan seluruh stack aplikasi dalam satu file deklaratif (`compose.yaml`), lalu menjalankannya dengan satu perintah:
```bash
docker compose up --build
```

### 3.2 Aturan Dasar Sintaks YAML & Indentasi

YAML sangat sensitif terhadap **spasi** (jangan pakai karakter Tab!):
- Gunakan **2 spasi** untuk setiap tingkat indentasi.
- `key: value` mewakili pasangan kunci dan nilai (wajib ada spasi setelah titik dua).
- `- item` mewakili elemen daftar (*list*).
- `# komentar` diabaikan oleh Docker Compose.

### 3.3 Konsep Utama Docker Compose

- **Services:** Daftar container/aplikasi yang menyusun sistem (`backend`, `frontend`).
- **Build context:** Folder lokal yang dikirim ke Docker untuk mencari `Dockerfile` dan membangun image (`./server`, `./client`).
- **Environment variables:** Pengaturan runtime yang disuntikkan ke dalam container tanpa mengubah kode sumber (`BEAM_ADDR`, `BEAM_ALLOWED_ORIGINS`).
- **Dependencies (`depends_on`):** Mengatur urutan startup. Dengan `condition: service_healthy`, `frontend` menunggu sampai `backend` lolos healthcheck.
- **Healthcheck:** Pemeriksaan berkala di dalam container untuk mengetahui apakah aplikasi benar-benar siap melayani request (bukan sekadar proses masih hidup).
- **Container lifecycle:** `up` (build + create + start) → `running` → `healthy` → `stop` (berhenti sementara) → `down` (stop + hapus container & network).

### 3.4 Bedah Setiap Baris `compose.yaml`

```yaml
services:
```
Bagian utama yang mendaftarkan semua service di dalam proyek BeamP2P.

```yaml
  backend:
    build:
      context: ./server
```
Mendefinisikan service bernama `backend`. Namanya sekaligus menjadi **hostname DNS internal** di network Docker (`http://backend:8080`). Build context-nya adalah folder `./server` (tempat `Dockerfile` backend dari branch paralel berada).

```yaml
    environment:
      BEAM_ADDR: "0.0.0.0:8080"
      BEAM_ALLOWED_ORIGINS: "http://localhost:8081,http://127.0.0.1:8081"
```
Menyetel variabel lingkungan di dalam container `backend`:
- `BEAM_ADDR=0.0.0.0:8080` agar server Go menerima koneksi dari container lain (bukan hanya dari loopback internalnya sendiri).
- `BEAM_ALLOWED_ORIGINS` mengizinkan browser yang mengakses frontend lewat `http://localhost:8081` atau `http://127.0.0.1:8081`.
- `BEAM_TRUSTED_PROXY` sengaja tidak disetel karena backend saat ini hanya menerima satu IP statis, sedangkan IP container Compose bersifat dinamis. Penjelasan lengkap ada di [`docs/docker/compose.md`](../docker/compose.md).

```yaml
    healthcheck:
      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/healthz"]
      interval: 10s
      timeout: 5s
      retries: 3
      start_period: 5s
```
Docker menjalankan perintah `wget -q -O /dev/null http://127.0.0.1:8080/healthz` **di dalam** container `backend`:
- `-q`: mode senyap (*quiet*).
- `-O /dev/null`: buang isi respons (kita hanya peduli apakah HTTP status code sukses `200`).
- `interval: 10s`: ulangi pemeriksaan tiap 10 detik.
- `timeout: 5s`: anggap gagal bila tidak ada respons dalam 5 detik.
- `retries: 3`: status berubah menjadi `unhealthy` setelah 3 kegagalan beruntun.
- `start_period: 5s`: masa tenggang awal saat aplikasi baru menyala.

```yaml
    restart: unless-stopped
    networks:
      - beamp2p
```
Jika container berhenti karena crash (bukan karena kita sengaja menghentikannya), Docker otomatis menyalakannya lagi. Service ini terhubung ke network internal `beamp2p`.

```yaml
  frontend:
    build:
      context: ./client
    ports:
      - "127.0.0.1:8081:80"
```
Mendefinisikan service `frontend` yang dibangun dari `./client/Dockerfile`.
`ports: ["127.0.0.1:8081:80"]` artinya:
- `127.0.0.1`: hanya bisa diakses dari komputer host sendiri (tidak terbuka ke perangkat lain di Wi-Fi).
- `8081`: port di komputer host.
- `80`: port internal container Nginx.

```yaml
    depends_on:
      backend:
        condition: service_healthy
    restart: unless-stopped
    networks:
      - beamp2p
```
`frontend` tidak akan mulai sebelum `backend` berstatus `healthy`. Ini menjamin Nginx bisa segera menyelesaikan DNS `backend` dan melayani proxy `/ws` tanpa error `502 Bad Gateway` saat startup.

```yaml
networks:
  beamp2p:
    driver: bridge
```
Membuat jaringan virtual terisolasi bernama `beamp2p` bertipe `bridge`. Semua service di jaringan ini bisa saling memanggil menggunakan nama service sebagai hostname.
