# Keamanan Sisi Klien (Client Security Hardening) — BeamP2P Phase 9B

Dokumen ini merangkum arsitektur keamanan sisi browser pada aplikasi klien BeamP2P (`client/`), kontrol yang sudah ada maupun yang diperkuat pada **Phase 9B**, rekomendasi *Content Security Policy* (CSP) dan HTTP security headers untuk deployment Nginx, keterbatasan yang tersisa, serta persyaratan integrasi dengan backend Go.

---

## 1. Ringkasan Kontrol Keamanan Klien

| Area | Status | Implementasi Utama |
|---|---|---|
| Safe DOM rendering | Diperkuat | Helper `el()` (`client/src/ui/dom.ts`) selalu memakai `textContent` / `createTextNode`, menolak atribut `on*` serta skema URL berbahaya (`javascript:`, `vbscript:`, `data:text/html:`). `icons.ts` tidak lagi memakai `innerHTML` dan membangun SVG dengan `document.createElementNS`. |
| Validasi & sanitasi metadata | Diperkuat | `sanitizeFilename()` dan `sanitizeMimeType()` (`client/src/transfer/metadata.ts`) menjaga batas 1–255 byte UTF-8, normalisasi NFC, membuang separator path/karakter kontrol/penanda bidi, menolak input non-string, dan memvalidasi pola MIME `type/subtype` ketat. |
| Pencegahan eksekusi/preview otomatis | Terjaga | Tidak ada `<iframe>`, `<object>`, `<embed>`, pratinjau file otomatis, maupun `window.open()`. File yang diterima selalu dirakit menjadi `Blob` dengan tipe `application/octet-stream`. |
| Keamanan unduhan & Blob URL | Diperkuat | `canOfferRealDownload()` dan `isSafeBlobDownloadUrl()` (`client/src/ui/utils/transferFormat.ts`) memeriksa fase, peran, kecocokan byte, skema `blob:`, menolak skema bersarang (`blob:javascript:...`), dan mencocokkan origin halaman. `BeamAppController.dispatch()` mencabut URL lama saat `receivedFile` diganti atau dibersihkan, bukan saat klik **Simpan File**. |
| Validasi pesan WebSocket & WebRTC | Diperkuat | `parseWsServerMessage()` (`client/src/transport/wsProtocol.ts`) dan `parseDcControlMessage()` (`client/src/transfer/dcProtocol.ts`) memeriksa objek polos (`Object.prototype` / `null`), versi `v: 1`, whitelist field, batas byte UTF-8, SDP non-kosong, batas candidate ICE (128), dan `isInvalidErrorFrame()` berbasis byte UTF-8. |
| Penjagaan state & event usang | Diperkuat | `sessionReducer` (`client/src/session/reducer.ts`) memvalidasi transisi fase dan mencegah penimpaan *terminal state* (`completed`, `error`, `cancelled`). `RoomDriver`, `WebRtcSession`, `PeerHandshakeSession`, dan `FileTransfer` memakai token generasi agar callback usang diabaikan. |
| Verifikasi peer & izin eksplisit | Terjaga | Kode verifikasi DTLS dihitung dari fingerprint SHA-256 kedua endpoint (`client/src/transport/verification.ts`). Nol pesan `meta` sebelum konfirmasi pengirim dan nol byte isi file sebelum penerima menekan **Terima**. |
| Privasi sisi klien | Terjaga | Nol penggunaan `localStorage`, `sessionStorage`, `indexedDB`, `document.cookie`, `console.*`, `fetch()`, `XMLHttpRequest`, maupun `sendBeacon()`. Fragmen `#join=XXXXXX` dibersihkan segera via `history.replaceState`. |

---

## 2. Rekomendasi Content Security Policy (CSP)

### 2.1 Mode Pengembangan (Vite Dev Server)

Di `client/index.html`, `<meta http-equiv="Content-Security-Policy">` disetel agar kompatibel dengan pengembangan lokal Vite tanpa merusak HMR, WebSocket lokal, WebRTC, QR `<canvas>`, maupun unduhan Blob:

```text
default-src 'self';
connect-src 'self' ws://127.0.0.1:8080 ws://localhost:8080 wss:;
img-src 'self' data: blob:;
style-src 'self' 'unsafe-inline';
object-src 'none';
base-uri 'none';
form-action 'self';
```

Alasan tiap direktif:
- `default-src 'self'` — hanya izinkan sumber daya dari origin sendiri secara default.
- `connect-src 'self' ws://127.0.0.1:8080 ws://localhost:8080 wss:` — mengizinkan koneksi signaling WebSocket lokal saat dev dan `wss:` untuk produksi. STUN/ICE WebRTC (UDP) tidak diblokir oleh `connect-src` di browser modern.
- `img-src 'self' data: blob:` — menjaga kompatibilitas favicon/gambar lokal serta `data:`/`blob:`. Kode QR sendiri dirender langsung pada `<canvas>` menggunakan paket `qrcode` lokal.
- `style-src 'self' 'unsafe-inline'` — diperlukan agar injeksi CSS dari Vite dev server tetap berjalan normal.
- `object-src 'none'` — memblokir plugin lama (`<object>`, `<embed>`).
- `base-uri 'none'` — mencegah injeksi tag `<base>` untuk membajak URL relatif.
- `form-action 'self'` — mencegah pengiriman form ke origin eksternal.

> **Catatan penting:** Direktif `frame-ancestors 'none'` **tidak berlaku** di dalam tag `<meta http-equiv="Content-Security-Policy">` dan akan memicu peringatan di browser. Kirimkan `frame-ancestors 'none'` melalui HTTP response header pada reverse proxy (Nginx).

### 2.2 Produksi (Nginx HTTP Response Header)

Pada produksi HTTPS/WSS, batasi `connect-src` hanya ke origin aplikasi dan endpoint `wss://` milik sendiri (tanpa `ws://127.0.0.1:8080` dan tanpa wildcard `wss:`):

```nginx
# Ganti beam.example.com dengan domain produksi BeamP2P.
add_header Content-Security-Policy "default-src 'self'; connect-src 'self' wss://beam.example.com; img-src 'self' data: blob:; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none';" always;
```

> **Catatan tentang `style-src` produksi:** Semua gaya dinamis di `transferView.ts` kini disetel via CSSOM (`barFill.style.width = ...`) alih-alih atribut `style=""`. Sebelum menghapus `'unsafe-inline'` dari `style-src` pada produksi, uji build `client/dist/` di Chrome, Firefox, dan Safari untuk memastikan tidak ada library atau animasi yang memicu pelanggaran CSP.

---

## 3. Rekomendasi Browser Security Headers untuk Nginx

Contoh konfigurasi header keamanan untuk server block HTTPS produksi:

```nginx
server {
    listen 443 ssl http2;
    server_name beam.example.com;

    # Nonaktifkan header versi server
    server_tokens off;

    # Paksa HTTPS (aktifkan includeSubDomains hanya jika seluruh subdomain siap HTTPS)
    add_header Strict-Transport-Security "max-age=31536000" always;

    # Jangan kirim URL/path/origin ke pihak ketiga
    add_header Referrer-Policy "no-referrer" always;

    # Cegah MIME sniffing oleh browser
    add_header X-Content-Type-Options "nosniff" always;

    # Proteksi clickjacking (pendamping CSP frame-ancestors 'none')
    add_header X-Frame-Options "DENY" always;

    # Batasi izin fitur browser yang tidak dipakai BeamP2P (PRD Bagian 6)
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), clipboard-read=()" always;

    # CSP produksi ketat (tanpa ws:// localhost dan tanpa wildcard wss:)
    add_header Content-Security-Policy "default-src 'self'; connect-src 'self' wss://beam.example.com; img-src 'self' data: blob:; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none';" always;

    root /var/www/beamp2p/dist;
    index index.html;

    location / {
        try_files $uri /index.html;
    }

    location /ws {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
        proxy_send_timeout 15s;
    }

    location /healthz {
        proxy_pass http://127.0.0.1:8080/healthz;
    }
}
```

### Hal yang perlu diperhatikan saat memakai header di Nginx
- **Pewarisan `add_header` di Nginx:** Jika blok `location` mendefinisikan `add_header` sendiri, header di level `server` tidak otomatis diwarisi. Pastikan header keamanan tetap ada pada respons HTML maupun aset.
- **Jangan aktifkan COEP `require-corp` / COOP tanpa uji menyeluruh:** WebRTC, QR, dan beberapa alur unduhan browser perlu diuji terlebih dahulu jika ingin menambah header isolasi lintas origin.
- **Akses log:** Sesuai PRD NFR-01, hindari pencatatan IP, kode room, SDP, maupun header sensitif di log akses produksi.

---

## 4. Keterbatasan yang Masih Ada (Residual Risks)

1. **Kompromi origin JavaScript:** Jika server hosting atau bundle JavaScript disusupi penyerang, kontrol keamanan sisi browser (sanitasi, validasi, verifikasi kode) tidak dapat melindungi pengguna.
2. **Keamanan isi file:** BeamP2P memindahkan byte asli tanpa memindai malware. Peringatan eksplisit tetap ditampilkan kepada penerima sebelum menekan **Terima**.
3. **Pengiriman `meta` di HTML vs HTTP header:** Tag `<meta http-equiv="Content-Security-Policy">` tidak mendukung `frame-ancestors`. Perlindungan clickjacking penuh baru aktif setelah Nginx/reverse proxy mengirim HTTP header yang direkomendasikan.
4. **Keterbatasan `ws://` lokal di `<meta>` dev:** File `client/index.html` masih menyertakan `ws://127.0.0.1:8080 ws://localhost:8080 wss:` agar Vite dev bekerja mulus. Pada produksi, header Nginx harus menimpa dengan `connect-src 'self' wss://<domain>`.
5. **Integritas file otomatis di luar MVP:** Verifikasi checksum SHA-256 isi file dijalankan oleh penguji di luar aplikasi sesuai PRD bagian 9.2; kode verifikasi DTLS melindungi kanal komunikasi, bukan memindai atau meng-hash isi file.
6. **Tidak ada pemeriksaan browser nyata (Playwright) di phase ini:** Pengujian UI otomatis menggunakan fake DOM di Node.js. Uji matriks lintas browser (Chrome, Firefox, Safari macOS, Safari iOS) tetap diperlukan sebelum rilis v1.0.

---

## 5. Persyaratan Integrasi dengan Backend Go

1. **Kontrak WebSocket v1 tetap identik:** Perubahan Phase 9B tidak mengubah struktur JSON `create`, `created`, `join`, `joined`, `offer`, `answer`, `ice-candidate`, `ready`, `detached`, `error`, maupun `peer-left`.
2. **Validasi Origin & ukuran frame di backend:** Backend Go tetap harus memvalidasi header `Origin` terhadap allowlist produksi, membatasi frame ≤64 KiB, menolak field asing/versi lain, serta mengirim close code standar (`1008`, `1009`, `1013`, `1000`).
3. **Rate limiting & batas kapasitas:** Klien memetakan `RATE_LIMITED`, `SERVER_BUSY`, `ROOM_FULL`, `ROOM_EXPIRED`, dan `ROOM_UNAVAILABLE` ke pesan Bahasa Indonesia yang sesuai (`client/src/app/messages.ts` dan `client/src/ui/views/terminalViews.ts`).
4. **Penutupan TLS di proxy:** Di produksi, frontend selalu membuka `wss://<origin>/ws` ketika halaman dimuat lewat `https://` (`client/src/config/env.ts`).
5. **Sinkronisasi CSP header:** Bila produksi memakai domain WebSocket berbeda dari origin HTML, tambahkan domain `wss://` tersebut secara eksplisit pada `connect-src` di Nginx.
