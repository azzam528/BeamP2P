# Panduan Belajar Phase 5 Frontend — Negosiasi WebRTC di BeamP2P

Dokumen ini ditulis untuk membantu Anda membaca, memahami, dan melatih kode sumber nyata pada **Phase 5 Frontend (WebRTC Negotiation)** di proyek BeamP2P. Penjelasan disusun ramah untuk pemula TypeScript yang sudah memiliki dasar Python.

---

## 1. Tujuan Phase 5 Frontend

Pada Phase 4, dua tab browser (sender dan receiver) sudah bisa:

- Membuat ruang dan bergabung dengan kode 6 digit melalui server WebSocket Go.
- Menerima pesan `joined` dan berhenti di state `connecting`.

Pada **Phase 5 Frontend**, aplikasi melanjutkan tepat dari `ENTER_CONNECTING` untuk:

1. Membuat koneksi langsung browser-ke-browser menggunakan `RTCPeerConnection`.
2. Bertukar pesan negosiasi (**Offer**, **Answer**, dan **ICE candidate**) melalui WebSocket yang sudah ada.
3. Membuka satu saluran data langsung bernama `beam-v1` menggunakan `RTCDataChannel` yang *reliable* dan *ordered*.
4. Menampilkan status koneksi Bahasa Indonesia secara akurat (hanya menampilkan **Koneksi P2P berhasil** ketika DataChannel benar-benar terbuka lewat event `onopen`).
5. Menangani timeout 20 detik, pembatalan, *retry* dengan koneksi baru, pembersihan memori/listener, dan pengabaian callback lama.

> **Catatan penting batas fase:** Phase 5 **belum** mengirim isi file, belum melakukan verifikasi kode DTLS (`hello`), dan belum mengirim pesan `ready` atau `detached` ke server signaling. Semua itu disiapkan untuk Phase 6.

---

## 2. Apa itu WebRTC?

**WebRTC** (*Web Real-Time Communication*) adalah standar bawaan browser modern yang memungkinkan dua browser saling terhubung secara langsung (*peer-to-peer* / P2P) untuk mengirim suara, video, atau data biner tanpa harus lewat server tengah.

Di BeamP2P, kita menggunakan bagian data dari WebRTC yaitu **RTCDataChannel**, bukan kamera atau mikrofon.

---

## 3. Perbedaan WebSocket dan WebRTC

Keduanya dipakai bersamaan di BeamP2P, tetapi untuk tugas yang berbeda:

| Aspek | WebSocket (Signaling) | WebRTC DataChannel (P2P) |
| --- | --- | --- |
| Jalur data | Browser → Server Go → Browser | Browser ↔ Browser langsung |
| Fungsi di BeamP2P | Membuat ruang, join, menukar SDP & ICE | Nanti mengirim metadata dan isi file |
| Enkripsi | TLS (`wss://` di produksi) | DTLS + SCTP bawaan WebRTC |
| Ukuran pesan di sini | JSON kecil (maks. 64 KiB) | Dirancang untuk chunk file 16 KiB |
| Apakah server melihat isi file? | Tidak pernah | Server tidak dilewati sama sekali |

---

## 4. Apa itu SDP, Offer, Answer, ICE, STUN dan NAT?

- **SDP (*Session Description Protocol*)**: Teks terstruktur yang menjelaskan kemampuan dan pengaturan koneksi sebuah browser (misalnya dukungan DTLS/SCTP dan *fingerprint* sertifikat).
- **Offer**: Pesan SDP pertama yang dibuat oleh **sender** sebagai ajakan membuka koneksi.
- **Answer**: Pesan SDP balasan yang dibuat oleh **receiver** sebagai persetujuan atas Offer.
- **ICE (*Interactive Connectivity Establishment*)**: Mekanisme browser untuk mencari semua kemungkinan alamat jaringan (*candidate*) yang bisa dipakai kedua perangkat agar saling terhubung.
- **NAT (*Network Address Translation*)**: Mekanisme pada router rumah atau jaringan seluler yang membuat banyak perangkat berbagi satu alamat IP publik. NAT membuat perangkat tidak langsung tahu alamat publik dirinya sendiri.
- **STUN (*Session Traversal Utilities for NAT*)**: Server ringan (default: `stun:stun.l.google.com:19302`) yang ditanyai browser: *"Seperti apa alamat publik saya di internet?"* agar browser bisa memasukkannya sebagai salah satu ICE candidate.

---

## 5. Analogi Sederhana Setiap Konsep

| Konsep Teknis | Analogi Kehidupan Nyata |
| --- | --- |
| **WebSocket (Signaling)** | Resepsionis atau perantara pesan untuk bertukar kartu nama sebelum dua orang bicara langsung. |
| **WebRTC DataChannel** | Sambungan telepon langsung atau pipa pribadi antara dua orang setelah nomor ditemukan. |
| **SDP (Offer / Answer)** | Surat perjanjian teknis: "Saya siap kirim data pakai format X, bagaimana dengan kamu?" |
| **NAT** | Alamat apartemen di balik meja satpam: Anda tahu nomor kamar lokal, tapi belum tahu alamat luar yang bisa dihubungi tamu. |
| **STUN** | Cermin/papan tanya: Anda menelepon teman di luar gedung untuk bertanya, "Nomor penelpon yang terlihat di layar kamu apa?" |
| **ICE Candidate** | Daftar semua cara untuk menghubungi Anda: alamat Wi-Fi lokal, alamat IP publik dari STUN, dan port terkait. |
| **Trickle ICE** | Mengirim alamat satu per satu begitu ketemu, daripada menunggu seluruh buku alamat selesai dicetak. |
| **ICE Buffer (maks. 128)** | Rak sementara untuk menyimpan kartu alamat kiriman teman sebelum surat perjanjian utama (Offer/Answer) selesai dibaca. |

---

## 6. Struktur Folder Setelah Implementasi

```text
client/
├── package.json                       # Menambahkan skrip "test"
├── src/
│   ├── app/
│   │   ├── controller.ts              # Menghubungkan UI, state, env, dan RoomDriver
│   │   ├── messages.ts                # Pemetaan kode outcome ke kalimat Indonesia
│   │   └── roomDriver.ts              # Orkestrasi WebSocket (Phase 4) + WebRtcSession (Phase 5)
│   ├── config/
│   │   ├── env.ts                     # DEFAULT_STUN_URL dan resolveEnv()
│   │   └── protocol.ts                # Konstanta batas SDP, ICE, timeout 20 detik, label beam-v1
│   ├── session/
│   │   ├── reducer.ts                 # Transisi state murni + UPDATE_CONNECTION_STAGE
│   │   ├── timers.ts                  # Abstraksi MonotonicClock dan TimerBag
│   │   └── types.ts                   # Tipe ConnectionStage dan SessionState
│   ├── transport/
│   │   ├── signaling.ts               # Adapter native WebSocket
│   │   ├── webrtc.ts                  # [BARU] Kelas WebRtcSession & helper SDP/ICE
│   │   └── wsProtocol.ts              # Tipe pesan & validator JSON WebSocket v1
│   └── ui/
│       └── views/
│           ├── activeViews.ts         # Tampilan tahap connecting sesuai ConnectionStage
│           └── terminalViews.ts       # Judul "Koneksi gagal" dan "Koneksi terputus"
└── tests/
    ├── room.test.mjs                  # Uji regresi Phase 4 + penyesuaian Phase 5
    └── webrtc.test.mjs                # [BARU] Uji unit dan integrasi WebRTC lengkap

docs/
└── learning/
    └── 05b-frontend-webrtc.md         # [BARU] Panduan belajar ini
```

---

## 7. Tanggung Jawab Setiap File

| File | Tanggung jawab utama |
| --- | --- |
| `client/src/config/env.ts` | Menyediakan `DEFAULT_STUN_URL` (`stun:stun.l.google.com:19302`) dan membaca `VITE_STUN_URL`. |
| `client/src/config/protocol.ts` | Menyimpan konstanta kontrak PRD (`DATA_CHANNEL_LABEL`, `CONNECT_TIMEOUT_MS = 20_000`, `MAX_REMOTE_ICE_CANDIDATES = 128`, dll.). |
| `client/src/transport/wsProtocol.ts` | Memvalidasi pesan JSON masuk dari server (`offer`, `answer`, `ice-candidate`, dll.) dan membangun pesan keluar aman via `createWsMessage`. |
| `client/src/transport/webrtc.ts` | Mengelola `RTCPeerConnection`, satu `RTCDataChannel`, buffer ICE lokal/remote, serialisasi async, timeout 20 detik, dan cleanup idempoten. |
| `client/src/session/types.ts` | Mendefinisikan tipe `ConnectionStage` (`peer_found`, `connecting`, `negotiating`, `connected`). |
| `client/src/session/reducer.ts` | Mengubah `SessionState` secara murni ketika `ENTER_CONNECTING` atau `UPDATE_CONNECTION_STAGE` dikirim. |
| `client/src/app/roomDriver.ts` | Menjembatani `SignalingClient` dan `WebRtcSession`, menjaga guard callback usang, dan meneruskan error atau close ke state. |
| `client/src/app/controller.ts` | Meneruskan `env.stunUrl` ke `RoomDriver` dan merender tampilan `createActiveView` yang sesuai. |
| `client/src/ui/views/activeViews.ts` | Menampilkan teks dan ikon progres koneksi (*Membuat ruang*, *Menunggu penerima*, *Perangkat ditemukan*, *Menghubungkan perangkat*, *Negosiasi WebRTC*, *Koneksi P2P berhasil*). |
| `client/src/ui/views/terminalViews.ts` | Menampilkan *Koneksi gagal* dan *Koneksi terputus* dengan tombol coba lagi. |

---

## 8. Urutan File yang Sebaiknya Anda Baca

Untuk belajar paling nyaman tanpa bingung:

1. `client/src/config/env.ts` — singkat, hanya konfigurasi URL.
2. `client/src/session/types.ts` — lihat bentuk data `ConnectionStage` dan `SessionState`.
3. `client/src/transport/wsProtocol.ts` — pahami bentuk JSON `offer`, `answer`, dan `ice-candidate`.
4. `client/src/transport/webrtc.ts` — inti dari Phase 5 (baca dari atas ke bawah).
5. `client/src/app/roomDriver.ts` — lihat bagaimana WebSocket dan WebRTC disambungkan.
6. `client/src/app/controller.ts` — lihat bagaimana semuanya dipicu dari UI.
7. `client/src/ui/views/activeViews.ts` — lihat bagaimana state berubah menjadi teks di layar.
8. `client/tests/webrtc.test.mjs` — pelajari cara menguji WebRTC tanpa browser asli.

---

## 9. Bagaimana Aplikasi Berpindah dari Phase 4 Menuju WebRTC Negotiation

Pada Phase 4, di `RoomDriver.receive()`, saat pesan `joined` diterima, aplikasi hanya memanggil `ENTER_CONNECTING` lalu berhenti.

Pada Phase 5, baris itu langsung memanggil `this.startWebRtc(role, isGenerationCurrent)`:

```ts
if (message.type === 'joined' && message.role === role && roomCode !== null) {
  this.timers.clearAll();
  this.dispatch({ type: 'ENTER_CONNECTING', roomCode, connectionStage: 'peer_found' });
  this.startWebRtc(role, isGenerationCurrent);
  return;
}
```

Penjelasan baris per baris:

1. `this.timers.clearAll();` — Menghentikan timer hitung mundur ruang (TTL 300 detik) atau timeout request join (10 detik).
2. `this.dispatch({ type: 'ENTER_CONNECTING', ... })` — Memindahkan state UI ke fase `connecting` dengan sub-tahap `'peer_found'` (*Perangkat ditemukan*).
3. `this.startWebRtc(role, isGenerationCurrent);` — Membuat objek `WebRtcSession` baru dan langsung memulai negosiasi sesuai peran (`sender` atau `receiver`).

Dan ketika pesan `offer`, `answer`, atau `ice-candidate` datang berikutnya melalui WebSocket:

```ts
if (
  phase === 'connecting' &&
  (message.type === 'offer' ||
    message.type === 'answer' ||
    message.type === 'ice-candidate')
) {
  if (!this.webrtc) {
    return this.fail('PROTOCOL_ERROR');
  }
  this.webrtc.handleSignal(message);
  return;
}
```

`RoomDriver` tidak mengurus detail SDP atau ICE sendiri—ia menyerahkannya ke `WebRtcSession`.

---

## 10. Alur Eksekusi Sender dari Awal Sampai Akhir

1. Sender menekan **Buat ruang**, lalu menerima `created` dan menunggu.
2. Receiver bergabung → server mengirim `joined` dengan `role: 'sender'`.
3. `RoomDriver` mengirim `ENTER_CONNECTING` (`peer_found`) dan memanggil `session.start()`.
4. `WebRtcSession.start()` memasang timeout 20 detik, mengubah stage ke `'connecting'`, lalu membuat `new RTCPeerConnection({ iceServers: [{ urls: stunUrl }] })`.
5. `registerPeerListeners()` memasang listener `onicecandidate`, `oniceconnectionstatechange`, `onconnectionstatechange`, dan `ondatachannel`.
6. Sender membuat satu DataChannel:
   `pc.createDataChannel('beam-v1', { ordered: true, negotiated: false })`.
7. `attachDataChannel()` menetapkan `channel.binaryType = 'arraybuffer'` dan memasang listener `onopen`, `onclose`, `onerror`.
8. Stage berubah ke `'negotiating'`.
9. Di dalam `signalQueue` (berurutan):
   - `const offer = await pc.createOffer();`
   - `await pc.setLocalDescription(offer);`
   - Langsung kirim `{ v: 1, type: 'offer', sdp }` melalui WebSocket (tanpa menunggu ICE selesai).
   - Set `hasSentLocalDescription = true`.
   - Kirim semua candidate lokal yang sempat tertahan (`flushLocalCandidates()`).
10. Saat `onicecandidate` terpicu lagi, candidate langsung dikirim (trickle ICE). Nilai `null` dikirim sekali sebagai tanda selesai.
11. Saat `answer` diterima dari receiver:
    - `await pc.setRemoteDescription({ type: 'answer', sdp })`.
    - Set `hasAppliedRemoteDescription = true`.
    - Kuras buffer candidate remote secara FIFO (`flushRemoteCandidates()`).
12. Setelah ICE & DTLS berhasil, `channel.onopen` terpicu → timeout 20 detik dibersihkan → stage berubah ke `'connected'` (**Koneksi P2P berhasil**).

---

## 11. Alur Eksekusi Receiver dari Awal Sampai Akhir

1. Receiver memasukkan kode 6 digit dan menekan **Gabung**.
2. Server mengirim `joined` dengan `role: 'receiver'`.
3. `RoomDriver` mengirim `ENTER_CONNECTING` (`peer_found`) dan memanggil `session.start()`.
4. `WebRtcSession.start()` memasang timeout 20 detik, mengubah stage ke `'connecting'`, membuat `RTCPeerConnection`, dan **memasang `ondatachannel` sebelum `offer` diterima**.
5. Jika ada `ice-candidate` yang datang lebih dulu sebelum `offer`, candidate disimpan di `pendingRemoteCandidates` (maksimal 128).
6. Saat `offer` diterima dari sender:
   - Stage berubah ke `'negotiating'`.
   - `await pc.setRemoteDescription({ type: 'offer', sdp })`.
   - Set `hasAppliedRemoteDescription = true`.
   - Kuras buffer candidate remote secara FIFO (`flushRemoteCandidates()`).
   - `const answer = await pc.createAnswer();`
   - `await pc.setLocalDescription(answer);`
   - Langsung kirim `{ v: 1, type: 'answer', sdp }` melalui WebSocket.
   - Set `hasSentLocalDescription = true`.
   - Kuras candidate lokal yang sempat tertahan (`flushLocalCandidates()`).
7. Candidate lokal dan remote terus bertukar secara trickle ICE.
8. Saat koneksi SCTP siap, `pc.ondatachannel` terpicu membawa channel `beam-v1`.
9. Receiver memastikan `label === 'beam-v1'`, `ordered === true`, dan belum ada channel sebelumnya, lalu memanggil `attachDataChannel()`.
10. Saat `channel.onopen` terpicu → timeout 20 detik dibersihkan → stage berubah ke `'connected'` (**Koneksi P2P berhasil**).

---

## 12. Cara Kerja ICE Candidate

Di dalam `client/src/transport/webrtc.ts`, candidate bergerak lewat dua jalur:

### Candidate lokal (keluar)

```ts
private handleLocalIceCandidate(candidate: RTCIceCandidate | null): void {
  const token = this.sessionToken;

  if (candidate === null) {
    if (this.hasSentEndOfCandidates) {
      return;
    }
    this.hasSentEndOfCandidates = true;

    if (!this.hasSentLocalDescription) {
      this.pendingLocalCandidates.push(null);
      return;
    }
    this.sendSignalOrFail(createWsMessage.iceCandidate(null), token);
    return;
  }
```

- Jika `candidate === null`, itu tanda browser sudah selesai mencari alamat (*end of candidates*).
- Jika SDP lokal (`offer` / `answer`) belum masuk antrean WebSocket, candidate ditahan di `pendingLocalCandidates`.
- Setelah SDP lokal dikirim, `flushLocalCandidates()` mengirim semua candidate yang tertahan secara **FIFO** (*First In, First Out* — yang masuk duluan dikirim duluan).

### Candidate remote (masuk)

```ts
if (!this.hasAppliedRemoteDescription) {
  if (this.pendingRemoteCandidates.length >= MAX_REMOTE_ICE_CANDIDATES) {
    this.fail('PROTOCOL_ERROR');
    return;
  }
  this.remoteNonNullCandidateCount += 1;
  this.pendingRemoteCandidates.push(candidate);
  return;
}

this.remoteNonNullCandidateCount += 1;
await pc.addIceCandidate(candidate);
```

- Browser melarang pemanggilan `addIceCandidate()` sebelum `setRemoteDescription()` berhasil.
- Karena pesan internet bisa tiba tidak berurutan, candidate yang datang lebih cepat disimpan di `pendingRemoteCandidates` (maksimal **128**).
- Jika melebihi 128, sesi dihentikan dengan `PROTOCOL_ERROR` untuk mencegah konsumsi memori berlebih.
- Begitu `setRemoteDescription()` selesai, `flushRemoteCandidates()` menerapkan semua candidate satu per satu secara FIFO.

---

## 13. Cara Kerja DataChannel

Sender membuat channel:

```ts
const channel = pc.createDataChannel(DATA_CHANNEL_LABEL, {
  ordered: true,
  negotiated: false,
});
```

- `DATA_CHANNEL_LABEL` bernilai `'beam-v1'`.
- `ordered: true` memastikan urutan pesan tetap terjaga (penting untuk potongan file di Phase 7).
- `negotiated: false` artinya browser otomatis mengumumkan channel ini kepada receiver melalui `ondatachannel`.
- `channel.binaryType = 'arraybuffer'` dipilih agar nanti potongan byte file diterima sebagai `ArrayBuffer` (lebih efisien dan konsisten lintas browser dibanding `Blob`).

Saat `channel.onopen` terpicu, kode memeriksa batas ukuran pesan SCTP:

```ts
const maxMessageSize = pc.sctp?.maxMessageSize;
if (
  typeof maxMessageSize === 'number' &&
  maxMessageSize > 0 &&
  maxMessageSize < CHUNK_SIZE_BYTES
) {
  this.fail('UNSUPPORTED_CHANNEL');
  return;
}
```

Jika browser mendukung pesan minimal 16.384 byte (`CHUNK_SIZE_BYTES`), barulah status diubah ke `'connected'`.

---

## 14. Penjelasan Fungsi Penting

| Fungsi / Method | Parameter | Return Value | Penjelasan Input → Output |
| --- | --- | --- | --- |
| `buildRtcConfiguration(stunUrl)` | `stunUrl: string` | `RTCConfiguration` | Menerima URL STUN (mis. `''` atau `'stun:...'`) → mengembalikan `{ iceServers: [{ urls }] }` (default Google STUN). |
| `toIceCandidatePayload(candidate)` | `candidate: RTCIceCandidate` | `WsIceCandidatePayload \| null` | Menerima objek candidate browser → menyaring field kontrak v1 & mengecek batas byte → mengembalikan objek aman atau `null` jika tidak valid. |
| `WebRtcSession.start()` | Tidak ada | `void` | Memulai timeout 20 detik, membuat `RTCPeerConnection`, memasang listener; sender langsung membuat DataChannel & Offer. |
| `WebRtcSession.handleSignal(message)` | `message: WebRtcSignalMessage` | `void` | Menerima `offer`, `answer`, atau `ice-candidate` → menjadwalkan pemrosesan berurutan di `signalQueue`. |
| `WebRtcSession.close()` | Tidak ada | `void` | Menutup channel, peer connection, timer, mengosongkan antrean candidate, dan melepas semua listener secara idempoten. |
| `WebRtcSession.isConnected()` | Tidak ada | `boolean` | Mengembalikan `true` hanya bila `DataChannel` nyata terbuka dan sesi belum ditutup. |
| `RoomDriver.getDataChannel()` | Tidak ada | `RTCDataChannel \| null` | Memberikan akses ke DataChannel aktif (disiapkan untuk Phase 6). |

---

## 15. Penjelasan Sintaks TypeScript yang Digunakan

1. **Union type (`|`)**
   ```ts
   export type ConnectionStage =
     | 'peer_found'
     | 'connecting'
     | 'negotiating'
     | 'connected';
   ```
   Artinya nilai `ConnectionStage` hanya boleh salah satu dari 4 string itu. Jika salah ketik (mis. `'conecting'`), TypeScript langsung menolak saat `npm run typecheck`.

2. **Type guard (`sdp is string`)**
   ```ts
   function isValidSdpString(sdp: string | undefined): sdp is string
   ```
   Jika fungsi mengembalikan `true`, TypeScript otomatis yakin setelah `if` bahwa `sdp` bertipe `string`, bukan `undefined`.

3. **`readonly`**
   ```ts
   readonly stunUrl?: string;
   ```
   Properti hanya bisa dibaca setelah objek dibuat, sehingga mencegah perubahan tak sengaja.

4. **Optional chaining (`?.`) dan nullish coalescing (`??`)**
   ```ts
   const maxMessageSize = pc.sctp?.maxMessageSize;
   const localSdp = pc.localDescription?.sdp ?? offer.sdp;
   ```
   - `?.` membaca properti hanya jika objek di kirinya bukan `null` / `undefined`.
   - `??` memakai nilai cadangan di kanan hanya jika nilai kiri `null` atau `undefined`.

5. **Non-null safety dengan `exactOptionalPropertyTypes`**
   Di `toIceCandidatePayload()`, kita hanya menambahkan properti `sdpMid` ke objek jika nilainya bukan `undefined`, karena `tsconfig.json` mengaktifkan aturan ketat `exactOptionalPropertyTypes: true`.

---

## 16. Penjelasan Konsep Pemrograman Penting

- **`interface`**: Kontrak bentuk objek. Contoh: `WebRtcCallbacks` memastikan siapa pun yang membuat `WebRtcSession` wajib menyediakan `onStageChange`, `onSignal`, `onChannelOpen`, `onChannelClose`, dan `onError`.
- **`class`**: Cetak biru objek yang menyimpan data internal (*state*) dan fungsi (*method*). `WebRtcSession` menyatukan `peerConnection`, `dataChannel`, buffer ICE, dan metode `start()`/`close()`.
- **`constructor`**: Fungsi yang otomatis berjalan saat `new WebRtcSession(...)` dipanggil untuk menyiapkan nilai awal setiap properti.
- **Callback**: Fungsi yang Anda kirim sebagai parameter agar dipanggil kembali nanti saat sesuatu terjadi (misalnya `onChannelOpen(channel)`).
- **`dispatch`**: Pola pengiriman objek aksi (`{ type: 'UPDATE_CONNECTION_STAGE', stage: 'negotiating' }`) ke `sessionReducer` agar perubahan state terpusat dan mudah dilacak.
- **Event listener**: Fungsi yang dipasang pada objek browser (`pc.onicecandidate = ...`, `channel.onopen = ...`) karena event jaringan bisa muncul kapan saja secara tidak terduga.
- **`Promise`**: Representasi nilai di masa depan dari pekerjaan yang belum selesai (seperti `createOffer()`).
- **`async` dan `await`**: Cara menulis kode berbasis `Promise` agar terbaca seperti kode berurutan dari atas ke bawah. Kata kunci `await` menunggu `Promise` selesai tanpa membekukan tab browser.
- **Serialisasi `signalQueue`**:
  ```ts
  this.signalQueue = this.signalQueue.then(async () => { ... });
  ```
  Setiap tugas baru menunggu tugas sebelumnya selesai dulu, sehingga `setRemoteDescription(offer)` pasti tuntas sebelum `addIceCandidate()` berikutnya dijalankan.

---

## 17. Contoh Perbandingan dengan Python

| Konsep TypeScript / JS | Padanan di Python |
| --- | --- |
| `interface WebRtcSessionOptions { role: SignalingRole }` | `@dataclass` atau `TypedDict` |
| `class WebRtcSession { constructor(options) { ... } }` | `class WebRtcSession: def __init__(self, options): ...` |
| `async createAndSendOffer(): Promise<void>` | `async def create_and_send_offer(self) -> None:` |
| `const offer = await pc.createOffer()` | `offer = await pc.create_offer()` |
| `this.pendingRemoteCandidates.push(x)` | `self.pending_remote_candidates.append(x)` |
| `this.pendingRemoteCandidates.shift()` | `self.pending_remote_candidates.pop(0)` (atau `collections.deque.popleft()`) |
| `pc.localDescription?.sdp ?? offer.sdp` | `pc.local_description.sdp if pc.local_description else offer.sdp` |
| `try { ... } catch { ... }` | `try: ... except Exception: ...` |

---

## 18. Contoh Isi Variabel pada Setiap Tahap Penting

*(Nilai SDP dan alamat IP di bawah hanyalah contoh fiktif untuk belajar.)*

| Tahap | Contoh isi variabel penting |
| --- | --- |
| Setelah `created` | `state.phase = 'waiting'`, `state.roomCode = '042731'`, `state.roomTtlSec = 300`, `state.connectionStage = null` |
| Setelah `joined` | `state.phase = 'connecting'`, `state.roomTtlSec = null`, `state.connectionStage = 'peer_found'` |
| `start()` sender | `pc.config = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }`, `channel.label = 'beam-v1'`, `channel.ordered = true`, `channel.binaryType = 'arraybuffer'` |
| Offer terkirim | `{ v: 1, type: 'offer', sdp: 'v=0\r\n...' }`, `hasSentLocalDescription = true` |
| Early ICE (receiver) | `hasAppliedRemoteDescription = false`, `pendingRemoteCandidates = [{ candidate: 'candidate:1 ...', sdpMid: '0', sdpMLineIndex: 0 }]` |
| Setelah `setRemoteDescription` | `hasAppliedRemoteDescription = true`, `pendingRemoteCandidates = []` (sudah dikuras FIFO) |
| End-of-candidates | `{ v: 1, type: 'ice-candidate', candidate: null }` |
| `channel.onopen` | `isChannelOpen = true`, `timers.size = 0`, `state.connectionStage = 'connected'` |
| Setelah `close()` | `isClosed = true`, `sessionToken = 1` (naik), `peerConnection = null`, `dataChannel = null`, `pendingLocalCandidates = []`, `pendingRemoteCandidates = []` |

---

## 19. Cara Menjalankan Aplikasi

Dari root proyek di PowerShell:

```powershell
# 1. Masuk ke folder frontend
Set-Location client

# 2. Pasang dependency sesuai package-lock.json (jika node_modules belum ada)
npm ci

# 3. Cek tipe TypeScript (tanpa menghasilkan file JS)
npm run typecheck

# 4. Jalankan seluruh unit & integration test (Node test runner)
npm test

# 5. Bangun versi produksi ke folder dist/
npm run build

# 6. Jalankan server development lokal di http://127.0.0.1:5173
npm run dev
```

Arti parameter/skrip:
- `npm ci`: memasang versi paket yang persis sama dengan `package-lock.json`.
- `npm run typecheck`: menjalankan `tsc --noEmit` untuk memeriksa aturan ketat TypeScript.
- `npm test`: menjalankan `node --test tests/room.test.mjs tests/webrtc.test.mjs`.
- `npm run build`: memeriksa tipe lalu membundel aplikasi menggunakan Vite.
- `npm run dev`: menjalankan server lokal Vite dengan proxy `/ws` ke `ws://127.0.0.1:8080`.

> **Catatan integrasi backend:** Backend Go di worktree ini masih berada pada tahap Phase 4 (belum meneruskan `offer`, `answer`, dan `ice-candidate`). Pengujian browser penuh memerlukan backend Phase 5 yang sesuai kontrak WebSocket v1 di PRD bagian 7.3.

---

## 20. Cara Debugging di Browser

1. **Chrome DevTools → Console**:
   - Pastikan tidak ada error JavaScript tak tertangkap.
   - BeamP2P sengaja tidak mencetak SDP, ICE candidate, IP, atau kode ruang ke console demi privasi.
2. **Chrome DevTools → Network → filter `WS`**:
   - Klik koneksi `/ws` lalu buka tab **Messages**.
   - Anda bisa melihat urutan pesan JSON secara langsung:
     `create` → `created` → `joined` → `offer` → `answer` → `ice-candidate` (dan `candidate: null`).
   - Pastikan tidak ada pesan `ready` atau isi file di tab ini pada Phase 5.
3. **`chrome://webrtc-internals`**:
   - Buka tab baru dengan alamat `chrome://webrtc-internals`.
   - Di halaman ini Chrome menampilkan grafik dan riwayat lengkap `RTCPeerConnection`, perubahan `iceConnectionState` (`new` → `checking` → `connected`), daftar candidate lokal/remote, dan status `RTCDataChannel` (`beam-v1`).
   - Gunakan halaman ini hanya saat debugging lokal; jangan membagikan dump-nya secara publik karena berisi alamat jaringan.

---

## 21. Rekomendasi Breakpoint untuk Belajar

Pasang breakpoint di Chrome DevTools (**Sources** tab) pada lokasi berikut:

1. `RoomDriver.receive()` di bagian `if (message.type === 'joined' ...)`: amati perpindahan dari Phase 4 ke Phase 5.
2. `WebRtcSession.start()`: amati perbedaan jalur `sender` (membuat DataChannel & Offer) dan `receiver` (hanya memasang listener lalu menunggu Offer).
3. `WebRtcSession.createAndSendOffer()`: amati `offer` sebelum dan sesudah `setLocalDescription`.
4. `WebRtcSession.handleOffer()`: amati urutan `setRemoteDescription` → `flushRemoteCandidates` → `createAnswer`.
5. `WebRtcSession.handleRemoteCandidate()`: amati perbedaan saat `hasAppliedRemoteDescription` bernilai `false` vs `true`.
6. `WebRtcSession.attachDataChannel()` di dalam `channel.onopen`: amati momen tepat ketika timeout dibersihkan dan stage berubah menjadi `'connected'`.

---

## 22. Lima Latihan Sederhana

### Latihan 1 — Mengubah Batas Buffer Candidate di Test
Di `client/tests/webrtc.test.mjs`, temukan test *buffer overflow > 128*. Ubah sementara loop menjadi `MAX_REMOTE_ICE_CANDIDATES - 1`, lalu jalankan `npm test`.
- **Hasil yang diharapkan:** Tes gagal pada bagian `assert.deepEqual(h.errors, ['PROTOCOL_ERROR'])` karena candidate ke-128 masih dianggap valid (belum overflow). Kembalikan nilainya setelah mencoba.

### Latihan 2 — Memahami Trickle ICE vs Menunggu Gathering
Pada test *negosiasi sender*, periksa `pc.iceGatheringState`.
- **Hasil yang diharapkan:** Saat `h.signals[0]` (`offer`) dikirim, `iceGatheringState` masih bernilai `'gathering'`, membuktikan kita tidak menunggu semua candidate terkumpul.

### Latihan 3 — Menelusuri Urutan FIFO
Di `client/tests/webrtc.test.mjs`, tambahkan candidate ke-3 (`makeCandidate(3)`) sebelum `offer` pada test receiver.
- **Hasil yang diharapkan:** `pc.events` menampilkan `addIceCandidate` untuk candidate 1, 2, lalu 3 tepat sesuai urutan kedatangannya setelah `setRemoteDescription:offer`.

### Latihan 4 — Uji Validasi STUN Kustom
Coba jalankan `buildRtcConfiguration('stun:stun1.l.google.com:19302')` dan `buildRtcConfiguration('   ')` di Node.js atau tambahkan assertion sementara di test.
- **Hasil yang diharapkan:** Input pertama mempertahankan `'stun:stun1.l.google.com:19302'`, sedangkan string kosong/spasi kembali ke default `'stun:stun.l.google.com:19302'`.

### Latihan 5 — Uji Cleanup Idempoten
Panggil `h.session.close()` tiga kali berturut-turut pada test cleanup.
- **Hasil yang diharapkan:** Tidak ada error yang dilempar, `pc.close()` dan `channel.close()` hanya dipanggil satu kali, dan semua event handler bernilai `null`.
