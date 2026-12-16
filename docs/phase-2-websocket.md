# Phase 2 — Memahami koneksi WebSocket BeamP2P

## Dari permintaan HTTP ke percakapan dua arah

HTTP adalah protokol permintaan dan respons. Browser meminta `GET /healthz`, lalu server mengirim status 200, header yang menjelaskan format, dan isi JSON. HTTP bisa memakai ulang koneksi TCP untuk permintaan berikutnya. Setiap respons biasa tetap terkait dengan sebuah permintaan.

WebSocket membuka percakapan dua arah. Setelah tersambung, kedua sisi bisa mengirim pesan kapan saja. Koneksi persisten berarti jalur yang sama tetap terbuka sampai ditutup atau terputus. Misalnya, server dapat mengirim Ping walau pengguna sedang diam.

Pada HTTP/1.1, browser mengirim GET dengan `Connection: Upgrade`, `Upgrade: websocket`, versi WebSocket dan kunci handshake. Server memeriksa syarat protokol serta Origin. Jika diterima, server mengirim **101 Switching Protocols** beserta `Sec-WebSocket-Accept`. Mulai saat itu TCP yang sama membawa frame WebSocket. Membuka /ws di bilah alamat hanya mengirim GET biasa sehingga tidak cukup untuk upgrade.

Frame adalah unit pengiriman dengan informasi jenis, panjang, penanda akhir dan data. Satu pesan bisa terbagi ke beberapa frame. Gorilla menyatukannya melalui `ReadMessage`. Batas 64 KiB berlaku untuk seluruh pesan. Frame kontrol Ping, Pong dan Close dapat muncul di sela frame data.

```mermaid
sequenceDiagram
    participant B as Browser
    participant H as HTTP Server
    participant W as Handler WebSocket
    B->>H: GET /ws dengan Upgrade dan Origin
    H->>W: ServeHTTP
    W->>W: Validasi dan WebSocket Upgrade
    W-->>B: HTTP 101 Switching Protocols
    Note over B,W: Koneksi terbentuk
    B->>W: Pesan JSON ping
    W-->>B: Respons JSON pong
    W->>B: Ping kontrol
    B-->>W: Pong otomatis
    B->>W: Close 1000
    W-->>B: Close 1000
    W->>W: Hentikan heartbeat dan tutup koneksi
```

**Origin** menyatakan skema, host dan port halaman pembuka. Server menerima tepat satu nilai HTTP dengan host localhost atau 127.0.0.1 dan port 5173 atau 8080. Nilai kosong, ganda, akhiran tambahan, `null` atau origin lain ditolak dengan 403. Ini membatasi halaman browser yang dapat membuka socket. Klien di luar browser bisa mengatur sendiri header tersebut sehingga pemeriksaan ini tidak membuktikan identitas. Server hanya mendengarkan loopback. PRD menargetkan WSS untuk produksi.

## Praktik di PowerShell

Mulai di root proyek. Jalankan perintah sesuai kebutuhan. Hentikan server dengan Ctrl+C sebelum memakai terminal yang sama untuk tes.

| Perintah | Tujuan |
| --- | --- |
| `Get-ChildItem -Force` | Melihat folder termasuk metadata tersembunyi. |
| `Get-Content PRD.md` | Membaca rancangan sistem. |
| `git status --short` dan `git -C server status --short` | Memeriksa perubahan di root dan dalam repo server yang sudah ada. |
| `Set-Location server` | Masuk ke folder modul agar Go menemukan go.mod. |
| `go version` | Memeriksa toolchain. Modul ini memakai Go 1.27.4. |
| `go env CGO_ENABLED` | Memeriksa apakah integrasi C aktif. |
| `go get github.com/gorilla/websocket` | Memilih versi modul dan memperbarui dependensi. Sudah dilakukan saat implementasi. Menjalankan ulang bisa memperbarui versi. |
| `go mod download` | Mengambil dependensi sesuai modul saat menyiapkan salinan baru. |
| `go mod tidy` | Mencocokkan kebutuhan impor termasuk tes, menambah yang hilang dan membuang referensi yang tidak diperlukan. |
| `go run ./cmd/server` | Mengompilasi sementara dan menjalankan main. |
| `go fmt ./...` | Memformat sumber di paket saat ini dan semua subpaket. |
| `go vet ./...` | Mencari pola kode yang mencurigakan secara statis. |
| `go test -v ./...` | Menjalankan tes dengan nama dan hasil tiap kasus. |
| `go test -race ./...` | Mengamati konflik akses memori saat tes berlangsung. Di Windows diperlukan CGO aktif dan compiler C yang kompatibel. |
| `go test -cover ./...` | Mengukur persentase pernyataan yang dieksekusi per paket. |
| `go test -count=5 ./internal/websocket` | Mengulang paket lima kali untuk melihat kegagalan yang tidak selalu muncul. |
| `go build ./...` | Memeriksa kompilasi seluruh paket. Dengan beberapa paket, hasil executable tidak ditulis ke folder kerja. |

Pustaka standar seperti `net/http`, `encoding/json/v2` dan `time` tersedia bersama Go. Gorilla WebSocket v1.5.3 adalah dependensi eksternal yang menangani handshake, framing, pesan terfragmentasi dan frame kontrol. Integrasinya langsung dengan net/http sehingga kita bisa fokus pada protokol aplikasi.

Di `go.mod`, baris 1 memberi awalan path impor, 3 menyatakan versi Go dan 5 memilih Gorilla sebagai kebutuhan langsung. Dua baris `go.sum` menyimpan checksum isi modul dan berkas go.mod milik Gorilla. Go memakainya untuk memeriksa konsistensi unduhan. Simpan kedua berkas dalam Git.

## Uji browser

1. Jalankan server dan buka http://127.0.0.1:8080/healthz. Harapkan status 200, Content-Type application/json dan `{"status":"ok"}`.
2. Buka DevTools dengan F12. Di Network pilih WS, kemudian buka Console pada halaman yang sama. Gunakan data contoh saja.
3. Jalankan blok ini. Socket ditutup setelah tiga balasan.

```js
{
  const socket = new WebSocket("ws://127.0.0.1:8080/ws")
  let received = 0
  socket.onopen = () => {
    console.log("Terhubung")
    socket.send(JSON.stringify({ v: 1, type: "ping" }))
    socket.send(JSON.stringify({ v: 1, type: "echo", payload: "Hello BeamP2P" }))
    socket.send('{"v":')
  }
  socket.onmessage = event => {
    console.log(JSON.parse(event.data))
    if (++received === 3) socket.close(1000, "selesai")
  }
  socket.onerror = () => console.error("Koneksi gagal, periksa Network")
  socket.onclose = event => console.log("Tutup", event.code, event.wasClean)
}
```

4. Harapkan `Terhubung`, lalu `{"v":1,"type":"pong"}`, `{"v":1,"type":"echo","payload":"Hello BeamP2P"}`, `{"v":1,"type":"error","code":"BAD_MESSAGE"}` dan `Tutup 1000 true` saat penutupan normal. Jika server mati, event error dapat diikuti close 1006. Kode itu laporan lokal untuk putus tanpa frame Close.
5. Di Network pilih entri ws. Headers menunjukkan 101 dan Origin. Messages atau Frames menunjukkan arah, waktu dan isi pesan. Untuk mengamati koneksi lama, ganti pemanggilan socket.close dengan `setTimeout(() => socket.close(1000), 30000)`. Browser menangani Ping/Pong kontrol sendiri dan sebagian DevTools menyembunyikannya.

## Aturan pesan dan data Go

Serialisasi mengubah nilai menjadi JSON, seperti `JSON.stringify` dan `WriteJSON`. Deserialisasi membaca JSON menjadi nilai, seperti `JSON.parse` dan `json.Unmarshal`. Struct mengelompokkan field bertipe. Tag `json:"v"` menghubungkan field Version dengan kunci pendek di jaringan. `omitempty` menghilangkan field respons yang tidak dipakai.

Pointer menyimpan alamat suatu nilai. `&req` memberi decoder akses untuk mengisi req. `*req.Version` membaca angka di alamat itu setelah memeriksa nil. Dengan pointer kita dapat membedakan versi hilang dari angka 0 serta string kosong dari payload hilang.

| Masukan | Hasil |
| --- | --- |
| v 1 dan ping tanpa payload | pong |
| v 1 dan echo dengan string 0–1024 byte | echo dengan nilai yang sama |
| Format rusak, field wajib hilang, tipe salah, field asing, kunci ganda, dua objek, echo terlalu panjang | BAD_MESSAGE |
| Versi integer selain 1 | UNSUPPORTED_VERSION |
| Tipe pesan tak dikenal dengan struktur dasar valid | UNKNOWN_TYPE |
| Biner, teks UTF-8 rusak, timeout Pong, pesan lebih dari 65536 byte | Close 1003, 1007, 1008, 1009 berturut-turut |

Semua respons error JSON memakai v 1, type error dan code. Koneksi bisa dipakai lagi setelah error JSON. Batas echo dihitung setelah decoding, sehingga 512 huruf é tepat 1024 byte. Batas pesan diperiksa sebelum validasi JSON. Gorilla mengurus pelanggaran framing seperti opcode ilegal dengan 1002. Kode penutupan hanya dapat diterima jika jalur jaringan masih tersedia.

Ping JSON dan echo adalah alat belajar sementara yang bisa dihapus ketika signaling produksi siap. Ping JSON tidak memperpanjang deadline. Sesuai bagian 7.3 dan 7.5 PRD, heartbeat mengirim Ping kontrol tiap 10 detik dan menggeser batas baca menjadi 25 detik dari Pong terakhir. Sebelum Pong pertama, waktu dihitung dari awal koneksi. Batas tulis 5 detik mencegah satu operasi tulis tersangkut pada klien lambat.

## Concurrency dan kepemilikan koneksi

Concurrency berarti beberapa pekerjaan bisa berjalan bergantian atau bersamaan. Goroutine adalah pekerjaan ringan yang dijadwalkan runtime Go. net/http menangani permintaan secara konkuren. Setiap koneksi di sini memiliki satu loop pembaca yang juga menulis balasan JSON secara berurutan. Tidak ada antrean balasan karena belum ada pengiriman antar-peer.

Race condition terjadi bila hasil bergantung pada urutan operasi yang tidak dikendalikan. Data race muncul ketika dua pekerjaan mengakses lokasi memori yang sama tanpa sinkronisasi dan setidaknya satu menulis. Dua penulis data pada satu socket bisa merusak state penulisan Gorilla. Goroutine heartbeat hanya memakai `WriteControl` dengan deadline tersendiri. Gorilla mengizinkan operasi itu bersamaan dengan penulisan data.

Channel adalah jalur komunikasi bertipe. Menutup `stop` memberi sinyal berhenti, lalu menerima dari `done` menunggu konfirmasi. Goroutine leak berarti pekerjaan terus hidup setelah tidak diperlukan, misalnya ticker yang terus ditunggu setelah browser pergi. `defer` menjadwalkan pembersihan ketika fungsi kembali, termasuk melalui return akibat error. Urutannya terbalik dari pendaftaran sehingga handler menunggu heartbeat sebelum menutup socket. Jika Ping gagal, heartbeat menutup socket untuk membangunkan pembaca.

Interface mendefinisikan kemampuan lewat metode. Handler memenuhi `http.Handler` dengan menyediakan ServeHTTP. `net.Error` menyediakan Timeout sehingga kita bisa mengenali timeout walau pustaka membungkus error. Read deadline dan write deadline adalah waktu absolut terakhir operasi boleh menunggu. Keduanya perlu disetel ulang sesuai kebutuhan.

## Membaca kode produksi baris demi baris

Nomor mengikuti hasil go fmt Phase 2. Baris kosong memisahkan kelompok. Tanda tutup kurung atau kurawal sendiri mengakhiri deklarasi, literal atau blok sebelumnya. Folder `internal` membatasi impor ke kode di bawah induk folder itu. Dengan memisahkan main dan aturan pesan, tes bisa menjalankan handler tanpa membuka port tetap.

### server/cmd/server/main.go

| Baris | Cara membaca |
| --- | --- |
| 1, 3–8 | main adalah paket executable. import memuat errors untuk pencocokan error, log untuk keluaran server, net/http untuk router, os untuk exit dan time untuk durasi. |
| 10–12 | Impor handler kesehatan dan beri alias ws untuk paket WebSocket lokal. |
| 14–17 | Mulai main, buat router lokal, daftarkan fungsi Health melalui HandleFunc dan objek Handler melalui Handle. Pola GET di ServeMux juga mencakup HEAD, sementara upgrade Gorilla mensyaratkan GET. |
| 19–23 | Tentukan alamat loopback, buat pointer ke http.Server, isi alamat dan router, lalu batasi pembacaan header selama 5 detik. Koneksi setelah upgrade dikelola Gorilla dengan deadline sendiri. |
| 24–25 | Cetak alamat layanan dan jalankan server. Abaikan penghentian terencana ErrServerClosed. |
| 26–29 | Laporkan kegagalan server dan keluar dengan status 1 agar terminal mendeteksi kegagalan. |

### server/internal/handler/health.go

| Baris | Cara membaca |
| --- | --- |
| 1, 3–5 | Paket handler memakai net/http. |
| 7–8 | Komentar menjelaskan tujuan. ResponseWriter menyediakan metode menulis respons. Parameter request diberi nama _ karena isinya tidak diperlukan. |
| 9 | Tetapkan format sebelum header dikirim. |
| 10 | Kirim status 200. |
| 11–12 | Ubah literal JSON tetap menjadi byte dan tulis. Jumlah byte dan error diabaikan karena respons sudah dimulai dan tidak ada pekerjaan berikutnya. |

### server/internal/websocket/handler.go

| Baris | Cara membaca |
| --- | --- |
| 1, 3–8 | Paket websocket mengimpor errors untuk As, net untuk interface error, net/http untuk handshake, time untuk timer dan unicode/utf8 untuk validasi teks. |
| 10–11 | Alias gorilla membedakan pustaka dari paket lokal. |
| 13–16 | Konstanta pertama menggeser 64 sebanyak 10 bit sehingga menjadi 64 × 1024. Konstanta kedua membatasi waktu tulis. |
| 18–22 | Fungsi pemeriksa mengambil semua nilai header Origin dan menolak jumlah selain satu. |
| 23–29 | Bandingkan nilai pertama secara persis dengan dua host di port 5173 dan dua di 8080. Hanya kecocokan yang mengembalikan true. |
| 31–34 | Handler menyimpan jarak antar-Ping dan batas tunggu Pong. Nilai ini disiapkan sebelum melayani permintaan sehingga tes bisa memakai durasi pendek. |
| 36–38 | Konstruktor mengembalikan pointer dengan nilai 10 dan 25 detik. |
| 40–42 | Metode ServeHTTP membuat upgrader dengan validasi Origin dan batas handshake, lalu mencoba mengambil alih koneksi. nil berarti tanpa header respons tambahan. |
| 43–45 | Berhenti ketika upgrade gagal. Gorilla menangani respons kegagalan handshake. |
| 46–47 | Jadwalkan penutupan dan pasang batas ukuran sebelum membaca. Kompresi tetap nonaktif secara default. |
| 48–50 | Closure refresh menangkap conn dan h. Isi Pong tidak dibutuhkan. Hitung deadline dari waktu sekarang dan kembalikan error bila ada. |
| 51–54 | Pasang batas awal, keluar jika gagal, lalu daftarkan refresh sebagai callback Pong yang dijalankan selama pembacaan. |
| 56–58 | Buat channel kosong stop dan done khusus koneksi ini. Jalankan heartbeat satu kali di goroutine terpisah. |
| 59–62 | Daftarkan fungsi cleanup. Tutup stop, tunggu done. Tanda () menjadwalkan pemanggilan fungsi anonim melalui defer. |
| 64–66 | Ulangi pembacaan yang menunggu data tanpa polling. Hasilnya jenis, byte pesan dan error. |
| 67–72 | Gorilla menangani Close normal dan batas ukuran. Siapkan variabel net.Error, ambil melalui errors.As, cek Timeout dan coba kirim 1008 jika waktu habis. Semua error baca mengakhiri loop, termasuk putus mendadak. Hindari mengirim Close kedua atau mencatat data klien. |
| 74–77 | Jika biner, coba kirim 1003 lalu kembali agar cleanup berjalan. |
| 78–81 | Tolak byte teks yang tidak membentuk UTF-8 dengan 1007. |
| 82 | Hitung balasan tanpa mengakses jaringan dalam fungsi validasi. |
| 83–85 | Tetapkan deadline baru sebelum setiap penulisan. Berhenti bila gagal. |
| 86–90 | Tulis respons JSON dari loop yang sama. Kegagalan tulis mengakhiri koneksi ini saja. |
| 92–95 | closeWith menerima kode dan alasan tetap. FormatCloseMessage menyusun data Close. WriteControl mencoba mengirim dengan batas waktu. Bila gagal, defer tetap menutup transport. |
| 97–100 | Heartbeat hanya bisa menerima dari stop dan mengirim atau menutup done. Jadwalkan konfirmasi, buat ticker, lalu jadwalkan penghentian ticker sebelum konfirmasi. |
| 101–104 | Loop memakai select untuk tidur sampai ticker atau stop siap. Pada tick, pilih jalur kontrol yang aman bersama penulis JSON. |
| 105–108 | Kirim Ping kosong dengan deadline sendiri. Jika gagal, tutup koneksi agar pembaca tidak tertahan dan akhiri goroutine. |
| 109–113 | Saat stop ditutup, return menjalankan kedua defer. |

### server/internal/websocket/message.go

| Baris | Cara membaca |
| --- | --- |
| 1, 3–6 | Paket yang sama menggunakan jsontext untuk data mentah dan json/v2 untuk decoding ketat. |
| 8–18 | Deklarasikan versi, nama ping, pong, echo, error, tiga kode kesalahan dan batas byte agar ejaannya konsisten. |
| 20–22 | Bentuk masukan privat. Version adalah pointer integer dan Type adalah string. |
| 23–25 | Simpan payload mentah sementara agar field yang absen bisa dibedakan dari null. |
| 27–32 | Bentuk respons memiliki versi, tipe, pointer payload opsional dan kode opsional. Field code hanya tersedia di sisi respons. |
| 34–36 | errorMessage membentuk respons v1 bertipe error dengan kode yang dipilih pemanggil. |
| 38–39 | responseFor menerima byte satu pesan dan membuat request lokal baru agar data tidak tercampur. |
| 40–42 | Unmarshal memeriksa satu nilai JSON lengkap, tipe, nama kunci persis dan duplikasi. RejectUnknownMembers menolak field tambahan. Cek juga versi yang hilang dan tipe kosong. Kembalikan BAD_MESSAGE jika gagal. |
| 43–45 | Baca angka versi yang sudah dipastikan ada. Angka selain 1 menghasilkan UNSUPPORTED_VERSION. |
| 46–51 | Pilih cabang berdasarkan tipe. Ping dengan payload apa pun ditolak. Ping valid menghasilkan pong. |
| 52–53 | Untuk echo, sediakan pointer string yang awalnya nil. |
| 54–56 | Decode isi payload, tolak tipe keliru, null atau lebih dari 1024 byte. Operator || berhenti saat kondisi pertama benar sehingga pointer nil tidak dibaca. |
| 57 | Kembalikan string yang sama, termasuk string kosong. |
| 58–61 | Cabang default menghasilkan UNKNOWN_TYPE. |

## Cara membaca tes

`httptest.NewServer` membuat server HTTP sungguhan di port lokal yang tersedia. Helper serve mendaftarkan /ws dan mengganti skema http menjadi ws. dial mengatur waktu handshake, baca dan tulis. `t.Cleanup` menutup klien dan server meski tes gagal. Assertion adalah pemeriksaan hasil aktual terhadap harapan. `t.Errorf` menandai gagal dan melanjutkan, sedangkan `t.Fatal` menghentikan kasus saat prasyarat gagal. `t.Helper` mengarahkan lokasi kegagalan ke pemanggil.

| Tes | Bukti yang diperiksa |
| --- | --- |
| TestHealth | GET dengan timeout 3 detik. Bandingkan status dan Content-Type, baca seluruh body dan decode map. Wajib hanya ada status dengan nilai ok. |
| TestOrigins | Empat handshake sah berhasil. Origin hilang, null, berakhiran slash, ganda dan port mirip wajib gagal dengan 403. |
| TestMessages | send menulis frame dan expect mencocokkan jenis teks serta isi respons setelah spasi luar dibuang. Subtes malformed dan multiple memeriksa sintaks dan dua objek. missingVersion, missingType, wrongVersionType, unknownField, case dan duplicate memeriksa skema. pingPayload, missingPayload, null, number dan tooLong memeriksa aturan payload. Semuanya harus mengembalikan BAD_MESSAGE di socket yang sama. unknown, version dan ping memeriksa respons masing-masing. limit menerima tepat 64 KiB. Echo kosong, Hello BeamP2P dan 1024 byte harus kembali utuh. |
| TestViolations | Buka koneksi baru tiap kasus. expectClose memeriksa kode melalui IsCloseError untuk biner, teks besar, biner besar dan UTF-8 rusak. Biner besar menguji prioritas 1009. |
| TestClients | Putuskan socket pertama mendadak. Buka A dan B bersamaan, kirim nilai berbeda dan baca dalam urutan terbalik. Periksa Close 1000 untuk A dan pong dari B setelah A pergi. |
| TestHeartbeat | Gunakan 30 ms dan 400 ms. Hitung Ping kontrol. Klien pertama membalas hingga melewati dua periode timeout lalu menguji ping JSON. Klien kedua menahan Pong dan harus menerima 1008. Channel finished memastikan handler kembali setelah menunggu done. Timeout tes 4 detik membatasi penantian. |

Tes membangun router lokal sendiri sehingga cakupan cmd/server perlu dibaca terpisah. Coverage mengukur baris pernyataan yang dijalankan, bukan jaminan semua kemungkinan urutan goroutine sudah diuji.

