# BeamP2P | Operasi backend Docker

Gunakan PowerShell dari akar repositori dengan Docker Engine dalam mode Linux. Untuk penjelasan tiap langkah, buka [praktikum 11A](../learning/11a-backend-docker.md).

## Build dan uji lokal

```powershell
docker version
docker build --pull -t beamp2p-backend:local ./server
docker image inspect beamp2p-backend:local --format '{{.Os}} {{.Architecture}} {{.Config.User}} {{.Size}}'
docker run -d --name beam-backend -p 127.0.0.1:8080:8080 beamp2p-backend:local
docker logs --tail 30 beam-backend
docker exec beam-backend id
docker exec beam-backend wget -qO- http://127.0.0.1:8080/healthz
Invoke-RestMethod http://127.0.0.1:8080/healthz
```

Periksa bagian Server dari Docker, OS linux, arsitektur target, user 10001:10001 dan ukuran image dalam byte. Harapkan UID/GID 10001, JSON `{"status":"ok"}` dan properti status bernilai ok. Untuk menguji upgrade, buka konsol browser di halaman dengan Origin yang diizinkan, misalnya http://localhost:5173. Jalankan `new WebSocket("ws://127.0.0.1:8080/ws")` dan periksa HTTP 101 di Network. Socket tanpa room kedaluwarsa setelah 10 detik.

```powershell
docker stop -t 12 beam-backend
docker inspect --format '{{.State.ExitCode}} {{.State.OOMKilled}}' beam-backend
docker logs beam-backend
docker rm beam-backend
```

Target penghentian normal adalah `0 false` dan log `BeamP2P signaling server stopped`. Proses merespons SIGTERM atau Ctrl+C, menunggu HTTP dan handler WebSocket dengan anggaran bersama 8 detik. Penulis mencoba mengirim close 1001 lalu menutup transport. Peer bisa terputus sebelum menerimanya. Room dan kuota hilang saat proses keluar.

## Konfigurasi saat startup

| Variabel | Perilaku |
| --- | --- |
| `BEAM_ADDR` | Tanpa variabel, Go memakai `127.0.0.1:8080`. Image menetapkan `0.0.0.0:8080`. Gunakan IP literal dan port 1–65535, misalnya `[::1]:9000`. Nama host, zona IPv6 dan host kosong ditolak. |
| `BEAM_ALLOWED_ORIGINS` | Default HTTP localhost dan 127.0.0.1 pada port 5173 dan 8080. Daftar dipisahkan koma menggantikan default. Isi dengan Origin browser persis, misalnya `https://beam.example`, tanpa path, slash akhir atau wildcard. |
| `BEAM_TRUSTED_PROXY` | Default memakai IP TCP. Hanya isi dengan satu IP proxy yang terverifikasi dan eksklusif. Dari alamat itu wajib ada tepat satu `X-Real-IP` berisi satu IP. Proxy harus menimpanya. `X-Forwarded-For` diabaikan. |

Hilangkan variabel opsional yang tidak dipakai. Nilai kosong gagal saat startup. Untuk mengganti konfigurasi, buat ulang container. Contoh sesudah menghapus container lama, sesuaikan Origin dengan halaman lokal.

```powershell
docker run -d --name beam-backend -p 127.0.0.1:9080:8080 -e BEAM_ALLOWED_ORIGINS=http://localhost:5173 beamp2p-backend:local
Invoke-RestMethod http://127.0.0.1:9080/healthz
```

## Integrasi Compose dan proxy

Gunakan satu replika service `backend`, build context `./server` dan `BEAM_ADDR=0.0.0.0:8080`. Gunakan jaringan privat bersama proxy. Port host tidak diperlukan untuk trafik antarservice. Pasang pada service backend dalam konfigurasi Compose terpisah:

```yaml
healthcheck:
  test: ["CMD", "wget", "-qO-", "http://127.0.0.1:8080/healthz"]
  interval: 10s
  timeout: 3s
  retries: 3
  start_period: 5s
stop_grace_period: 12s
```

Proxy meneruskan HTTP/1.1 ke `http://backend:8080/ws` dengan Origin asli serta header Upgrade dan Connection. Browser memakai domain publik melalui HTTPS/WSS. Nama DNS backend berlaku di jaringan Compose. Hindari kepercayaan terhadap alamat gateway bersama atau IP container dinamis yang dapat digunakan ulang. Tanpa proxy tepercaya, semua pengguna di balik proxy dapat berbagi kuota. Ikuti [kebijakan keamanan](../security/backend-security.md) termasuk pembatasan upgrade, log dan core dump.

## Diagnosis

| Gejala | Langkah |
| --- | --- |
| Docker gagal terhubung | Periksa daemon Linux melalui `docker version`. Jika pull gagal, periksa DNS, autentikasi registry dan akses HTTPS ke Docker Hub, Go proxy dan mirror Alpine. |
| Port terpakai | Ganti hanya port host seperti contoh 9080. |
| Container berhenti | Periksa `docker ps -a` dan log. Koreksi variabel yang disebut tanpa mencetak seluruh environment. |
| wget sukses tetapi host gagal | Periksa `docker port beam-backend`, bind internal dan firewall. Bind loopback di container memutus akses dari jaringan bridge. |
| HTTP 400 atau 403 pada /ws | Periksa handshake, X-Real-IP untuk proxy tepercaya dan Origin browser. Jangan melonggarkan allowlist. |
| HTTP 502 atau koneksi putus | Periksa jaringan proxy, target backend:8080, header upgrade dan timeout proxy. Health hanya menguji HTTP. |
| Exit 137 | Periksa OOMKilled, batas memori dan waktu tunggu stop. SIGKILL dapat terjadi karena beberapa sebab. |
