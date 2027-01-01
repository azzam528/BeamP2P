# Sistem Desain — Cozy Retro Pixel Desktop (BeamP2P Phase 13)

Dokumen ini menjelaskan konsep visual, palet warna, tipografi, design tokens, arsitektur CSS, teknik pixel-art SVG, tema siang/malam, aksesibilitas, responsivitas, dan pertimbangan performa pada desain ulang **BeamP2P Phase 13**.

---

## 1. Konsep Visual

Tema utama Phase 13 adalah **Cozy Retro Pixel Desktop** — perpaduan antara antarmuka sistem operasi desktop 1990-an yang taktil dan lanskap pedesaan 16-bit yang tenang.

- **Metafora utama:** Dua komputer CRT retro berada di tepi padang rumput yang dipisahkan sungai kecil; di tengahnya berdiri jendela aplikasi `BeamP2P.exe` tempat pengguna mengirim dan menerima file secara langsung.
- **Prinsip utama:**
  - Sudut tajam (`border-radius: 0`), garis tepi tebal, dan bayangan solid offset.
  - Tanpa *glassmorphism*, tanpa gradien modern generik, tanpa ikon emoji.
  - Tanpa kontrol jendela palsu (tidak ada tombol minimize/maximize/close tiruan pada `BeamP2P.exe`).
  - Jendela utama tetap menjadi titik fokus visual paling kuat; latar lanskap bersifat dekoratif (`pointer-events: none`, `aria-hidden="true"`).
  - Seluruh status visual (ekspresi CRT, paket bergerak, progres bar, konfeti) selalu mencerminkan *real application state* dari `SessionState`.

---

## 2. Palet Warna

Fondasi palet didefinisikan di `client/src/styles/tokens.css`:

| Nama | Kode Hex | Peran Utama |
|---|---|---|
| Sky Blue | `#70D6FF` | Latar langit mode siang & aksen air |
| Meadow Green | `#8ED36A` | Padang rumput, tombol Terima, progres berhasil |
| Butter Yellow | `#FFD54A` | Tombol aksi utama (CTA), folder pixel, bintang jalur |
| Warm Cream | `#FFF4D6` | Permukaan jendela desktop & top bar mode siang |
| Periwinkle | `#6778E8` | Title bar `BeamP2P.exe` & aksen sekunder |
| Midnight Navy | `#171B4B` | Garis tepi utama, teks utama, bayangan solid offset |
| Strawberry Red | `#F87575` | Status error, penolakan, pembatalan |
| Sunset Orange | `#F4A261` | Bayangan folder, peringatan, status *reconnecting* |

### Perbandingan Mode Siang & Mode Malam

| Token Semantik | Mode Siang (`[data-theme="day"]`) | Mode Malam (`[data-theme="night"]`) |
|---|---|---|
| `--canvas` | `#70D6FF` | `#12173C` |
| `--topbar-bg` | `#FFF4D6` | `#1E2352` |
| `--window-bg` | `#FFF4D6` | `#242A5C` |
| `--window-body-bg` | `#FFF7E2` | `#1C214D` |
| `--titlebar-bg` | `#6778E8` | `#4854B8` |
| `--ink` | `#171B4B` | `#FFF4D6` |
| `--crt-glow` | `transparent` | `rgba(112, 214, 255, 0.35)` |

Mode malam menggunakan langit biru tua, bulan pixel, bintang berkelip, gunung ungu gelap, kunang-kunang, serta efek cahaya lembut pada monitor CRT.

---

## 3. Tipografi Self-Hosted

Seluruh font berlisensi **SIL Open Font License 1.1 (OFL-1.1)** disimpan lokal di `client/public/fonts/` agar:
- Tidak ada permintaan jaringan ke CDN eksternal.
- Kebijakan *Content Security Policy* (`default-src 'self'`) tetap utuh.

| Font | Variabel Token | Penggunaan |
|---|---|---|
| **Pixelify Sans** | `--font-display` | Branding `BeamP2P`, judul layar, tombol utama, navigasi |
| **Silkscreen** | `--font-pixel` | Label pendek, *badge*, *stepper*, title bar `BeamP2P.exe` |
| **IBM Plex Mono** | `--font-mono` | Paragraf, kode ruang 6 digit, kode verifikasi DTLS, ukuran file, kecepatan, ETA, nama file, pesan error |

Catatan lisensi tersimpan di `client/public/fonts/LICENSES.md`.

---

## 4. Arsitektur CSS Modular

Entrypoint `client/src/styles.css` memuat modul terfokus agar mudah dipelihara:

```text
client/src/styles.css
├── styles/fonts.css       # @font-face lokal (.woff2)
├── styles/tokens.css      # Palet dasar, token siang/malam, @theme Tailwind
├── styles/animations.css  # @keyframes stepped, pause saat tab tersembunyi, reduced motion
├── styles/pixel-ui.css    # Top bar, window frame, tab folder, tombol bevel, progres, dialog
└── styles/scene.css       # Lanskap full-viewport, CRT, jalur koneksi, aturan responsif
```

---

## 5. Komponen Desain Utama

| Komponen | File | Peran |
|---|---|---|
| Top Bar | `client/src/ui/components/header.ts` | Logo amplop bersayap, `BeamP2P`, `Cara pakai`, toggle tema, tautan `GitHub` (`https://github.com/zamabd/BeamP2P`) |
| Dialog Bantuan | `client/src/ui/components/helpDialog.ts` | `<dialog>` semantik `CaraPakai.txt` dengan instruksi langkah demi langkah & tombol `Escape` |
| Bingkai Jendela | `client/src/ui/components/windowFrame.ts` | Title bar periwinkle, ikon disket, `BeamP2P.exe`, garis diagonal dekoratif, footer keamanan |
| Tab Mode | `client/src/ui/components/modeSwitch.ts` | Tab folder `Kirim` & `Terima` dengan ARIA `tablist` dan navigasi panah/Home/End |
| Stepper Alur | `client/src/ui/components/stepper.ts` | Blok pixel 4 tahap (`Ruang`, `Koneksi`, `Izin`, `Transfer`) |
| Lanskap Pixel | `client/src/ui/components/landscape.ts` | Lingkungan 16-bit full-viewport yang dipasang sekali dan diperbarui lewat atribut `data-scene-mood` |
| Kode QR | `client/src/ui/components/qrCode.ts` | QR lokal dari paket `qrcode` dengan *quiet zone* putih dan modul `#171B4B` |
| Catatan Privasi | `client/src/ui/components/privacyNote.ts` | `<details>` ringkas menjelaskan batas zero-storage & STUN |

---

## 6. Pemetaan Ekspresi Komputer CRT

Sprite komputer CRT (`client/src/ui/pixelArt/sprites.ts`) memiliki ekspresi yang terikat langsung pada `SessionState['phase']`:

- `idle` → berkedip tenang (`crt-blink`).
- `waiting` → menengok mencari pasangan (`crt-search`).
- `connecting` → fokus menghubungkan jalur WebRTC.
- `handshaking` → tersenyum lembut saat verifikasi DTLS.
- `waiting_approval` → menunggu keputusan penerima.
- `transferring` → antusias aktif, paket pixel bergerak di jalur putus-putus (berhenti bila `reconnecting`).
- `completed` → gembira dengan pipi merona + konfeti pixel singkat.
- `error` / `cancelled` → sedih/kecewa, garis koneksi berubah menjadi merah redup.

---

## 7. Tema Persisten & Keamanan

Pengelola tema di `client/src/ui/utils/theme.ts`:
- Hanya menggunakan **satu kunci**: `beamp2p-theme`.
- Hanya menerima **dua nilai valid**: `'day'` atau `'night'`.
- Tidak pernah menyimpan nama file, isi file, kode ruang, SDP, atau data sesi apa pun.
- Menyesuaikan `prefers-color-scheme: dark` bila belum ada preferensi tersimpan.
- Dijaga oleh pengujian audit statis di `client/tests/security.test.mjs` sehingga file lain di `client/src/` tetap bebas dari `localStorage`.

---

## 8. Responsivitas

Tata letak diuji pada 7 ukuran viewport tanpa *horizontal scrolling* (`scrollWidth <= innerWidth`):

| Viewport | Strategi |
|---|---|
| `1920×1080`, `1440×900`, `1366×768` | Lanskap penuh dengan 4 awan, gunung, 4 pohon pinus, 2 komputer CRT, jalur bintang, dan jendela utama tanpa scroll |
| `1024×768` | Komputer CRT & pinus sedikit diperkecil, pohon pinus sekunder disembunyikan |
| `768×1024` | Awan kecil disembunyikan, dekorasi tepi diredupkan agar fokus tetap pada jendela transfer |
| `390×844`, `360×800` | Komputer CRT, pinus, bunga, dan jalur arc disembunyikan; top bar ringkas 1 baris; tombol ramah sentuhan |

---

## 9. Aksesibilitas & Performa

- **Aksesibilitas:** HTML semantik (`<header>`, `<nav>`, `<main>`, `<section>`, `<dialog>`), navigasi keyboard lengkap, indikator fokus ganda (`outline` Butter Yellow + `box-shadow` Navy), `aria-live="polite"` untuk pengumuman perubahan state, `role="progressbar"` lengkap tanpa spam pembacaan layar setiap 500 ms.
- **Reduced motion:** Blok `@media (prefers-reduced-motion: reduce)` menonaktifkan seluruh animasi dekoratif, konfeti, paket bergerak, dan transisi tombol.
- **Efisiensi DOM:** Lanskap pixel dipasang sekali di `BeamAppController` (bukan di dalam `render()`). Saat progres transfer diperbarui tiap ~500 ms, lanskap tidak dibangun ulang.
- **Hemat CPU saat tab tersembunyi:** Listener `visibilitychange` menetapkan `data-page-hidden="true"` pada `<html>` sehingga animasi CSS dekoratif otomatis dijeda (`animation-play-state: paused`).
- **Tanpa `innerHTML`:** Seluruh ikon dan sprite dibangun menggunakan `document.createElementNS` + penggabungan piksel horizontal (RLE).
