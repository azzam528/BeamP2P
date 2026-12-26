# Keamanan backend BeamP2P · Fase 9A

Go mempertemukan dua socket dan meneruskan signaling WebRTC sementara. File dan metadata transfer berjalan melalui DataChannel antarbrowser. Tidak ada endpoint unggah atau database. Jalankan satu proses karena room dan kuota hanya ada di RAM. Restart menghapus keduanya.

Kebijakan ini mengikuti [panduan WebSocket OWASP](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html) dan [PRD bagian 7.3](../../PRD.md). Origin membatasi halaman browser yang bisa membuka socket. Klien mandiri dapat mengirim header sendiri. Kode enam digit hanya membantu menemukan room. Pengguna tetap perlu mencocokkan kode verifikasi peer melalui jalur tepercaya.

## Konfigurasi

[NewHandlerFromEnv](../../server/internal/websocket/config.go) membaca variabel sekali saat proses mulai. Nilai kosong atau kesalahan format yang terdeteksi menggagalkan startup. Ubah lingkungan lalu restart untuk menerapkan kebijakan baru.

| Variabel | Jika tidak disetel | Saat disetel |
| --- | --- | --- |
| `BEAM_ALLOWED_ORIGINS` | HTTP pada `localhost` dan `127.0.0.1`, masing-masing port 5173 dan 8080 | Daftar origin HTTP/HTTPS dipisahkan koma, **menggantikan** keempat nilai lokal. Gunakan bentuk persis yang dikirim browser, tanpa path, garis miring akhir, wildcard, atau port standar eksplisit. |
| `BEAM_TRUSTED_PROXY` | IP dari koneksi TCP. Semua header proxy diabaikan. | Satu IP proxy tanpa port atau CIDR. Hanya koneksi dari IP tersebut wajib membawa satu `X-Real-IP` berupa IP tunggal. Jika hilang atau ambigu, respons HTTP 400. `X-Forwarded-For` selalu diabaikan. |

Untuk pengembangan dari akar repositori di Linux, jalankan perintah berikut.

```sh
cd server
unset BEAM_ALLOWED_ORIGINS BEAM_TRUSTED_PROXY
go run ./cmd/server
```

Untuk produksi, contoh lingkungan proses Go di belakang proxy lokal adalah sebagai berikut.

```sh
export BEAM_ALLOWED_ORIGINS=https://beam.example
export BEAM_TRUSTED_PROXY=127.0.0.1
```

Ganti domain contoh. [Server](../../server/cmd/server/main.go) mendengarkan di `127.0.0.1:8080`. Sediakan HTTPS dan WSS di reverse proxy. Teruskan Origin asli dan header upgrade. Contoh berikut hanya bagian rute Nginx di dalam virtual host TLS.

```nginx
location = /ws {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header X-Real-IP $remote_addr;
    proxy_read_timeout 60s;
    access_log off;
}
```

Proxy harus **menimpa** header dari luar. Aktifkan kepercayaan loopback hanya bila proses lokal lain tidak bisa menyamar sebagai proxy. Contoh mengasumsikan proxy langsung menghadapi klien. Tanpa pengaturan proxy, semua pengguna di balik proxy berbagi kuota. Pengguna satu NAT juga berbagi kuota meski proxy benar.

## Batas dan respons

Nilai berikut tetap di kode agar konsisten dengan protokol v1. [Limiter](../../server/internal/websocket/limits.go) mengisi token bertahap hingga kapasitas maksimum. Setiap operasi menghabiskan satu token. Koneksi baru tidak mengisi ulang kuota IP.

| Objek | Batas | Saat terlampaui |
| --- | --- | --- |
| create per IP | 10/menit, kapasitas 5 | RATE_LIMITED dan tutup 1008 |
| join per IP | 30/menit, kapasitas 10, termasuk kode salah setelah pemeriksaan struktur awal | RATE_LIMITED dan tutup 1008 |
| Tabel IP | 4.096 entri, kedaluwarsa setelah 10 menit tanpa percobaan. Satu timer dengan jeda minimum 1 detik saat dijadwalkan ulang | IP baru ditolak dengan RATE_LIMITED. Kuota aktif tetap berlaku. |
| Pesan aplikasi per socket | 180/menit, kapasitas 150 termasuk JSON rusak. Kapasitas ini memberi ruang untuk 128 kandidat ICE dan urutan signaling. | RATE_LIMITED dan tutup 1008 |
| Pesan WebSocket | 64 KiB tanpa kompresi, teks UTF-8 | 1009 untuk ukuran berlebih, 1003 untuk biner, 1007 untuk UTF-8 rusak |
| Isi setelah dekode | SDP 49.152 byte, candidate 2.048, sdpMid 64, usernameFragment 256, echo 1.024 | BAD_MESSAGE |
| [Registry](../../server/internal/room/registry.go) | 128 room, 256 socket aktif, 32 pesan antrean per peer termasuk slot terminal, anggaran 128 KiB termasuk cadangan kontrol | SERVER_BUSY dan tutup 1013 |

[Handler](../../server/internal/websocket/handler.go) menolak Origin hilang, ganda, atau di luar daftar dengan HTTP 403. Batas baca header HTTP 5 detik, baca/tulis HTTP 10 detik, idle HTTP 30 detik, konfigurasi MaxHeaderBytes 16 KiB. Setelah upgrade, handshake dan penulisan masing-masing dibatasi 5 detik. Ping setiap 10 detik, tanpa pong selama 25 detik koneksi ditutup.

Socket bebas punya 10 detik untuk memilih room. Room menunggu 300 detik, setelah join maksimal 30 detik atau 25 detik tanpa aktivitas signaling sah. Ping/pong tidak memperpanjang room. Dua ready menghapus room dan menghasilkan detached. Transfer langsung bisa berlanjut.

## Operasi dan batas perlindungan

- Periksa `GET /healthz` untuk liveness. Log aplikasi memakai pesan tetap untuk startup, kesalahan HTTP dan kegagalan layanan. Kesalahan konfigurasi menyebut nama variabel. Hindari mencatat IP, kode, URL mentah, SDP, kredensial ICE, nama file dan isi pesan di proxy, log kesalahan, tracing atau dump. Nonaktifkan core dump dan batasi akses log.
- Batasi pembukaan koneksi dan upgrade di proxy. Kuota aplikasi tidak mencakup semua koneksi TCP sebelum upgrade, frame kontrol atau trafik dari banyak IP. Server memeriksa bentuk dan ukuran SDP/ICE. Browser menafsirkan isinya.
- Jalankan `go test ./...`, `go test -race ./...` dan `go vet ./...` dari `server/`. Uji di [security_test.go](../../server/internal/websocket/security_test.go) memakai loopback dan data sintetis. Hasilnya tidak mengukur kapasitas VPS atau konfigurasi TLS nyata.
