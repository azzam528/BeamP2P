# Panduan Belajar Phase 7B — UI Transfer File Nyata di BeamP2P

Dokumen ini menjelaskan seluruh implementasi antarmuka (*User Interface*) transfer file pada **Phase 7B** proyek **BeamP2P** dengan Bahasa Indonesia yang ramah bagi pemula TypeScript dan frontend.

---

## 1. Tujuan UI Transfer File

Saat mesin transfer (*transfer engine*) mengirimkan potongan byte (*chunk*) 16 KiB melalui WebRTC DataChannel, pengguna tidak boleh dibiarkan menatap layar kosong atau angka yang membingungkan. Tujuan lapisan UI Phase 7B adalah:

1. **Menampilkan kebenaran data**: seluruh angka (byte terkirim, total byte, kecepatan, ETA, persen) dibaca langsung dari `state.transfer` tanpa timer progres palsu.
2. **Menjaga rasa percaya pengguna**: membedakan dengan jelas antara **mengirim/menerima**, **menunggu konfirmasi penerima**, **menghubungkan kembali**, **transfer berhasil**, **file siap disimpan**, **dibatalkan**, dan **gagal**.
3. **Menyediakan unduhan manual yang aman**: tombol **Simpan File** hanya aktif jika file benar-benar selesai, terverifikasi, dan memiliki `blob:` URL yang valid.
4. **Ramah aksesibilitas & perangkat mobile**: navigasi keyboard jelas, fokus tidak hilang saat progres diperbarui, nama file panjang tidak merusak tata letak, dan `prefers-reduced-motion` dihormati.

> **Batas tanggung jawab:** Lapisan UI **tidak pernah** memanggil WebRTC (`RTCPeerConnection` / `RTCDataChannel`), WebSocket, maupun membuat/mencabut (*revoke*) `blob:` URL secara langsung. Semua itu milik *controller* dan *transfer engine*.

---

## 2. Struktur File

| File | Peran Utama | Boleh Diubah di 7B? |
| --- | --- | --- |
| `client/src/ui/utils/transferFormat.ts` | Helper murni untuk sanitasi angka, format ETA Bahasa Indonesia, validasi `blob:` URL, deteksi Safari iOS, dan `prefers-reduced-motion`. | Ya (baru) |
| `client/src/ui/views/transferView.ts` | Komponen `createTransferringView` untuk layar transfer aktif, progress bar aksesibel, telemetri, banner status, dan pelestarian fokus tombol batal. | Ya (baru) |
| `client/src/ui/views/activeViews.ts` | Pengarah tampilan fase aktif (`waiting`, `connecting`, `handshaking`, `waiting_approval`, `transferring`). Kini mendelegasikan fase `transferring` ke `transferView.ts`. | Ya |
| `client/src/ui/views/terminalViews.ts` | Komponen `createCompletedView` (unduhan `<a download>` nyata vs mock, narasi sender) dan `createTerminalErrorView` (pesan error & pembatalan lengkap). | Ya |
| `client/src/styles.css` | Token warna, fokus, dan animasi halus `.transfer-bar-awaiting` yang menghormati `prefers-reduced-motion`. | Ya |
| `client/src/session/types.ts` | Kontrak bersama `SessionState`, `TransferMetrics`, `ReceivedFileReady`, `SessionOutcomeCode`. | Hanya dibaca |
| `client/src/transfer/metrics.ts` | Formatter proyek `formatBinarySize`, `formatSpeedMb`, dan `computeDisplayPercent`. | Hanya dibaca |
| `client/src/transfer/metadata.ts` | Fungsi sanitasi `sanitizeFilename` dan `sanitizeMimeType`. | Hanya dibaca |

---

## 3. Urutan Membaca Source Code yang Disarankan

Jika Anda baru belajar TypeScript frontend, ikuti urutan ini agar alur data terasa alami dari kontrak → logika murni → tampilan DOM:

1. `client/src/session/types.ts` — Lihat bentuk objek `TransferMetrics`, `ReceivedFileReady`, dan `SessionOutcomeCode`.
2. `client/src/transfer/metrics.ts` — Pahami satuan biner (`MiB`) vs desimal (`MB/s`) dan aturan batas persen maksimal `99%`.
3. `client/src/ui/utils/transferFormat.ts` — Pelajari cara membersihkan data mentah (`NaN`, `Infinity`, negatif) dan memvalidasi URL `blob:`.
4. `client/src/ui/views/transferView.ts` — Lihat bagaimana data bersih berubah menjadi elemen HTML menggunakan helper aman `el()`.
5. `client/src/ui/views/activeViews.ts` — Lihat bagaimana `createActiveView` memilih tampilan berdasarkan `state.phase` dan memanggil `resetTransferUiContinuity()`.
6. `client/src/ui/views/terminalViews.ts` — Pelajari perbedaan layar selesai sender vs receiver, unduhan nyata vs mock, serta pemetaan kode error.
7. `client/src/styles.css` — Lihat CSS transisi halus dan dukungan `@media (prefers-reduced-motion: reduce)`.

---

## 4. Cara Kerja `state.transfer`

`state.transfer` bertipe `TransferMetrics | null` yang didefinisikan di `client/src/session/types.ts`:

```ts
export interface TransferMetrics {
  readonly bytesTransferred: number;
  readonly totalBytes: number;
  readonly bytesPerSecond: number | null;
  readonly etaSeconds: number | null;
  readonly awaitingConfirmation: boolean;
  readonly reconnecting: boolean;
}
```

| Field | Sumber Data Sebenarnya | Pengaruh di UI |
| --- | --- | --- |
| `bytesTransferred` | Sender: laporan `progress` terakhir dari receiver. Receiver: byte valid lokal. | Mengatur teks ukuran terkirim dan lebar progress bar. |
| `totalBytes` | Ukuran file dari metadata (`0` valid untuk file kosong). | Menentukan teks total ukuran dan penyebut persen. |
| `bytesPerSecond` | Perhitungan jendela waktu 3 detik oleh *engine* (`null` jika belum ada dua sampel / laju nol). | Diformat ke `MB/s` dua desimal, atau `"—"` bila kosong/nol. |
| `etaSeconds` | `ceil(sisaByte / bytesPerSecond)` dari *engine*. | Diformat ke durasi Bahasa Indonesia, atau `"—"` saat tidak relevan. |
| `awaitingConfirmation` | `true` setelah sender mengirim `fin` tetapi belum menerima `complete`. | Mengubah judul ke *"Menunggu konfirmasi penerima"*, menampilkan spinner & banner, menyembunyikan ETA (`"—"`), dan tidak menampilkan sukses. |
| `reconnecting` | `true` saat ICE sempat terputus dan menunggu pemulihan (hingga 10 detik). | Mempertahankan persen & byte, menampilkan lencana & banner *"Menghubungkan kembali..."*, serta menyembunyikan ETA/kecepatan. |

Kata kunci `readonly` di TypeScript mencegah komponen UI mengubah isi objek state secara tidak sengaja (prinsip *one-way data flow*).

---

## 5. Cara Progres Ditampilkan

Aturan tampilan progres di BeamP2P (PRD bagian 7.4):

1. **Dibatasi maksimal 99% selama masih berjalan** — meskipun `bytesTransferred === totalBytes`, layar transfer tetap menampilkan `99%` hingga state resmi berpindah ke `phase === 'completed'`.
2. **Angka 100% hanya muncul saat `completed`** — menjamin pengguna tidak melihat sukses palsu bila pesan `complete` hilang di jalan.
3. **File kosong (0 byte)** — selama `transferring`, persen tetap `0%`, teks `0 B dari 0 B`, kecepatan `"—"`, ETA `"—"`. Setelah `completed`, langsung tampil `100%`.
4. **Anti angka aneh** — semua angka disaring lewat `sanitizeByteValue`, `sanitizeSpeedBytesPerSec`, dan `sanitizeEtaSeconds` sehingga UI tidak pernah menampilkan `NaN`, `Infinity`, `-5 MiB`, atau `55 MiB dari 50 MiB`.

---

## 6. Cara Memformat Kecepatan dan ETA

Sesuai PRD bagian 3.1 dan 7.4, BeamP2P memakai dua keluarga satuan yang berbeda secara eksplisit:

| Metrik | Basis Satuan | Contoh | Fungsi yang Dipakai |
| --- | --- | --- | --- |
| Ukuran file | Biner (`1 KiB = 1.024 B`, `1 MiB = 1.048.576 B`) | `32,0 MiB dari 50,0 MiB` | `formatBinarySize()` di `transfer/metrics.ts` |
| Kecepatan transfer | Desimal (`1 MB/s = 1.000.000 B/detik`) | `8,42 MB/s` atau `—` | `formatSpeedMb()` di `transfer/metrics.ts` |
| Sisa waktu (ETA) | Durasi Bahasa Indonesia bulat ke atas | `3 detik`, `2 menit 5 detik`, `1 jam 1 menit`, atau `—` | `formatReadableEta()` di `ui/utils/transferFormat.ts` |

Contoh kasus khusus pada `formatReadableEta()`:

| Nilai `etaSeconds` | Keluaran UI | Alasan |
| --- | --- | --- |
| `null`, `NaN`, `Infinity`, `-3` | `—` | Data tidak tersedia / tidak valid |
| `0` | `Kurang dari 1 detik` | Lebih jelas saat transfer masih aktif |
| `3` atau `2.1` | `3 detik` | Dibulatkan ke atas (`Math.ceil`) |
| `125` | `2 menit 5 detik` | Ramah dibaca dibanding `125 detik` |
| `3660` | `1 jam 1 menit` | Mendukung transfer lambat berukuran besar |

Selain itu, ETA otomatis disembunyikan (`"—"`) saat:
- `awaitingConfirmation === true` (semua byte sudah terkirim, bukan lagi soal laju kirim)
- `reconnecting === true` (sambungan sedang terhenti)
- `bytesPerSecond === null` atau `<= 0`
- file berukuran `0` byte

---

## 7. Cara Kerja Progress Bar

Progress bar di `transferView.ts` memakai dua `<div>` bersarang:

- **Jalur luar (*track*)**: membawa atribut aksesibilitas `role="progressbar"`, `aria-valuemin="0"`, `aria-valuemax="100"`, `aria-valuenow="${percent}"`, dan `aria-valuetext="..."`.
- **Batang dalam (*fill*)**: lebarnya dikendalikan oleh CSS `width: ${percent}%` dengan kelas `transition-[width,background-color] duration-300 ease-out`.

Tiga detail penting yang perlu Anda perhatikan:

1. **Tidak memakai `aria-live` pada angka progres** — jika dipasang `aria-live="polite"` pada persen/byte/kecepatan, *screen reader* akan terus membacakan ulang setiap 500 ms dan sangat mengganggu pengguna. Pengumuman `role="status"` hanya dipasang ketika **berpindah** ke banner `reconnecting` atau `awaiting-confirmation`.
2. **Mengatasi *re-render* penuh** — `BeamAppController` saat ini memanggil `clear(this.root)` lalu membangun ulang DOM setiap `UPDATE_TRANSFER`. Agar tidak berkedip (*flicker*), `transferView.ts` menyimpan `uiContinuity` ringan untuk:
   - Memainkan animasi masuk `.animate-view-enter` **hanya pada mount pertama** sesi tersebut.
   - Memulai lebar `barFill` dari persen sebelumnya lalu memindahkannya ke persen baru di `requestAnimationFrame` agar transisi CSS tetap terasa halus.
3. **Menghormati `prefers-reduced-motion`** — baik di TypeScript (`prefersReducedMotion()`) maupun di CSS (`@media (prefers-reduced-motion: reduce)`), animasi kilau dan transisi otomatis dimatikan bila pengguna memintanya.

---

## 8. Cara Kerja Callback Pembatalan (*Cancellation*)

Komponen UI **tidak tahu** bagaimana cara membatalkan transfer di level protokol. Ia hanya menerima callback:

```ts
export interface ActiveViewCallbacks {
  readonly onCancel: () => void;
  // ... callback lain tidak berubah
}
```

Alur saat pengguna menekan tombol **Batalkan transfer**:

1. Event `click` dijalankan di `createTransferCancelButton()`.
2. Guard lokal `if (cancelled) return;` mencegah klik ganda mengirim dua pembatalan.
3. Tombol langsung diubah menjadi `disabled = true`, `aria-busy="true"`, dan teksnya menjadi `"Membatalkan..."`.
4. UI memanggil `callbacks.onCancel()`.
5. Di `BeamAppController`, `onCancel` memanggil `this.driver.cancel()`.
6. *Driver* mengirim pesan kontrol `cancel` (bila channel aktif), menghentikan pembacaan chunk & timer, membersihkan data parsial, lalu memicu `ENTER_CANCELLED`.
7. Reducer memindahkan `phase` ke `'cancelled'`, lalu `createTerminalErrorView()` menampilkan **"Transfer dibatalkan"**.

**Pelestarian fokus keyboard:** Karena re-render penuh menghancurkan elemen `<button>` lama setiap 500 ms, tombol batal memantau event `focus` dan `blur`. Saat `blur` terjadi dengan `event.relatedTarget === null` (tanda elemen dihapus oleh re-render, bukan karena pengguna menekan Tab ke elemen lain), penanda fokus dipertahankan dan dikembalikan lewat `queueMicrotask()` ke tombol baru.

---

## 9. Apa Itu Blob URL?

Saat browser penerima selesai mengumpulkan seluruh potongan `ArrayBuffer` (16 KiB per chunk), browser menggabungkannya sekali menjadi sebuah objek **`Blob`** (*Binary Large Object*) di memori lokal.

Untuk memungkinkan tombol HTML `<a download>` mengunduh data yang ada di memori RAM tersebut (bukan dari server HTTP), browser menyediakan fungsi:

```ts
const url = URL.createObjectURL(blob);
// Contoh hasil: "blob:https://beamp2p.example/550e8400-e29b-41d4-a716-446655440000"
```

Karakteristik penting **Blob URL** (disebut juga *Object URL*):
- Hanya berlaku di dalam tab/origin browser yang membuatnya.
- Tidak mengunggah byte file ke internet atau server Go.
- Mengarah langsung ke data di memori lokal browser.
- Diteruskan ke UI melalui field `state.receivedFile.downloadUrl`.

---

## 10. Bagaimana Browser Mengunduh File

Pada `createCompletedView()` di `terminalViews.ts`, unduhan file nyata menggunakan tag jangkar (*anchor*) HTML standar:

```ts
el(
  'a',
  {
    attrs: {
      href: downloadUrl,
      download: safeFilename,
      rel: 'noopener noreferrer',
      'data-real-download-link': 'true',
    },
  },
  icons.download('w-4 h-4'),
  el('span', { text: 'Simpan File' }),
)
```

Alasan desain ini:
- **Selalu manual (tanpa auto-download)** — banyak browser mobile memblokir unduhan otomatis tanpa klik langsung dari pengguna (*user gesture*).
- **Nama file selalu tersanitasi** — `safeFilename` melewati `sanitizeFilename()` sehingga karakter berbahaya seperti `../` atau penanda *bidi* Unicode sudah dibersihkan.
- **Bisa diklik berulang kali** — jika dialog simpan dibatalkan pengguna atau disk sempat penuh, tombol tidak dinonaktifkan sehingga pengguna bisa menekan **Simpan File** lagi.
- **Tidak pernah menampilkan isi file** — tidak ada `<img>`, `<iframe>`, atau `innerHTML` sehingga file HTML/SVG asing tidak bisa mengeksekusi skrip.
- **Panduan khusus Safari iOS** — fungsi `isIosSafari()` mendeteksi Safari pada iPhone/iPadOS agar pengguna mendapat instruksi eksplisit menyimpan lewat aplikasi **Files (Save to Files)**.

---

## 11. Mengapa Object URL Perlu Dibersihkan (*Cleanup*)

Selama sebuah Blob URL masih hidup, browser **wajib menahan seluruh isi `Blob`** di dalam RAM agar tautan itu tetap bisa diklik kapan saja. Untuk file 64 MiB (mobile) atau 512 MiB (desktop), lupa memanggil `URL.revokeObjectURL(url)` berarti **kebocoran memori (*memory leak*)**!

Siapa yang bertugas memanggil `revokeObjectURL`?

- **BUKAN komponen UI.** Jika UI mencabut URL segera setelah tombol **Simpan File** diklik, browser bisa gagal menyimpan file (terutama pada unduhan besar atau di Safari iOS) dan pengguna tidak bisa mencoba simpan ulang.
- **Transfer controller / driver.** URL baru boleh dicabut saat pengguna menekan tombol **Selesai**, memulai reset sesi baru, atau ketika halaman ditutup (`pagehide`).

---

## 12. Perbedaan Mode Mock dan Mode Nyata

| Aspek | Mode Mock (`isMockMode: true` / `isMock: true`) | Mode Nyata (`isMockMode: false` / `isMock: false`) |
| --- | --- | --- |
| Sumber `state.transfer` | Timer simulasi di `mock/driver.ts` | Transfer engine WebRTC DataChannel |
| Lencana status di layar transfer | `Simulasi lokal` (kuning) | `Koneksi P2P aktif` (hijau) / status pemulihan |
| `state.receivedFile.downloadUrl` | `null` | `blob:<origin>/<uuid>` |
| Elemen tombol **Simpan File** | `<button type="button">` | `<a href="blob:..." download="...">` |
| Umpan balik saat diklik | `"Mode simulasi: tidak ada file nyata yang diunduh pada mode mock."` | `"Unduhan diminta ke browser. Jika file belum tersimpan, Anda dapat menekan Simpan File kembali."` |
| Jika `downloadUrl` hilang/tidak aman | Tidak relevan (pakai cabang mock) | Tampilkan peringatan aman, **jangan** render `<a>` |

---

## 13. Cuplikan Kode Penting (Penjelasan Baris demi Baris)

### A. Validasi ketat tautan unduhan (`client/src/ui/utils/transferFormat.ts`)

```ts
export function canOfferRealDownload(
  state: SessionState,
): state is SessionState & { readonly receivedFile: ReceivedFileReady & { readonly downloadUrl: string } } {
  if (state.role !== 'receiver' || state.phase !== 'completed') {
    return false;
  }
  if (state.outcomeCode !== null) {
    return false;
  }

  const received = state.receivedFile;
  if (!received || received.isMock) {
    return false;
  }
  if (!isSafeBlobDownloadUrl(received.downloadUrl)) {
    return false;
  }
  if (!Number.isSafeInteger(received.size) || received.size < 0) {
    return false;
  }

  if (state.transfer !== null) {
    if (state.transfer.awaitingConfirmation) {
      return false;
    }
    if (
      state.transfer.bytesTransferred !== state.transfer.totalBytes ||
      received.size !== state.transfer.totalBytes
    ) {
      return false;
    }
  }

  return true;
}
```

Penjelasan baris demi baris:
- **Baris 1–3 (`state is ...`)**: *type predicate* TypeScript. Jika fungsi ini mengembalikan `true`, TypeScript otomatis tahu bahwa `state.receivedFile` pasti ada dan `downloadUrl` pasti bertipe `string` (bukan `null`).
- **Baris 4–6**: hanya perangkat penerima pada fase `completed` yang boleh menampilkan unduhan.
- **Baris 7–9**: bila ada kode error atau pembatalan (`outcomeCode !== null`), unduhan ditolak.
- **Baris 11–14**: file kosong/tidak ada atau hasil `isMock: true` tidak boleh masuk ke jalur unduhan nyata.
- **Baris 15–17**: `isSafeBlobDownloadUrl()` memastikan skema diawali `blob:`, menolak `javascript:`, `data:`, `https:`, atau string kosong.
- **Baris 18–20**: memastikan ukuran berupa integer aman nonnegatif.
- **Baris 22–32**: jika `state.transfer` ada, pastikan tidak lagi menunggu konfirmasi dan jumlah byte terkirim, total byte, serta ukuran `receivedFile` benar-benar sama persis.

### B. Normalisasi metrik & pencegahan ETA menyesatkan (`client/src/ui/utils/transferFormat.ts`)

```ts
  const percent = computeDisplayPercent(
    bytesTransferred,
    totalBytes,
    isCompleted,
  );

  const safeSpeed =
    !isCompleted && !reconnecting && !isZeroByteFile && rawMetrics
      ? sanitizeSpeedBytesPerSec(rawMetrics.bytesPerSecond)
      : null;

  const speedText = formatSpeedMb(safeSpeed);

  const shouldHideEta =
    isCompleted ||
    awaitingConfirmation ||
    reconnecting ||
    isZeroByteFile ||
    safeSpeed === null;

  const etaText = shouldHideEta
    ? '—'
    : formatReadableEta(rawMetrics?.etaSeconds ?? null);
```

Penjelasan:
- `computeDisplayPercent()` memastikan persen terkunci maksimal `99` selama `isCompleted === false`.
- `safeSpeed` menjadi `null` bila sedang `reconnecting`, sudah selesai, atau file 0 byte sehingga `formatSpeedMb(null)` mengembalikan `"—"`.
- `shouldHideEta` menjamin ETA tidak pernah menyesatkan pengguna ketika status sebenarnya sedang menunggu konfirmasi atau memulihkan koneksi.

### C. Pelestarian fokus tombol batal (`client/src/ui/views/transferView.ts`)

```ts
        focus: () => {
          uiContinuity.cancelButtonFocused = true;
        },
        blur: (event) => {
          if (event.relatedTarget !== null) {
            uiContinuity.cancelButtonFocused = false;
          }
        },
```

Penjelasan:
- Saat pengguna menyorot tombol batal lewat tombol `Tab`, `cancelButtonFocused` menjadi `true`.
- Ketika pengguna menekan `Tab` ke elemen lain, browser mengisi `event.relatedTarget` dengan elemen tujuan, sehingga `cancelButtonFocused` kembali `false`.
- Ketika `BeamAppController` menghapus DOM lama untuk *re-render* progres, `event.relatedTarget` bernilai `null`. Penanda tetap `true` sehingga `queueMicrotask()` memfokuskan tombol batal baru secara mulus.

---

## 14. Instruksi Pengujian Manual

### A. Pemeriksaan otomatis dasar

```powershell
Set-Location client
npm run typecheck
npm run build
npm test
```

### B. Pratinjau UI dengan mode mock

Jalankan dev server dengan mode mock sementara (tanpa mengubah file `.env`):

```powershell
Set-Location client
$env:VITE_MOCK_MODE = "true"
npm run dev
```

Buka URL yang tampil (biasanya `http://localhost:5173`), lalu buka **Panel Pratinjau UI · Data Mock** di bagian bawah kartu untuk mengecek:

1. **Mengirim (62%)** — cek arah *Mengirim*, nama file, persen, `tabular-nums`, kecepatan `MB/s`, dan `Sisa waktu`.
2. **Menerima (48%)** — cek arah *Menerima*, progress bar, dan tombol **Batalkan transfer**.
3. **Berhasil (Sender)** — cek judul *Transfer berhasil*, tombol **Kirim Lagi**, dan catatan bahwa konfirmasi bukan bukti tersimpan di disk.
4. **Siap simpan (Receiver)** — cek judul *File siap disimpan*, tombol **Simpan File** (mode simulasi), dan tombol **Selesai**.
5. **Error & Dibatalkan** — cek pesan Bahasa Indonesia yang jelas dan tombol pemulihan.
6. **Alur interaktif penuh** — pilih file 0 byte atau file kecil di tab Kirim → Buat ruang → Simulasikan perangkat bergabung → Kode cocok, lanjut → amati progres, *Menunggu konfirmasi penerima*, hingga selesai.
7. **Uji viewport mobile** — buka DevTools (`F12`), aktifkan *Device Toolbar* (`375 × 667` dan `320 × 568`), pastikan tidak ada *horizontal overflow*.
8. **Uji reduced motion** — di DevTools Rendering, aktifkan `prefers-reduced-motion: reduce`, lalu pastikan animasi spinner/kilau berhenti.

---

## 15. Rekomendasi Breakpoint untuk Debugging

| Lokasi | Tujuan Inspeksi |
| --- | --- |
| `transferFormat.ts` → `normalizeTransferMetrics` | Memeriksa nilai mentah `state.transfer` dari *engine* dibanding hasil yang sudah dibersihkan. |
| `transferFormat.ts` → `canOfferRealDownload` | Mengecek syarat mana yang gagal jika tombol `<a download>` tidak muncul. |
| `transferView.ts` → `createTransferringView` | Memeriksa nilai `isFirstMount`, `previousPercent`, dan `shouldAnnounceBanner` saat re-render tiap 500 ms. |
| `transferView.ts` → `createTransferCancelButton` (event `click` & `blur`) | Mengamati perilaku fokus keyboard dan pencegahan klik ganda. |
| `terminalViews.ts` → `getOutcomePresentation` | Memastikan `state.outcomeCode` dan `state.outcomeMessage` dari *engine* terpetakan ke judul yang tepat. |
| `terminalViews.ts` → `renderReceiverDownloadAction` | Memeriksa apakah cabang yang dipilih adalah unduhan nyata, mode mock, atau guard peringatan. |

---

## 16. Lima Latihan Praktis untuk Pemula

1. **Latihan 1 — Format Jam + Menit + Detik**:
   Ubah `formatReadableEta()` di salinan lokal eksperimen Anda agar `3665` detik menghasilkan `"1 jam 1 menit 5 detik"`, lalu tulis beberapa `assert.equal` untuk memverifikasi nilainya.
2. **Latihan 2 — Memahami Batas 99%**:
   Coba panggil `normalizeTransferMetrics()` dengan `bytesTransferred = 50_000_000`, `totalBytes = 50_000_000`, dan `isCompleted = false`. Pastikan hasilnya tetap `99`. Lalu ubah `isCompleted = true` dan amati berubah menjadi `100`.
3. **Latihan 3 — Menguji Guard Keamanan URL**:
   Tambahkan kasus uji baru pada skrip verifikasi untuk `downloadUrl: "data:text/html,<script>alert(1)</script>"` dan `downloadUrl: "http://example.com/file.pdf"`. Pastikan `canOfferRealDownload()` selalu mengembalikan `false`.
4. **Latihan 4 — Mengamati `aria-valuetext` di Browser**:
   Saat mode mock sedang berjalan pada fase `transferring`, inspeksi elemen `role="progressbar"` di DevTools → panel *Accessibility*, lalu bandingkan nilai `aria-valuenow` dan `aria-valuetext` antara kondisi normal dan `awaitingConfirmation`.
5. **Latihan 5 — Mempelajari Perbedaan *Patching* DOM vs *Re-render* Penuh**:
   Buka `client/src/app/controller.ts` dan lihat bagaimana `TICK_ROOM_TTL` memakai `patchTtlDisplay()` tanpa memanggil `this.render()`. Cobalah buat catatan kecil bagaimana pola serupa bisa diterapkan untuk `UPDATE_TRANSFER` di fase integrasi agar *engine* dan UI makin efisien.

---

## Catatan Kesenjangan Integrasi (*Integration Gaps*)

Beberapa kondisi yang disebutkan pada kebutuhan UI saat ini belum memiliki pembeda khusus di kontrak `client/src/session/types.ts` (yang berada di luar batas perubahan Phase 7B):

1. **Pembatalan oleh pengguna lokal vs oleh *peer***: `SessionOutcomeCode` hanya memiliki satu kode `'USER_CANCELLED'`. Saat ini UI menggunakan judul umum *"Transfer dibatalkan"* dan tetap menampilkan `state.outcomeMessage` dari *engine* bila *engine* membedakan pesan (mis. `"Pengirim membatalkan transfer."`).
2. **Re-render penuh di `BeamAppController`**: `UPDATE_TRANSFER` masih memicu `this.render()` penuh setiap 500 ms. Lapisan UI sudah meredam kedipan dan mempertahankan fokus tombol batal lewat `uiContinuity`, namun pembaruan DOM terarah (*targeted patching*) pada `controller.ts` akan membuat integrasi nyata lebih halus lagi.
3. **Siklus hidup `RoomDriver` untuk unduhan nyata**: `controller.ts` saat ini belum memasang `transfer engine` sehingga `state.receivedFile` nyata (`isMock: false`, `downloadUrl: 'blob:...'`) dan pemanggilan `URL.revokeObjectURL()` saat `RESET`/`pagehide` menunggu penggabungan dengan *branch* *engine*.
