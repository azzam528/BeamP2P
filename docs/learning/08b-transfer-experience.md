# Panduan Belajar Phase 8B — Pengalaman Transfer & Pemulihan Kegagalan UI

Dokumen ini menjelaskan peningkatan antarmuka (*User Interface*) pada **Phase 8B** proyek **BeamP2P** dengan Bahasa Indonesia yang sederhana untuk pemula frontend dan TypeScript.

Fokus Phase 8B adalah meningkatkan **kejelasan progres transfer**, **umpan balik koneksi**, **penanganan error & pemulihan**, **tampilan sukses pengirim vs penerima**, **responsivitas lintas layar**, serta **aksesibilitas** — **tanpa mengubah** *transfer engine*, WebRTC, *session reducer*, *controller*, backend Go, maupun protokol kabel (*wire protocol*).

---

## 1. Bagaimana State Transfer Sampai ke UI (*Data Flow*)

BeamP2P memakai prinsip **aliran data satu arah** (*one-way data flow*). Komponen UI tidak pernah membaca WebRTC DataChannel secara langsung dan tidak pernah membuat timer progres palsu.

```text
FileTransfer (client/src/transfer/engine.ts)
  └─ memanggil onMetrics(metrics) tiap ~500 ms (atau saat reconnect / fin)
RoomDriver (client/src/app/roomDriver.ts)
  └─ meneruskan dispatch({ type: 'UPDATE_TRANSFER', metrics })
BeamAppController.dispatch (client/src/app/controller.ts)
  └─ menjalankan sessionReducer(prev, action) -> menghasilkan SessionState baru
  └─ memanggil this.render()
activeViews.ts -> transferView.ts / terminalViews.ts
  └─ membaca state.transfer, state.connectionStage, state.outcomeCode, state.receivedFile
  └─ membangun elemen DOM baru dengan helper aman el()
```

### Mengapa pemisahan ini penting?
- **Jujur terhadap kenyataan**: jika koneksi macet, angka tidak pernah berjalan sendiri.
- **Aman dari konflik kerja paralel**: agen lain bisa menyempurnakan `engine.ts` selama bentuk `SessionState` (`client/src/session/types.ts`) tetap sama.
- **Mudah diuji**: seluruh fungsi format dan pemetaan pesan dapat diuji langsung di Node.js tanpa membuka browser.

---

## 2. State-Driven UI (UI yang Digerakkan oleh State)

Dalam **state-driven UI**, layar adalah hasil langsung dari data saat ini:

$$\text{UI} = f(\text{SessionState})$$

Contoh nyata di BeamP2P:

| Isi `SessionState` | Tampilan yang Dirender | File |
| --- | --- | --- |
| `phase: 'connecting'` + `connectionStage: 'negotiating'` | Indikator 3 tahap **Perangkat → Negosiasi → Channel** | `client/src/ui/views/activeViews.ts` |
| `phase: 'transferring'` + `transfer.reconnecting: true` | Lencana & banner gangguan koneksi sementara; kecepatan & ETA menjadi `—` | `client/src/ui/views/transferView.ts` |
| `phase: 'transferring'` + `transfer.awaitingConfirmation: true` | Judul *Menunggu konfirmasi penerima*, ETA disembunyikan (`—`) | `client/src/ui/views/transferView.ts` |
| `phase: 'completed'` + `role: 'sender'` | Layar **Pengirim · Terkonfirmasi** dan tombol **Kirim Lagi** | `client/src/ui/views/terminalViews.ts` |
| `phase: 'completed'` + `role: 'receiver'` | Layar **Penerima · Siap disimpan**, tautan unduh nyata/mock, dan tombol **Selesai** | `client/src/ui/views/terminalViews.ts` |
| `phase: 'error'` / `'cancelled'` | Pesan error Bahasa Indonesia, **Langkah yang bisa dicoba**, dan tombol pemulihan | `client/src/ui/views/terminalViews.ts` |

> **Aturan emas:** Jangan pernah menampilkan tahap atau tombol yang seolah-olah berfungsi jika state/handler-nya tidak ada. Contohnya, indikator 3 tahap WebRTC di `activeViews.ts` **hanya** dirender saat `state.connectionStage !== null` (mode nyata) dan disembunyikan saat `null` (mode mock).

---

## 3. Rendering & Manipulasi DOM yang Aman

BeamP2P tidak memakai React atau Vue; ia memakai helper DOM kecil bernama `el()` di `client/src/ui/dom.ts`.

### Mengapa tidak memakai `innerHTML` untuk data pengguna?
Nama file berasal dari perangkat lain (misalnya `"><img src=x onerror=alert(1)>.pdf`). Jika dimasukkan ke `innerHTML`, browser bisa mengeksekusi skrip berbahaya (**XSS**).

Dengan `el()`:
- Teks selalu dipasang lewat `node.textContent = options.text` atau `document.createTextNode(...)`.
- Browser memperlakukan teks tersebut murni sebagai karakter biasa, bukan kode HTML.
- Selain itu, nama file tetap dibersihkan lagi lewat `getSafeDisplayFilename()` (*defense in depth*).

### Meredam kedipan (*flicker*) saat *re-render* penuh
Saat ini `BeamAppController.dispatch()` memanggil `clear(this.root)` lalu membangun ulang DOM setiap ~500 ms ketika `UPDATE_TRANSFER` tiba.

Agar pengguna tidak melihat animasi masuk berulang-ulang atau batang progres melompat kasar, `client/src/ui/views/transferView.ts` menyimpan objek kecil `uiContinuity`:
- Animasi masuk `.animate-view-enter` hanya dimainkan saat mount pertama sesi tersebut.
- Batang progres mulai sebentar dari persen sebelumnya lalu berpindah ke persen baru di `requestAnimationFrame()` (kecuali pengguna mengaktifkan `prefers-reduced-motion`).
- Saat `phase !== 'transferring'`, `resetTransferUiContinuity()` membersihkan catatan tersebut.

---

## 4. Event Handling & Mencegah Klik Ganda

Dua masalah umum pada UI transfer file adalah:
1. Pengguna menekan tombol **Batalkan**, **Terima/Tolak**, **Selesai**, atau **Coba lagi** dua kali dengan cepat.
2. Pengguna menavigasi tombol batal dengan keyboard (`Tab`), lalu fokus hilang saat DOM diganti oleh *re-render* progres.

### A. Guard klik ganda (*double-click guard*)
Pada `createGuardedResetButton()` di `client/src/ui/views/terminalViews.ts` dan `createTransferCancelButton()` di `client/src/ui/views/transferView.ts`:

```ts
let clicked = false;
const button = el('button', {
  attrs: { type: 'button', [dataAttr]: 'true' },
  on: {
    click: () => {
      if (clicked) return;          // Abaikan klik kedua
      clicked = true;
      button.disabled = true;       // Kunci tombol secara visual & keyboard
      button.setAttribute('aria-busy', 'true');
      onReset();
    },
  },
});
```

Sebaliknya, tautan unduhan nyata (`<a href="blob:..." download="...">`) **sengaja tidak dinonaktifkan** setelah diklik. Jika browser memblokir unduhan atau ruang penyimpanan sempat penuh, pengguna tetap bisa menekan **Simpan File** lagi.

### B. Menjaga fokus keyboard saat *re-render*
Di `client/src/ui/views/transferView.ts`:

```ts
focus: () => {
  uiContinuity.cancelButtonFocused = true;
},
blur: (event) => {
  // Jika pengguna pindah lewat Tab, relatedTarget berisi elemen tujuan.
  // Jika elemen dihapus karena re-render, relatedTarget bernilai null.
  if (event.relatedTarget !== null) {
    uiContinuity.cancelButtonFocused = false;
  }
},
```

Setelah tombol batal baru dipasang ke DOM, `queueMicrotask()` memfokuskan ulang tombol tersebut bila `document.activeElement` kembali ke `document.body` atau `null`.

---

## 5. Perhitungan & Penyajian Progres

Logika pembersihan metrik berada di `client/src/ui/utils/transferFormat.ts`.

| Aturan | Implementasi | Contoh Hasil |
| --- | --- | --- |
| Satuan ukuran file | Biner (`1 KiB = 1.024 B`, `1 MiB = 1.048.576 B`) | `5,0 MiB dari 10,0 MiB` |
| Satuan kecepatan | Desimal (`1 MB/s = 1.000.000 B/detik`, 2 desimal) | `2,50 MB/s` atau `—` |
| Batas persen aktif | `Math.min(99, Math.floor(100 * bytes / total))` | Maksimal `99%` sebelum `completed` |
| Angka `100%` | Hanya saat `phase === 'completed'` | Mencegah kesan sukses palsu |
| File kosong (0 B) | Tetap `0%` saat berjalan, langsung `100%` saat selesai | `0 B dari 0 B · File kosong` |
| Sanitasi angka | Tolak `NaN`, `Infinity`, negatif, atau `> totalBytes` | Tidak pernah tampil `NaN MB/s` |
| Keterangan metrik kosong | `getMetricStatusCaption()` | Di bawah `—` muncul `Menunggu sampel`, `Dijeda sementara`, `Menunggu konfirmasi`, atau `File kosong` |

---

## 6. Desain Responsif (Desktop, Tablet, Mobile)

Pada layar ponsel kecil selebar `320px`, kartu utama memiliki ruang dalam sekitar `240px` (`320 - 32` padding luar `- 48` padding kartu).

Teknik CSS Tailwind yang dipakai di Phase 8B:

1. **Anti overflow nama file panjang**: `break-words [overflow-wrap:anywhere]` pada kartu file transfer, kartu persetujuan, kartu selesai, dan kartu file tersimpan di layar error. Nama file 120 karakter tanpa spasi akan turun baris dengan rapi.
2. **Mencegah flex/grid melebar paksa**: menambahkan `min-w-0` pada kolom teks di dalam container `flex` dan `grid`.
3. **Header progres fleksibel**: `flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1` agar ukuran byte dan angka persen tidak berdesakan pada layar sangat sempit atau zoom 200%.
4. **Grid telemetri adaptif**: `grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2 sm:gap-3` dengan teks `break-words` (bukan `truncate`), sehingga ETA seperti *Kurang dari 1 detik* tetap terbaca utuh tanpa terpotong `...`.
5. **Target sentuh nyaman**: tombol utama dan batal memakai tinggi minimal `min-h-[44px]` hingga `min-h-[46px]`.

---

## 7. Aksesibilitas & Performa

| Aspek | Implementasi di BeamP2P | Lokasi |
| --- | --- | --- |
| Progress bar bermakna | `role="progressbar"`, `aria-valuemin="0"`, `aria-valuemax="100"`, `aria-valuenow`, dan `aria-valuetext` | `client/src/ui/views/transferView.ts` |
| Tidak membanjiri *screen reader* | Tidak memasang `aria-live` pada angka persen/kecepatan; banner `role="status"` hanya diumumkan saat berpindah status | `client/src/ui/views/transferView.ts` |
| Tingkat urgensi tepat | Error memakai `role="alert"`; pembatalan memakai `role="status"`; umpan balik simpan memakai `role="status" aria-live="polite"` | `client/src/ui/views/terminalViews.ts` |
| Fokus terlihat jelas | `:focus-visible` dengan `box-shadow` biru **plus** `outline: 2px solid transparent` agar tetap terlihat pada *Windows High Contrast / forced-colors* | `client/src/styles.css` |
| Preferensi gerak minim | `@media (prefers-reduced-motion: reduce)` mematikan animasi putar, kilau, transisi bar/tombol, dan efek tekan `transform` | `client/src/styles.css` |
| Stabilitas lebar angka | `.tabular-nums` mencegah tata letak bergetar saat digit berubah | `client/src/styles.css` |

---

## 8. Peta File Phase 8B

| File | Perubahan Utama |
| --- | --- |
| `client/src/ui/utils/transferFormat.ts` | Helper `getMetricStatusCaption()`, flag `isMetricsPending`, validasi whitespace di `isSafeBlobDownloadUrl()`. |
| `client/src/ui/views/transferView.ts` | Tile metrik dengan caption jujur, banner gangguan koneksi lebih jelas, layout `320px` aman, pemulihan fokus saat `activeElement === null`. |
| `client/src/ui/views/activeViews.ts` | Fungsi murni `getConnectingStageSteps()` + indikator 3 tahap WebRTC nyata, catatan timeout 20 detik, `aria-busy` pada tombol keputusan, `[overflow-wrap:anywhere]` pada nama file tawaran. |
| `client/src/ui/views/terminalViews.ts` | Fungsi murni `getOutcomeInfo()` + `recoveryTips`, pembeda peran Pengirim vs Penerima & badge `Simulasi lokal`, label MIME akurat di penerima, guard klik ganda pada `Kirim Lagi` & `Selesai`, sanitasi & tata letak responsif `retainedFileHint`, menghapus cabang mati `SERVER_UNAVAILABLE`. |
| `client/src/styles.css` | `outline: 2px solid transparent` pada `:focus-visible` dan perluasan `@media (prefers-reduced-motion: reduce)`. |
| `client/tests/transfer-ui.test.mjs` | Suite pengujian unit & DOM khusus UI (tanpa dependensi tambahan). |

---

## 9. Referensi Kode & Penjelasan Singkat

### A. Caption jujur di bawah nilai `"—"` (`client/src/ui/utils/transferFormat.ts`)
Fungsi `getMetricStatusCaption()` memeriksa urutan prioritas: `isCompleted` → `isZeroByteFile` → `reconnecting` → `awaitingConfirmation` → `isMetricsPending` → kecepatan/ETA belum tersedia. Hasilnya selalu teks Bahasa Indonesia singkat yang membantu pengguna memahami alasan metrik belum menampilkan angka.

### B. Indikator tahap WebRTC jujur (`client/src/ui/views/activeViews.ts`)
`getConnectingStageSteps(state.connectionStage)` hanya menerima nilai `ConnectionStage` yang sudah ada di kontrak (`'peer_found'`, `'connecting'`, `'negotiating'`, `'connected'`). Jika `null` (misalnya mode mock), ia mengembalikan array kosong sehingga UI tidak pernah mengarang tahap koneksi.

### C. Pemisahan MIME pengirim vs tipe simpan aman (`client/src/ui/views/terminalViews.ts`)
Di sisi penerima, `state.receivedFile.mime` selalu dipaksa menjadi `'application/octet-stream'` oleh *transfer engine* demi keamanan. Kini `createCompletedView()` membandingkannya dengan `state.offeredFile?.mime` sehingga menampilkan teks yang akurat:
`"Klaim tipe pengirim: image/jpeg · Disimpan aman sebagai application/octet-stream"`.

---

## 10. Pengujian Otomatis

Jalankan perintah berikut dari folder `client/`:

```powershell
# Tes suite utama proyek
npm.cmd test

# Tes UI khusus Phase 8B
node --test tests/transfer-ui.test.mjs

# Pemeriksaan tipe TypeScript & build produksi
npm.cmd run typecheck
npm.cmd run build
```

> Catatan: `client/package.json` sengaja tidak diubah untuk menghindari konflik dengan *worktree* agen lain; `tests/transfer-ui.test.mjs` dapat langsung dimasukkan ke skrip `"test"` setelah kedua branch digabungkan.

---

## 11. Latihan Debugging untuk Pemula

1. **Latihan 1 — Melacak `reconnecting`**:
   Pasang *breakpoint* di `transferView.ts` pada fungsi `renderStatusBanner()`. Di mode mock atau saat DevTools memutus jaringan sementara selama transfer, perhatikan bagaimana `metrics.reconnecting` bernilai `true` lalu periksa apakah `role="status"` hanya muncul pada render pertama gangguan.
2. **Latihan 2 — Memeriksa batas 320px**:
   Buka DevTools (`F12`) → *Device Toolbar* → atur lebar `320px`. Uji preset transfer dan error dengan nama file panjang tanpa spasi. Jalankan di Console:
   `document.documentElement.scrollWidth <= document.documentElement.clientWidth`
   Hasilnya harus `true` (tidak ada scroll horizontal).
3. **Latihan 3 — Menguji `prefers-reduced-motion`**:
   Di DevTools → `Ctrl+Shift+P` → ketik *Show Rendering* → ubah *Emulate CSS media feature prefers-reduced-motion* ke `reduce`. Pastikan spinner, kilau progress bar, dan animasi masuk berhenti.
4. **Latihan 4 — Membuktikan fokus keyboard tidak hilang**:
   Saat transfer aktif berlangsung, tekan `Tab` hingga tombol **Batalkan transfer** mendapat ring biru fokus. Diamkan selama beberapa kali pembaruan progres (~500 ms) dan pastikan ring fokus tetap berada pada tombol tersebut.
5. **Latihan 5 — Memahami `getOutcomeInfo()`**:
   Buka `client/tests/transfer-ui.test.mjs`, ubah salah satu pesan di `getOutcomeInfo()` untuk `TOO_LARGE` atau `PEER_DISCONNECTED`, lalu jalankan `node --test tests/transfer-ui.test.mjs` untuk melihat bagaimana tes unit langsung menangkap perubahan kontrak tampilan.

---

## 12. Kesenjangan Integrasi (*Integration Gaps*)

Beberapa kebutuhan yang dicatat karena berada di luar batas perubahan Phase 8B (tidak mengubah *engine*, *reducer*, atau *controller*):

1. **Pembatalan lokal vs oleh *peer***: `SessionOutcomeCode` hanya memiliki satu kode `'USER_CANCELLED'`. Teks UI saat ini jujur menyebut *"oleh Anda atau perangkat lawan"*. Jika nanti *engine* membedakan kedua penyebab, UI bisa menampilkan judul yang lebih spesifik.
2. **Pembaruan DOM terarah (*targeted patching*)**: `BeamAppController` masih memanggil `this.render()` penuh setiap `UPDATE_TRANSFER`. Lapisan UI sudah meredam kedipan dan menjaga fokus tombol batal, namun *patching* terarah (seperti `patchTtlDisplay()` pada `controller.ts`) akan lebih efisien lagi.
3. **Detail penyebab `PEER_DISCONNECTED` & `CONNECTION_FAILED`**: State saat ini tidak membawa metadata tambahan seperti apakah koneksi gagal karena timeout ICE 20 detik, kegagalan DTLS, atau penutupan tab lawan. UI tetap jujur dan tidak menyimpulkan tipe NAT tertentu hanya dari timeout.
4. **Skrip `npm test` di `package.json`**: File `client/tests/transfer-ui.test.mjs` belum didaftarkan di `package.json` agar tidak bentrok dengan *worktree* agen *transfer engine*.
