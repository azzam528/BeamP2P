# 06A — Melepas signaling setelah kedua peer siap

## 1. Mengapa WebSocket ditutup?

Bayangkan dua tab sudah bisa berbicara langsung. Kode room sudah selesai dipakai. Jika server tetap menyimpan pasangan itu, setiap sesi masih memakai slot room, dua socket, dan timer. Fase 6A melepaskan sumber daya tersebut tanpa memutus percakapan langsung.

| Jalur | Ujung koneksi | Tugas |
| --- | --- | --- |
| WebSocket (WSS di produksi) | Satu browser dan server Go | Membuat room, join, meneruskan SDP dan ICE, menerima ready, mengirim detached |
| RTCDataChannel | Browser pengirim dan penerima | Bertukar hello, verifikasi di aplikasi, persetujuan dan data file |

Sebelumnya, setelah channel terbuka, klien Fase 5 membiarkan WebSocket aktif hingga putus atau timeout. Sekarang, setelah memvalidasi hello dari pasangannya, setiap browser mengirim satu ready. Server menghapus room ketika keduanya siap. Batas waktu room tidak membatasi durasi transfer.

## 2. Peta kode

| Berkas | Tanggung jawab |
| --- | --- |
| server/internal/websocket/handler.go | ServeHTTP membaca frame, writePump menulis pesan dan frame close |
| server/internal/websocket/message.go | dispatch memeriksa JSON dan memilih operasi registry |
| server/internal/websocket/signaling.go | allowedFields dan validCandidate memeriksa bentuk pesan |
| server/internal/room/registry.go | Menyimpan Peer dan Room, memasangkan socket, mengatur timer dan menjalankan remove |
| server/internal/room/signaling.go | Relay meneruskan SDP dan ICE, Ready mencatat kesiapan |
| server/internal/room/detachment_test.go | Menguji timer, persaingan goroutine dan penggunaan ulang kode |
| server/internal/websocket/signaling_test.go | Menguji urutan JSON dan close pada socket lokal |
| client/src/transport/wsProtocol.ts | Menyediakan createWsMessage.ready() dan parser detached |
| client/src/app/roomDriver.ts dan client/src/transport/webrtc.ts | Mengelola sesi browser dan koneksi langsung |

## 3. Urutan eksekusi

1. ServeHTTP membuat satu Peer per socket. Goroutine handler membaca pesan. Goroutine writePump mengambil pesan keluar dari channel Go.
2. Create menyimpan pointer room di map. Join menghubungkan receiver, lalu mengantrekan joined untuk receiver sebelum sender.
3. Sender mengirim offer. Receiver mengirim answer. Relay mencatat localSDPSent pada masing-masing peer. ICE boleh dikirim setelah SDP lokal masing-masing, termasuk sebelum answer untuk sender.
4. Browser membuka DataChannel dan memvalidasi hello dari pasangan. Server tidak melihat hello. Pemeriksaan terkuat di server adalah memastikan kedua SDP sudah diterima.
5. Browser mengirim `{"v":1,"type":"ready"}`. dispatch memeriksa versi, tipe dan kolom. Ready tidak membawa kode room, role, atau payload. Identitas berasal dari socket.
6. Ready pertama memperbarui batas diam. Tidak ada balasan langsung. ICE yang sah tetap diteruskan dua arah. Tidak perlu menunggu candidate null.
7. Ready kedua memicu remove di dalam mutex. Kedua antrean menerima `detached`. Pesan ICE yang sudah masuk antrean tetap berada di depan.
8. Di setiap socket, writePump memanggil roomMessage lalu writeMessage untuk `{"v":1,"type":"detached"}`. Hanya setelah penulisan berhasil, closeWith mengirim close 1000. Kedua socket berjalan independen.
9. Saat penulis keluar, defer menutup koneksi sehingga pembaca berhenti. Handler memanggil Disconnect, memberi sinyal stop, menunggu done, menghentikan timer socket bebas dan mengembalikan slot. DataChannel di browser tetap terbuka.

## 4. Membaca kode Go baris demi baris

Di Python kamu mungkin memakai objek dengan atribut. Di Go, struct menentukan nama dan tipe setiap atribut. Nilai awal bool adalah false. Pointer seperti *Peer menunjuk objek yang sama saat dipakai oleh pembaca dan registry. Nilai nil berarti tidak menunjuk objek apa pun.

| Potongan Ready sesuai urutan | Arti |
| --- | --- |
| `func (registry *Registry) Ready(peer *Peer)` | Method bekerja pada registry asli. Mutex tidak ikut disalin. |
| `registry.mu.Lock()` | Ambil hak eksklusif untuk memeriksa dan mengubah status bersama. |
| `defer registry.mu.Unlock()` | Lepaskan kunci ketika fungsi keluar, termasuk saat return lebih awal. Mirip pembersihan dalam finally. |
| `if peer.ended` | Abaikan pekerjaan terlambat setelah hasil akhir dipilih. |
| `session := peer.current` | Buat variabel lokal berisi pointer ke room milik socket. |
| `now := time.Now()` | Ambil waktu setelah memperoleh kunci. |
| `session != nil && registry.expire(session, now)` | Periksa deadline meskipun callback timer belum berjalan. Operator && melewati sisi kanan jika sisi kiri salah. |
| `session == nil \|\| session.receiver == nil \|\| peer.ready` | Tolak socket bebas, room yang masih menunggu, atau ready berulang. Evaluasi berhenti saat satu syarat benar. |
| `!session.sender.localSDPSent` dan `!session.receiver.localSDPSent` | Jika salah satu SDP belum ada, panggil fail dengan INVALID_STATE. |
| `peer.ready = true` | Ubah hanya peer yang mengirim pesan. |
| `session.sender.ready && session.receiver.ready` | Kedua nilai harus benar dalam pemeriksaan yang sama. |
| `registry.remove(session, Event{Type: "detached"})` | Buat nilai struct Event dengan Type terisi. Reason kosong sehingga tidak muncul di JSON. Langsung return agar timer tidak dibuat lagi. |
| `session.idleUntil = now.Add(Idle)` | Jika baru satu peer siap, hitung ulang batas diam. |
| `registry.schedule(session)` | Pilih waktu terdekat antara batas diam dan batas total. |

Contoh jika join terjadi pada detik 0 dan sender siap dahulu.

| Waktu | sender.ready | receiver.ready | idleUntil | deadline | Status |
| --- | --- | --- | --- | --- | --- |
| 0 | false | false | 25 | 30 | Paired |
| 2 setelah answer | false | false | 27 | 30 | SDP lengkap |
| 6 | true | false | 31 | 30 | Tetap berakhir paling lambat detik 30 |
| 7 | true | true | Timer dihentikan | Room dihapus | Kedua current bernilai nil |

## 5. Cleanup dan konkurensi

1. Dua goroutine bisa memasuki Ready hampir bersamaan. Mutex membuat salah satunya menunggu. Perubahan flag, penghapusan room dan antrean akhir diputuskan dalam satu bagian terkunci.
2. `delete(r.rooms, m.code)` menghapus entri map. `m.timer.Stop()` menghentikan timer jika belum berjalan. Callback yang sudah berjalan memeriksa `r.rooms[m.code] == m` sehingga kode yang dipakai ulang aman.
3. remove mengosongkan current, menandai peer aktif sebagai ended, lalu menjalankan `p.events <- terminal`. Terakhir, pointer sender dan receiver pada room dilepas. Disconnect susulan tidak menemukan room untuk dihapus lagi.
4. Channel Go mirip antrean FIFO di dalam proses. Berbeda dengan RTCDataChannel yang menghubungkan browser. Relay menyisakan satu dari 32 slot untuk pesan akhir dan mencadangkan ruang dalam batas 128 KiB. Karena semua produsen memakai mutex yang sama, pengiriman event akhir tidak perlu menunggu konsumen.
5. Penulis mengambil event dengan `<-peer.Events()`. Dequeued mengembalikan kuota byte sinyal. I/O jaringan berlangsung di luar mutex dengan batas tulis 5 detik. Jika tulis gagal, koneksi ditutup. Registry tidak dapat menjamin penerimaan oleh browser yang sudah kehilangan jaringan.

| Kondisi | Hasil |
| --- | --- |
| Socket bebas 10 detik | INVALID_STATE |
| Menunggu join 300 detik | ROOM_EXPIRED |
| Ready terlalu awal atau berulang saat room aktif | INVALID_STATE dan close 1008. Pasangan menerima peer-left dengan alasan disconnect. |
| Kolom tambahan atau versi salah | BAD_MESSAGE atau UNSUPPORTED_VERSION dan close 1008 |
| Disconnect lebih dulu | Peer yang tersisa menerima peer-left dengan alasan disconnect |
| Diam 25 detik atau mencapai 30 detik sejak join | Kedua peer aktif menerima peer-left dengan alasan timeout. Ping dan pong tidak memperpanjang room. |
| Detach lebih dulu | Kedua peer menerima detached pada koneksi sehat, tanpa peer-left |

## 6. Tes di Windows PowerShell

Mulai dari akar repositori.

```powershell
Set-Location server
go test ./...
go vet ./...
go test -count=100 -run 'Ready|Detached' ./internal/room ./internal/websocket
go env CGO_ENABLED
go test -race ./...
```

Race detector di Windows memerlukan CGO dan compiler C yang kompatibel di PATH. Jika compiler sudah tersedia, jalankan `$env:CGO_ENABLED = '1'` lalu ulangi perintah terakhir. Pengulangan tes membantu menemukan urutan kejadian yang jarang muncul tetapi tidak menggantikan race detector. TestReadyTimeout memakai testing/synctest agar waktu dapat maju tanpa menunggu 30 detik nyata.

## 7. Uji manual dua tab

1. Jalankan `go run ./cmd/server` dari server. Untuk menguji backend tanpa UI, jalankan `go test -v -count=1 -run TestDetached ./internal/websocket` di terminal lain dari server.
2. Untuk uji lengkap, gunakan frontend yang sudah menghubungkan validasi hello ke ready. Klien Fase 5 saja belum mengirim ready. Dari client dengan dependensi terpasang, jalankan `npm run dev` dan buka dua tab di http://localhost:5173.
3. Buka DevTools, Network, WS, lalu pilih koneksi /ws di setiap tab. Buat room di tab pertama dan gabung dari tab kedua.
4. Setelah offer, answer dan pertukaran hello melalui DataChannel, periksa satu ready keluar dan satu detached masuk per tab. Pastikan tidak ada peer-left, hello atau metadata file pada WS. Periksa kode 1000 di callback onClose.
5. Pastikan DataChannel tetap open di chrome://webrtc-internals setelah WebSocket ditutup. Tunggu lebih dari 30 detik sejak join. Sesi langsung yang sehat harus tetap aktif.
6. Ulangi dengan menutup satu tab setelah joined sebelum ready kedua. Tab tersisa harus menerima peer-left jika server mendeteksi disconnect lebih dulu. Jangan menyimpan jejak jaringan yang memuat SDP, ICE atau kode room.

## 8. Breakpoint yang disarankan

| Lokasi | Amati |
| --- | --- |
| dispatch pada case ready | Versi dan jenis pesan |
| Ready pada peer.ready = true | Kedua localSDPSent dan flag ready |
| remove sebelum delete | terminal.Type dan jumlah room |
| onDeadline sebelum expire | Identitas pointer room |
| writePump sesudah writeMessage | e.Type dan urutan pemanggilan closeWith |

Berhenti terlalu lama di debugger dapat memicu timeout. Gunakan tes registry untuk memeriksa perubahan status tanpa jaringan.

## 9. Lima latihan

1. Gambar tabel waktu bila receiver siap lebih dahulu.
2. Tambahkan tes ready dengan kolom sdp bernilai null dan prediksi kode error.
3. Ubah waktu ready pertama pada tes virtual menjadi detik 1. Kapan batas diam tercapai?
4. Buat dua room dan buktikan detach pada room pertama tidak mengganggu ICE room kedua.
5. Buat tes yang mengirim ICE setelah remove dan pastikan tidak ada event tambahan.
