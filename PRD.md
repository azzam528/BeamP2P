# BeamP2P — Product Requirements Document

**Versi 1.0 · MVP web · 4 minggu · 1 developer**  
**Keputusan rilis** — Semua P0 dan ambang wajib di bagian 9 harus lulus. P1 dapat ditunda dengan catatan dampak di release notes. Seluruh angka performa dan kapasitas di bawah merupakan target pengujian. Belum ada hasil benchmark.

## 1. Overview & Problem Statement

Pengguna ingin memindahkan satu file asli ke perangkat lain saat kedua perangkat sedang online. Hambatan utamanya adalah akun, instalasi, batas ekosistem, dan kebutuhan mengunggah salinan sementara. BeamP2P mempertemukan dua tab melalui kode singkat. Setelah tersambung, kedua browser bertukar metadata dan byte file langsung melalui WebRTC DataChannel.

| Alternatif | Hambatan pada skenario ini | Pilihan BeamP2P |
|---|---|---|
| Chat app | Biasanya perlu akun atau kontak. Mode media tertentu dapat mengompresi foto/video. | Kirim byte asli tanpa daftar kontak. |
| Cloud drive | Perlu ruang penyimpanan dan pengelolaan akses tautan. Salinan dapat tertinggal. | Kedua pihak hadir bersamaan. Tidak ada tautan unduh permanen. |
| AirDrop | Terikat perangkat Apple dan jangkauan lokal. | Browser pada OS berbeda dapat terhubung melalui internet. |
| LocalSend | Alur standar mengandalkan aplikasi dan jaringan lokal. | Buka URL HTTPS di dua perangkat, termasuk pada jaringan berbeda jika ICE menemukan jalur langsung. |

**Batas janji produk.** Zero-storage berlaku pada infrastruktur layanan. Penerima menampung data secara lokal dan memilih kapan menyimpan file. Signaling memproses alamat jaringan dan SDP sementara. Google STUN melihat alamat sumber permintaan. Peer dapat mengetahui alamat jaringan satu sama lain. Tanpa TURN, sebagian pasangan jaringan akan gagal. Tampilkan batas ini sebelum pengguna membuat room.

**Ukuran keberhasilan utama** adalah proporsi sesi yang mencapai konfirmasi penerimaan setelah Accept. Laporkan rasio koneksi dari seluruh pasangan yang berhasil join secara terpisah agar kegagalan NAT tetap terlihat.

## 2. Target Users & Core Use Cases

| ID | Pengguna dan situasi | Alur utama | Bukti sukses |
|---|---|---|---|
| UC-01 | Fotografer mengirim foto 18 MiB dari Safari iPhone lewat seluler ke Chrome Windows di Wi-Fi | Laptop membuka halaman Terima dan memasukkan kode dari iPhone. | File di laptop identik dengan sumber. Tidak ada konversi gambar. |
| UC-02 | Developer mengirim build 500 MiB dari Firefox Linux ke Chrome macOS di rumah rekan | Bagikan kode lewat panggilan, cocokkan identitas sesi, lalu pantau ETA. | Pada jalur direct yang tersedia, transfer selesai dan RAM pengirim memenuhi NFR-03. |
| UC-03 | Mahasiswa memindahkan PDF 12 MiB dari laptop Windows ke iPhone tanpa memasang aplikasi | Kamera sistem memindai QR di laptop. Safari menampilkan penawaran dan tindakan Simpan. | PDF dapat dibuka dari Files. Jika Decline dipilih, nol byte isi dikirim. |

## 3. Scope Definition

### 3.1 Strict MVP

- Dua tab aktif, satu sender dan satu receiver, satu file per room. Tanpa akun, instalasi, database, server upload, atau transfer asinkron.
- QR lokal dan kode enam digit, verifikasi pasangan oleh sender, persetujuan eksplisit receiver, Cancel di kedua sisi.
- DataChannel reliable dan ordered, chunk 16 KiB, backpressure, progress berdasarkan byte diterima, MB/s, ETA, dan konfirmasi akhir.
- Receiver merakit Blob dan menampilkan tindakan Simpan. Retry membuat sesi baru dari byte nol. File kosong valid.
- **Batas awal yang akan diuji** — sender maksimal 512 MiB. Receiver desktop maksimal 512 MiB, mobile atau perangkat yang belum terklasifikasi 64 MiB. Terapkan profil desktop hanya pada platform desktop yang telah diuji. Perlakukan iPadOS dengan mode desktop sebagai mobile bila terdeteksi melalui kemampuan sentuh dan identitas platform. Sediakan pilihan batas rendah di semua perangkat. Batas efektif adalah nilai terkecil dari kedua peer. Ukuran tepat pada batas diterima. Batas ini mengurangi risiko kehabisan RAM tanpa menjamin kapasitas perangkat.

Gunakan 1 KiB = 1.024 byte, 1 MiB = 1.048.576 byte, dan 1 MB/s = 1.000.000 byte per detik. Angka ukuran di UI disertai satuan eksplisit.

### 3.2 Roadmap Fase 2

| Fitur di luar MVP | Dependensi dan bukti kelayakan sebelum rilis |
|---|---|
| Self-hosted TURN | Kredensial berumur pendek, kuota bandwidth, uji relay terpaksa di UDP dan TCP/TLS. Tunjukkan label Relay, ukur biaya per GiB, pertahankan DTLS dan larangan menyimpan payload. |
| Streaming langsung ke disk untuk file >2 GB | Evaluasi File System Access API dan Service Worker per browser. Uji file 3 GiB, disk penuh, izin dicabut, cleanup file parsial, dan RAM saat streaming. Pertahankan fallback berbatas ukuran. |
| Auto-resume + SHA-256 | Identitas file dan checkpoint lokal dengan persetujuan, verifikasi offset dan hash inkremental, autentikasi ulang pasangan. Uji putus di 30% dan 90%, tolak sumber yang berubah. |
| Multi-file ZIP on-the-fly | ZIP streaming, pembatasan path, penanganan duplikasi nama, ekstraksi lintas OS, uji tanpa membuat seluruh arsip di RAM. |
| Companion CLI | Implementasi protokol berversi, interop CLI ↔ browser, progress terminal dan exit code deterministik. |

## 4. User Flow — Sender & Receiver

| Tahap dan state UI | Sender | Receiver | Pemicu transisi |
|---|---|---|---|
| 1 · Idle | Pilih atau drop satu file. Lihat nama dan ukuran, tekan Buat ruang. | Pilih Terima atau buka tautan QR dari kamera sistem. | Validasi API, ukuran dan input lokal. |
| 2 · Waiting | Setelah `created`, tampilkan QR, kode, hitung mundur dan Cancel. | Periksa enam digit, tekan Gabung. Tampilkan indikator hingga server menjawab. | `joined` pada kedua tab. Sembunyikan QR dan nonaktifkan join ulang. |
| 3 · Connecting | Buat channel dan kirim SDP offer. | Pasang listener channel, terapkan offer dan jawab. | ICE, DTLS, SCTP dan channel terbuka dalam 20 detik sejak `joined`. |
| 4 · Handshaking | Tukar `hello`, periksa batas receiver, tampilkan kode verifikasi. Cocokkan dengan receiver lalu tekan Lanjut. | Bacakan kode verifikasi melalui jalur tepercaya atau bandingkan layar. | Setelah verifikasi, sender mengirim `meta`. Batal bila berbeda. |
| 5 · Waiting Approval | Tampilkan “Menunggu persetujuan” dan Cancel. | Tampilkan nama aman, ukuran, tipe yang diklaim, peringatan file asing, Accept dan Decline. | Accept memulai transfer. Decline atau timeout mengakhiri sesi. |
| 6 · Transferring | Baca file bertahap. Tampilkan progress, laju, ETA dan Cancel. Setelah `fin` tampilkan “Menunggu konfirmasi”. | Akumulasi chunk, kirim progress, tampilkan metrik dan Cancel. | Receiver memvalidasi ukuran dan jumlah chunk lalu menyiapkan Blob. |
| 7 · Completed | Tampilkan “File diterima” hanya setelah `complete` valid. | Tampilkan “File siap disimpan”, Simpan dan Selesai. Pertahankan tautan untuk percobaan simpan ulang. | Selesai melepaskan Blob. Kirim lagi kembali ke Idle dengan room baru. |
| 8 · Error / Cancelled | Hentikan pengiriman, tampilkan penyebab dan Buat ruang baru. | Buang data parsial, tampilkan penyebab dan Masukkan kode baru. | Error untuk kegagalan teknis. Cancelled untuk Cancel atau Decline. |

Timeout protokol `hello` adalah 5 detik sejak channel terbuka. Beri waktu 120 detik untuk mencocokkan kode setelah kedua `hello` dan 120 detik lagi untuk keputusan receiver sejak `meta`. Timer lokal memakai jam monotonic. Completed berarti data lengkap tersedia di browser penerima. Browser tidak memberi bukti bahwa pengguna telah menyimpan file ke disk.

## 5. Functional Requirements

| ID | Prioritas | Requirement | Acceptance criteria |
|---|---|---|---|
| FR-01 | P0 | Pilih satu file | Picker dan drop menerima 1 file termasuk 0 byte. Tolak >1 file atau >512 MiB sebelum `create`. |
| FR-02 | P0 | Buat room | Setiap room aktif punya kode unik yang cocok dengan `^[0-9]{6}$`, termasuk nol di depan. QR dan teks memuat kode yang sama. |
| FR-03 | P0 | Join | Scan QR dan input manual mencapai `joined` untuk kode valid. Input salah format menghasilkan 0 request join. Dari 20 join simultan hanya satu receiver masuk. |
| FR-04 | P0 | Verifikasi peer | Kedua layar menunjukkan kode verifikasi identik pada pasangan sah. Sebelum Lanjut, 0 pesan `meta` dan 0 chunk. |
| FR-05 | P0 | Approval | Tepat satu keputusan berlaku. Sebelum Accept, setelah Decline dan setelah timeout approval, jumlah byte file yang dikirim tetap 0. |
| FR-06 | P0 | Batas receiver | Ukuran maksimum + 1 byte menghentikan sesi sebelum pembacaan isi. Receiver juga menolak metadata di atas batasnya sendiri. |
| FR-07 | P0 | Chunk dan backpressure | Untuk ukuran S, jumlah pesan biner = ceil(S/16384). Tidak ada pembacaan baru saat writer menunggu drain. Uji antrean di bagian 7.4 lulus. |
| FR-08 | P0 | Telemetry | Perbarui UI setiap 500 ms saat foreground. Progress monoton, angka terbatas, ETA kosong jika laju nol. Tampilkan 100% hanya saat Completed. |
| FR-09 | P0 | Cancel | Cancel lokal tersedia sejak Waiting hingga sebelum Completed. Pada tab aktif, hentikan penjadwalan chunk dalam 250 ms. Peer berhenti dalam 2 detik di LAN uji tanpa backlog atau melalui timeout bila sinyal hilang. |
| FR-10 | P0 | Penyelesaian | Receiver hanya menawarkan Simpan setelah `fin` cocok. Sender tidak masuk Completed bila `complete` hilang. File hasil uji identik byte demi byte. |
| FR-11 | P0 | Isolasi dan cleanup | Pesan lintas room tidak diteruskan. Room kedaluwarsa dibersihkan dalam 5 detik setelah deadline. Retry memakai objek koneksi dan room baru. |
| FR-12 | P0 | Pemulihan kegagalan | Setiap kondisi bagian 8 menghasilkan satu terminal state atau pemulihan eksplisit dalam batas waktu yang ditetapkan. |
| FR-13 | P1 | Aksesibilitas dan kemudahan | Alur manual selesai dengan keyboard, fokus terlihat, status diumumkan saat state berubah, tombol Salin memiliki fallback seleksi teks. |
| FR-14 | P1 | Diagnostik lokal | Ekspor manual JSON berisi durasi, byte, tipe candidate dan kode hasil. Uji memastikan 0 IP, SDP, nama file, kode room atau token di ekspor. |

## 6. Non-Functional Requirements

| ID | Area | Target wajib dan metode verifikasi |
|---|---|---|
| NFR-01 | Privasi dan transport | HTTPS/WSS di produksi, DataChannel SCTP melalui DTLS. Verifikasi transport DTLS connected dan fingerprint SDP di sesi uji. Inspeksi trafik aplikasi dan log dengan file penanda harus menemukan 0 payload file dan 0 nama file di server. Dilarang menyimpan isi, metadata file, kode, IP, SDP atau ICE ke log, disk, analytics, database maupun cache aplikasi. |
| NFR-02 | Handshake | Pada LAN uji, p95 ≤3 detik dari `joined` sender hingga `hello` peer valid. Pada dua jaringan dengan direct path teruji, p95 ≤8 detik. Kegagalan koneksi ditampilkan ≤21 detik pada tab aktif. Pisahkan waktu interaksi manusia. |
| NFR-03 | RAM sender | Untuk 500 MiB dan 512 MiB dari file disk, peak tambahan JS heap ≤32 MiB dan RSS renderer sender ≤128 MiB di Chrome desktop terisolasi. Setelah pemanasan 10%, selisih median RSS pada rentang 80–90% terhadap 10–20% ≤32 MiB. Sampling dan baseline di bagian 9. |
| NFR-04 | RAM receiver | Pada perangkat referensi, 3 transfer berurutan di batas profil tanpa reload, crash atau tab eviction. Referensi aplikasi ke chunk dan object URL kembali nol setelah Selesai. Ukur peak termasuk pembuatan Blob. Kebutuhan RAM receiver bertambah terhadap ukuran file. |
| NFR-05 | Kompatibilitas | Uji Chrome dan Firefox desktop, Safari macOS dan Safari iOS pada versi stable saat pengujian. Catat versi OS dan browser persis. Seluruh alur P0, termasuk penyimpanan manual, lulus pada matriks bagian 9. |
| NFR-06 | VPS | Satu VPS 1 vCPU, RAM 512 MiB, swap mati, proxy TLS dan Go. Pada 100 room berpasangan simultan, RSS Go ≤128 MiB, total memori host terpakai ≤400 MiB, p95 create/join round trip ≤300 ms dari klien RTT ≤50 ms, 0 OOM. |
| NFR-07 | Keandalan | LAN terkendali, 30/30 sesi berhasil join hingga selesai. Jalur lintas jaringan yang sudah terbukti direct, ≥29/30 sesi berhasil. Semua file yang dinyatakan selesai harus lolos checksum eksternal. Satu mismatch memblokir rilis. |

**Model kepercayaan.** Pengguna mempercayai origin aplikasi dan layanan signaling. Enam digit hanya untuk menemukan room. Kode pendek dapat ditebak. DTLS melindungi transport tetapi tidak mengenali identitas manusia. Sebelum membuka metadata, cocokkan kode verifikasi yang berasal dari fingerprint kedua endpoint melalui tatap muka atau panggilan yang sudah dipercaya. Hentikan bila pengguna tidak mengenali pihak lain. Mekanisme ini tidak melindungi dari JavaScript origin yang sudah disusupi atau file berbahaya.

**Kontrol aplikasi.** Layani aset dan QR dari origin sendiri. Terapkan CSP dengan `default-src 'self'`, `connect-src` terbatas origin HTTPS dan endpoint WSS aplikasi, `img-src 'self' data: blob:`, `object-src 'none'`, `base-uri 'none'` dan `frame-ancestors 'none'`. Terapkan `Referrer-Policy: no-referrer`. Matikan access log sensitif dan core dump. Jangan meminta kamera, mikrofon, atau izin kontak. Jangan menampilkan preview HTML atau menjalankan file.

## 7. Technical Architecture & Protocol Specification

### 7.1 Komponen dan tanggung jawab

| Modul | Implementasi dan batas tanggung jawab |
|---|---|
| `web/ui` | Vite + TypeScript strict + Tailwind CSS. Render state, input file, QR dengan paket `qrcode` lokal, tombol Simpan dan pesan error. QR berisi `https://<origin>/#join=042731`. Baca fragment sekali, hapus dengan `history.replaceState`, lalu minta pengguna menekan Gabung. |
| `web/session` | Reducer untuk state bagian 4, timer, cancellation dan ID generasi sesi. Abaikan callback generasi lama. UI hanya memanggil aksi reducer. |
| `web/transport` | Adapter WebSocket dan RTCPeerConnection, serialisasi SDP/ICE, satu DataChannel, event open/close/error, statistik lokal. |
| `web/transfer` | Codec v1, validasi metadata, pembaca File.slice, writer berbatas, receiver Blob, penghitung byte dan estimasi laju. Injeksi clock dan channel palsu untuk unit test. |
| `cmd/signaling` dan `internal/room` | Go `net/http` + `gorilla/websocket`. Satu proses, registry in-memory dan routing berdasarkan socket. Tidak ada database atau penyimpanan durable. Restart menghapus room. |
| Infrastruktur | Reverse proxy TLS melayani bundle statis dan upgrade `/ws`. Gunakan `stun:stun.l.google.com:19302` melalui konfigurasi client. Tanpa relay MVP. `/healthz` untuk liveness dan metrik agregat privat tanpa label per sesi. |

Server menyimpan state sementara selama pairing. Jalankan satu replika. Penambahan replika memerlukan routing yang memastikan kedua socket mencapai registry yang sama. Tidak ada endpoint HTTP untuk upload atau download file.

### 7.2 Urutan sukses

```mermaid
sequenceDiagram
    participant S as Sender
    participant G as Go Signaling
    participant T as Google STUN
    participant R as Receiver
    S->>G: WSS create
    G-->>S: created (code, ttlSec)
    S-->>R: QR atau kode melalui pengguna
    R->>G: WSS join (code)
    G-->>R: joined (receiver)
    G-->>S: joined (sender)
    S->>G: offer (SDP)
    G->>R: offer
    R->>G: answer (SDP)
    G->>S: answer
    par Gathering sender
        S->>T: STUN binding
        T-->>S: Alamat terpetakan
        S->>G: ice-candidate
        G->>R: ice-candidate
    and Gathering receiver
        R->>T: STUN binding
        T-->>R: Alamat terpetakan
        R->>G: ice-candidate
        G->>S: ice-candidate
    end
    S->>R: ICE checks, DTLS dan SCTP
    R-->>S: DataChannel open
    S->>R: hello
    R->>S: hello
    S->>G: ready
    R->>G: ready
    G-->>S: detached
    G-->>R: detached
    Note over S,R: Pengguna mencocokkan kode verifikasi
    S->>R: meta
    alt Accept
        R->>S: accept
        loop Selama ada byte
            S->>R: Binary chunk hingga 16384 byte
            R-->>S: progress berkala
        end
        S->>R: fin
        R->>S: complete setelah Blob siap
        S->>R: ack
    else Decline
        R->>S: decline
    end
```

Trickle ICE dapat berjalan paralel dengan SDP. Diagram menunjukkan satu kemungkinan urutan. Candidate host dapat berhasil meski STUN tidak merespons. Jangan menunggu gathering selesai untuk mengirim SDP.

### 7.3 Kontrak WebSocket v1

Endpoint `wss://<origin>/ws`. Satu frame aplikasi berupa satu pesan JSON UTF-8, maksimum 64 KiB setelah decoding pesan, tanpa kompresi WebSocket. Semua pesan memakai `v:1` dan `type`. Contoh di bawah memakai satu objek per baris. Nilai SDP dan candidate disingkat untuk dokumentasi, implementasi mengirim string mentah dari browser.

```jsonl
{"v":1,"type":"create"}
{"v":1,"type":"created","code":"042731","ttlSec":300}
{"v":1,"type":"join","code":"042731"}
{"v":1,"type":"joined","role":"receiver"}
{"v":1,"type":"joined","role":"sender"}
{"v":1,"type":"offer","sdp":"v=0\r\n..."}
{"v":1,"type":"answer","sdp":"v=0\r\n..."}
{"v":1,"type":"ice-candidate","candidate":{"candidate":"candidate:...","sdpMid":"0","sdpMLineIndex":0}}
{"v":1,"type":"ice-candidate","candidate":null}
{"v":1,"type":"ready"}
{"v":1,"type":"detached"}
{"v":1,"type":"error","code":"ROOM_UNAVAILABLE"}
{"v":1,"type":"peer-left","reason":"disconnect"}
```

| Pesan | Arah dan validasi | Efek |
|---|---|---|
| `create` / `created` | Socket bebas → server → sender. Tidak ada parameter create. | Alokasikan kode enam digit dengan `crypto/rand.Int` dalam [0, 1000000), pad kiri, ulangi bila bentrok. |
| `join` / `joined` | Socket bebas → server dengan string enam digit ASCII. Server menetapkan role masing-masing. | Klaim slot secara atomik. Antrekan `joined` ke receiver sebelum mengaktifkan offer sender. |
| `offer` / `answer` | Sender → server → receiver, lalu arah sebaliknya. `sdp` string 1–49.152 byte UTF-8. | Satu offer dan satu answer per room. Turunkan tipe RTCSessionDescription dari `type`. Tolak renegosiasi dan arah salah. |
| `ice-candidate` | Dua arah via server setelah SDP lokal masing-masing dikirim. Objek RTCIceCandidateInit, string candidate ≤2.048 byte, minimal satu dari `sdpMid` string ≤64 byte atau `sdpMLineIndex` integer 0–65535 tidak null. `usernameFragment` opsional string ≤256 byte atau null. | Teruskan hanya ke pasangan. String kosong menandai akhir generasi. Objek null berarti gathering selesai, panggil `addIceCandidate(null)` setelah remote SDP siap. |
| `ready` / `detached` | Setiap peer → server sekali setelah menerima `hello` valid. Server → keduanya setelah dua ready. | Lepas room dan tutup WSS secara normal setelah write selesai. Transfer berlanjut lewat channel. |
| `error` | Server → pengirim request. `code` enum di bawah. | Tampilkan terjemahan lokal, hentikan upaya tersebut dan tutup socket. |
| `peer-left` | Server → peer tersisa, `reason` bernilai `disconnect` atau `timeout`. | Hapus room. Jika channel sudah bertukar hello, gunakan kesehatan channel sebagai sumber status. |

Server menolak versi lain, field asing, JSON ganda, frame biner dan pesan di luar urutan. Kode error adalah `BAD_MESSAGE`, `UNSUPPORTED_VERSION`, `INVALID_STATE`, `ROOM_UNAVAILABLE`, `ROOM_FULL`, `ROOM_EXPIRED`, `RATE_LIMITED` dan `SERVER_BUSY`. Untuk kode tidak terdaftar atau sudah dihapus gunakan `ROOM_UNAVAILABLE`. Kirim `ROOM_EXPIRED` ke pembuat yang masih menunggu. Tutup dengan 1008 untuk pelanggaran kebijakan, 1009 untuk oversize, 1013 untuk overload, 1000 untuk selesai normal. Jika close mendahului JSON, petakan close code ke pesan lokal.

**Urutan client.** Receiver memasang `ondatachannel` sebelum menerapkan offer. Sender membuat channel sebelum `createOffer()`. Panggil `setLocalDescription` sebelum mengirim offer/answer. Tahan candidate lokal sampai SDP lokal masuk antrean WSS. Serialkan handler async, buffer maksimal 128 candidate remote sampai `setRemoteDescription` berhasil, lalu drain FIFO. Hentikan sesi jika antrean penuh atau penerapan SDP/ICE gagal. Jangan mengambil target room dari pesan relay.

### 7.4 Kontrak RTCDataChannel v1

Satu channel `beam-v1`, `ordered: true`, `negotiated: false`, tanpa `maxRetransmits` atau `maxPacketLifeTime`. Kedua sisi menetapkan `binaryType = "arraybuffer"`. Tolak channel tambahan. Saat open pastikan `pc.sctp.maxMessageSize` mendukung 16.384 byte. Jika batas efektif lebih kecil, hentikan dengan `UNSUPPORTED_CHANNEL`. Kontrol berupa string JSON ≤4 KiB UTF-8. Pesan biner hanya berisi byte file, tanpa header. Satu sesi hanya membawa satu file sehingga urutan channel menjadi urutan chunk.

```jsonl
{"v":1,"type":"hello","role":"sender","maxBytes":536870912}
{"v":1,"type":"hello","role":"receiver","maxBytes":67108864}
{"v":1,"type":"meta","name":"foto.jpg","size":20000,"mime":"image/jpeg","chunkSize":16384}
{"v":1,"type":"accept"}
{"v":1,"type":"decline","reason":"USER_DECLINED"}
{"v":1,"type":"progress","bytes":16384}
{"v":1,"type":"fin","bytes":20000,"chunks":2}
{"v":1,"type":"complete","bytes":20000,"chunks":2}
{"v":1,"type":"ack"}
{"v":1,"type":"cancel","reason":"USER_CANCELLED"}
{"v":1,"type":"error","code":"SIZE_MISMATCH"}
```

| Pesan | Aturan pemrosesan |
|---|---|
| `hello` | Kirim sekali saat open. Role harus berlawanan, maxBytes integer positif ≤536870912. Hentikan dengan `TOO_LARGE` bila file melebihi batas efektif. |
| `meta` | Hanya sender setelah verifikasi. Nama dasar 1–255 byte UTF-8, tanpa separator path, karakter kontrol, penanda bidi, `.` atau `..` sebagai nama utuh. Normalisasi NFC, ganti karakter ilegal, fallback `download.bin`. MIME ≤127 karakter ASCII, fallback `application/octet-stream`. Render dengan textContent. Size integer 0 hingga batas efektif, chunkSize tepat 16384. |
| `accept` / `decline` | Hanya receiver setelah metadata valid. Kunci kedua tombol pada klik pertama. Decline menutup sesi dengan `USER_DECLINED`. |
| Binary | Hanya sender setelah accept. Panjang wajib `min(16384, size - received)` dan >0. Validasi sebelum menyimpan. Untuk 20.000 byte, terima 16.384 lalu 3.616 byte. |
| `progress` | Receiver mengirim byte kumulatif tiap 500 ms jika berubah dan saat chunk terakhir. Sender menolak regresi atau nilai melebihi byte yang sudah diantrekan. |
| `fin` / `complete` / `ack` | Sender mengantrekan fin setelah chunk terakhir. Receiver memeriksa bytes = size = received, chunks = jumlah aktual = ceil(size/16384), lalu membuat Blob octet-stream dan memeriksa Blob.size. Setelah object URL siap, kirim complete. Sender memvalidasi kedua angka, mengirim ack lalu menutup channel secara normal. Receiver menunggu ack maksimal 5 detik sebelum menutup transport. Pertahankan hasil valid bila ack hilang. |
| `cancel` / `error` | Kedua arah sebelum terminal state. Cancel hanya `USER_CANCELLED`. Error v1 mencakup `PROTOCOL_ERROR`, `TOO_LARGE`, `SIZE_MISMATCH`, `READ_FAILED`, `BUFFER_FAILED` dan `TIMEOUT`. Hentikan tanpa membalas error dengan error. |

Semua angka byte dan jumlah chunk harus safe integer nonnegatif. Tolak pesan tak dikenal, tipe keliru, duplikasi keputusan atau data di luar tahap dengan `PROTOCOL_ERROR`. Untuk file kosong kirim `fin` dengan dua angka nol segera setelah Accept.

**Verifikasi pasangan.** Ambil fingerprint SHA-256 dari SDP efektif untuk media data pada kedua sisi, dengan fallback ke session level. Hilangkan separator, decode menjadi 32 byte per fingerprint. Hitung SHA-256 atas penggabungan UTF-8 `beam-v1`, fingerprint sender, lalu fingerprint receiver. Tampilkan 8 digit hex pertama dalam dua grup 4 digit. Gagalkan sesi bila fingerprint tidak tersedia atau ambigu. Kode ini berbeda dari kode room dan tidak menghitung hash file.

**Backpressure.** Satu writer mengatur semua send lokal. Tetapkan HIGH = 1.048.576 dan LOW = 262.144 byte. Set `bufferedAmountLowThreshold = LOW` sebelum transfer. Sisakan 4.096 byte untuk satu pesan terminal. Jangan menggunakan `bufferedAmount` sebagai bukti penerimaan.

```text
offset = 0
while offset < file.size:
    n = min(16384, file.size - offset)
    if dc.bufferedAmount + n > HIGH - 4096:
        await waitUntilLowOrAbort(dc, signal, 30s)
    assertOpenAndActive()
    part = await file.slice(offset, offset + n).arrayBuffer()
    assertOpenAndActive()
    require part.byteLength == n
    dc.send(part)
    offset += n
    releaseReference(part)
    every 32 chunks: yieldToEventLoop()
sendControl(fin, offset, ceil(offset / 16384))
```

Pasang listener `bufferedamountlow`, `close`, `error` dan abort sebelum memeriksa ulang `bufferedAmount <= LOW` agar event tidak terlewat. Lepas seluruh listener dan timer saat Promise selesai. Jika `send` melempar exception, jangan naikkan offset. Hentikan dengan `BUFFER_FAILED`. Maksimal satu pembacaan aktif, tanpa base64 atau pembacaan seluruh file. Receiver menampung ArrayBuffer dalam daftar, membentuk Blob sekali, lalu membuang daftar. Hindari penggabungan buffer berulang.

**Telemetry.** Receiver memakai byte valid lokal, sender memakai laporan receiver terakhir. Hitung laju dari selisih byte selama jendela 3 detik dibagi durasi aktual dengan `performance.now()`. Tampilkan MB/s dua desimal dan ETA = ceil(sisa byte / byte per detik). Sebelum dua sampel, saat laju nol, atau ketika menunggu konfirmasi, tampilkan “—” untuk ETA. Progress = min(99, floor(100 × bytes / size)) hingga Completed. File kosong langsung berpindah dari 0 ke 100 setelah konfirmasi.

### 7.5 Lifecycle, concurrency dan cleanup

1. Simpan `map[code]*Room` di bawah mutex. Room memuat pointer kedua socket, fase, deadline dan flag ready. Gunakan identitas objek room saat cleanup agar timer lama tidak menghapus room baru yang kebetulan berkode sama. Satu socket hanya boleh terikat satu room.
2. `WAITING` berlaku 300 detik sejak create. Periksa deadline di dalam lock saat join. `PAIRED` maksimal 30 detik sejak join, idle 25 detik tanpa signaling valid. Ping/pong tidak memperpanjang keduanya. Sweep setiap 5 detik. Kirim ping tiap 10 detik dan putuskan bila tanpa pong 25 detik. Socket yang belum create/join ditutup setelah 10 detik.
3. Saat disconnect terdeteksi sebelum detach, hapus room secara atomik, beri tahu peer tersisa, lalu tutup socket. Dua ready menghapus room tanpa `peer-left`. Setelah pertukaran hello valid, putusnya signaling tidak membatalkan transfer. Deadline WSS tidak membatasi panjang transfer.
4. Satu read pump dan satu write pump per socket. Batasi antrean keluar 32 pesan atau 128 KiB, mana yang tercapai dulu. Write deadline 5 detik. Putuskan slow consumer tanpa menahan lock saat I/O. Batasi 256 socket dan 128 room aktif. Tolak kelebihan kapasitas dengan `SERVER_BUSY`.
5. Validasi Origin terhadap allowlist produksi. Batasi per IP per menit dengan token bucket create 10, join 30, burst masing-masing 5 dan 10. Batasi candidate 128 per peer per sesi. Gunakan hanya IP dari proxy tepercaya, hapus entri limiter setelah 10 menit idle, batasi 4.096 entri. Uji dampak shared NAT.
6. Di client, cleanup idempoten membatalkan read lanjutan, timer dan listener, menutup WSS, channel dan peer connection, serta menghapus data parsial. Cancel mencoba mengirim kontrol sebelum close tanpa menunggu drain tak terbatas. Revoke object URL hanya saat Selesai, reset, atau halaman dilepas. Jangan revoke tepat setelah klik Simpan.

## 8. Edge Cases & Failure Handling

| Kondisi | Deteksi dan tindakan sistem | Hasil UI dan pemulihan |
|---|---|---|
| Tab ditutup mendadak | Sebelum channel siap, proses disconnect atau heartbeat WSS. Setelahnya gunakan close/error channel atau timeout tanpa kemajuan 30 detik saat transfer. Jangan mengandalkan unload. | “Perangkat lain terputus.” Hapus data parsial dan tawarkan sesi baru. |
| Symmetric NAT, firewall ketat, STUN gagal | Jika ICE failed atau channel belum open dalam 20 detik, tutup peer connection. Jangan menyimpulkan tipe NAT hanya dari timeout. | “Koneksi langsung gagal. Coba Wi-Fi lain atau jaringan yang sama.” Tidak ada fallback upload. |
| Room penuh | Join ketiga menerima ROOM_FULL tanpa SDP atau candidate pasangan. | “Ruang sudah terisi.” Dua peer pertama tetap aktif. |
| Kode invalid atau expired | Tolak format salah secara lokal. Kode tak ditemukan menerima ROOM_UNAVAILABLE. Countdown sender berakhir saat TTL habis. | “Kode salah atau kedaluwarsa.” Sender membuat kode baru. |
| Mobile kehabisan RAM | Tolak file di atas profil saat hello dan cek ulang saat meta. Jika Blob gagal, kirim BUFFER_FAILED. OS dapat mematikan tab tanpa exception. | Sebutkan batas aktual dan sarankan desktop. Jika tab mati, peer mendeteksi lewat timeout. |
| Peer salah atau kode verifikasi berbeda | Sender membatalkan sebelum meta. Jangan mengganti receiver di room yang sama. | “Pasangan tidak cocok.” Buat kode baru. |
| Decline, Cancel, atau tanpa jawaban | Decline dan Cancel menghentikan writer. Setelah 120 detik tanpa verifikasi atau keputusan, kirim TIMEOUT. | Tampilkan alasan spesifik. Abaikan callback terlambat setelah terminal state. |
| Wi-Fi berpindah, layar terkunci, tab masuk background | Saat ICE disconnected, jeda pembacaan baru maksimal 10 detik. Lanjutkan hanya bila channel yang sama pulih. Saat foreground kembali, evaluasi deadline yang terlewat. | Tampilkan “Menghubungkan kembali” dan anjuran menjaga tab aktif. Jika gagal, mulai dari awal. |
| WSS terputus atau server restart | Sebelum hello valid, gagalkan pairing bila channel belum terbuka. Jika channel sudah terbuka, beri sisa waktu hello. Setelah hello, lanjutkan P2P. | Tampilkan retry hanya pada sesi yang gagal. |
| File berubah, tidak dapat dibaca, chunk salah, fin prematur | Tangkap kegagalan File.slice/arrayBuffer, cek panjang dan counter, batalkan pada pelanggaran pertama. | READ_FAILED atau SIZE_MISMATCH. Jangan tampilkan tautan unduh parsial. |
| Drain macet, progress berhenti, complete hilang | Hentikan setelah 30 detik tanpa drain yang ditunggu, tanpa byte baru pada receiver, tanpa kenaikan progress sender, atau tanpa complete setelah fin. Saat fin terkirim gunakan timer complete saja di sender. | “Penerimaan belum terkonfirmasi.” Jika receiver sudah memiliki Blob lengkap, tetap izinkan Simpan. |
| Disk penuh atau unduhan diblokir | Simpan memerlukan tindakan pengguna. Sediakan tautan Blob yang dapat diklik ulang dan petunjuk Save to Files pada iOS. | Jangan klaim sukses penulisan disk. Hasil tetap tersedia hingga pengguna menutup sesi. |
| Cancel berpapasan dengan complete | Terminal state lokal pertama berlaku. Byte yang sudah masuk transport dapat tiba setelah Cancel. Receiver yang sudah selesai tidak menghapus file valid karena Cancel terlambat. | Sender yang membatalkan tidak mendapat jaminan penghapusan salinan peer. |

## 9. Testing & Engineering Benchmarks

### 9.1 Matriks verifikasi

| ID | Cakupan | Prosedur dan kriteria lulus |
|---|---|---|
| T-01 | FR-01, 06, 07, 10 | Vitest dengan ukuran 0, 1, 16.383, 16.384, 16.385, 20.000 byte, 64 dan 512 MiB serta masing-masing batas + 1 byte. Uji fungsi pemotongan dengan sumber sintetis. Counter, urutan dan penolakan sesuai kontrak. |
| T-02 | FR-02, 03, 11 | `go test -race ./...` dengan fake clock, RNG collision, kode berawalan nol, 20 join paralel, dua disconnect serentak, expiry saat join dan timer usang. Ulang 100 kali tanpa race atau slot ganda. |
| T-03 | FR-04, 05, 12 | Dua browser dengan fingerprint cocok dan fixture berbeda. Simulasikan Decline, timeout, klik ganda, binary sebelum Accept, malformed JSON dan candidate lebih awal. Pastikan tidak ada payload sebelum izin dan tidak ada metadata sebelum verifikasi. |
| T-04 | FR-07, 08, 09 | Fake channel memaksa HIGH, crossing LOW sebelum listener selesai, close saat menunggu, Cancel saat read dan exception send. Pantau queue ≤HIGH, read aktif ≤1, offset tidak melompat, listener tersisa 0. Uji laju 2.000.000 byte/detik dengan sisa 6.000.000 byte menghasilkan 2,00 MB/s dan ETA 3 detik. |
| T-05 | FR-01–12, NFR-05 | Playwright dua browser context untuk regression Chromium/Firefox. Uji manual dua arah Chrome Windows ↔ Firefox Linux, Chrome Windows ↔ Safari iOS, Firefox Linux ↔ Safari macOS, Chrome macOS ↔ Firefox Linux. Tiap pasangan menguji QR atau manual sesuai perangkat, Accept, Decline, Cancel, Simpan dan checksum. Safari asli wajib diuji. |
| T-06 | NFR-01, FR-11 | Gunakan nama file dan pola byte penanda. Periksa frame WSS yang didekode di client, request HTTP, log proxy, log Go dan storage origin. Uji Origin asing, rate limit, oversize, data lintas room dan nama berisi HTML. Tidak ada kebocoran atau eksekusi HTML. |
| T-07 | NFR-02, 07 | Otomasikan 30 sesi per profil A dan B masing-masing dengan file 10 MiB. Catat semua percobaan termasuk kegagalan. Uji profil C dan D terpisah. |
| T-08 | NFR-03, 04 | Tiga pengulangan per ukuran 500 dan 512 MiB pada desktop, 64 MiB pada mobile. Ulang tanpa reload. Catat heap, RSS, waktu perakitan Blob, crash dan cleanup. |
| T-09 | NFR-06 | Generator WSS eksternal menambah 10 room/detik hingga 100 pasangan, bertukar SDP fixture dan 10 candidate tiap peer, tahan 10 detik, lalu ready dan detach. Ulang 15 menit. Izinkan IP generator melewati limiter per IP hanya pada staging terisolasi. Uji limiter produksi terpisah. |
| T-10 | FR-09, 10, 12 | Putus jaringan pada 10%, 50%, 99% dan setelah fin. Restart Go sebelum serta sesudah detach. Hilangkan complete pada test double. Verifikasi state dan batas waktu di bagian 8, tanpa sukses palsu. |
| T-11 | FR-13, 14 | Jika P1 dirilis, uji keyboard, screen reader, clipboard ditolak dan pemindaian ekspor dengan daftar penanda sensitif. |

### 9.2 Profil jaringan dan integritas lintas OS

| Profil | Kondisi uji | Interpretasi |
|---|---|---|
| A | LAN kabel atau Wi-Fi stabil, RTT ≤10 ms, tanpa loss buatan | Baseline handshake, throughput dan memori. |
| B | Dua ISP berbeda dengan direct path yang diuji sebelum batch, RTT ≤100 ms, uplink sender ≥20 Mbps | Ukur keberhasilan dan variasi lintas NAT. Jangan mengeluarkan run gagal dari batch. |
| C | Wi-Fi rumah ↔ data seluler nyata, minimal 5 sesi per arah | Laporkan hasil apa adanya, termasuk kegagalan ICE dan dampak background. |
| D | Firewall lab memblokir seluruh jalur direct antar-peer tetapi mengizinkan WSS, tanpa TURN | 5/5 sesi berakhir dengan pesan koneksi gagal dalam batas NFR-02. |
| E | Jalur direct dengan pembatasan 10 Mbps, RTT 100 ms dan packet loss 1% | Uji 3 transfer 10 MiB. Catat laju, puncak queue, stall dan checksum. Tidak boleh terjadi queue tak terbatas atau korupsi. |

Buat fixture acak sekali per ukuran, catat panjang dan SHA-256 sumber. Transfer file yang sama melalui profil A, B dan C sejauh jalur tersedia. Hitung hash dari hasil yang benar-benar disimpan. Pada iOS, pindahkan hasil dari Files lewat kabel ke mesin verifikasi tanpa konversi media. Bandingkan 64 digit hex setelah normalisasi huruf. Jika berbeda, simpan ID run, ukuran dan tahap kegagalan, blokir rilis dan reproduksi dengan fixture yang sama. SHA-256 ini dijalankan oleh penguji di luar aplikasi MVP.

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\fixture.bin
```

```bash
# Linux
sha256sum fixture.bin
# macOS
shasum -a 256 fixture.bin
```

### 9.3 Pengukuran dan bukti portofolio

- **Setup** — Rekam commit, build production, model perangkat, RAM, OS, versi browser, profil jaringan dan waktu uji. Pakai proses browser bersih, satu tab per perangkat, tanpa extension. Jangan menjalankan kedua endpoint dalam renderer yang sama untuk benchmark RAM.
- **Timing** — Gunakan timestamp monotonic lokal sender untuk joined, channel open, hello valid, accept diterima, send pertama, fin dan complete diterima. Jangan mengurangi timestamp dari perangkat berbeda. Hitung p50/p95 dengan nearest rank dari run sukses dan tampilkan n sukses serta n gagal di sampingnya.
- **Reliability** — Connection rate = hello valid / joined. Completion rate = complete valid / accept diterima. End-to-end rate = complete valid / joined untuk batch otomatis yang selalu menerima. Jika penyebut nol, tampilkan N/A. Laporkan pembatalan manual terpisah.
- **Goodput** — Ukuran file dalam MB desimal dibagi detik dari accept diterima sampai complete diterima. Catat p50, p95, total durasi menunggu drain, peak bufferedAmount dan jenis candidate pair terpilih melalui getStats jika tersedia. Jangan mengekspor alamat. Pada LAN 100 Mbps target investigasi p50 ≥5 MB/s untuk 500 MiB. Jelaskan bottleneck bila lebih rendah.
- **Memori** — Baseline median 10 detik setelah file dipilih sebelum Accept. Sampel heap via Chrome DevTools Protocol dan RSS PID renderer dari OS tiap 500 ms sampai 10 detik setelah cleanup. Laporkan peak dikurangi baseline dan kurva terhadap persen byte. Gunakan profiler platform untuk Safari/Firefox, catat metrik yang tidak tersedia tanpa mengisinya dengan nol.
- **Server** — Sampel RSS, MemAvailable, CPU, goroutine, file descriptor, koneksi dan room tiap detik. Hitung memori host dari MemTotal dikurangi MemAvailable. Setelah beban berhenti, tunggu 60 detik. Room dan socket aktif harus nol, goroutine kembali dalam rentang baseline + 10. Bandingkan byte signaling per sesi untuk 10 dan 500 MiB guna menunjukkan pemisahan jalur data.
- **Artefak** — Simpan hasil anonim di `bench/results.csv`, prosedur dan spesifikasi perangkat di `bench/README.md`, grafik goodput, RSS dan keberhasilan per profil di `docs/benchmarks.md`. Gunakan ID run acak lokal, tanpa kode room. Sertakan satu analisis kegagalan NAT dan satu perbandingan sebelum/sesudah tuning HIGH/LOW dengan fixture dan jaringan identik.

**Gate rilis.** Jalankan T-01 sampai T-10 dan semua skenario P0. Lampirkan hasil per pasangan browser, hitungan checksum cocok/total dan kegagalan terbuka. Jika perangkat fisik belum tersedia, tandai kombinasi tersebut “belum diuji” dan tahan klaim dukungannya. Jika ambang RAM gagal, turunkan batas profil yang terdampak dan ulangi pengujian. Perubahan yang menghilangkan dukungan desktop 500 MiB memerlukan revisi target sebelum rilis.

## 10. Execution Milestones — 4 Minggu

Asumsi 20 hari kerja. Siapkan akses perangkat Safari fisik, dua jaringan, domain HTTPS dan VPS sejak minggu pertama. Kerjakan P1 hanya setelah P0 stabil.

| Minggu | Alokasi dan urutan kerja | Deliverable konkret | Exit criteria |
|---|---|---|---|
| 1 · Pairing dan signaling | H1 scaffold Vite/Go, CI dan fixture protokol. H2–3 registry, socket pumps, TTL dan limiter. H4 layar create/join, QR. H5 staging TLS dan race test. | URL staging, dua tab dapat pairing, kontrak JSON dan test Go. | FR-02, 03 dan bagian server FR-11 lulus T-02. Peer ketiga ditolak dan room dibersihkan. |
| 2 · Koneksi dan izin | H6–7 SDP, trickle ICE, channel dan detach. H8 hello, kode verifikasi dan batas perangkat. H9 meta, approval dan timeout. H10 alur vertikal file kecil di LAN serta dua ISP. | Transfer 20.000 byte dengan fin/complete/ack, bukti checksum, satu pengujian awal Safari. | T-03 lulus. Decline mengirim 0 byte file. Restart signaling setelah detach tidak memutus transfer. |
| 3 · Transfer besar dan UX | H11–12 writer, backpressure, receiver Blob dan Simpan. H13 telemetry dan Cancel. H14 fault injection, cleanup. H15 profiling awal 500 MiB dan 64 MiB mobile. | Transfer engine, suite Vitest dan Playwright, log benchmark awal, daftar bug berdasarkan prioritas. | T-01, T-04 dan T-10 lulus. Satu run 500 MiB desktop cocok hash dan peak queue sesuai batas. |
| 4 · Verifikasi dan rilis | H16 matriks browser fisik. H17 batch jaringan dan checksum. H18 load test, audit privasi dan RAM. H19 perbaikan serta pengujian ulang. H20 keputusan rilis dan publikasi dokumentasi portofolio. | Release candidate, matriks dukungan, CSV anonim, grafik, runbook deploy/rollback dan catatan keterbatasan STUN. | Semua gate bagian 9 terpenuhi untuk tag v1.0. Jika gagal, pertahankan status release candidate dan dokumentasikan blocker. |

**Runbook ringkas.** Deploy bundle dan server dari tag yang sama. Verifikasi health check, pairing dua tab dan transfer fixture kecil. Untuk rollback, hentikan create baru, tunggu room aktif selesai atau kedaluwarsa, lalu kembalikan kedua komponen ke tag terakhir yang lulus smoke test. Sesi yang sudah detached tidak memerlukan server untuk menyelesaikan transfer.

### Referensi teknis

- [W3C WebRTC 1.0](https://www.w3.org/TR/webrtc/) — RTCPeerConnection, RTCDataChannel, bufferedAmount, batas pesan dan statistik.
- [RFC 8831 — WebRTC Data Channels](https://www.rfc-editor.org/rfc/rfc8831.html) — SCTP melalui DTLS, reliabilitas, urutan dan ukuran pesan.
- [RFC 8445 — Interactive Connectivity Establishment](https://www.rfc-editor.org/rfc/rfc8445.html) — candidate, connectivity checks dan batas jalur tanpa relay.
