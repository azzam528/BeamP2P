# 12A · Dari commit sampai Chromium

Bayangkan tes Go dan TypeScript hijau, tetapi browser mendapat 502. Kedua program mungkin benar secara terpisah. Nginx bisa saja memakai nama tujuan atau port yang salah. Di bab ini kita akan menelusuri satu permintaan sampai ke proses Go dan belajar menemukan titik putusnya.

## 1. Apa yang diperiksa CI?

**Continuous Integration (CI)** adalah kebiasaan sering menggabungkan perubahan kecil dan memeriksa hasilnya secara otomatis. Setiap run memberi umpan balik untuk revisi tertentu. Uji unit memeriksa bagian program. Uji integrasi menjalankan komponen bersama. Uji end-to-end (E2E) mengikuti perilaku pengguna melalui browser.

**Continuous Delivery (CD)** menjaga hasil yang lulus tetap siap dirilis, misalnya menyiapkan paket untuk persetujuan operator. **Continuous Deployment** juga sering disingkat CD dan menerapkan perubahan yang lulus secara otomatis. CI BeamP2P berhenti setelah pengujian dan pembersihan. Image tetap lokal di mesin uji.

## 2. Membaca GitHub Actions dari luar ke dalam

GitHub menerima **event** seperti push. Aturan **trigger** menentukan apakah GitHub membuat satu run dari berkas **workflow**. Workflow mengatur beberapa **job**. GitHub menyediakan mesin virtual sementara bernama **GitHub-hosted runner** untuk setiap job di sini. **Step** di dalam satu job berjalan berurutan dan berbagi berkas serta daemon Docker. Setiap langkah shell memulai proses baru. Karena itu Chromium dapat mengakses stack yang dimulai langkah sebelumnya, tetapi job lain membutuhkan checkout sendiri.

```text
PR ke main / push ke main / manual
    ├── backend  (runner A) ──┐
    └── frontend (runner B) ──┴─ keduanya lulus → integration (runner C)
                                                  build → up → cek → browser → down
```

YAML memakai indentasi spasi untuk menyatakan induk dan anak. `key: value` adalah pasangan kunci dan nilai. Tanda `-` memulai elemen daftar. `[backend, frontend]` adalah daftar pendek. `|` mempertahankan pergantian baris dalam satu skrip. Tanda kutip pada `'22'` menjadikannya teks. `uses` memanggil action yang sudah dikemas, `@v7` memilih versi mayor, `with` memberi input dan `run` menjalankan perintah shell. Baris kosong hanya membantu pembaca.

**Direktori kerja** adalah titik awal path relatif. Misalnya `package.json` di job frontend berarti `client/package.json`. Pengaturan `defaults.run` berlaku untuk perintah shell. Path input action seperti `client/package-lock.json` tetap mengikuti aturan action dari workspace. Variabel lingkungan adalah pasangan nama dan nilai yang diwarisi proses. Di Bash baca `$E2E_BASE_URL`, di PowerShell `$env:E2E_BASE_URL` dan di Node `process.env.E2E_BASE_URL`. Variabel host tidak otomatis masuk ke container.

## 3. Penelusuran baris workflow

Buka [ci.yml](../../.github/workflows/ci.yml) berdampingan dengan tabel. Nomor mengacu pada versi fase 12A. Rentang mengelompokkan deklarasi dengan nilai dan inputnya sesuai urutan berkas.

| Baris | Arti dan cara memeriksanya |
| --- | --- |
| 1, 3–6 | `name` memberi nama CI. `on` membuka pemicu. `pull_request` memakai filter `branches` pada cabang tujuan main. PR menuju cabang lain tidak memicu aturan ini. |
| 7–10 | `push` memilih main. `workflow_dispatch` menyediakan pemicu manual ketika workflow tersedia pada cabang default. |
| 12–13 | `permissions` membatasi token bawaan ke `contents: read`. Checkout cukup membaca isi repo. Izin tulis tidak diperlukan. |
| 15–17 | `concurrency.group` menggabungkan nama workflow dan ref melalui ekspresi GitHub `${{ ... }}`. `cancel-in-progress: true` membatalkan run lama dengan grup sama untuk menghemat waktu runner. |
| 19–26 | `jobs` berisi ID `backend`, nama tampilan, Ubuntu hosted, batas 10 menit dan direktori `server` untuk `run`. |
| 27–31 | `steps` memulai daftar. Checkout v7 mengambil revisi uji. `persist-credentials: false` mencegah pemakaian ulang kredensial Git oleh langkah berikut. |
| 33–38 | setup-go v7 membaca versi dari go.mod. Cache aktif dan go.sum menjadi dasar kunci dependensi. Cache miss berarti perlu mengunduh ulang. |
| 40–44 | Di server, `go mod download` mengisi cache modul dan `go mod verify` memeriksa integritas modul dalam cache. Harapkan `all modules verified`. Jika gagal, periksa koneksi, go.sum dan sumber perubahan cache sebelum mengunduh ulang. |
| 46–47 | `go vet ./...` menganalisis pola mencurigakan di semua paket di bawah direktori ini. Sukses biasanya senyap. Perbaiki lokasi yang dilaporkan, misalnya format Printf keliru. |
| 49–50 | `go test -v -race -cover -count=1 ./...` menampilkan detail tes, mendeteksi akses bersamaan yang bertabrakan, mengukur cakupan dan menjalankan sekali tanpa hasil cache. Cari `ok` dan persentase. Jika muncul DATA RACE, bandingkan dua stack akses dan perbaiki sinkronisasi. |
| 52–53 | `go build ./...` mengompilasi semua paket. Jika tidak ada pesan dan exit 0, kompilasi berhasil. Periksa impor dan versi Go bila gagal. |
| 55–66 | ID `frontend` memakai runner Ubuntu tersendiri, batas 10 menit, direktori client dan checkout dengan pengaturan kredensial yang sama. Tanpa `needs` kedua job bisa paralel. |
| 68–73 | setup-node v7 memilih Node 22, cache unduhan npm dan kunci dari lockfile client. Cache tidak menggantikan instalasi. |
| 75–76 | `npm ci` memasang versi sesuai lockfile pada direktori bersih. Harapkan ringkasan paket. Jika manifest dan lockfile berbeda, selaraskan keduanya di cabang pemilik client. |
| 78–79 | `npm run typecheck` menjalankan `tsc --noEmit` untuk memeriksa tipe tanpa menulis JS. Cari kode TS dan nomor baris saat gagal. |
| 81–82 | `npm test` menjalankan tes Node yang terdaftar. Harapkan nol kegagalan. Ulangi dari client dan baca assertion pertama jika gagal. |
| 84–85 | `npm run build` memeriksa tipe lalu membangun bundle Vite di dist. Periksa impor dan kapitalisasi nama file jika Linux gagal menemukan modul. |
| 87–90 | `integration` bernama Docker integration + Chromium. `needs` meminta kedua ID sebelumnya lulus. Ubuntu baru tidak mewarisi dist atau proses job lain. |
| 91–94 | Batas total 35 menit. `env` memasok URL browser dan memilih berkas Compose. Keduanya bukan rahasia. |
| 95–98 | Checkout ulang tanpa menyimpan kredensial. Langkah shell dimulai dari akar repo. |
| 100–104 | `run: \|` mengelompokkan pemeriksaan engine, Compose dan konfigurasi dalam satu shell. Lihat tabel operasi di bawah. |
| 106–110 | Siapkan Node 22 serta cache npm dari lockfile client, termasuk untuk skrip pemeriksaan sebelum npm ci. |
| 112–114 | Batasi build dua image hingga 12 menit. Nama service menjadi argumen build. |
| 116–118 | `id: stack` menyediakan hasil langkah untuk kondisi diagnosis. Compose menunggu kesiapan dengan batas waktu. |
| 120–121 | Node menjalankan pemeriksaan aktual. Assertion gagal menghentikan jalur normal sebelum instalasi browser. |
| 123–127 | Hanya langkah ini berpindah ke client. Batas tujuh menit mencakup npm ci dan instalasi browser. |
| 128 | `node -e` mengevaluasi JavaScript singkat. `require` membaca manifest. `?.` menangani properti scripts yang hilang. Jika test:e2e kosong, `throw` menghasilkan kegagalan yang menunjuk cabang Playwright. |
| 129 | `test -f` memeriksa file konfigurasi dan `test -d` memeriksa direktori e2e. Jika salah satunya hilang, cetak pesan lalu keluar 1. Direktori kosong masih harus ditolak oleh test runner. |
| 130 | CLI dari node_modules memasang Chromium sesuai versi paket. `--with-deps` memasang pustaka OS pendukung. Jika executable hilang, periksa paket Playwright dan lockfile. Jika unduhan gagal, periksa koneksi runner. |
| 132–135 | `id: browser` menandai hasil E2E dengan batas 10 menit. `npm --prefix client run test:e2e` dipanggil dari akar. Prefix memilih paket client. Lihat jumlah tes lulus dan detail timeout pada laporan. |
| 137–140 | `failure()` dan hasil stack sukses atau gagal mengaktifkan diagnosis selama maksimal satu menit jika startup sudah dicoba. Kesalahan build sebelumnya diperiksa di log build. |
| 142–145 | `always()` meminta cleanup juga saat gagal atau dibatalkan. `hashFiles` memastikan berkas Compose ada. Batas dua menit mencegah penantian tanpa akhir. |
| 147–150 | Jika browser gagal, action resmi upload-artifact v4 menerima input melalui `with`. Cleanup yang sudah selesai tidak menghapus folder laporan di checkout. |
| 151–156 | Nama unduhan, dua path relatif, retensi tiga hari dan peringatan bila file tidak ditemukan. Peringatan ini tidak mengubah hasil tes yang gagal. |

## 4. Shell dan keputusan saat gagal

Linux memakai exit code 0 untuk sukses dan nilai lain untuk kegagalan. Bash di langkah run Ubuntu memakai perilaku berhenti saat perintah biasa gagal. `&&` menjalankan sisi kanan jika sisi kiri sukses. `||` menjalankan alternatif ketika sisi kiri gagal. Kurung kurawal mengelompokkan beberapa perintah. `echo` menulis pesan, `exit 1` menandai gagal. Kutipan menjaga kode JavaScript sebagai satu argumen. PowerShell menyimpan hasil program eksternal di `$LASTEXITCODE`. Periksa segera karena perintah berikut dapat menimpanya.

Secara umum langkah berikut memerlukan sukses. `if` dengan fungsi status mengubah aturan itu. Bila Chromium gagal, diagnosis berjalan, cleanup berjalan, lalu laporan diunggah. Bila pemeriksaan Docker gagal, browser tidak dimulai sehingga tidak ada laporan browser. Tidak ada `continue-on-error`. Langkah cleanup sukses tidak menghapus kegagalan sebelumnya. Jika cleanup sendiri gagal, lihat juga kesalahan itu. Job yang kehilangan mesin atau mencapai batas total tidak dijamin menyelesaikan cleanup.

## 5. Ikuti paket jaringan

```text
runner / host → 127.0.0.1:8081 → frontend:80 (Nginx)
                                  ├─ / dan /assets/ → berkas statis
                                  ├─ /healthz → backend:8080/healthz
                                  └─ /ws → backend:8080/ws (upgrade)
```

Setiap container punya ruang jaringan sendiri. Alamat loopback menunjuk mesin atau container tempat perintah berjalan. Dalam jaringan bridge Compose, DNS Docker menerjemahkan nama service ke alamat internal saat ini. `backend` bisa dipakai frontend meskipun IP berubah dan port 8080 tidak diterbitkan ke host. `EXPOSE` hanya mendeskripsikan port image. Pemetaan `127.0.0.1:8081:80` menghubungkan port host ke port 80 frontend.

**Liveness** menjawab apakah proses masih merespons. **Readiness** menjawab apakah sistem sudah dapat menerima pekerjaan yang diuji. Healthcheck backend menjalankan `wget -q -O /dev/null http://127.0.0.1:8080/healthz` di backend. Mode senyap membuang isi ke perangkat kosong dan Docker membaca exit code. Interval 10 detik, timeout 5 detik, masa awal 5 detik dan tiga kegagalan berturut-turut setelah masa awal menentukan kondisi unhealthy. Status unhealthy sendiri tidak otomatis memulai ulang proses. Compose menunda frontend sampai backend healthy. Frontend tidak punya healthcheck sehingga proses running masih perlu dibuktikan dengan GET.

Nginx bertindak sebagai reverse proxy. GET internal memisahkan masalah DNS atau backend dari jalur publik. Jika GET itu lulus tetapi GET publik gagal, periksa pemetaan port dan aturan proxy. Skrip mencoba GET publik health hingga sepuluh kali, timeout empat detik per usaha dengan jeda satu detik antarusaha. Sukses langsung menghentikan retry. Menunggu tetap selama satu menit akan membuang waktu ketika aplikasi siap lebih cepat.

HTTP 200 berarti permintaan berhasil, 301/302 berarti pengalihan, 404 berarti sumber tidak ditemukan, 502 berarti proxy gagal memperoleh respons upstream yang valid dan 504 berarti upstream terlambat. WebSocket biasanya beralih protokol dengan 101. Status 200 saja bisa menipu jika fallback SPA mengirim HTML untuk URL JS. Karena itu skrip memeriksa MIME, isi dan nama aset dari HTML, serta membandingkan struktur JSON untuk health.

## 6. Kamus operasi dan diagnosis

Perintah docker di bawah dimulai di akar repo pada runner atau host. `exec -T` menjalankan program setelah nama service di dalam container tanpa terminal interaktif sehingga cocok untuk CI.

| Perintah | Hasil normal dan tindakan saat gagal |
| --- | --- |
| `docker version` dan `docker compose version` | Versi Client dan Server serta plugin Compose muncul. Jika hanya Client muncul, cek daemon dan konteks Docker Desktop. Jika compose tidak dikenal, periksa instalasi plugin. |
| `docker compose config --quiet` | Validasi tanpa mencetak konfigurasi hasil ekspansi. Sukses senyap. Periksa indentasi dan nama service bila parser menolak. |
| `docker compose build backend frontend` | BuildKit menghasilkan dua image lokal. Cari tahap pertama yang gagal, misalnya pengunduhan base image atau kompilasi. |
| `docker compose up --no-build --wait --wait-timeout 90` | Gunakan image tadi, jalankan di latar dan tunggu hingga running atau healthy sesuai konfigurasi selama maksimal 90 detik. Jika port sibuk, cari pemilik 8081. Jika unhealthy, cek backend dahulu. |
| `node scripts/ci/docker-check.mjs` | Dua ringkasan OK. Node memanggil Docker tanpa interpolasi shell dengan timeout per perintah 10 detik. Jika perintah tidak ditemukan, periksa PATH runner. |
| `docker compose ps --status running --services` dan `docker compose ps -q backend` | Filter running dan tampilkan nama service, lalu ambil ID saja dengan quiet. ID kosong menunjukkan service tidak aktif atau proyek berbeda. |
| `docker inspect --format '{{.State.Health.Status}}' ID` dan `docker port ID` | Ganti ID dengan hasil sebelumnya. Template memilih hanya status healthy. Daftar pemetaan harus kosong. Jika ada port, cek konfigurasi publikasi backend. |
| `docker compose exec -T backend cat /proc/1/status` | Linux menyediakan metadata proses utama pada /proc. Angka kedua setelah Uid adalah UID efektif, di sini diharapkan 10001. Nol berarti root. Periksa USER image dan override runtime. |
| `docker compose exec -T frontend nginx -t` | Uji sintaks dan akses konfigurasi. Harapkan test is successful. Jika upstream tidak ditemukan, periksa DNS dan jaringan. |
| `docker compose exec -T frontend wget -T 5 -qO- http://backend:8080/healthz` | Timeout wget lima detik, quiet, output ke stdout. Harapkan JSON ok. Bad address mengarah ke resolusi nama, connection refused ke listener Go atau port. |
| `node scripts/ci/docker-check.mjs --diagnose` | `ps -aq` mencakup container berhenti dan hanya mengambil ID. Inspect merangkum status, restart dan kegagalan health. `logs --no-color --tail=80` membaca 80 baris akhir tanpa warna per service. Hanya kategori pesan terpilih dicetak. Tidak ada kecocokan belum membuktikan layanan sehat. |
| `docker compose down --volumes --remove-orphans` | Hentikan dan hapus container, jaringan proyek, volume terkait yang dikelola Compose dan container lama proyek yang hilang dari konfigurasi. Gunakan proyek uji khusus. Jika gagal, cek daemon dan `docker compose ps -a` sebelum mencoba lagi. |

**Artifact** menyimpan keluaran run untuk ditinjau setelah runner hilang. Cache npm mempercepat run berikutnya. Gunakan data uji sintetis karena trace, tangkapan layar dan laporan dapat berisi data halaman. Jangan tempel dump environment, URL sesi atau isi signaling ke tiket. Baca [panduan operasi](../ci/docker-integration.md) untuk lokasi unduhan dan reproduksi.

## 7. Praktikum PowerShell di Windows

Ikuti blok PowerShell panduan operasi. Sisipkan latihan berikut di dalam `try` setelah pemeriksaan Node dan sebelum `finally` agar stack masih aktif. Gunakan Docker Desktop Linux dan proyek uji terpisah.

```powershell
Get-Location
docker compose ps
(Invoke-WebRequest -UseBasicParsing "$env:E2E_BASE_URL/").StatusCode
(Invoke-RestMethod "$env:E2E_BASE_URL/healthz").status
docker compose exec -T frontend wget -T 5 -qO- http://backend:8080/healthz
$backendId = docker compose ps -q backend
docker port $backendId
docker compose exec -T backend cat /proc/1/status | Select-String '^Uid:'
```

1. **Lokasi.** Get-Location harus menunjukkan akar repo. Jika Compose tidak menemukan file, pindah ke folder berisi compose.yaml. Bandingkan dua service pada ps dengan diagram.
2. **Dua jalur.** Invoke-WebRequest mengambil halaman host. `-UseBasicParsing` menghindari parser lama Windows PowerShell. Harapkan 200. Invoke-RestMethod mengubah JSON menjadi objek sehingga properti status bernilai ok. Bandingkan dengan JSON mentah dari wget di frontend. Jika hanya host gagal, cek `Get-NetTCPConnection -LocalPort 8081` untuk melihat listener Windows.
3. **Isolasi.** docker port seharusnya senyap. Pipe mengalirkan teks dari cat di backend ke Select-String di Windows. Pola `^Uid:` memilih baris yang diawali Uid. Cocokkan UID dengan Dockerfile.
4. **Latihan kegagalan tanpa mengubah layanan.** Jalankan `curl.exe -sS -o NUL -w "%{http_code}" "$env:E2E_BASE_URL/assets/latihan-tidak-ada.js"`. Mode senyap tetap menampilkan error transport, body dibuang dan hanya kode HTTP ditulis. Harapkan 404. Periksa `$LASTEXITCODE`. Tanpa `--fail`, curl dapat keluar 0 karena transaksi HTTP berhasil walau file tidak ada. Ulangi dengan `--fail` dan amati perubahan. Jika mendapat HTML 200, periksa fallback Nginx.
5. **Pembersihan.** Setelah finally, jalankan `docker compose ps -a`. Tabel kosong menunjukkan container proyek sudah dihapus. Image dan cache build bisa tetap ada untuk percobaan berikutnya.
