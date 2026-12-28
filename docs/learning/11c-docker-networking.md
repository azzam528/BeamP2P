# Panduan Belajar Phase 11C — Docker Networking & Laboratorium Praktik

Dokumen ini menjelaskan cara kerja jaringan container pada stack Docker Compose BeamP2P dalam Bahasa Indonesia yang ramah pemula, lengkap dengan laboratorium praktik dan panduan troubleshooting.

> **Catatan:** Laboratorium di bawah dijalankan setelah branch `docker-frontend` dan branch `docker-backend` digabungkan (sehingga `server/Dockerfile` tersedia) di mesin yang memiliki Docker Engine atau Docker Desktop.

---

## Bagian 1 — Konsep Dasar Jaringan Container

### 1.1 Container Network Namespaces

Setiap container Linux berjalan di dalam **network namespace** sendiri. Anggap saja setiap container adalah **satu komputer mini** yang memiliki:
- Kartu jaringan (*network interface*) virtual sendiri (mis. `eth0`)
- Alamat IP privat sendiri (mis. `172.18.0.2`)
- Alamat loopback (`127.0.0.1`) sendiri yang **terpisah** dari host dan container lain
- Tabel routing dan daftar port terbuka sendiri

### 1.2 Bridge Networking

Dalam `compose.yaml`, kita mendeklarasikan:
```yaml
networks:
  beamp2p:
    driver: bridge
```
Sebuah **Docker bridge network** bekerja seperti **switch/router virtual** di dalam komputer host:
- Container `backend` dicolokkan ke switch `beamp2p` (mis. mendapat IP `172.18.0.2`).
- Container `frontend` dicolokkan ke switch `beamp2p` (mis. mendapat IP `172.18.0.3`).
- Keduanya bisa saling berkomunikasi langsung melewati switch virtual tersebut, tetapi **terisolasi** dari host maupun container lain di luar network `beamp2p`.

### 1.3 Docker Internal DNS & Service Discovery

Docker menyediakan server **DNS internal** di alamat `127.0.0.11` pada setiap user-defined bridge network seperti `beamp2p`.

Saat Nginx meminta `http://backend:8080`:
1. Nginx bertanya ke DNS internal Docker (`127.0.0.11`): *"Berapa alamat IP dari `backend`?"*
2. Docker DNS menjawab: *"IP container `backend` saat ini adalah `172.18.0.2`."*
3. Nginx membuka koneksi TCP ke `172.18.0.2:8080`.

Inilah yang disebut **service discovery**: kita cukup memakai nama service (`backend`), tidak pernah perlu menghafal atau meng-hardcode alamat IP container yang bisa berubah setiap kali container dibuat ulang.

### 1.4 IP Address, Port, dan Koneksi TCP

- **Alamat IP** seperti **alamat gedung** (menunjukkan komputer atau container mana yang dituju).
- **Port** (angka `0–65535`) seperti **nomor kamar/pintu** di dalam gedung tersebut (menunjukkan program mana yang menerima data).
  - Container `frontend` membuka port `80` (Nginx).
  - Container `backend` membuka port `8080` (Go signaling server).
- **Koneksi TCP** adalah jalur komunikasi yang andal dan terurut di antara pasangan `(IP sumber:port acak) ↔ (IP tujuan:port tujuan)`.

### 1.5 Port Mapping (`127.0.0.1:8081:80`)

Karena `beamp2p` adalah jaringan terisolasi, browser di laptop kita tidak bisa langsung membuka `172.18.0.3:80`.

Dengan konfigurasi:
```yaml
ports:
  - "127.0.0.1:8081:80"
```
Docker membuat aturan *forwarding* (*port mapping*): setiap paket yang masuk ke `127.0.0.1:8081` di komputer host diteruskan ke port `80` milik container `frontend`.

Sementara itu, `backend` **tidak** memiliki bagian `ports:`, sehingga port `8080` miliknya tertutup dari luar host.

### 1.6 Jebakan Klasik: `localhost` di Dalam Container

Ini kesalahan paling sering dialami pemula:
- Di **browser laptop**, `localhost` berarti **laptop kamu**.
- Di **dalam container `frontend`**, `localhost` (`127.0.0.1`) berarti **container `frontend` sendiri** — BUKAN container `backend` dan BUKAN laptop kamu!
- Di **dalam container `backend`**, `localhost` berarti **container `backend` sendiri**.

Karena itulah:
1. Di `client/nginx.conf`, kita menulis `proxy_pass http://backend:8080;` (bukan `http://127.0.0.1:8080`).
2. Di `compose.yaml`, kita menyetel `BEAM_ADDR=0.0.0.0:8080`. Jika server Go hanya listen di `127.0.0.1:8080`, maka hanya perintah di dalam container `backend` sendiri (seperti healthcheck `wget`) yang bisa menghubunginya, sedangkan koneksi dari container `frontend` lewat `eth0` akan **ditolak (`Connection refused`)**!
3. Untuk healthcheck yang memang berjalan **di dalam** container `backend`, memakai `http://127.0.0.1:8080/healthz` justru tepat.

---

## Bagian 2 — Arsitektur & Alur Request BeamP2P

```mermaid
flowchart LR
    B1["Browser Sender<br/>(http://localhost:8081)"]
    B2["Browser Receiver<br/>(http://localhost:8081)"]
    P["Host Port Mapping<br/>127.0.0.1:8081 -> :80"]
    N["Container frontend<br/>Nginx :80<br/>(dist/ + reverse proxy)"]
    G["Container backend<br/>Go Signaling :8080<br/>(hanya internal)"]
    S["Google STUN<br/>stun.l.google.com:19302"]

    B1 -->|"HTTP/WS same-origin"| P
    B2 -->|"HTTP/WS same-origin"| P
    P --> N
    N -->|"http://backend:8080/ws<br/>& /healthz"| G
    B1 -.->|"ICE/STUN UDP"| S
    B2 -.->|"ICE/STUN UDP"| S
    B1 <==>|"WebRTC DataChannel (DTLS)<br/>BYTE FILE LANGSUNG P2P"| B2
```

### Penjelasan Diagram dalam Bahasa Sederhana

1. **Browser membuka halaman aplikasi:** Sender dan Receiver membuka `http://localhost:8081`. Paket masuk ke host port `8081` lalu diteruskan Docker ke port `80` milik container `frontend` (Nginx).
2. **Nginx melayani antarmuka (UI):** Nginx mengirim `index.html` serta file JS/CSS dari `/usr/share/nginx/html`. Browser tidak pernah tahu bahwa di belakang ada container bernama `backend`.
3. **Browser membuka koneksi signaling:** JavaScript di browser (`client/src/config/env.ts`) otomatis membuat koneksi WebSocket ke **origin yang sama** (`ws://localhost:8081/ws`).
4. **Nginx meneruskan ke backend Go:** Karena path-nya `/ws`, Nginx melakukan upgrade HTTP/1.1 → WebSocket dan meneruskannya lewat jaringan internal Docker ke `http://backend:8080/ws`.
5. **Pairing & pertukaran sinyal:** Server Go hanya meneruskan pesan JSON kecil (kode room, SDP offer/answer, ICE candidate) agar kedua browser saling menemukan.
6. **STUN membantu menemukan alamat jaringan:** Kedua browser bertanya ke Google STUN untuk mengetahui alamat publik mereka (jika tersedia). Trafik ini tidak melewati container Nginx maupun Go.
7. **Transfer file langsung lewat WebRTC (P2P):** Setelah *handshake* berhasil dan pengguna menyetujui, **isi file (byte biner) mengalir langsung dari Browser Sender ke Browser Receiver melalui WebRTC DataChannel yang terenkripsi DTLS**.

### Mengapa Isi File Tidak Melewati Server Signaling Go?

1. **Privasi (*Zero-Storage*):** Server Go tidak pernah melihat nama file, tipe MIME, maupun satu byte pun isi file.
2. **Hemat bandwidth & RAM VPS:** Sesuai PRD NFR-06, backend cukup berjalan di VPS sangat kecil (1 vCPU, 512 MiB RAM) karena hanya memproses pesan signaling JSON beberapa kilobyte.
3. **Kecepatan & efisiensi:** Di jaringan lokal (LAN) atau jalur langsung antar-ISP, file berpindah langsung antar perangkat tanpa perlu *upload* dulu ke server lalu *download* lagi.
4. **Ketahanan sesi:** Setelah kedua browser bertukar `hello` dan menerima `detached`, koneksi WebSocket ke Go bahkan ditutup — jika container `backend` di-restart saat transfer sedang berjalan, transfer file tetap lanjut sampai selesai!

---

## Bagian 3 — Laboratorium Praktik Jaringan Docker

Semua perintah dijalankan dari **akar repositori BeamP2P** (folder yang berisi `compose.yaml`), kecuali disebutkan lain.

---

### Lab 1: `docker compose ps`

- **Di mana dijalankan:** Terminal host (di akar repositori).
- **Apa fungsinya:** Menampilkan status container yang dikelola oleh `compose.yaml`, termasuk status healthcheck dan port mapping.
- **Arti flag:** `ps` = *process status* (tanpa flag menampilkan container yang aktif; tambahkan `-a` untuk melihat yang sudah berhenti).
- **Perintah:**
  ```bash
  docker compose ps
  ```
- **Contoh output yang diharapkan (ilustratif):**
  ```text
  NAME                   IMAGE                COMMAND                  SERVICE    CREATED         STATUS                   PORTS
  beamp2p-backend-1      beamp2p-backend      "/app/server"            backend    2 minutes ago   Up 2 minutes (healthy)   8080/tcp
  beamp2p-frontend-1     beamp2p-frontend     "nginx -g 'daemon of…"   frontend   2 minutes ago   Up 2 minutes             127.0.0.1:8081->80/tcp
  ```
- **Cara membaca hasil:**
  - Kolom `PORTS` backend hanya tertulis `8080/tcp` (tanpa `->`), artinya **tidak** diekspos ke host.
  - Kolom `PORTS` frontend tertulis `127.0.0.1:8081->80/tcp`, artinya hanya bisa diakses dari loopback host.
  - `(healthy)` menandakan healthcheck `wget` ke `/healthz` berhasil.
- **Error umum & troubleshooting:**
  - Backend `(unhealthy)`: cek log dengan `docker compose logs backend` dan pastikan backend benar-benar listen di `0.0.0.0:8080` serta menyediakan `wget`.
  - Daftar kosong: container belum dijalankan (`docker compose up --build -d`).

---

### Lab 2: `docker compose logs`

- **Di mana dijalankan:** Terminal host (di akar repositori).
- **Apa fungsinya:** Membaca output `stdout`/`stderr` dari semua service atau service tertentu.
- **Arti flag:**
  - `-f` (*follow*): memantau log secara *real-time* (tekan `Ctrl+C` untuk keluar).
  - `--tail=50`: menampilkan 50 baris terakhir saja.
- **Perintah:**
  ```bash
  docker compose logs --tail=50 backend frontend
  ```
- **Contoh output yang diharapkan (ilustratif):**
  ```text
  backend-1   | Starting BeamP2P signaling server
  frontend-1  | /docker-entrypoint.sh: Configuration complete; ready for start up
  ```
- **Cara membaca hasil:** Pastikan tidak ada pesan error startup seperti `invalid BEAM_ALLOWED_ORIGINS` atau `[emerg] host not found in upstream "backend"`.
- **Error umum & troubleshooting:**
  - `host not found in upstream "backend"`: container `backend` belum berjalan atau beda network dengan `frontend`.
  - `invalid BEAM_TRUSTED_PROXY`: ada nilai IP tidak valid/CIDR di `BEAM_TRUSTED_PROXY`.

---

### Lab 3: `docker network ls`

- **Di mana dijalankan:** Terminal host.
- **Apa fungsinya:** Menampilkan semua Docker network yang ada di mesin host.
- **Perintah:**
  ```bash
  docker network ls
  ```
- **Contoh output yang diharapkan (ilustratif):**
  ```text
  NETWORK ID     NAME              DRIVER    SCOPE
  a1b2c3d4e5f6   beamp2p_beamp2p   bridge    local
  f6e5d4c3b2a1   bridge            bridge    local
  112233445566   host              host      local
  665544332211   none              null      local
  ```
- **Cara membaca hasil:** Docker Compose otomatis menambahkan nama proyek di depan nama network (`<nama-folder>_beamp2p`). Pastikan driver-nya adalah `bridge`.
- **Error umum & troubleshooting:**
  - Network tidak muncul: stack belum pernah dijalankan dengan `docker compose up`.

---

### Lab 4: `docker network inspect`

- **Di mana dijalankan:** Terminal host.
- **Apa fungsinya:** Melihat detail subnet, gateway, dan daftar container yang terhubung ke network `beamp2p`.
- **Perintah:**
  ```bash
  docker network inspect beamp2p_beamp2p
  ```
  *(Sesuaikan awalan `beamp2p_` jika nama folder repositorimu berbeda — cek dari hasil Lab 3.)*
- **Contoh output yang diharapkan (potongan ilustratif):**
  ```json
  "IPAM": {
    "Config": [
      { "Subnet": "172.18.0.0/16", "Gateway": "172.18.0.1" }
    ]
  },
  "Containers": {
    "...": {
      "Name": "beamp2p-backend-1",
      "IPv4Address": "172.18.0.2/16"
    },
    "...": {
      "Name": "beamp2p-frontend-1",
      "IPv4Address": "172.18.0.3/16"
    }
  }
  ```
- **Cara membaca hasil:** Kedua container berada di subnet yang sama (mis. `172.18.0.0/16`) dan memiliki IP berbeda. IP ini dialokasikan dinamis — jangan di-hardcode!
- **Error umum & troubleshooting:**
  - `No such network`: nama network kurang tepat; salin nama persis dari `docker network ls`.

---

### Lab 5: `docker inspect`

- **Di mana dijalankan:** Terminal host.
- **Apa fungsinya:** Memeriksa konfigurasi lengkap satu container (state healthcheck, IP, port bindings, env vars, mounts).
- **Arti flag:**
  - `-f` (*format*): menyaring output memakai Go template agar ringkas.
- **Perintah:**
  ```bash
  docker inspect -f '{{json .State.Health}}' beamp2p-backend-1
  docker inspect -f '{{json .NetworkSettings.Ports}}' beamp2p-frontend-1
  ```
- **Contoh output yang diharapkan (ilustratif):**
  ```json
  {"Status":"healthy","FailingStreak":0,"Log":[{"ExitCode":0,"Output":""}]}
  {"80/tcp":[{"HostIp":"127.0.0.1","HostPort":"8081"}]}
  ```
- **Cara membaca hasil:**
  - `ExitCode: 0` berarti healthcheck sukses.
  - `HostIp: "127.0.0.1"` memastikan frontend tidak terbuka ke seluruh jaringan Wi-Fi/LAN.
- **Error umum & troubleshooting:**
  - `No such object`: cek nama container persis di kolom `NAME` pada `docker compose ps`.

---

### Lab 6: `docker compose exec`

- **Di mana dijalankan:** Terminal host (perintah di belakang nama service dijalankan **di dalam** container).
- **Apa fungsinya:** Menjalankan perintah diagnostik di dalam container yang sedang berjalan.
- **Arti flag:** `exec` = *execute inside running container*. Tidak perlu `-it` untuk perintah satu kali non-interaktif.
- **Perintah:**
  ```bash
  docker compose exec frontend nginx -t
  ```
- **Contoh output yang diharapkan (ilustratif):**
  ```text
  nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
  nginx: configuration file /etc/nginx/nginx.conf test is successful
  ```
- **Cara membaca hasil:** Memastikan file `client/nginx.conf` bebas kesalahan sintaks dan hostname `backend` berhasil di-resolve.
- **Error umum & troubleshooting:**
  - `service "frontend" is not running`: jalankan `docker compose up -d` terlebih dahulu.
  - `host not found in upstream "backend"`: pastikan `backend` berstatus `running`/`healthy` di network yang sama.

---

### Lab 7: `wget` (Antar Container)

- **Di mana dijalankan:** Di dalam container `frontend` melalui `docker compose exec`.
- **Apa fungsinya:** Membuktikan secara langsung bahwa container `frontend` dapat menghubungi `backend:8080` lewat jaringan internal `beamp2p`.
- **Arti flag:**
  - `-q`: *quiet* (sembunyikan progress download).
  - `-O-`: tulis isi respons HTTP ke layar terminal (`stdout`).
- **Perintah:**
  ```bash
  docker compose exec frontend wget -qO- http://backend:8080/healthz
  ```
- **Contoh output yang diharapkan (ilustratif):**
  ```json
  {"status":"ok"}
  ```
- **Cara membaca hasil:** Respons `{"status":"ok"}` membuktikan 3 hal sekaligus: DNS `backend` bekerja, `backend` listen di `0.0.0.0:8080`, dan handler `/healthz` merespons normal.
- **Error umum & troubleshooting:**
  - `Connection refused`: backend hanya listen di `127.0.0.1:8080` (bukan `0.0.0.0:8080`) atau belum selesai startup.
  - `bad address 'backend'`: kedua container tidak terhubung ke network yang sama.

---

### Lab 8: `nslookup` (Jika Tersedia di Image)

- **Di mana dijalankan:** Di dalam container `frontend` (image `nginx:stable-alpine` menyertakan BusyBox `nslookup`).
- **Apa fungsinya:** Melihat langsung proses resolusi DNS internal Docker untuk nama service `backend`.
- **Perintah:**
  ```bash
  docker compose exec frontend nslookup backend
  ```
- **Contoh output yang diharapkan (ilustratif):**
  ```text
  Server:         127.0.0.11
  Address:        127.0.0.11:53

  Non-authoritative answer:
  Name:   backend
  Address: 172.18.0.2
  ```
- **Cara membaca hasil:**
  - `Server: 127.0.0.11` adalah **DNS internal Docker**.
  - `Address: 172.18.0.2` adalah IP container `backend` saat ini (cocok dengan hasil `docker network inspect` pada Lab 4).
- **Error umum & troubleshooting:**
  - `nslookup: not found`: jika suatu saat memakai image slim tanpa BusyBox, gunakan `getent hosts backend` atau uji langsung dengan `wget`.
  - `NXDOMAIN`: salah ketik nama service atau container `backend` sedang mati.

---

### Lab 9: `docker stats`

- **Di mana dijalankan:** Terminal host.
- **Apa fungsinya:** Memantau penggunaan CPU, RAM, trafik jaringan (`NET I/O`), dan disk I/O tiap container secara langsung.
- **Arti flag:**
  - `--no-stream`: tampilkan satu kali cuplikan lalu langsung keluar (tanpa terus memperbarui layar).
- **Perintah:**
  ```bash
  docker stats --no-stream beamp2p-backend-1 beamp2p-frontend-1
  ```
- **Contoh output yang diharapkan (ilustratif):**
  ```text
  CONTAINER ID   NAME                 CPU %   MEM USAGE / LIMIT   MEM %   NET I/O           BLOCK I/O
  1a2b3c4d5e6f   beamp2p-backend-1    0.02%   6.5MiB / 7.7GiB     0.08%   4.2kB / 3.8kB     0B / 0B
  6f5e4d3c2b1a   beamp2p-frontend-1   0.00%   3.2MiB / 7.7GiB     0.04%   120kB / 118kB     0B / 0B
  ```
- **Cara membaca hasil (Eksperimen privasi BeamP2P!):**
  - Coba kirim file berukuran **10 MiB** antar dua tab browser melalui `http://localhost:8081`.
  - Jalankan `docker stats --no-stream` sebelum dan sesudah transfer.
  - Kolom `NET I/O` pada `backend` hanya bertambah **beberapa kilobyte** (pesan signaling JSON), **bukan 10 MiB**! Ini bukti nyata bahwa isi file mengalir langsung lewat WebRTC P2P antar browser.
- **Error umum & troubleshooting:**
  - Tidak ada angka yang berubah: pastikan kamu memakai nama container aktual dari `docker compose ps`.
