# Phase 8A — Menjaga transfer tetap andal

Bayangkan Anda mengirim file 20.000 byte. Browser pengirim sudah menerima semua byte dari kode JavaScript. Bolehkah layar menunjukkan 100%? Penerima mungkin baru memeriksa 16.384 byte. Untuk mengikuti perbedaannya, buka `client/src/transfer/engine.ts` dan cari `queued`, `confirmed`, lalu `prepareDownload`.

## Dari persetujuan ke potongan pertama

1. Di `client/src/transport/handshake.ts`, kedua pihak bertukar `hello`. Pengirim mencocokkan kode verifikasi sebelum mengirim metadata. Penerima harus menyetujui file. Server Go hanya membantu signaling.
2. Di `client/src/app/roomDriver.ts`, callback `onAccepted` mengubah fase dari `waiting_approval` ke `transferring`. Setiap persetujuan membuat satu objek `FileTransfer`.
3. `start()` memeriksa ukuran, batas yang disepakati dan kondisi channel. Pengirim menjalankan `sendFile()`. Penerima menunggu event pesan di channel yang sama.

**Chunking** membagi file menjadi potongan. Padanan sederhana di Python adalah membaca file secara bertahap.

```python
with open("contoh.bin", "rb") as f:
    while data := f.read(16384):
        print(len(data))
```

Untuk contoh tadi hasilnya 16384 dan 3616. Di TypeScript, potongan kedua dibaca seperti ini.

```ts
const part = await file.slice(16384, 20000).arrayBuffer()
```

Seperti slicing Python, batas kanan tidak ikut. `ArrayBuffer` menyimpan byte di memori. Setiap potongan menjadi satu pesan biner pada DataChannel yang andal dan terurut. File kosong langsung menuju `fin` ketika koneksi siap.

## Mengapa pengirim kadang berhenti membaca?

**Buffer** adalah tempat penyimpanan sementara. `bufferedAmount` mengukur byte yang masih mengantre di browser lokal. Nilainya bisa nol saat penerima belum memproses pesan.

**Backpressure** berarti memperlambat pemasok data saat antrean hampir penuh. Lihat `client/src/transfer/writer.ts` dan konstanta di `client/src/config/protocol.ts`.

- HIGH sebesar 1.048.576 byte. Cadangan kontrol 4.096 byte menyisakan 1.044.480 byte untuk data.
- Jika antrean awal kosong dan jaringan belum mengurasnya, 63 potongan penuh memakai 1.032.192 byte. Potongan ke-64 akan melewati batas data. `needsDrain()` menunda pembacaan berikutnya.
- `bufferedAmountLowThreshold` ditetapkan ke LOW sebesar 262.144 byte. Saat antrean turun sampai ambang itu, browser memicu `bufferedamountlow`.

**Event listener** adalah fungsi yang dipanggil saat suatu kejadian terjadi. `waitUntilLow()` memasang listener lalu memeriksa ulang antrean. Langkah kedua menangani kasus saat antrean sudah turun sebelum listener terpasang. Saat penantian berakhir, `finish()` melepas listener dan timer, termasuk saat channel ditutup, terjadi error, atau pengguna membatalkan.

Seperti `asyncio` di Python, `async` memungkinkan fungsi memakai `await` untuk menunggu hasil sambil memberi kesempatan pekerjaan lain berjalan. Selama menunggu drain, kode tidak berulang kali membaca ukuran antrean. Selama menunggu disk, pengguna bisa menekan Batal. Karena itu mesin memeriksa sesi lagi setelah membaca. Operasi baca yang telanjur berjalan bisa selesai, tetapi hasilnya diabaikan. Setiap 32 chunk, timer nol juga memberi kesempatan browser memproses event lain.

## Memori dan umur unduhan

Pengirim membaca satu potongan per operasi. Penerima memeriksa panjang setiap potongan sebelum menambahkannya ke daftar `parts`. Batas efektif mengikuti nilai terkecil yang disepakati kedua peer, dengan batas absolut 512 MiB. Profil mobile atau perangkat tak dikenal memakai 64 MiB. Batas tepat diterima, satu byte lebih ditolak. Pilih batas rendah bila RAM terbatas.

Setelah `fin` valid, penerima membuat satu Blob dan mengosongkan daftar. Saat membuat Blob, browser bisa memakai memori untuk kedua bentuk data sekaligus. Menghapus referensi memungkinkan memori dipakai kembali ketika browser melakukan garbage collection. Waktunya tidak pasti.

`URL.createObjectURL()` membuat alamat lokal untuk Blob. Jika pengiriman `complete` gagal, mesin mencabut URL yang belum diberikan ke pengguna. Setelah berhasil, `client/src/app/controller.ts` mempertahankan URL untuk Simpan berulang kali. Selesai, reset atau meninggalkan halaman melepaskannya melalui `releaseDownload()`.

## Membaca progres dan perubahan keadaan

`client/src/transfer/metrics.ts` menghitung laju dari selisih byte selama jendela tiga detik memakai waktu aktual. Tambahan 2.000.000 byte dalam satu detik berarti 2,00 MB/s. Jika tersisa 6.000.000 byte, ETA tiga detik. ETA kosong ketika laju belum tersedia atau pengirim menunggu konfirmasi.

Penerima melaporkan byte valid yang berubah setiap 500 ms dan segera setelah chunk terakhir. Pengirim memakai laporan itu. Pada contoh tadi 16.384 dari 20.000 menghasilkan 81% setelah pembulatan ke bawah. Mesin tetap mengambil sampel ketika data berhenti agar laju bisa turun ke nol. Metrik identik tidak memicu render ulang. Tampilan maksimum 99% selama transfer.

| Peristiwa | Akibat |
| --- | --- |
| Pengirim berhasil mengantrekan semua chunk | Kirim `fin` berisi jumlah byte dan chunk. Tunggu `complete`. |
| Penerima memeriksa `fin`, ukuran Blob dan berhasil mengantrekan `complete` | File siap disimpan. Tunggu `ack` maksimal 5 detik sebelum menutup transport. Unduhan tetap valid bila `ack` hilang. |
| Pengirim memvalidasi `complete` dan berhasil mengantrekan `ack` | Pengirim masuk `completed`. Penyimpanan ke disk tetap keputusan penerima. |
| ICE sementara terputus | Tunda pembacaan dan `fin`. Lanjut hanya bila channel yang sama pulih sebelum 10 detik dan tenggat lain masih berlaku. |
| Channel tertutup sebelum selesai atau ICE gagal | Masuk `error` dan buang data parsial. |
| Batal sebelum selesai | Masuk `cancelled`. Byte yang sudah diantrekan masih bisa tiba. |

**Timeout** membatasi waktu menunggu. Mesin memberi waktu 30 detik untuk drain, kemajuan byte penerima atau kenaikan laporan pengirim. Setelah `fin`, laporan progres tidak menambah waktu tunggu 30 detik untuk `complete`. Jika habis, pengirim menerima `UNCONFIRMED_RECEIPT`. Timer tab latar bisa terlambat. Mesin membandingkan jam monotonic dengan tenggat ketika tab aktif lagi.

`stop()` aman dipanggil berulang kali. Ia membatalkan penantian, membersihkan timer dan membuang potongan parsial. Saat mencoba lagi, `client/src/session/reducer.ts` menaikkan `generationId`. RoomDriver memeriksa generasi dan identitas koneksi supaya callback lama tidak mengubah sesi baru. Buat ruang baru, verifikasi dan minta persetujuan lagi. Offset kembali nol.

## Latihan Chrome DevTools

Dari akar proyek, jalankan `Set-Location server` lalu `go run ./cmd/server` di PowerShell. Di terminal kedua jalankan perintah berikut.

```powershell
Set-Location client
npm.cmd ci
npm.cmd test
$env:VITE_MOCK_MODE = 'false'
npm.cmd run dev
```

Buka alamat Vite di dua tab. Pilih file, gabung dengan kode ruang, cocokkan kode verifikasi lalu terima file. Buka DevTools dengan F12. Di Sources gunakan Ctrl+P untuk mencari file.

1. **Bandingkan angka.** Pasang logpoint di `updateMetrics` dengan ekspresi `this.queued, this.confirmed, this.options.writer.channel.bufferedAmount`. Coba file beberapa MiB. Kapan angka pertama lebih besar dari angka kedua?
2. **Amati drain.** Pasang breakpoint di `waitUntilLow`. Periksa `channel.bufferedAmount` setelah inisialisasi variabel. Segera lanjutkan dengan F8 agar waktu debugging tidak memicu timeout. Jika koneksi lokal terlalu cepat, jalankan `node --test --test-name-pattern="Penerima lambat" tests/transfer.test.mjs` dari client untuk simulasi deterministik.
3. **Uji kegagalan.** Tutup tab penerima saat transfer besar berlangsung. Periksa fase pengirim. Ulangi dengan ruang baru dan pasang breakpoint di `file.slice`. Pastikan `this.queued` pertama bernilai nol.
4. **Periksa memori.** Di Memory ambil heap snapshot sebelum transfer dan sesudah Selesai. Periksa referensi ke `ArrayBuffer` melalui Retainers. Pasang breakpoint di `releaseDownload` dan pastikan klik Simpan dua kali tidak mencabut URL. Heap JavaScript hanya menunjukkan sebagian memori browser.
