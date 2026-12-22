# 05a · Membaca kode signaling WebRTC di backend BeamP2P

## 1. Tujuan fase ini

Ikuti satu pesan dari tab pengirim sampai tab penerima. Di akhir bacaan, kamu akan bisa menunjukkan **siapa yang boleh mengirim**, **siapa yang menerima**, dan **siapa yang menulis ke jaringan**. Tiga keputusan itu ada di tempat berbeda.

Setelah kedua tab mendapat `joined`, server membantu mereka bertukar keterangan koneksi. Browser tetap harus mencoba jalur jaringan sendiri. Menerima `answer` belum membuktikan bahwa koneksi berhasil.

## 2. Apa itu signaling?

Signaling adalah pertukaran informasi untuk menyiapkan koneksi. Dalam proyek ini, satu peserta disebut *peer*. Pembuat room berperan sebagai `sender` dan peserta yang bergabung sebagai `receiver`.

| Istilah | Arti saat membaca kode |
| --- | --- |
| SDP (*Session Description Protocol*) | Teks berisi keterangan sesi, misalnya kemampuan komunikasi dan parameter keamanan. |
| Offer | SDP awal dari pengirim. |
| Answer | SDP balasan dari penerima berdasarkan penawaran tadi. |
| ICE (*Interactive Connectivity Establishment*) | Cara browser mencari dan menguji jalur jaringan yang dapat dipakai. |
| Kandidat ICE | Satu kemungkinan jalur yang akan dicoba. |
| Trickle ICE | Browser mengirim kandidat satu per satu segera setelah tersedia. |

## 3. Hubungan WebSocket dengan WebRTC

1. Setiap tab membuka satu koneksi WebSocket ke Go. Koneksi ini bisa membawa pesan teks dua arah.
2. Go memasangkan tab, lalu meneruskan SDP dan ICE melalui kedua koneksi tersebut.
3. WebRTC di browser menguji jalur. Jika berhasil, kedua browser bisa membuka `RTCDataChannel`, yaitu saluran data antarbrowser.
4. Dalam rancangan BeamP2P, nama, ukuran, dan isi berkas hanya boleh melewati saluran data tersebut. Fase ini belum mengimplementasikan pengiriman berkas.

## 4. Analogi sehari-hari

Bayangkan dua orang menyusun pertemuan lewat resepsionis. Pembuat janji mengusulkan cara bertemu, pasangannya menjawab. Masing-masing bisa menyusulkan pilihan pintu masuk begitu menemukannya. Resepsionis tahu pasangan setiap tamu dari catatan pendaftaran. Ia tidak menerima permintaan untuk mengalihkan pesan ke orang lain. Selesai bertukar petunjuk pun belum berarti kedua tamu sudah bertemu.

## 5. Peta folder

Berikut bagian yang perlu dibuka. Dua berkas bernama `signaling.go` dibedakan oleh nama paketnya.

```text
server/
  cmd/server/main.go
  internal/
    room/
      registry.go
      registry_test.go
      signaling.go
      signaling_test.go
    websocket/
      handler.go
      handler_test.go
      message.go
      room_test.go
      signaling.go
      signaling_test.go
docs/learning/
  05a-backend-signaling.md
```

## 6. Tugas berkas yang dibuat atau diubah

| Berkas di bawah `server/internal/` | Perubahan |
| --- | --- |
| `websocket/handler.go` | Menghubungkan pembaca dengan sesi dan menulis sinyal lewat penulis yang sudah ada. |
| `websocket/message.go` | Mengenali jenis permintaan, memeriksa versi, memisahkan diagnostik, lalu memanggil registry. |
| `websocket/signaling.go` | Mendefinisikan batas ukuran, kolom yang diizinkan, dan pemeriksaan kandidat. |
| `room/registry.go` | Menambah status per peserta, isi sinyal pada `Event`, dan kapasitas antrean. |
| `room/signaling.go` | Memeriksa urutan, menentukan pasangan, membatasi antrean dan memperbarui waktu diam. |
| `websocket/signaling_test.go` | Membuka koneksi WebSocket lokal untuk menguji pesan, penolakan, isolasi dan penutupan. |
| `room/signaling_test.go` | Menguji registry tanpa jaringan sehingga waktu dan antrean bisa dikendalikan. |

Berkas `docs/learning/05a-backend-signaling.md` adalah panduan yang sedang kamu baca. `main.go` dan tes fase sebelumnya tetap menjadi rujukan.

## 7. Urutan membaca yang disarankan

1. Mulai dari `TestSignaling` di `websocket/signaling_test.go`. Baca `pairSockets` lalu `forward`. Perhatikan bahwa yang membaca pesan adalah socket lain.
2. Buka `cmd/server/main.go` dan `websocket/handler.go` untuk menemukan pintu masuk.
3. Ikuti `dispatch` di `websocket/message.go`. Saat bertemu `allowedFields` atau `validCandidate`, pindah ke `websocket/signaling.go`.
4. Cari `Peer`, `Room`, `Join` dan `remove` di `room/registry.go`.
5. Buka `Relay` dan `acceptSignal` di `room/signaling.go`. Kembali ke `writePump` untuk melihat hasilnya keluar.
6. Akhiri dengan `TestSlowConsumer` dan `TestSignalingDeadline` di `room/signaling_test.go`.

## 8. Titik masuk dan alur program

Potongan `cmd/server/main.go` berikut mendaftarkan jalur HTTP.

```go
mux := http.NewServeMux()
mux.HandleFunc("GET /healthz", handler.Health)
mux.Handle("GET /ws", ws.NewHandler())
```

1. `:=` membuat variabel lokal. Go menyimpulkan tipenya dari hasil fungsi di kanan. `mux` memilih penangan berdasarkan metode dan jalur permintaan.
2. `HandleFunc` memasang fungsi pemeriksa kesehatan.
3. `Handle` memasang objek yang mempunyai metode `ServeHTTP`. `ws` adalah nama pendek paket WebSocket di berkas ini.

Saat permintaan masuk ke `/ws`, `ServeHTTP` memeriksa asal halaman melalui `allowedOrigin` dan meminta Gorilla mengubah koneksi HTTP menjadi WebSocket. `sync.Once` memastikan semua koneksi pada penangan yang sama berbagi satu registry. Registry adalah daftar room yang hidup di memori.

Setiap koneksi memperoleh satu `Peer`. `ServeHTTP` membaca pesan berulang kali, sementara `writePump` berjalan terpisah untuk menulis. Saat tab pertama mengirim `create`, registry menyimpan room. `Join` memasangkan tab kedua dan memasukkan `joined` ke antrean penerima lebih dahulu. Seluruh langkah pemasangan dilindungi kunci yang sama dengan penerusan sinyal.

## 9. Telusuri satu offer

Contoh pesan berikut disingkat agar mudah dibaca. Gunakan SDP asli dari browser saat menjalankan aplikasi.

```json
{"v":1,"type":"offer","sdp":"v=0\r\n..."}
```

1. Pengirim membuat saluran data, menjalankan `createOffer()` dan menunggu `setLocalDescription()` selesai. Deskripsi lokal adalah SDP milik tab itu sendiri.
2. Browser mengirim pesan teks. `ReadMessage` menghasilkan jenis pesan, data berupa deretan byte, dan kemungkinan kesalahan.
3. `dispatch` mengubah JSON menjadi `request`. Perhatikan kode di `websocket/message.go` berikut.

```go
case "offer", "answer":
    var sdp string
    if json.Unmarshal(req.SDP, &sdp) != nil || len(sdp) == 0 || len(sdp) > maxSDPBytes {
        return reject(CodeBadMessage)
    }
    session.rooms.Relay(session.peer, req.Type, data, false)
    return Message{}
```

- `case` menggabungkan dua jenis pesan karena syarat ukuran SDP keduanya sama.
- `var sdp string` membuat tempat untuk teks dengan nilai awal string kosong.
- `&sdp` memberikan alamat variabel agar `Unmarshal` bisa mengisinya. `!= nil` berarti ada kesalahan. `||` berarti “atau”. `len` menghitung byte sesudah karakter khusus JSON diterjemahkan.
- `return reject(...)` menghentikan pemeriksaan begitu ditemukan masalah.
- `Relay` menerima peserta asal, jenis, byte JSON asli yang sudah diperiksa, dan `false` karena ini bukan penanda akhir ICE.
- `Message{}` adalah nilai kosong. Pembaca tidak perlu mengirim balasan diagnostik. Hasilnya sudah masuk jalur registry.

4. `Relay` memeriksa masa berlaku dan pasangan. `acceptSignal` memastikan asalnya pengirim dan ia belum pernah mengirim SDP.
5. Registry menentukan tujuan memakai identitas objek yang disimpan saat pemasangan.

```go
target := session.receiver
if source == session.receiver {
    target = session.sender
}
```

Baris pertama memilih penerima. Baris kedua membandingkan dua pointer, yaitu apakah keduanya menunjuk peserta yang sama. Baris ketiga membalik arah ketika asalnya penerima. Pesan dari browser tidak punya kolom tujuan.

6. Registry memasukkan sinyal ke `target.events`. `writePump` milik penerima mengambilnya dan memanggil `WriteMessage`. Browser penerima harus memasang `ondatachannel` sebelum menerapkan offer melalui `setRemoteDescription()`. Deskripsi jarak jauh adalah SDP milik pasangan.

## 10. Telusuri satu answer

1. Setelah menerapkan offer, penerima membuat jawaban, memasangnya sebagai deskripsi lokal dan mengirim `{"v":1,"type":"answer","sdp":"v=0\r\n..."}`.
2. Pemeriksaan JSON dan ukuran sama dengan offer. Perbedaan ada di `Room.acceptSignal`.

```go
case "answer":
    if source != session.receiver || !session.sender.localSDPSent || source.localSDPSent {
        return "INVALID_STATE"
    }
    source.localSDPSent = true
```

- `source != session.receiver` mendeteksi peran yang salah.
- `!` membalik nilai benar dan salah. `!session.sender.localSDPSent` berarti belum ada offer.
- `source.localSDPSent` yang sudah benar berarti jawaban ini duplikat.
- Hanya jika ketiganya salah, baris terakhir mencatat bahwa penerima sudah mengirim SDP.

3. Registry memasukkan jawaban ke antrean pengirim. Penulis socket pengirim meneruskannya. Browser pengirim memasang jawaban sebagai deskripsi jarak jauh.
4. Room masih hidup untuk pertukaran ICE. Server tidak menyatakan saluran data terbuka.

## 11. Ikuti kandidat ICE dari kedua sisi

```json
{"v":1,"type":"ice-candidate","candidate":{"candidate":"candidate:...","sdpMid":"0","sdpMLineIndex":0}}
```

1. Pengirim bisa mengirim ICE segera setelah offer, bahkan sebelum answer. Penerima harus mengirim answer dahulu. Simpan sementara kandidat lokal yang muncul terlalu awal di browser.
2. `validCandidate` memeriksa objek di dalam kolom `candidate`. `sdpMid` adalah nama bagian SDP, sedangkan `sdpMLineIndex` adalah nomor urut bagiannya mulai dari nol. Sedikitnya satu harus terisi. `usernameFragment` adalah pengenal opsional untuk membedakan putaran ICE.
3. `acceptSignal` memeriksa `localSDPSent` milik peserta asal. Setiap arah memiliki penghitung sendiri.
4. Pasangan menerima JSON asli. Browser perlu memproses pesan secara berurutan. Jika pemasangan SDP jarak jauh masih berlangsung, simpan maksimal 128 kandidat dan terapkan dengan `addIceCandidate` sesuai urutan masuk. Hentikan sesi jika antrean penuh atau penerapan gagal.

| Nilai kolom `candidate` terluar | Makna |
| --- | --- |
| `{"candidate":"","sdpMLineIndex":0}` | Akhir satu generasi kandidat. Objek tetap diteruskan. |
| `null` | Pengumpulan selesai untuk peserta asal. Setelah SDP jarak jauh siap, panggil `addIceCandidate(null)`. |
| Kolom tidak ada | Pesan tidak lengkap, hasilnya `BAD_MESSAGE`. |

Implementasi menghitung setiap objek, termasuk objek dengan string kosong, dalam kuota 128 per peserta. Penanda `null` terpisah dari kuota. Setelah `null`, ICE berikutnya dari arah itu ditolak. Pasangannya masih bisa mengirim ICE sendiri.

## 12. Masukan dan keluaran fungsi penting

| Fungsi atau metode | Masukan | Hasil yang diamati |
| --- | --- | --- |
| `socketSession.dispatch` | `data []byte` dari satu pesan | `Message` untuk diagnostik atau nilai kosong jika registry menangani hasilnya. |
| `request.allowedFields` | Permintaan yang menjadi pemilik metode | `bool` yang memeriksa kecocokan kolom dengan jenis. Pemeriksaan kolom wajib dilakukan sesudahnya. |
| `validCandidate` | `raw jsontext.Value`, potongan JSON | `true` untuk objek yang sah atau `null` eksplisit. |
| `Registry.Relay` | `source *Peer`, `kind string`, `data []byte`, `endOfCandidates bool` | Tanpa nilai balik. Mengantrekan sinyal atau mengakhiri sesi bermasalah. Peserta yang sudah selesai diabaikan. |
| `Room.acceptSignal` | Peserta asal, jenis dan penanda akhir | String kosong jika diterima, kode kesalahan jika ditolak. Metode ini juga memperbarui status. |
| `Peer.Events` | Peserta pemilik antrean | `<-chan Event`, saluran yang hanya dapat dibaca pemanggil. |
| `Registry.Dequeued` | Peserta tujuan dan kejadian yang diambil | Mengurangi penghitung byte antrean. |
| `Handler.writePump` | Koneksi, peserta, saluran diagnostik dan sinyal berhenti | Menulis pesan sampai berhenti, gagal atau mencapai pesan penutup. |

## 13. Membaca sintaks Go dengan bekal Python

Potongan `websocket/signaling.go` berikut memetakan nama kolom JSON ke Go.

```go
type iceCandidate struct {
    Candidate        *string `json:"candidate"`
    Mid              *string `json:"sdpMid"`
    LineIndex        *uint16 `json:"sdpMLineIndex"`
    UsernameFragment *string `json:"usernameFragment"`
}
```

1. `type ... struct` membuat tipe dengan sekumpulan kolom tetap. Bayangkan objek Python dengan atribut yang sudah ditentukan.
2. `Candidate` berawalan huruf besar sehingga paket JSON bisa mengisinya. Teks dalam tanda aksen balik adalah penanda nama kolom JSON.
3. `Mid *string` menyimpan pointer ke teks. Nilai `nil` berarti tidak menunjuk nilai apa pun, mirip penggunaan `None` di Python.
4. `LineIndex *uint16` menunjuk bilangan bulat tanpa tanda berukuran 16 bit. Nol sah, sedangkan −1 dan 65.536 gagal dibaca. Pointer membedakan nol dari nilai yang hilang.
5. `UsernameFragment` boleh `nil`. Jika ada nilainya, panjangnya tetap diperiksa.

```go
if candidate.Candidate == nil || len(*candidate.Candidate) > maxCandidateBytes {
    return false
}
```

Go memeriksa sisi kiri dahulu. Jika pointer kosong, sisi kanan dilewati. Jika terisi, `*candidate.Candidate` mengambil teks yang ditunjuk. Dalam deklarasi, `*string` menyatakan tipe pointer. Dalam ekspresi, `*` membaca nilai yang ditunjuk.

## 14. Metode, goroutine, channel dan mutex

Lihat awal `Relay` di `room/signaling.go`.

```go
func (registry *Registry) Relay(source *Peer, kind string, data []byte, endOfCandidates bool) {
    registry.mu.Lock()
    defer registry.mu.Unlock()
```

- `(registry *Registry)` dinamakan *receiver* metode, mirip `self` di Python. Di sini artinya objek pemilik metode. Kata `receiver` dalam peran room punya arti lain, yaitu peserta penerima.
- `[]byte` adalah *slice*, deretan byte yang merujuk penyimpanan di memori. Setelah menyerahkan data ke antrean, pemanggil tidak boleh mengubah isinya.
- `Lock()` mengambil mutex, yaitu kunci agar hanya satu pekerjaan pada satu waktu bisa mengubah registry. Kedua pembaca socket dan fungsi timer memakai kunci yang sama.
- `defer` menjadwalkan pelepasan kunci ketika fungsi berakhir, termasuk ketika keluar lebih awal melalui `return`. `acceptSignal` dipanggil saat kunci sudah dipegang.

Goroutine adalah pekerjaan yang dapat dijalankan Go bersamaan dengan pekerjaan lain. `ServeHTTP` menjalankan penulis dengan `go func()`. Keduanya berkomunikasi lewat *channel*, yaitu saluran pengiriman nilai di dalam proses Go.

```go
target.queuedBytes += len(data)
target.events <- Event{Type: kind, Signal: data}
```

Baris pertama mencatat jumlah byte yang menunggu. Baris kedua mengirim satu nilai `Event`. Di sisi lain, `case e := <-peer.Events():` mengambil nilai paling awal. `select` memungkinkan penulis menunggu beberapa saluran sekaligus, termasuk permintaan berhenti.

**Mengapa aman mengirim sambil memegang kunci?** Semua pengirim antrean ini memegang mutex yang sama. Sesudah pengecekan kapasitas, pekerjaan lain hanya bisa mengambil pesan. Antrean memuat maksimal 32 pesan. Satu tempat disisakan untuk `error` atau `peer-left`. Dari 128 KiB, 384 byte disisihkan untuk tiga pemberitahuan kecil. Jika kuota habis, registry mengakhiri pasangan agar antrean tidak terus tumbuh.

Penulis memanggil `Dequeued` lalu mengatur batas tulis lima detik dan menulis tanpa memegang mutex. Satu penulis menjaga urutan `joined`, SDP, dan ICE. Tidak ada goroutine baru untuk setiap kandidat.

## 15. Kesalahan dan pembersihan

| Kejadian | Hasil untuk koneksi yang terkena |
| --- | --- |
| JSON rusak, kolom asing, SDP atau ICE tidak sesuai bentuk dalam sesi | `BAD_MESSAGE` |
| Versi selain 1 | `UNSUPPORTED_VERSION` |
| Salah peran, belum berpasangan, duplikat SDP atau terlalu awal | `INVALID_STATE` |
| Kandidat melebihi kuota peserta | `RATE_LIMITED` |
| Antrean tujuan penuh | `SERVER_BUSY` untuk tujuan yang lambat dan `peer-left` untuk pasangannya |
| Pesan melebihi 64 KiB | Gorilla menutup dengan 1009, JSON kesalahan belum tentu tersedia |

Pelanggaran kebijakan sesi memakai 1008. Kelebihan kapasitas memakai 1013. Jalur lama menutup pesan biner dengan 1003 dan teks UTF-8 rusak dengan 1007. Diagnostik `ping` dan `echo` aplikasi hanya tersedia sebelum masuk protokol room. Ping dan pong kendali WebSocket tetap berjalan terpisah.

1. `fail` memasukkan kesalahan lalu `disconnect` menandai peserta selesai. `remove` menghapus room, menghentikan timer dan melepaskan rujukan peserta. Pasangan yang tersisa mendapat `peer-left` dengan alasan `disconnect`.
2. Socket bebas punya waktu 10 detik. Pembuat room menunggu maksimal 300 detik. Setelah `joined`, batas total 30 detik dan batas diam 25 detik. Sinyal sah menggeser batas diam saja. Contohnya, offer pada detik ke-24 tetap menyisakan paling lama enam detik.
3. `expire` memeriksa waktu sebelum menerima sinyal. Saat waktu pasangan habis, kedua pihak mendapat `peer-left` dengan alasan `timeout`. `onDeadline` memeriksa identitas objek agar timer lama tidak menghapus room baru yang kebetulan memakai kode sama.
4. Saat pembaca selesai, `close(stop)` meminta penulis berhenti dan `<-done` menunggu sampai penulis keluar. Bila penulis selesai dahulu, ia menutup koneksi sehingga pembaca yang sedang menunggu ikut keluar.

## 16. Keamanan dan privasi

- Pemeriksaan `Origin` membatasi asal halaman. Kode enam digit membantu menemukan room dan tidak membuktikan identitas manusia.
- `json.RejectUnknownMembers(true)` menolak kolom asing. Pembaca JSON v2 juga menolak nama kolom ganda. `allowedFields` menolak kolom yang dikenal tetapi salah tempat, termasuk `code` pada offer.
- Batas dalam byte UTF-8 adalah 1–49.152 untuk SDP, maksimal 2.048 untuk teks kandidat, 64 untuk `sdpMid` dan 256 untuk `usernameFragment`.
- Server memeriksa struktur dan ukuran. Browser menafsirkan isi SDP dan kandidat. Pemeriksaan bentuk tidak dapat membuktikan bahwa teks bebas tidak menyembunyikan data lain.
- Jangan mengirim metadata maupun isi berkas lewat WebSocket. Jangan mencetak SDP, kandidat, alamat jaringan, kode room atau data berkas saat menelusuri masalah. Antrean hanya berada di memori.
- `ready` dan `detached` belum ditangani di fase ini. Jangan mengirim `ready` ke versi backend ini. Kelak kedua browser perlu mengonfirmasi pertukaran `hello` sebelum pelepasan room.

## 17. Menjalankan server di Windows PowerShell

Mulai dari folder utama proyek dengan Go versi yang tercantum di `server/go.mod`.

```powershell
Set-Location .\server
go version
go mod download
go run ./cmd/server
```

Di jendela PowerShell kedua, jalankan `Invoke-RestMethod http://127.0.0.1:8080/healthz`. Hasil `ok` menunjukkan layanan HTTP hidup. Jalur WebSocket lokal adalah `ws://127.0.0.1:8080/ws`. Gunakan halaman lokal yang diizinkan, misalnya `http://localhost:5173`. Tekan Ctrl+C di jendela pertama untuk berhenti.

## 18. Menjalankan pengujian otomatis

Jalankan dari `server`. Pengujian membuat server lokal sendiri sehingga tidak perlu menjalankan aplikasi lebih dahulu.

```powershell
go test ./...
go vet ./...
go test -v -run '^TestSignaling$' ./internal/websocket
go test -v -run 'TestSlowConsumer|TestSignalingDeadline' ./internal/room
go test -count=100 ./internal/room
go test -race ./...
```

`-run` memilih nama tes, `-v` menampilkan rinciannya dan `-count` mengulang tes. `go vet` memeriksa pola kode yang berpotensi salah. `-race` mencari akses memori bersamaan yang tidak tersinkronisasi. Di Windows, periksa `go env CGO_ENABLED CC` dan `Get-Command gcc`. Pemeriksaan ini memerlukan CGO aktif dan kompiler C yang kompatibel. Pengulangan tes biasa tidak menggantikan pemeriksaan tersebut.

## 19. Mengikuti eksekusi dengan titik henti

1. Buka folder `server` di VS Code dengan ekstensi Go dan alat pelacak Delve. Gunakan data buatan dari tes.
2. Di `room/signaling_test.go`, cari `TestConcurrentSignaling`. Klik tepi kiri baris `registry.Relay(sender, "offer", []byte("offer"), false)` sampai muncul titik merah. Pilih **Debug Test** di atas fungsi.
3. Tekan F11 untuk masuk ke `Relay`. Gunakan F10 untuk maju satu baris. Amati `source.localSDPSent` sebelum dan setelah `acceptSignal`. Nilainya berubah dari `false` ke `true`.
4. Setelah pengiriman ke channel, periksa `len(target.events)`. Tes ini belum menjalankan penulis jaringan sehingga antrean mudah diamati. Lanjutkan dengan F5.
5. Untuk menelusuri kesalahan, pasang titik henti pada `registry.fail(target, "SERVER_BUSY")` dan jalankan `TestSlowConsumer`. Bandingkan `len(target.events)` dengan `target.queuedBytes` pada dua kasus. Jangan mencetak isi pesan.

Tes WebSocket memiliki batas waktu baca. Berhenti terlalu lama saat memeriksa tes jaringan bisa menyebabkan kegagalan karena waktu habis. Mulailah dari tes registry.

## 20. Lima latihan

1. Baca `TestSignalingOrder`. Prediksi hasil ketika penerima mengirim ICE sesudah offer tetapi sebelum answer. Temukan kondisi yang memutuskan hasilnya.
2. Tambahkan kasus kandidat dengan `sdpMid` kosong dan indeks `null` di salinan tes lokal. Jelaskan perbedaan string kosong dan pointer kosong menurut kontrak.
3. Hitung banyak byte untuk 32 dan 33 huruf `é` pada `sdpMid`. Uji prediksimu dengan `validCandidate`.
4. Di `TestSignalingDeadline`, hitung kapan sesi berakhir jika offer pertama datang pada detik kedua dan tidak ada pesan berikutnya. Periksa dengan jam simulasi `testing/synctest`.
5. Di `TestSlowConsumer`, hitung mengapa dua pesan 48 KiB muat tetapi pesan ketiga ditolak. Periksa siapa yang menerima `SERVER_BUSY` dan siapa yang menerima `peer-left`.
