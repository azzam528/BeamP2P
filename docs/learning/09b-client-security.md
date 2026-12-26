# Panduan Belajar Phase 9B — Keamanan Sisi Klien (Client Security Hardening)

Dokumen ini menjelaskan konsep keamanan frontend yang diterapkan pada **Phase 9B** proyek **BeamP2P** menggunakan Bahasa Indonesia yang ramah pemula. Setiap bagian disertai referensi file nyata di repositori dan contoh sederhana.

---

## 1. Mengapa Input di Frontend Tidak Boleh Dipercaya?

Di aplikasi *peer-to-peer* seperti BeamP2P, banyak data datang dari luar kode kita sendiri:
- **Nama file dan tipe MIME** dari perangkat pengirim.
- **Pesan JSON** dari server signaling WebSocket atau dari peer WebRTC DataChannel.
- **Tautan QR (`#join=...`)** yang dibuka pengguna dari kamera atau chat.
- **Ukuran file** yang dilaporkan oleh browser atau peer.

Penyerang (atau bug di perangkat lawan) bisa mengirim nilai yang tidak wajar, misalnya:
- Nama file `"><img src=x onerror=alert(1)>.pdf`
- Path traversal `../../etc/passwd`
- Penanda arah teks Unicode (*bidi override*) seperti `\u202E` yang membalik tampilan `laporan\u202Egpj.exe` menjadi seolah-olah `laporanexe.jpg`
- JSON dengan `size: -1`, `chunkSize: 999999`, atau field palsu `"__proto__"`

> **Prinsip utama (*Zero Trust on Input*):** Perlakukan semua data dari jaringan, peer, URL, dan metadata file sebagai **data tidak tepercaya** sampai selesai divalidasi dan disanitasi.

---

## 2. DOM yang Aman dan Pencegahan XSS

**XSS (*Cross-Site Scripting*)** terjadi ketika teks dari luar disisipkan sebagai kode HTML, lalu browser salah mengartikannya sebagai tag `<script>` atau atribut event seperti `onerror=`.

### Contoh berbahaya (yang dihindari di BeamP2P)
```ts
// JANGAN LAKUKAN INI untuk data pengguna/peer!
element.innerHTML = `<p>${file.name}</p>`;
```

Jika `file.name` berisi `<img src=x onerror=alert(1)>`, browser akan membuat elemen `<img>` sungguhan dan menjalankan JavaScript penyerang.

### Cara aman di BeamP2P
1. **Selalu render teks lewat `textContent` / `createTextNode`** di `client/src/ui/dom.ts`:
   ```ts
   el('p', { text: safeName });
   // Di dalam el(): node.textContent = options.text;
   ```
   Browser menampilkan karakter `<` dan `>` apa adanya sebagai teks, bukan sebagai tag HTML.

2. **Tolak atribut berbahaya di `el()`** (`client/src/ui/dom.ts`):
   - Atribut `on*` (seperti `onclick`, `onmouseover`) ditolak bila dimasukkan lewat `attrs`.
   - URL berbahaya (`javascript:`, `vbscript:`, `data:text/html:`) pada atribut `href`, `src`, `action`, `formaction`, dan `xlink:href` otomatis ditolak.

3. **Tanpa `innerHTML` di ikon SVG** (`client/src/ui/icons.ts`):
   Pada Phase 9B, `icons.ts` diubah dari `wrapper.innerHTML = ...` menjadi `document.createElementNS('http://www.w3.org/2000/svg', ...)`. Kini **tidak ada satu pun** pemanggilan `innerHTML` di seluruh `client/src/`.

4. **Defense in depth pada tampilan** (`idleView.ts`, `activeViews.ts`, `transferView.ts`, `terminalViews.ts`):
   Nama file dan MIME tetap melewati `getSafeDisplayFilename()` dan `sanitizeMimeType()` sebelum ditampilkan di UI.

---

## 3. Validasi Runtime vs Tipe TypeScript

Banyak pemula mengira tipe TypeScript sudah cukup melindungi aplikasi:

```ts
interface DcMetaMessage {
  v: 1;
  type: 'meta';
  name: string;
  size: number;
  mime: string;
  chunkSize: 16384;
}

// TypeScript PERCAYA begitu saja pada cast ini, padahal saat runtime bisa salah!
const msg = JSON.parse(raw) as DcMetaMessage;
```

**Masalahnya:** Saat TypeScript dikompilasi menjadi JavaScript, **semua tipe TypeScript hilang**. Jadi `JSON.parse()` bisa mengembalikan angka negatif, string kosong, array, objek `null`, atau field asing.

### Solusi: Validasi Runtime
BeamP2P memeriksa bentuk data **saat aplikasi berjalan** (*runtime*):
- WebSocket: `parseWsServerMessage()` di `client/src/transport/wsProtocol.ts`
- DataChannel: `parseDcControlMessage()` di `client/src/transfer/dcProtocol.ts`

Contoh pemeriksaan yang dilakukan:
1. Cek ukuran byte UTF-8 sebelum `JSON.parse()` (64 KiB untuk WebSocket, 4 KiB untuk kontrol DataChannel).
2. Pastikan hasil parse adalah **plain object** (`Object.getPrototypeOf(value) === Object.prototype || null`), bukan array, `null`, atau objek aneh.
3. Pastikan `v === 1` dan hanya memiliki kunci (*keys*) yang diizinkan (`hasOnlyKeys`).
4. Pastikan angka byte adalah **safe integer nonnegatif** (`Number.isSafeInteger(x) && x >= 0`).
5. Pastikan SDP tidak kosong/hanya spasi (`value.trim().length > 0`).
6. Pastikan ukuran byte UTF-8 juga diperiksa di `isInvalidErrorFrame()`, bukan hanya `raw.length` (unit UTF-16).

### Validasi Transisi State
Selain bentuk pesan, urutan pesan juga penting. `sessionReducer()` di `client/src/session/reducer.ts` menolak aksi yang datang di fase yang salah, misalnya:
- `ENTER_COMPLETED` diabaikan jika fase belum `'transferring'`.
- `ENTER_TRANSFERRING` diabaikan jika fase belum `'waiting_approval'`.
- `ENTER_ERROR` dan `ENTER_CANCELLED` tidak boleh menimpa status `'completed'` yang sudah sah.

---

## 4. Blob URL dan Keamanan Unduhan

Saat penerima selesai mengunduh semua chunk file, browser merakit data tersebut di memori menjadi **Blob**, lalu membuat alamat lokal sementara menggunakan `URL.createObjectURL(blob)`:

```text
blob:https://beam.example/550e8400-e29b-41d4-a716-446655440000
```

Mengapa Blob URL penting untuk dipahami?
1. **File selalu dianggap biner netral:** Di `client/src/transfer/engine.ts`, Blob selalu dibuat dengan `type: 'application/octet-stream'`, meskipun pengirim mengklaim `text/html` atau `image/svg+xml`.
2. **Hanya unduhan manual:** UI menampilkan `<a href="blob:..." download="nama-aman.ext">` di `client/src/ui/views/terminalViews.ts`. Tidak ada *auto-download* dan tidak ada pratinjau otomatis.
3. **Validasi ketat sebelum dipakai:** `isSafeBlobDownloadUrl()` (`client/src/ui/utils/transferFormat.ts`) menolak:
   - skema lain (`javascript:`, `data:`, `http:`, `https:`)
   - spasi atau karakter kontrol
   - skema bersarang seperti `blob:javascript:...` atau `blob:data:...`
   - `blob:` dari origin yang berbeda dengan halaman aktif
4. **Jangan cabut URL terlalu cepat, jangan lupa mencabutnya saat selesai:**
   - **Jangan** memanggil `URL.revokeObjectURL()` tepat setelah pengguna mengklik **Simpan File**, karena browser mungkin belum selesai menyimpan file (atau pengguna ingin mengklik ulang).
   - **Cabut** URL saat `receivedFile` diganti atau dibersihkan (tombol **Selesai**, ganti mode, reset, atau `pagehide`) melalui `releaseDownload()` di `client/src/app/controller.ts`. Ini mencegah kebocoran memori (*memory leak*).

---

## 5. Content Security Policy (CSP)

**CSP** adalah aturan yang memberi tahu browser: *"Sumber daya mana saja yang boleh dimuat atau dihubungi oleh halaman ini?"*

Di `client/index.html`, BeamP2P memakai:

```html
<meta
  http-equiv="Content-Security-Policy"
  content="default-src 'self'; connect-src 'self' ws://127.0.0.1:8080 ws://localhost:8080 wss:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self';"
/>
```

Makna sederhananya:
- `default-src 'self'`: hanya izinkan file dari domain sendiri.
- `connect-src ...`: membatasi koneksi WebSocket/jaringan. Pada dev mengizinkan `ws://127.0.0.1:8080` dan `ws://localhost:8080`; pada produksi Nginx diperketat menjadi `'self' wss://domain-anda`.
- `img-src 'self' data: blob:`: mengizinkan gambar lokal, `data:`, dan `blob:`. QR code dibuat lokal di `<canvas>`, jadi tidak perlu memanggil server luar.
- `style-src 'self' 'unsafe-inline'`: masih diizinkan agar Vite dev server tetap bisa menyuntikkan CSS saat pengembangan.
- `object-src 'none'`: memblokir Flash/plugin/objek tertanam.
- `base-uri 'none'`: mencegah manipulasi URL relatif lewat tag `<base>`.
- `form-action 'self'`: mencegah form dikirim ke domain asing.

> **Tahukah kamu?** `frame-ancestors 'none'` (anti-clickjacking) **harus** dikirim sebagai HTTP header dari Nginx, karena browser mengabaikannya bila diletakkan di tag `<meta>`.

---

## 6. Browser Security Headers (untuk Nginx Produksi)

Selain CSP, server web produksi (Nginx) sebaiknya mengirim header keamanan tambahan:

| Header | Fungsi Sederhana |
|---|---|
| `Strict-Transport-Security` | Memaksa browser selalu memakai HTTPS setelah kunjungan pertama. |
| `Referrer-Policy: no-referrer` | Melarang browser membocorkan alamat halaman saat ini ke situs lain. |
| `X-Content-Type-Options: nosniff` | Mencegah browser menebak-nebak tipe file secara sembarangan. |
| `X-Frame-Options: DENY` | Mencegah halaman BeamP2P disisipkan di dalam `<iframe>` situs penyerang (*clickjacking*). |
| `Permissions-Policy` | Mematikan akses fitur sensitif yang tidak dipakai BeamP2P (kamera, mikrofon, lokasi, dll.). |

Contoh lengkap konfigurasi Nginx tersedia di [client-security.md](../security/client-security.md).

---

## 7. Privasi Sisi Klien

Sesuai PRD NFR-01, aplikasi klien BeamP2P dirancang agar tidak meninggalkan jejak data transfer:
- **Tanpa penyimpanan persisten:** Tidak memakai `localStorage`, `sessionStorage`, `indexedDB`, atau `cookie`.
- **Tanpa log produksi:** Tidak ada `console.log`/`warn`/`error` di `client/src/` agar kode ruang, nama file, SDP, atau fingerprint tidak bocor ke console browser.
- **Tanpa analytics / telemetry pihak ketiga:** Tidak ada `fetch()`, `XMLHttpRequest`, maupun `sendBeacon()`.
- **Bersihkan fragment QR secepatnya:** Di `client/src/ui/utils/joinFragment.ts`, tautan `https://domain/#join=042731` dibaca sekali lalu langsung dihapus dari address bar dengan `window.history.replaceState()`.
- **Lepaskan referensi file lokal:** `this.sourceFile` dibersihkan ke `null` saat file dihapus, sesi di-reset, atau halaman ditinggalkan (`pagehide`).

---

## 8. Cara Menguji Proteksi Ini

Seluruh tes keamanan baru berada di `client/tests/security.test.mjs` dan ikut dijalankan bersama suite lain lewat:

```powershell
Set-Location client
npm test
npm run build
```

Hal yang diuji secara otomatis:
- Tidak ada `innerHTML`, `eval`, `localStorage`, `sessionStorage`, `indexedDB`, `cookie`, `console.*`, atau `fetch()` di `client/src/`.
- Payload XSS di nama file, MIME, dan pesan error selalu dirender sebagai teks.
- `el()` memblokir atribut `on*` dan URL berbahaya (`javascript:`, `data:text/html:`).
- Sanitasi nama file (path traversal, bidi, UTF-8 255 byte) dan MIME ketat.
- Penolakan `blob:` lintas origin dan skema bersarang (`blob:javascript:...`).
- Penolakan *prototype pollution* (`__proto__`), payload UTF-8 > 4 KiB, dan SDP kosong.
- Penolakan transisi state tidak sah atau event terlambat di `sessionReducer`.
- Pembersihan fragment `#join=...` dan validasi tag `<meta>` CSP/referrer di `client/index.html`.
