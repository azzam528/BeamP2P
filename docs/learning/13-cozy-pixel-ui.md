# Belajar Phase 13 — Membangun Antarmuka Cozy Retro Pixel di BeamP2P

Panduan belajar ini ditulis untuk pemula yang ingin memahami bagaimana tampilan **BeamP2P Phase 13** dibuat menggunakan HTML, CSS modern, SVG pixel-art, dan TypeScript murni tanpa framework seperti React atau Vue.

---

## 1. Bagaimana State Menentukan Apa yang Dilihat Pengguna?

BeamP2P menggunakan pendekatan **state-driven UI**: antarmuka selalu merupakan hasil terjemahan langsung dari objek `SessionState` (`client/src/session/types.ts`).

Contoh nyata di `client/src/app/controller.ts`:

```ts
switch (state.phase) {
  case 'idle':
    return createIdleView(state, this.profile, ...);
  case 'waiting':
  case 'connecting':
  case 'handshaking':
  case 'waiting_approval':
  case 'transferring':
    return createActiveView(state, ...);
  case 'completed':
    return createCompletedView(state, ...);
  case 'error':
  case 'cancelled':
    return createTerminalErrorView(state, ...);
}
```

Lanskap latar belakang juga ikut membaca `state.phase`:

```ts
export function resolveSceneMood(state: SessionState): ComputerMood {
  return state.phase;
}
```

Artinya:
- Saat `phase === 'transferring'`, komputer CRT berganti ekspresi aktif dan paket pixel bergerak.
- Saat `phase === 'completed'`, komputer CRT tersenyum gembira dan konfeti muncul.
- Saat `phase === 'error'`, komputer CRT berubah sedih dan jalur koneksi menjadi merah.
- **Tidak ada simulasi palsu**: paket hanya bergerak jika aplikasi benar-benar berada di fase `transferring` dan tidak sedang `reconnecting`.

---

## 2. Design Tokens & Theme Switching (Siang / Malam)

*Design tokens* adalah variabel CSS yang menyimpan keputusan desain di satu tempat (`client/src/styles/tokens.css`).

```css
:root {
  --window-bg: #fff4d6;
  --ink: #171b4b;
  --cta-bg: #ffd54a;
}

[data-theme="night"] {
  --window-bg: #242a5c;
  --ink: #fff4d6;
  --cta-bg: #ffd54a;
}
```

Mengapa cara ini sangat rapi?
Karena semua komponen cukup memakai `background-color: var(--window-bg)`. Ketika `applyTheme('night')` mengubah atribut `<html data-theme="night">`, seluruh warna langit, gunung, jendela, tombol, dan teks berubah serentak tanpa perlu mengganti class pada puluhan elemen!

---

## 3. Local Storage dengan Prinsip Privasi Ketat

Pada `client/src/ui/utils/theme.ts`, `localStorage` hanya digunakan untuk menyimpan satu preferensi tampilan:

```ts
const THEME_STORAGE_KEY = 'beamp2p-theme';

function isValidTheme(value: unknown): value is BeamTheme {
  return value === 'day' || value === 'night';
}
```

Hal penting yang perlu ditiru:
1. Bungkus akses `localStorage` dengan `try / catch` karena sebagian browser memblokirnya pada mode privat ketat.
2. Selalu validasi data yang dibaca (`isValidTheme`) — jangan langsung mempercayai isi storage.
3. Jangan pernah menyimpan data sensitif seperti kode ruang, nama file, atau isi file.

---

## 4. Teknik Pixel-Art dengan SVG & RLE (Run-Length Encoding)

Alih-alih menggambar ratusan `<rect>` secara manual atau memakai gambar PNG buram, `client/src/ui/pixelArt/sprite.ts` mengubah peta karakter menjadi SVG tajam:

```ts
const SVG_NS = 'http://www.w3.org/2000/svg';
svg.setAttribute('shape-rendering', 'crispEdges');
```

Contoh sprite kecil:

```ts
renderPixelSprite(
  [
    'KK..',
    '.YY.',
  ],
  { K: '#171B4B', Y: '#FFD54A' },
);
```

Fungsi tersebut juga menggabungkan piksel berurutan yang warnanya sama pada satu baris (**RLE horizontal**). Jadi `'KK'` menjadi **satu** `<rect width="2">` bukan dua `<rect width="1">`. Hasilnya lebih ringan, tajam pada layar Retina, dan dibangun aman via `document.createElementNS` (tanpa `innerHTML`).

---

## 5. Manipulasi DOM Aman

BeamP2P melarang `innerHTML` untuk mencegah celah XSS dari nama file berbahaya (misalnya file bernama `<img src=x onerror=alert(1)>.png`). Semua elemen dibuat lewat helper `el()` (`client/src/ui/dom.ts`) yang selalu menggunakan `textContent` / `createTextNode`.

---

## 6. Animasi CSS Keyframes & Timing `steps()`

Animasi modern biasanya memakai kurva halus (`ease-in-out`). Untuk estetika game 16-bit, kita memakai fungsi waktu bertahap `steps(...)`:

```css
.animate-folder-bob {
  animation: folder-bob 2.2s steps(4, end) infinite;
}

.scene-cloud-1 {
  animation: cloud-drift-slow 26s steps(24, end) infinite;
}
```

### Jebakan SVG Transform yang Berhasil Kita Temukan!
Saat menguji animasi kedipan mata komputer CRT, menggunakan `transform: scaleY(0.15)` langsung pada elemen `<g transform="translate(4, 4)">` akan **menimpa** posisi `translate(4, 4)` sehingga mata meloncat ke sudut kiri atas!

Solusinya di `client/src/styles/scene.css`: terapkan animasi pada elemen `<rect>` di dalam `<g>` dengan menambahkan `transform-box: fill-box; transform-origin: center;`.

---

## 7. Event Listeners & Dialog Bantuan

Pada `client/src/ui/views/idleView.ts`, *dropzone* merespons beberapa event penting:
- `dragover` → panggil `event.preventDefault()` (wajib agar browser mengizinkan `drop`) dan buka sprite folder pixel.
- `dragleave` → tutup kembali folder.
- `drop` → teruskan `event.dataTransfer?.files` ke `callbacks.onPickFiles`.
- `click` dan `keydown` (`Enter`/`Space`) → buka pemilih file agar tetap bisa dipakai dengan keyboard.

Pada `client/src/ui/components/helpDialog.ts`, elemen HTML `<dialog>` bawaan browser dipakai sehingga tombol `Escape` dan fokus modal bekerja otomatis.

---

## 8. Tata Letak Responsif

Di `client/src/styles/scene.css`, dekorasi latar disederhanakan bertahap lewat `@media`:
- Layar lebar (`>1120px`): seluruh lanskap, 2 komputer CRT, 4 pohon pinus, jalur bintang tampil penuh.
- Tablet (`<=900px`): elemen tepi diperkecil dan sedikit diredupkan.
- Mobile (`<=640px`): komputer CRT, pohon pinus, bunga, dan jalur arc disembunyikan agar layar kecil fokus penuh pada tombol transfer tanpa *horizontal overflow*.

---

## 9. Aksesibilitas & Performa Animasi

1. **Hormati `prefers-reduced-motion`:** pengguna yang sensitif terhadap gerakan tidak akan melihat animasi bergerak.
2. **Jeda saat tab tersembunyi:** `initSceneVisibilityPause()` mendengarkan `visibilitychange` dan memasang `data-page-hidden="true"` sehingga CSS otomatis menjalankan `animation-play-state: paused`.
3. **Pisahkan DOM statis dari DOM dinamis:** di `BeamAppController`, lanskap pixel dipasang sekali di `constructor`, bukan dihancurkan dan dibuat ulang setiap 500 ms saat progress bar diperbarui.

---

## 10. Latihan Praktis untuk Pemula

1. **Buat bunga pixel baru:** Tambahkan varian warna `'blue'` (`#70D6FF`) pada `createPixelFlower` di `client/src/ui/pixelArt/sprites.ts`, lalu letakkan satu bunga di tepi kiri padang rumput pada `client/src/ui/components/landscape.ts`.
2. **Ubah kecepatan awan:** Ubah durasi `cloud-drift-slow` di `client/src/styles/scene.css` dari `26s` menjadi `40s` dan rasakan perbedaannya.
3. **Tambahkan ekspresi CRT baru:** Ubah pola titik mata pada `CRT_FACES.idle` di `client/src/ui/pixelArt/sprites.ts` dan periksa hasilnya di browser.
4. **Uji `prefers-reduced-motion`:** Buka DevTools → *Rendering* → aktifkan *Emulate CSS media feature prefers-reduced-motion: reduce*. Pastikan awan, paket, dan konfeti berhenti bergerak.
5. **Uji `visibilitychange`:** Buka tab lain lalu periksa atribut `data-page-hidden` pada elemen `<html>` saat tab aktif kembali.
6. **Buat warna tema khusus:** Coba ganti `--titlebar-bg` pada mode malam di `client/src/styles/tokens.css` sambil menjaga kontras teks putih tetap nyaman dibaca.
