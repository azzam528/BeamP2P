# Phase 7A — Mengirim satu file melalui WebRTC

## 1. Tujuan

Phase 6 berakhir di `RoomDriver.startHandshake()`. Ketika penerima menyetujui file, callback `onAccepted` hanya menjalankan `APPROVAL_ACCEPTED`. Phase 7A melanjutkannya dengan `ENTER_TRANSFERRING`, pembacaan file, pengiriman, validasi, dan `ENTER_COMPLETED`. Pengirim mengetahui bahwa file lengkap tersedia di browser penerima. Hanya pengguna yang memutuskan kapan menyimpannya ke disk.

Ikuti contoh file berukuran 20.000 byte sepanjang panduan. Pertanyaan penting saat debugging adalah berapa byte yang **masuk antrean**, berapa yang **diterima**, dan apakah **hasil sudah siap disimpan**.

## 2. Data biner

Setiap byte punya nilai 0 sampai 255. Dua byte bernilai 0 dan 255 harus tiba sebagai dua byte yang sama. Mengubahnya menjadi teks "0,255" mengubah panjang dan isi. BeamP2P memakai string JSON untuk perintah seperti `accept` dan mengirim isi file sebagai pesan biner mentah tanpa header atau Base64.

## 3. ArrayBuffer

`ArrayBuffer` menyimpan blok byte. Properti `byteLength` mengukur panjangnya. Untuk melihat angka di dalamnya, gunakan sebuah tampilan seperti `new Uint8Array(part)`. Tampilan itu memakai memori yang sama. Dalam Python konsep yang dekat adalah `memoryview` atas `bytearray`.

Kedua peer memasang `binaryType = 'arraybuffer'` agar event pesan biner langsung memberikan buffer yang dapat diperiksa secara sinkron.

## 4. Blob

`Blob` mewakili kumpulan byte yang isinya tetap. `File` adalah Blob dengan atribut tambahan seperti nama dan waktu perubahan. Di sisi penerima, Blob dibangun sekali setelah validasi. Tipe hasil selalu `application/octet-stream`. Nilai MIME di metadata hanya keterangan dari pengirim.

`URL.createObjectURL(blob)` memberi alamat lokal sementara untuk mengakses Blob. Tautan itu bergantung pada browser yang membuatnya. Jangan mengirim tautan tersebut melalui signaling.

## 5. File.slice

`file.slice(0, 16384)` memilih byte dengan indeks 0 sampai 16.383. Batas kanan tidak ikut, sama seperti `data[0:16384]` di Python. Hasilnya Blob kecil. Memanggil `.arrayBuffer()` membaca bagian itu secara asinkron. Browser dapat menangani klik Batal selama pembacaan berlangsung.

## 6. Chunking

Chunk adalah satu potongan file yang dikirim sebagai satu pesan. Untuk contoh kita ada dua pesan.

| Urutan | Awal | Akhir eksklusif | Panjang | Total setelah diterima |
| --- | ---: | ---: | ---: | ---: |
| 1 | 0 | 16.384 | 16.384 | 16.384 |
| 2 | 16.384 | 20.000 | 3.616 | 20.000 |

Jumlah pesan adalah `Math.ceil(size / 16384)`. File kosong menghasilkan nol pesan biner. File 32.768 byte menghasilkan tepat dua pesan tanpa tambahan pesan kosong.

## 7. Mengapa 16 KiB

Protokol v1 menetapkan 16 × 1.024 byte per pesan penuh. Kedua sisi dapat menghitung panjang berikutnya tanpa mengirim nomor atau header tambahan. WebRTC memeriksa batas ukuran pesan SCTP saat channel terbuka. Dengan satu channel andal dan terurut, penerima menyimpan potongan menurut urutan event. Ukuran tetap juga membatasi jumlah byte yang dibaca dalam satu operasi pengirim.

## 8. Backpressure

Disk bisa memasok byte lebih cepat daripada jaringan mengirimnya. Backpressure berarti memperlambat pembacaan ketika antrean lokal terlalu besar.

1. Tetapkan HIGH sebesar 1.048.576 byte dan LOW sebesar 262.144 byte.
2. Sisakan 4.096 byte untuk kontrol. Batas antrean data menjadi 1.044.480 byte.
3. Jika antrean ditambah panjang berikutnya melebihi batas data, tunggu sebelum membaca.
4. Pasang listener drain, close, error, dan abort. Periksa ulang posisi antrean untuk menangani penurunan yang terjadi saat memasang listener.
5. Lanjutkan ketika antrean mencapai LOW atau kurang. Batalkan penantian jika macet 30 detik. Bersihkan timer dan listener pada semua jalur keluar.

## 9. Arti bufferedAmount

`bufferedAmount` mengukur byte yang masih menunggu dikirim oleh browser lokal. Nilai nol bisa terjadi sebelum aplikasi penerima memproses pesan. Misalnya, pengirim sudah mengantrekan 20.000 byte dan antrean sudah kosong, tetapi laporan terakhir penerima baru 16.384. Progress pengirim masih 81%.

## 10. Cara pengirim bekerja

1. Controller menyimpan objek File asli di `sourceFile` dan ringkasannya di state.
2. Kedua peer menyepakati batas efektif lewat `hello`. Pengirim memverifikasi pasangan, mengirim metadata, lalu menunggu persetujuan.
3. Setelah `accept`, mesin mencocokkan ukuran File dengan metadata dan batas efektif.
4. `sendFile` memeriksa sesi, kesehatan channel, status ICE dan kapasitas antrean.
5. Baca satu potongan, tunggu hasilnya, lalu periksa lagi sesi dan panjang hasil baca. Hanya satu operasi baca berjalan.
6. Panggil writer. Naikkan posisi hanya sesudah `send` berhasil. Setiap 32 chunk, beri kesempatan kepada event lain melalui timer nol milidetik.
7. Kirim `fin` dan tunggu `complete`. Menambah posisi lokal tidak menaikkan progress tampilan.

## 11. Cara penerima bekerja

1. Sebelum Accept, handshake menolak biner. Setelahnya hanya peran receiver yang boleh menerima biner.
2. Hitung panjang wajib dari sisa byte. Tolak potongan kosong, terlalu panjang, terlalu pendek, atau tambahan sesudah file penuh.
3. Masukkan referensi ArrayBuffer ke `parts`. Cara ini menghindari penyalinan semua byte lama setiap kali ada data baru.
4. Sesudah `fin` valid, bangun Blob dan kosongkan daftar. Periksa ulang ukuran Blob, lalu buat URL.
5. Kirim `complete` dan berikan `ReceivedFileReady` kepada reducer. Simpan nama yang sudah dibersihkan oleh validator metadata.

RAM penerima bertambah mengikuti ukuran file. Saat membangun Blob, browser mungkin memerlukan memori untuk buffer lama dan hasil sekaligus. Profil perangkat mengurangi risiko, tetapi sistem operasi tetap bisa menutup tab.

## 12. Progress

Penerima memakai total byte yang lolos validasi. Setiap 500 ms, jika total berubah, ia mengirim `progress` kumulatif. Potongan terakhir memicu laporan segera. Pengirim memakai angka dari laporan terakhir dan menolak duplikasi, regresi, atau angka di atas `queued`.

`computeDisplayPercent` membulatkan ke bawah dan membatasi hasil pada 99% selama transfer. File kosong tetap 0% sampai selesai. State `completed` menghasilkan 100%. UI dapat menggunakan `awaitingConfirmation` untuk menunjukkan waktu tunggu sesudah `fin`.

## 13. Kecepatan dan ETA

`TransferRate.sample` menyimpan pasangan waktu monotonic dan jumlah byte kumulatif selama tiga detik terakhir. Pengukuran memakai selisih waktu aktual karena interval bisa terlambat.

1. Ambil selisih byte antara sampel terbaru dan tertua dalam jendela.
2. Kalikan dengan 1.000 lalu bagi dengan selisih milidetik. Hasilnya byte per detik.
3. Bagi sisa byte dengan laju tersebut dan bulatkan ke atas untuk ETA dalam detik.
4. Tanpa dua waktu berbeda atau tanpa kemajuan, laju dan ETA bernilai `null`. Saat menunggu konfirmasi, ETA juga `null`.

Contoh kenaikan 2.000.000 byte selama satu detik dengan sisa 6.000.000 byte menghasilkan 2,00 MB/s dan ETA 3 detik. `formatSpeedMb` memakai MB desimal. KiB untuk ukuran potongan memakai kelipatan 1.024.

## 14. fin, complete dan ack

1. Pengirim mengirim `{"v":1,"type":"fin","bytes":20000,"chunks":2}`.
2. Penerima membandingkan kedua angka dengan metadata, total lokal dan panjang daftar. Setelah Blob dan URL siap, ia mengirim `{"v":1,"type":"complete","bytes":20000,"chunks":2}`.
3. Pengirim memeriksa angka dan tahap, mengirim `{"v":1,"type":"ack"}`, lalu memulai penutupan normal.
4. Penerima menutup transport saat ack tiba atau setelah lima detik. URL yang valid tetap tersedia meskipun ack hilang.
5. Jika complete hilang, pengirim gagal setelah 30 detik sejak fin. Laporan progress lanjutan tidak memperpanjang batas ini.

## 15. Pembatalan dan pembersihan

`cancel` menghentikan loop dan mencoba memberi tahu peer. Error dari peer mengakhiri sesi tanpa balasan error. `AbortController` membangunkan penantian drain. Pembacaan Blob yang terlanjur berjalan bisa selesai belakangan. Pemeriksaan setelah `await` mencegah hasil lama dikirim. `TimerBag.clearAll()` menghentikan timer dan daftar potongan parsial dikosongkan.

Saat ICE terputus sementara, pembacaan baru berhenti maksimal sepuluh detik. Pemulihan memerlukan channel yang sama dan terbuka. Saat tab kembali aktif, controller memeriksa deadline. Sebelum fin, pengirim mengawasi kenaikan laporan progress dan penerima mengawasi kedatangan byte baru, masing-masing selama 30 detik.

Retry membuat ruang, koneksi, dan mesin baru dari posisi nol. Controller boleh mempertahankan pilihan File saat retry. Pada penerima, Selesai atau reset melepaskan URL lewat `releaseDownload`. Ketika halaman dilepas, `pagehide` juga membersihkan hasil. Klik Simpan boleh diulang sebelum itu.

## 16. Peta kode

Semua jalur berikut relatif terhadap `client/src`.

| File | Tanggung jawab |
| --- | --- |
| `app/controller.ts` | Memegang File asli, menghubungkan tombol, mengelola masa hidup URL |
| `app/roomDriver.ts` | Menghubungkan signaling, handshake, transfer, dan aksi reducer |
| `transport/webrtc.ts` | Negosiasi, satu channel, event ICE dan penutupan |
| `transport/handshake.ts` | Pemilik onmessage, verifikasi, metadata, keputusan, dan penerusan frame |
| `transfer/dcProtocol.ts`, `transfer/metadata.ts` | Pembuat dan validator kontrol, sanitasi nama |
| `transfer/writer.ts` | Satu jalur send serta penantian drain |
| `transfer/engine.ts` | Loop baca, validasi potongan, Blob, konfirmasi dan pembatalan |
| `transfer/metrics.ts` | Jendela laju, ETA, format dan persentase |
| `session/types.ts`, `session/reducer.ts`, `session/timers.ts` | Kontrak state, transisi dan timer |
| `config/protocol.ts`, `config/deviceProfile.ts` | Konstanta protokol dan batas profil |

## 17. Urutan eksekusi lintas file

1. `BeamAppController.handlePickFiles` menyimpan File. `handleCreateRoom` atau `handleJoinRoom` memanggil `RoomDriver.start`.
2. Pesan joined memicu `startWebRtc`. `WebRtcSession.attachDataChannel` memasang event open.
3. `onChannelOpen` menjalankan `startHandshake`. Sesudah hello, signaling bisa terlepas. Verifikasi fingerprint dan keputusan pengguna berlangsung melalui alur Phase 6.
4. `PeerHandshakeSession.acceptFile` di receiver dan `handleApprovalResponse` di sender memanggil `onAccepted`.
5. RoomDriver mengirim aksi persetujuan dan `ENTER_TRANSFERRING`, lalu menjalankan `FileTransfer.start`.
6. `sendFile` menggunakan `ChannelWriter.send`. Pada peer lawan, handler yang sama meneruskan event lewat `onTransferData` ke `FileTransfer.receive`.
7. Timer memicu `updateMetrics` dan aksi `UPDATE_TRANSFER`. Setelah validasi fin, `prepareDownload` menyediakan hasil. Masing-masing peer memicu `ENTER_COMPLETED` saat syarat lokal terpenuhi.
8. `RoomDriver.stop` membersihkan transport. Controller tetap mengelola URL sampai pengguna selesai.

## 18. Membaca potongan kode baris demi baris

### A. Kapasitas di `writer.ts`

```ts
needsDrain(length: number): boolean {
  // Antrean lokal harus menyisakan ruang untuk cancel atau error.
  return this.channel.bufferedAmount + length > HIGH_WATERMARK_BYTES - CONTROL_RESERVE_BYTES;
}
```

1. Parameter `length` bertipe angka. Hasil fungsi bertipe boolean.
2. Komentar menjelaskan tujuan cadangan kontrol.
3. Tambahkan panjang berikutnya sebelum membandingkan. Jika sama persis dengan batas, potongan masih boleh masuk.
4. Kurung kurawal menutup metode.

### B. Membaca di `engine.ts`

```ts
let part: ArrayBuffer;
try {
  part = await file.slice(this.queued, this.queued + length).arrayBuffer();
} catch {
  return this.fail('READ_FAILED');
}
if (!this.checkActive()) return;
if (part.byteLength !== length) return this.fail('READ_FAILED');
```

1. Deklarasikan variabel lokal untuk satu potongan.
2. Mulai blok yang menangani kegagalan.
3. Pilih rentang setengah terbuka dan tunggu byte tersedia. Selama menunggu, JavaScript dapat menjalankan callback lain.
4. Tangkap kegagalan membaca, misalnya file asal sudah berubah.
5. Hentikan sesi dan keluar dari fungsi.
6. Akhiri blok penanganan kegagalan.
7. Periksa ulang sesi karena pengguna mungkin sudah membatalkan.
8. Tolak pembacaan pendek sebelum writer dipanggil.

### C. Kepemilikan buffer di `prepareDownload`

```ts
const blob = new Blob(this.parts, { type: mime });
this.parts.length = 0;
if (blob.size !== metadata.size) return this.fail('SIZE_MISMATCH');
downloadUrl = URL.createObjectURL(blob);
```

1. Bentuk Blob dari semua bagian yang sudah berurutan.
2. Lepaskan referensi aplikasi ke setiap potongan. Browser menentukan waktu pengumpulan memori.
3. Hentikan proses bila ukuran hasil salah.
4. Terbitkan URL lokal hanya untuk hasil yang lolos.

## 19. Perbandingan dengan Python

```python
with open("fixture.bin", "rb") as source:
    while part := source.read(16384):
        print(len(part))
```

Python menggeser posisi file secara otomatis setelah `read`. BeamP2P menyimpan posisi `queued` secara eksplisit dan menggesernya sesudah send berhasil. `await` di TypeScript mirip `await` di dalam `async def`. `parts.push(data)` mirip `parts.append(data)`. Membentuk Blob sekali mirip menggabungkan daftar Python sekali dengan `b"".join(parts)`.

## 20. Pengujian manual di Windows PowerShell

Mulai dari akar repositori. Gunakan dua terminal berbeda.

1. Jalankan signaling pada terminal pertama.

```powershell
Set-Location server
go run ./cmd/server
```

2. Di terminal kedua, jalankan client dengan mode nyata.

```powershell
Set-Location client
npm.cmd ci
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
$env:VITE_MOCK_MODE = 'false'
npm.cmd run dev
```

3. Di terminal ketiga, buat file contoh di direktori sementara baru.

```powershell
$folder = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))
$source = Join-Path $folder.FullName 'fixture.bin'
[byte[]]$bytes = 0..19999 | ForEach-Object { $_ % 251 }
[IO.File]::WriteAllBytes($source, $bytes)
$source
Get-FileHash -Algorithm SHA256 -LiteralPath $source
```

4. Buka dua tab di `http://127.0.0.1:5173`. Pilih file pada pengirim, buat ruang, dan masukkan kode di penerima. Cocokkan kode verifikasi kedua layar sebelum melanjutkan.
5. Uji Tolak terlebih dahulu. Buat ruang baru dan pilih Terima. Amati panjang 16.384 dan 3.616 di breakpoint. Hindari berhenti lebih dari batas waktu.
6. Sebelum UI unduhan terintegrasi, periksa `state.receivedFile` pada breakpoint controller ketika fase completed. Setelah UI tersedia, klik Simpan secara manual dan pilih nama hasil yang berbeda. Bandingkan hash file yang benar-benar disimpan.

```powershell
$result = Read-Host 'Jalur lengkap file hasil unduhan'
(Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash -eq (Get-FileHash -LiteralPath $result -Algorithm SHA256).Hash
```

7. Hasil harus `True`. Ulangi dengan file kosong dan file lebih besar. Uji pembatalan, simpan ulang, lalu Selesai. Catat versi browser dan OS untuk setiap percobaan.

## 21. Breakpoint Chrome DevTools

Buka Sources saat menjalankan Vite. Gunakan Ctrl+P untuk menemukan nama file.

1. `handshake.ts` pada `this.callbacks.onAccepted(this.writer)` untuk melihat tahap approved.
2. `engine.ts` pada `file.slice` untuk memeriksa `this.queued` dan `length`.
3. `writer.ts` pada `check()` di `waitUntilLow` untuk membandingkan bufferedAmount dengan LOW.
4. `engine.ts` pada `this.parts.push(data)` untuk memeriksa panjang potongan sebelum penghitung berubah.
5. `prepareDownload` pada `URL.createObjectURL` untuk memeriksa ukuran Blob dan daftar yang sudah kosong.
6. `controller.ts` pada `this.state = sessionReducer(prev, action)`. Gunakan kondisi `action.type === 'ENTER_COMPLETED'`, lalu tekan F10 untuk melihat state baru.

Gunakan data sintetis. Hindari mencatat metadata pribadi, SDP, kode ruang, atau isi file ke console.

## 22. Lima latihan

1. Prediksi panjang setiap chunk untuk 16.385 dan 49.152 byte. Verifikasi dengan breakpoint.
2. Hitung nilai maksimum bufferedAmount yang masih mengizinkan satu chunk penuh. Uji batas itu dan batas ditambah satu di fake channel.
3. Tambahkan kasus pada `client/tests/transfer.test.mjs` yang mengirim progress di atas jumlah byte yang baru diantrekan sebelum fin. Periksa `PROTOCOL_ERROR`.
4. Hentikan kemajuan pada detik kedua dan catat kapan laju kembali menjadi `null` menggunakan fake clock.
5. Simulasikan ack hilang, tunggu lima detik, lalu coba baca URL sebelum dan setelah `releaseDownload`. Jelaskan perbedaan umur koneksi dan umur Blob.
