# Panduan Belajar Phase 6B — Handshake, Verifikasi Pasangan, dan Persetujuan File di BeamP2P

Dokumen ini menjelaskan seluruh implementasi frontend **Phase 6B** di proyek BeamP2P dengan bahasa Indonesia yang ramah untuk pemula TypeScript yang sudah memahami dasar Python.

---

## 1. Penjelasan Sederhana Phase 6B

Pada Phase 5, dua tab browser berhasil membuka jalur langsung **WebRTC DataChannel** bernama `beam-v1`. Namun, jalur itu baru saja terbuka—kedua browser belum saling memperkenalkan diri, belum memastikan bahwa mereka terhubung ke perangkat yang benar, dan belum meminta izin sebelum mengirim informasi file.

Di **Phase 6B**, aplikasi melakukan 4 hal utama setelah `onChannelOpen`:

1. **Bertukar `hello`** untuk saling mengetahui peran (`sender`/`receiver`) dan batas ukuran file perangkat.
2. **Melepas server signaling (`ready` / `detached`)** agar server Go tidak lagi dibutuhkan dan tidak memutus jalur P2P.
3. **Menampilkan kode verifikasi DTLS** dari *fingerprint* sertifikat WebRTC kedua sisi agar pengguna bisa mencocokkan kedua layar.
4. **Mengirim metadata file (`meta`) dan menunggu keputusan `accept` / `decline`** dari penerima—tanpa mengirim isi (byte) file terlebih dahulu.

> **Batas penting Phase 6B:** Saat penerima menekan **Terima**, aplikasi berhenti pada status **"File diterima untuk ditransfer. File telah disetujui. Transfer file akan tersedia pada fase berikutnya."** Tidak ada pengiriman chunk file, progress palsu, atau simulasi selesai.

---

## 2. Apa itu Handshake?

**Handshake** ("jabat tangan") adalah percakapan awal singkat antar dua perangkat setelah saluran komunikasi terbuka. Tujuannya menyamakan aturan sebelum bertukar data utama.

Di BeamP2P, *handshake* berupa pertukaran pesan JSON `hello`:

```json
{"v":1,"type":"hello","role":"sender","maxBytes":536870912}
{"v":1,"type":"hello","role":"receiver","maxBytes":67108864}
```

Aturan *handshake* di BeamP2P:

1. Dikirim tepat satu kali saat `DataChannel` terbuka.
2. Versi protokol (`v`) harus `1`.
3. Peran kedua perangkat harus berlawanan (`sender` bertemu `receiver`).
4. `maxBytes` harus integer positif aman di rentang `1` hingga `536.870.912` (512 MiB).
5. Batas efektif sesi adalah `min(batasSender, batasReceiver)`.
6. Batas waktu menunggu `hello` dari pasangan adalah **5 detik**.

---

## 3. Apa itu Fingerprint?

Saat dua browser membuat koneksi WebRTC, keduanya mengamankan DataChannel menggunakan enkripsi **DTLS** (*Datagram Transport Layer Security*). Setiap browser memiliki sertifikat kriptografi sementara, dan **fingerprint** adalah ringkasan (hash SHA-256) sepanjang 32 byte dari sertifikat tersebut.

Di dalam teks SDP hasil negosiasi, bentuknya terlihat seperti ini:

```text
a=fingerprint:sha-256 AA:BB:CC:DD:...:F0:01
```

Fingerprint ibarat **sidik jari digital** dari kunci enkripsi sesi saat ini—bukan nama file, bukan alamat IP, dan bukan hash file.

---

## 4. Mengapa Verifikasi Manusia Diperlukan?

Enkripsi DTLS melindungi data dari penyadap di jalan, tetapi **tidak otomatis tahu siapa manusia di ujung sana**. Kode ruang 6 digit hanya punya 1.000.000 kemungkinan sehingga mudah ditebak orang lain secara kebetulan atau sengaja.

Dengan menghitung kode verifikasi dari fingerprint kedua perangkat:

- Jika Anda benar-benar tersambung langsung ke teman Anda, kedua layar menampilkan **8 digit hex yang persis sama** (misalnya `8F3A · C19D`).
- Jika ada pihak asing yang menyusup di tengah (*man-in-the-middle*), fingerprint akan berbeda sehingga kode di kedua layar **tidak cocok**.
- Karena metadata file (`meta`) baru dikirim setelah pengirim menekan **"Kode cocok, lanjut"**, nama file pun tidak bocor ke pihak asing.

---

## 5. Perbedaan Kode Ruang vs Kode Verifikasi

| Aspek | Kode Ruang | Kode Verifikasi DTLS |
| --- | --- | --- |
| Contoh tampilan | `042 731` | `8F3A · C19D` |
| Format | 6 digit angka ASCII | 8 digit heksadesimal (`XXXX · XXXX`) |
| Dibuat oleh | Server signaling Go | Browser masing-masing (Web Crypto API) |
| Sumber nilai | Angka acak (`crypto/rand`) | `SHA-256("beam-v1" \|\| senderFp32 \|\| receiverFp32)` |
| Lewat server signaling? | Ya | **Tidak pernah** |
| Fungsi | Menemukan ruang yang sama | Memastikan kedua browser tidak disusupi |

---

## 6. Apa itu Metadata File?

**Metadata** adalah keterangan ringkas tentang file—**bukan isi byte file tersebut**.

Contoh pesan `meta` di BeamP2P:

```json
{
  "v": 1,
  "type": "meta",
  "name": "foto.jpg",
  "size": 20000,
  "mime": "image/jpeg",
  "chunkSize": 16384
}
```

Semua aturan keamanan metadata:

1. Hanya dikirim melalui `RTCDataChannel` (tidak pernah lewat WebSocket signaling).
2. Nama file dinormalisasi NFC, dibersihkan dari separator path (`/`, `\`), karakter kontrol, serta penanda arah teks bidi Unicode. Nilai `.` dan `..` diganti `download.bin`.
3. Tipe MIME diperlakukan sebagai **klaim yang belum dipercaya**, tidak dipakai untuk menjalankan atau mempratinjau isi file.
4. Seluruh teks dirender dengan `textContent` (aman dari injeksi HTML/XSS).
5. Ukuran `0` byte (file kosong) sah, sedangkan `size > effectiveMaxBytes` langsung ditolak dengan `TOO_LARGE`.

---

## 7. Tanggung Jawab WebSocket vs DataChannel

| Jalur | Tugas Utama | Apakah Aktif Setelah `detached`? |
| --- | --- | --- |
| **WebSocket (Signaling)** | `create`, `created`, `join`, `joined`, relay SDP/ICE, lalu `ready` dan `detached` | **Tidak** — sengaja ditutup bersih |
| **RTCDataChannel (`beam-v1`)** | `hello`, `meta`, `accept`, `decline`, `cancel`, `error` (dan chunk file di fase berikutnya) | **Ya** — tetap hidup langsung antar browser |

Pemisahan ini membuat **penutupan normal atau bahkan restart server signaling** setelah pertukaran `hello` tidak menjatuhkan koneksi P2P yang sehat.

---

## 8. Alur Eksekusi Nyata dari `onChannelOpen`

1. `WebRtcSession` mendeteksi event `channel.onopen`, memeriksa `pc.sctp.maxMessageSize` (harus mendukung `16384` byte), lalu memanggil `callbacks.onChannelOpen(channel)`.
2. `RoomDriver` menyimpan referensi `this.dataChannel` lalu memanggil `startHandshake(...)` untuk membuat instance `PeerHandshakeSession`.
3. `PeerHandshakeSession.start()` melakukan:
   - Validasi konfigurasi channel (`beam-v1`, `ordered: true`, bukan `negotiated: true`, tanpa `maxRetransmits`/`maxPacketLifeTime`).
   - Mengatur `channel.binaryType = 'arraybuffer'`.
   - Memasang listener `channel.onmessage`.
   - Mengirim pesan `hello` lokal tepat satu kali.
   - Menyalakan timer **5 detik** (`HELLO_TIMEOUT_MS`).
4. Saat `hello` valid dari pasangan tiba:
   - Validasi versi `1`, peran berlawanan, dan `maxBytes` aman.
   - Menghitung `effectiveMaxBytes = Math.min(localMaxBytes, remote.maxBytes)`.
   - Pada `sender`, bila `selectedFile.size > effectiveMaxBytes`, langsung kirim `error: 'TOO_LARGE'` dan hentikan sesi **sebelum membaca isi file**.
   - Memanggil `onHelloComplete()` → `RoomDriver` mengirim `{"v":1,"type":"ready"}` melalui WebSocket.
5. `PeerHandshakeSession` memanggil `computeVerificationCode(...)` secara asinkron menggunakan **Web Crypto API** (`crypto.subtle.digest`).
6. Saat kode verifikasi siap, timer **120 detik** (`VERIFY_TIMEOUT_MS`) aktif dan `RoomDriver` mengirim aksi `ENTER_HANDSHAKING` ke reducer agar UI menampilkan **"Cocokkan kode verifikasi."**
7. Secara paralel di jalur signaling, saat server Go membalas `{"v":1,"type":"detached"}`, `RoomDriver` menutup WebSocket saja (`closeSignalingOnly()`). `RTCPeerConnection` dan `RTCDataChannel` tetap hidup.
8. Setelah pengguna sender menekan **"Kode cocok, lanjut"**, `confirmVerification()` mengirim `meta` lewat DataChannel, menyalakan timer **120 detik** (`APPROVAL_TIMEOUT_MS`), dan mengubah UI ke **"Menunggu persetujuan penerima."**
9. Receiver menerima `meta`, memvalidasi ukuran terhadap `effectiveMaxBytes`, menampilkan nama aman, ukuran, tipe yang diklaim, peringatan file asing, serta tombol **Terima** dan **Tolak**.
10. Receiver memilih satu keputusan (tombol langsung dikunci):
    - **Terima**: mengirim `{"v":1,"type":"accept"}`, kedua sisi menampilkan **"File diterima untuk ditransfer."** dan `"File telah disetujui. Transfer file akan tersedia pada fase berikutnya."`
    - **Tolak**: mengirim `{"v":1,"type":"decline","reason":"USER_DECLINED"}`, kedua sisi menutup sesi secara bersih dengan judul **"File ditolak"**.

---

## 9. Ringkasan Alur Sender vs Receiver

| Tahap | Sender | Receiver |
| --- | --- | --- |
| Channel terbuka | Mengirim `hello` (peran `sender`) | Mengirim `hello` (peran `receiver`) |
| Setelah `hello` valid | Cek `file.size <= effectiveMaxBytes`, kirim `ready` ke WS | Kirim `ready` ke WS |
| Verifikasi | Tampilkan kode, tombol **"Kode cocok, lanjut"** & **"Tidak cocok"** | Tampilkan kode & **"Menunggu konfirmasi pengirim."** |
| Setelah konfirmasi | Mengirim `meta` lewat DataChannel, tunggu persetujuan | Menerima `meta`, validasi ulang ukuran, tampilkan tombol **Terima** / **Tolak** |
| Setelah **Terima** | Tampilkan **"File diterima untuk ditransfer."** | Tampilkan **"File diterima untuk ditransfer."** |
| Setelah **Tolak** | Tutup sesi, tampilkan **"File ditolak"** | Tutup sesi, tampilkan **"File ditolak"** |

---

## 10. File dan Fungsi Penting

| File | Fungsi / Kelas Utama | Peran |
| --- | --- | --- |
| `client/src/transfer/metadata.ts` | `sanitizeFilename()`, `sanitizeMimeType()` | Sanitasi nama file (termasuk bidi & batas 255 byte UTF-8) dan MIME fallback |
| `client/src/transfer/dcProtocol.ts` | `parseDcControlMessage()`, `serializeDcMessage()`, `createDcMessage` | Validasi ketat JSON kontrol ≤4 KiB UTF-8 |
| `client/src/transport/verification.ts` | `extractEffectiveSha256Fingerprint()`, `decodeSha256Fingerprint()`, `computeVerificationCode()` | Perhitungan kode verifikasi DTLS memakai Web Crypto API |
| `client/src/transport/handshake.ts` | `PeerHandshakeSession`, `isSupportedSctpMessageSize()` | Mesin status *handshake*, timeout 5s/120s/120s, urutan pesan ketat |
| `client/src/transport/webrtc.ts` | `getNegotiatedSdps()`, `getSctpMaxMessageSize()` | Mengekspos SDP hasil negosiasi & batas SCTP untuk verifikasi |
| `client/src/app/roomDriver.ts` | `RoomDriver`, `startHandshake()`, `sendSignalingReady()`, `closeSignalingOnly()` | Memisahkan siklus hidup WebSocket dan DataChannel |
| `client/src/session/reducer.ts` | `APPROVAL_ACCEPTED`, `ENTER_HANDSHAKING`, `ENTER_WAITING_APPROVAL` | Transisi state murni UI |
| `client/src/ui/views/activeViews.ts` | `createHandshakingView()`, `createWaitingApprovalView()` | Tampilan verifikasi, konfirmasi, persetujuan, dan status diterima |
| `client/src/ui/views/terminalViews.ts` | `getOutcomePresentation()` | Pesan **"File ditolak"**, **"Waktu verifikasi habis"**, **"Waktu persetujuan habis"**, **"Koneksi terputus"** |

---

## 11. Penjelasan Kode Penting Baris demi Baris

### A. Menggabungkan domain separator dan fingerprint (`verification.ts`)

```ts
const domainBytes = utf8Encoder.encode(DATA_CHANNEL_LABEL);
const senderBytes = input.role === 'sender' ? localBytes : remoteBytes;
const receiverBytes = input.role === 'sender' ? remoteBytes : localBytes;

const payload = buildDigestPayload(senderBytes, receiverBytes);
const digest = await subtle.digest('SHA-256', payload);
return formatVerificationCode(digest);
```

1. `domainBytes`: mengubah teks `'beam-v1'` menjadi 7 byte UTF-8 sebagai pemisah domain agar hash tidak bertabrakan dengan protokol lain.
2. `senderBytes` & `receiverBytes`: trik terpenting agar kedua browser menghasilkan urutan byte yang identik! Pada `sender`, fingerprint lokal ditaruh di depan; pada `receiver`, fingerprint **remote** (milik sender) yang ditaruh di depan.
3. `payload`: array 71 byte (`7 + 32 + 32`).
4. `await subtle.digest('SHA-256', payload)`: memanggil API kriptografi bawaan browser secara asinkron tanpa library eksternal.
5. `formatVerificationCode(digest)`: mengambil 4 byte pertama (8 digit hex huruf besar) lalu memformatnya sebagai `XXXX · XXXX`.

### B. Penjagaan callback async usang (`handshake.ts`)

```ts
private async runFingerprintVerification(
  effectiveMaxBytes: number,
  token: number,
): Promise<void> {
  // ...
  verificationCode = await this.calculateVerificationCode({ ... });
  if (!this.isActive(token)) {
    return;
  }
  // ...
}
```

1. Saat `runFingerprintVerification` dimulai, kita menyimpan angka `token = this.sessionToken`.
2. Ketika `await` selesai beberapa milidetik kemudian, pengguna mungkin sudah menekan **Batalkan** atau menutup sesi (`close()` menaikkan `sessionToken` dan mengubah `isClosed = true`).
3. Pengecekan `if (!this.isActive(token)) return;` membuang hasil lama tersebut sehingga UI sesi baru tidak pernah tertimpa data usang.

---

## 12. Istilah TypeScript & Perbandingan dengan Python

| Istilah TypeScript | Arti Sederhana | Padanan di Python |
| --- | --- | --- |
| `readonly` | Properti tidak boleh diubah setelah dibuat | Mirip `@dataclass(frozen=True)` |
| `type Role = 'sender' \| 'receiver'` | Nilai hanya boleh salah satu dari dua teks itu | `Literal["sender", "receiver"]` |
| `Promise<string>` / `async` / `await` | Operasi asinkron yang selesai di masa depan | `async def` / `await` (`Coroutine[str]`) |
| `unknown` | Tipe belum diketahui, wajib diperiksa sebelum dipakai | `object` yang wajib dicek `isinstance()` |
| `Uint8Array` | Array byte mentah (`0..255`) | `bytes` / `bytearray` |
| `callback` (`() => void`) | Fungsi yang diteruskan untuk dipanggil saat event terjadi | `Callable[[], None]` |
| `?.` (*optional chaining*) | Akses properti hanya jika tidak `null`/`undefined` | `obj.prop if obj is not None else None` |

---

## 13. Siklus Hidup Sesi & Pemisahan Signaling

1. **Idle** — Pengguna memilih file atau memasukkan kode ruang 6 digit.
2. **Waiting** — WebSocket aktif (`create`/`created` atau `join`/`joined`).
3. **Connecting** — WebSocket meneruskan SDP/ICE hingga `DataChannel` terbuka; saat terbuka, UI menampilkan **"Memverifikasi perangkat."**
4. **Handshaking** — `hello` selesai → `ready` dikirim ke WebSocket → `detached` diterima → WebSocket ditutup. DataChannel tetap aktif untuk verifikasi pasangan.
5. **Waiting Approval** — Sender mengirim `meta`; receiver memilih **Terima** atau **Tolak**. Setelah **Terima**, `approvalAccepted = true` tanpa transfer nyata.
6. **Terminal (`cancelled` / `error`)** — Seluruh timer, listener, DataChannel, PeerConnection, dan WebSocket dibersihkan secara idempoten. Mencoba lagi selalu membuat objek sesi baru.

---

## 14. Keputusan Keamanan dan Privasi

- **0 pesan `meta` sebelum verifikasi pengirim.**
- **0 byte isi file dikirim pada Phase 6B.**
- **0 metadata atau kode verifikasi dikirim lewat server signaling.**
- Semua pesan kontrol dibatasi **4 KiB UTF-8**, wajib `v: 1`, dan menolak field asing.
- Semua frame biner tak terduga langsung ditolak dengan `PROTOCOL_ERROR`.
- Tidak ada `console.log` yang mencetak SDP, fingerprint, ICE candidate, nama file, kode ruang, maupun metadata sensitif.
- Nama file selalu disanitasi dan dirender memakai `textContent`.

---

## 15. Cara Menjalankan Pengujian

Masuk ke folder `client/` lalu jalankan:

```powershell
npm ci
npm run typecheck
npm test
npm run build
```

Cakupan tes di `client/tests/phase6.test.mjs`:

- Validasi channel `beam-v1`, ordered, reliabilitas, dan batas SCTP 16 KiB.
- Pertukaran `hello` sukses, peran salah, payload tidak valid, pesan >4 KiB, duplikasi `hello`, dan timeout 5 detik.
- Batas efektif `min(sender, receiver)`, ukuran tepat di batas diterima, batas + 1 byte ditolak `TOO_LARGE`, dan file kosong 0 byte valid.
- Kecocokan kode verifikasi antara sender dan receiver, *domain separation*, urutan `sender`-dulu-`receiver`, fallback session-level, serta kegagalan aman saat fingerprint hilang/ambigu.
- Sanitasi nama file (traversal path, kontrol, bidi, `.`/`..`, emoji UTF-8) dan validasi metadata tidak valid.
- Tidak ada `meta` sebelum konfirmasi sender, penolakan verifikasi, alur `accept`/`decline`, duplikasi keputusan, penolakan data biner, serta timeout 120 detik untuk verifikasi dan approval.
- Siklus hidup `ready`/`detached`, ketahanan DataChannel saat WebSocket ditutup mendadak atau menerima `peer-left`, pembatalan, *retry*, dan callback async usang.
- Seluruh regresi Phase 4 (`room.test.mjs`) dan Phase 5 (`webrtc.test.mjs`).

---

## 16. Titik Breakpoint Debugging yang Disarankan

Jika ingin menelusuri alur di DevTools browser (`Sources`):

1. `roomDriver.ts` di dalam `onChannelOpen` — lihat kapan `PeerHandshakeSession` dimulai.
2. `handshake.ts` di dalam `handleHelloMessage` — periksa nilai `effectiveMaxBytes` dan alasan bila ditolak `TOO_LARGE`.
3. `verification.ts` di dalam `extractEffectiveSha256Fingerprint` — periksa bagian media data yang dipilih (tanpa menyalin SDP ke log publik).
4. `roomDriver.ts` di dalam `sendSignalingReady` dan blok `message.type === 'detached'` — amati WebSocket ditutup sementara DataChannel tetap terbuka.
5. `handshake.ts` di dalam `confirmVerification` dan `acceptFile` — pastikan hanya satu keputusan yang lewat.

---

## 17. Lima Latihan Belajar Praktis

1. **Ubah nilai domain separator (eksperimen lokal):** Di tes sementara, ganti `'beam-v1'` menjadi `'beam-v2'` pada salah satu sisi. Amati apakah kode verifikasi berubah menjadi tidak cocok. Kembalikan ke `'beam-v1'` setelah selesai.
2. **Simulasikan file terlalu besar:** Jalankan tes dengan `selectedFile.size = MAX_RECEIVER_MOBILE_BYTES + 1` dan pastikan `onHelloComplete` tidak pernah dipanggil.
3. **Trace sanitasi bidi Unicode:** Panggil `sanitizeFilename('laporan\u202Efdp.exe')` di Node dan jelaskan mengapa karakter `\u202E` berbahaya bila tidak diganti.
4. **Uji dua tab dengan backend signaling:** Setelah backend Go `ready`/`detached` selesai, buka dua tab lokal (`npm run dev`), perhatikan di tab Network → WS bahwa frame `ready` dikirim sekali, `detached` diterima, lalu koneksi WS berstatus *closed* sementara halaman verifikasi tetap responsif.
5. **Tambahkan test kasus baru:** Di `phase6.test.mjs`, tulis satu test baru yang memastikan `receiver` menolak pesan `accept` dari `sender` dengan `PROTOCOL_ERROR`.
