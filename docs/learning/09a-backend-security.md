# 09A · Menelusuri keamanan signaling Go

Bayangkan dua mahasiswa memakai Wi-Fi kampus. Satu membuka halaman pengirim dan membuat room. Temannya memasukkan kode dari laptop lain. Keduanya bisa terlihat memakai IP publik yang sama karena router menerjemahkan beberapa alamat privat ke satu alamat publik. Proses ini disebut NAT. Bagaimana server membedakan peran mereka dan tetap membatasi permintaan?

## Dari Linux sampai WebSocket

1. Shell Linux meneruskan variabel lingkungan ke proses anak. Di [main.go](../../server/cmd/server/main.go), `NewHandlerFromEnv` membaca kebijakan sebelum server mendengarkan. `os.LookupEnv` membedakan variabel yang belum dibuat dari yang sengaja diisi string kosong. Nilai kosong ditolak agar kesalahan konfigurasi terlihat saat mulai.
2. `http.ServeMux` mengarahkan GET /healthz ke pemeriksaan kesehatan dan GET /ws ke [Handler.ServeHTTP](../../server/internal/websocket/handler.go). Middleware adalah fungsi pembungkus handler yang dapat memeriksa permintaan sebelum memanggil handler berikutnya. Di sini pemeriksaan IP dilakukan langsung di awal handler WebSocket. Dengan demikian health check tidak ikut memakai kuota room.
3. [clientIP](../../server/internal/websocket/config.go) membaca alamat lawan koneksi TCP dari `RemoteAddr`. Port sumber berubah saat tersambung ulang, jadi kunci kuota hanya memakai IP. Jika lawan adalah proxy yang dikonfigurasi, server membaca satu X-Real-IP yang ditulis ulang proxy. Header dari klien biasa mudah dibuat sendiri.
4. Saat browser meminta upgrade HTTP, Gorilla memanggil `allowedOrigin`. Halaman `http://localhost:5173` dan `http://localhost:5174` berbeda origin karena port berbeda. Kebijakan lokal menerima yang pertama. Penolakan menghasilkan HTTP 403 sebelum server membuat peer.
5. Setelah upgrade, satu koneksi bisa mengirim banyak pesan. Middleware HTTP hanya melihat permintaan awal. Itulah alasan server juga memeriksa setiap pesan di dalam perulangan baca.

## Ikuti satu permintaan join

```json
{"v":1,"type":"join","code":"004201"}
```

Validasi formulir di browser memberi umpan balik cepat. Program lain bisa langsung mengirim JSON tanpa melalui formulir. Backend perlu memutuskan sendiri apakah permintaan sah.

- Handler membatasi pesan ke 64 KiB, memeriksa teks UTF-8 dan mengambil satu token sebelum mengurai JSON. Bahkan JSON rusak menghabiskan jatah pemrosesan.
- [dispatch](../../server/internal/websocket/message.go) memeriksa versi, tipe, nama kolom dan kolom yang sesuai dengan operasi. Misalnya, menambahkan `"sdp":null` ke join tetap ditolak. Server mengambil token join sebelum mencari room.
- [ValidCode dan Join](../../server/internal/room/registry.go) memerlukan enam digit ASCII dalam string. String mempertahankan nol di depan. Angka JSON atau huruf menghasilkan BAD_MESSAGE. Kode berformat benar yang tidak terdaftar menghasilkan ROOM_UNAVAILABLE.
- `Registry.mu` mengunci pemeriksaan deadline dan pengisian slot penerima dalam satu bagian kode. Jika dua penerima mencoba masuk bersamaan, hanya satu bisa mengambil slot. Server mengenali peran melalui objek peer milik socket.
- [acceptSignal](../../server/internal/room/signaling.go) hanya menerima offer dari pengirim dan answer dari penerima setelah offer. [validCandidate](../../server/internal/websocket/signaling.go) memeriksa bentuk kandidat ICE. Kandidat `null` menandai akhir pengumpulan. Pesan yang lolos masuk antrean peer pasangannya.

## Menghitung kuota

[bucket.take](../../server/internal/websocket/limits.go) menyimpan waktu terakhir dan jumlah token. Untuk create, kapasitas awal lima dan laju isi ulang sepuluh per menit. Jika lima tab membuat room sekaligus dari IP kampus, tab keenam langsung mendapat RATE_LIMITED. Setelah tiga detik baru ada setengah token. Setelah enam detik satu token tersedia. Join punya keranjang sendiri sehingga teman masih bisa bergabung.

Mutex pada tabel IP menjaga hasil perhitungan ketika banyak goroutine mengakses IP yang sama. Pembaca socket memakai keranjang pribadi untuk pesan aplikasi. Lihat [TestSharedIP dan TestBucketRefill](../../server/internal/websocket/security_test.go) untuk membandingkan tes jaringan dengan tes waktu buatan.

## Mengembalikan sumber daya

Setiap koneksi memakai memori, waktu CPU dan deskriptor berkas Linux. Batas socket dan room membatasi pekerjaan aktif. Antrean terbatas melindungi memori saat penerima lambat. `writePump` menulis ke jaringan setelah kunci registry dilepas sehingga satu penerima lambat tidak menahan room lain.

Saat socket putus, `defer` menjalankan Disconnect, memberi sinyal berhenti dan menunggu penulis selesai. Timer socket dihentikan dan slot dilepas. Registry menghentikan timer room saat room dihapus. Kuota IP bertahan lintas koneksi agar membuka socket baru tidak mengulang jatah. Satu timer membersihkan IP yang sudah diam sepuluh menit.

## Latihan lokal

Dari akar repositori, jalankan di terminal Linux dengan Go sesuai go.mod.

```sh
cd server
go test -v ./internal/websocket -run 'Test(SharedIP|BucketRefill|OriginConfig|ProxyBoundary)$'
BEAM_ALLOWED_ORIGINS=http://localhost:5173 go run ./cmd/server
```

Di terminal kedua, jalankan `curl -fsS http://127.0.0.1:8080/healthz`. Hasil `{"status":"ok"}` menunjukkan HTTP hidup. Uji Origin memakai handshake WebSocket sungguhan di server lokal sementara. Hentikan proses manual dengan Ctrl+C.

Untuk belajar logging, bandingkan [safeHTTPLog](../../server/cmd/server/main.go) dengan [tes redaksi](../../server/cmd/server/main_test.go). Pesan tetap seperti `HTTP server error` memberi tanda ada gangguan tanpa mencetak permintaan mentah. SDP dan ICE dapat berisi alamat jaringan dan kredensial sementara. Hindari menambah log isi pesan saat debugging. Lihat [panduan operasi](../security/backend-security.md) untuk batas lengkap dan contoh produksi.
