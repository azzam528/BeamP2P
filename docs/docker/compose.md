# Dokumentasi Orkestrasi Docker Compose — BeamP2P (Phase 11B)

Dokumen ini menjelaskan arsitektur [`compose.yaml`](../../compose.yaml), kontrak integrasi antar service, keputusan jaringan dan keamanan, keterbatasan rate limiting saat ini, serta langkah pengujian integrasi setelah branch backend digabungkan.

---

## 1. Kontrak Integrasi Service

| Komponen | Service Name | Build Context | Port Internal | Binding Host | Keterangan |
| --- | --- | --- | --- | --- | --- |
| Backend (Go signaling) | `backend` | `./server` | `8080` | *(tidak dipublikasikan)* | Hanya dapat dijangkau dari dalam network internal `beamp2p` |
| Frontend (Nginx + Vite dist) | `frontend` | `./client` | `80` | `127.0.0.1:8081` | Satu-satunya pintu masuk dari browser di mesin host |

Browser **tidak pernah** perlu menyelesaikan hostname `backend`. Semua koneksi browser menuju `http://localhost:8081` atau `http://127.0.0.1:8081` (same-origin):
- HTML/CSS/JS dilayani langsung oleh Nginx.
- WebSocket `ws://localhost:8081/ws` (atau `127.0.0.1:8081/ws`) di-proxy oleh Nginx ke `http://backend:8080/ws`.
- Pemeriksaan kesehatan `http://localhost:8081/healthz` di-proxy oleh Nginx ke `http://backend:8080/healthz`.

---

## 2. Konfigurasi Lingkungan & Keamanan

### Variabel Backend di `compose.yaml`

| Variabel | Nilai | Alasan |
| --- | --- | --- |
| `BEAM_ADDR` | `0.0.0.0:8080` | Mengikat server Go ke semua interface container agar bisa diakses dari container `frontend` (bukan hanya loopback `127.0.0.1` milik container `backend`). |
| `BEAM_ALLOWED_ORIGINS` | `http://localhost:8081,http://127.0.0.1:8081` | Sesuai URL akses host pada port binding `127.0.0.1:8081`. Menggantikan allowlist default lokal (port `5173`/`8080`). |
| `BEAM_TRUSTED_PROXY` | *(sengaja tidak disetel)* | Lihat bagian analisis trusted proxy di bawah. |

### Prinsip Keamanan yang Diterapkan
- **Backend terisolasi:** Port `8080` backend tidak diekspos ke host.
- **Host binding loopback:** Frontend hanya di-bind ke `127.0.0.1:8081`, tidak ke `0.0.0.0:8081` (tidak langsung terbuka ke LAN).
- **Tanpa volume tidak perlu:** Baik backend (in-memory) maupun frontend (aset statis di image) tidak membutuhkan volume.
- **Tanpa IP hardcoded:** Komunikasi memakai Docker internal DNS (`backend`).
- **Tanpa `privileged` dan tanpa Docker socket mount:** Container tidak diberi akses istimewa ke host.
- **Pengembangan lokal tetap utuh:** Menjalankan `go run ./cmd/server` dan `npm run dev` di luar Docker tidak terpengaruh sama sekali.

---

## 3. Analisis `BEAM_TRUSTED_PROXY` dan Rate Limiting

Berdasarkan implementasi aktual di [`server/internal/websocket/config.go`](../../server/internal/websocket/config.go):

```go
if raw, ok := os.LookupEnv("BEAM_TRUSTED_PROXY"); ok {
    ip, err := netip.ParseAddr(raw)
    if err != nil || ip.Zone() != "" || ip.IsUnspecified() {
        return nil, errors.New("invalid BEAM_TRUSTED_PROXY")
    }
    h.proxy = ip.Unmap()
}
```

Implikasi pentingnya:
1. `BEAM_TRUSTED_PROXY` **hanya menerima tepat satu alamat IP statis** (tanpa port, tanpa CIDR seperti `172.18.0.0/16`, tanpa hostname seperti `frontend`, dan tanpa `0.0.0.0`).
2. Di Docker Compose standar, IP container `frontend` dialokasikan secara dinamis oleh bridge network Docker. Kita **tidak** boleh mem-hardcode IP container maupun mempercayai subnet terlalu luas.
3. Oleh karena itu, `BEAM_TRUSTED_PROXY` **sengaja tidak disetel** di `compose.yaml`. Akibatnya:
   - Go mengabaikan header `X-Real-IP` dan `X-Forwarded-For` dari jaringan sehingga tidak ada risiko *header spoofing*.
   - Go selalu memakai alamat IP koneksi TCP masuk (yaitu IP container `frontend`/Nginx).
4. Di sisi lain, `client/nginx.conf` tetap menimpa `X-Real-IP` dengan `$remote_addr` dan mengosongkan `X-Forwarded-For`, sehingga bila suatu saat dijalankan dengan IP proxy statis (misalnya di produksi), konfigurasi proxy sudah aman.

### Keterbatasan yang Tersisa
- **Shared rate-limit bucket:** Karena seluruh koneksi browser melewati container `frontend` dan `BEAM_TRUSTED_PROXY` tidak disetel, **semua klien berbagi satu kuota rate limit** milik IP container `frontend` (`create`: 10/menit burst 5, `join`: 30/menit burst 10).
- **Di lingkungan lokal Compose:** Dampak ini wajar untuk pengembangan dan pengujian fungsional. Untuk produksi multi-pengguna, tempatkan proxy dengan IP statis (atau perluas mekanisme backend secara terukur agar mendukung CIDR tepercaya yang sempit) dan jalankan di belakang HTTPS/WSS.

---

## 4. Healthcheck & Startup Order

```yaml
healthcheck:
  test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/healthz"]
  interval: 10s
  timeout: 5s
  retries: 3
  start_period: 5s
```

- Memakai `GET` (bukan `--spider` / `HEAD`) agar tepat memverifikasi handler `GET /healthz`.
- Memakai `127.0.0.1:8080` karena perintah healthcheck dieksekusi **di dalam** container `backend` sendiri.
- `frontend` memakai `depends_on: backend: condition: service_healthy`, sehingga Nginx baru dijalankan setelah backend benar-benar siap melayani `/healthz`. Ini juga memastikan DNS `backend` sudah aktif saat Nginx mem-parse `proxy_pass http://backend:8080;`.

---

## 5. Checklist Pengujian Integrasi Pasca-Merge

Branch `docker-frontend` tidak menyertakan `server/Dockerfile` karena sedang dikerjakan paralel di worktree backend. Setelah kedua branch digabungkan ke `main` (dan `BEAM_ADDR` didukung oleh `server/cmd/server/main.go`), jalankan checklist ini di mesin yang memiliki Docker Engine / Docker Desktop:

1. **Validasi konfigurasi Compose:**
   ```bash
   docker compose config
   ```
2. **Build dan jalankan kedua service:**
   ```bash
   docker compose up --build -d
   ```
3. **Pastikan backend `healthy` dan frontend `Up`:**
   ```bash
   docker compose ps
   ```
4. **Pastikan port backend tidak terpublikasi ke host:**
   ```bash
   docker compose port backend 8080   # harus gagal / kosong
   docker compose port frontend 80    # harus 127.0.0.1:8081
   ```
5. **Uji healthcheck via Nginx:**
   ```bash
   curl -i http://127.0.0.1:8081/healthz
   ```
   Harus mengembalikan `HTTP/1.1 200 OK` dengan body `{"status":"ok"}`.
6. **Uji header keamanan & cache control:**
   ```bash
   curl -I http://127.0.0.1:8081/
   ```
   Pastikan tidak ada nomor versi Nginx di header `Server`, ada `Cache-Control: no-cache, must-revalidate`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, dan `Content-Security-Policy`.
7. **Uji WebSocket upgrade & Origin allowlist:**
   - Buka `http://localhost:8081` di dua tab browser (Sender & Receiver), buat room, join, verifikasi kode DTLS, dan kirim file uji.
   - Uji juga di `http://127.0.0.1:8081`.
   - Verifikasi tidak ada error CSP/WebSocket di DevTools Console dan Network tab menampilkan `/ws` dengan status `101 Switching Protocols`.
   - Pastikan Origin asing (mis. `Origin: https://evil.example`) ditolak dengan `403 Forbidden`.
8. **Uji fallback SPA dan 404 aset:**
   - `curl -I http://127.0.0.1:8081/rute-acak` → `200 OK` (`text/html`).
   - `curl -I http://127.0.0.1:8081/assets/tidak-ada.js` → `404 Not Found`.
9. **Uji DNS internal dan log:**
   ```bash
   docker compose exec frontend wget -qO- http://backend:8080/healthz
   docker compose logs --tail=50
   ```
10. **Bersihkan setelah pengujian:**
    ```bash
    docker compose down
    ```
