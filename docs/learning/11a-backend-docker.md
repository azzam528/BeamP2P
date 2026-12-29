# 11A · Dari kode Go ke container BeamP2P

Bayangkan dua teman membuka BeamP2P. Browser mereka perlu bertemu di sebuah room sebelum bisa berbicara langsung. Proses Go membantu pertemuan itu lewat WebSocket. Setelah kedua pihak siap, file melewati DataChannel antarbrowser. Karena room dan kuota hidup di RAM satu proses, jalankan satu backend. Menambah replika tanpa rancangan pembagian state bisa membuat dua teman masuk ke server berbeda.

Tujuan praktikum ini adalah menelusuri sebuah permintaan dari Windows sampai ke proses Go, lalu mengamati apa yang terjadi ketika proses dihentikan. Gunakan Docker Desktop dengan Linux containers atau Docker Engine Linux yang terhubung ke CLI. Jalankan blok **PowerShell** dari akar repositori di Windows. Blok **sh** hanya untuk shell Linux di dalam container. Semua hasil di bawah adalah contoh yang diharapkan. ID, waktu, versi patch dan ukuran bisa berubah.

## 1. Kenali mesin yang menjalankan program

Docker menyediakan cara membungkus program beserta berkas yang dibutuhkannya dan menjalankannya dalam ruang terisolasi. CLI adalah klien yang menerima perintah kita. Engine adalah layanan yang membuat dan mengelola container. Seperti loket dan dapur, loket yang buka belum tentu berarti dapur siap.

```powershell
docker version
docker info --format '{{.OSType}}'
```

- `docker version` meminta versi klien dan server. Cari bagian Client dan Server. Jika hanya Client muncul, nyalakan Engine dan periksa koneksi Docker Desktop.
- `docker info` meminta informasi Engine. `--format` memilih bagian keluaran melalui templat. Tanda petik tunggal menjaga teks tetap utuh di PowerShell. `{{.OSType}}` mengambil jenis OS server. Untuk praktikum ini hasilnya `linux`. Jika muncul `windows`, pindah ke mode Linux containers.

**Latihan.** Tentukan OS klien dan OS server dari keluaran pertama. Mengapa keduanya bisa berbeda?

### Container dan mesin virtual

Kernel adalah bagian OS yang mengatur proses, memori dan perangkat. Mesin virtual (VM) menjalankan kernel tamu sendiri melalui hypervisor. Container Linux berbagi kernel Linux dengan lingkungan tempat Engine berjalan. Namespace memisahkan pandangan proses terhadap jaringan dan daftar proses. Cgroup membantu menghitung dan membatasi sumber daya. Pada Windows, Docker Desktop dapat menyediakan kernel Linux melalui WSL 2. Beberapa container dapat memakai satu VM Linux.

```powershell
docker run --rm alpine:3.24 uname -s
```

`docker run` membuat dan menjalankan container dari image bernama `alpine` dengan tag `3.24`. Jika belum ada, Docker mencoba mengunduhnya. `--rm` menghapus container setelah proses selesai. Program Linux `uname` dijalankan di dalamnya dengan `-s` untuk nama kernel. Harapkan `Linux`. Jika muncul `no matching manifest`, cocokkan mode OS dan arsitektur Engine dengan image.

**Latihan.** Ulangi dengan `-m` sebagai pengganti `-s`. Flag ini meminta arsitektur mesin, misalnya `x86_64` atau `aarch64`. Simpan hasilnya untuk bagian kompilasi.

## 2. Bedakan image, container dan Dockerfile

Image seperti cetakan roti yang bisa dipakai berkali-kali. Isinya berupa lapisan sistem berkas dan konfigurasi awal. Container adalah satu instans yang dibuat dari image, dengan identitas, proses, jaringan dan lapisan tulis sendiri. Container yang berhenti masih bisa diperiksa sampai dihapus. Data di RAM proses sudah hilang ketika proses keluar.

Dockerfile adalah resep untuk menghasilkan image. Baca resep proyek sebelum menjalankannya.

```powershell
Get-Content ./server/Dockerfile
Get-Content ./server/.dockerignore
Get-Content ./server/go.mod
```

`Get-Content` membaca teks pada path yang diberikan. `./` berarti mulai dari direktori saat ini. Harapkan dua baris FROM, daftar filter dan modul dengan Go 1.27.4 serta Gorilla WebSocket. Jika path tidak ditemukan, buka PowerShell di folder yang memuat PRD.md dan server.

### Membaca setiap instruksi dari atas ke bawah

| Baris instruksi | Apa yang dilakukan dan alasannya |
| --- | --- |
| `FROM golang:1.27.5-alpine AS build` | Memulai tahap bernama build dari image resmi Go. Versi patch 1.27.5 memenuhi minimum 1.27.4. Akhiran alpine menunjukkan basis Linux yang dipakai tahap ini. |
| `WORKDIR /src` | Membuat atau memilih direktori kerja di tahap build. Path relatif berikutnya mengacu ke sini untuk tujuan salin dan perintah. |
| `COPY go.mod go.sum ./` | Menyalin daftar modul dan checksum dari konteks ke /src/. Keduanya cukup untuk mulai mengunduh dependensi. |
| `RUN go mod download && go mod verify` | Menjalankan shell saat build. Perintah pertama mengunduh modul. Operator && meneruskan ke pemeriksaan isi cache modul hanya jika perintah pertama sukses. |
| `COPY cmd/ ./cmd/` | Menyalin kode titik masuk ke /src/cmd/. |
| `COPY internal/ ./internal/` | Menyalin paket handler, room dan websocket ke /src/internal/. |
| `RUN CGO_ENABLED=0 GOOS=linux go build -mod=readonly -trimpath -ldflags="-s -w" -o /out/beam ./cmd/server` | Mengompilasi program utama menjadi satu berkas. Arti setiap opsi dibahas di bagian 4. |
| `FROM alpine:3.24` | Memulai tahap runtime yang baru dari image resmi Alpine. Direktori dan alat tahap sebelumnya tidak otomatis ikut. |
| `RUN apk add --no-cache ca-certificates && command -v wget` | apk adalah pengelola paket Alpine. add memasang kumpulan sertifikat CA untuk verifikasi TLS keluar. --no-cache menghindari penyimpanan cache indeks paket. Setelah sukses, command -v mencari lokasi wget bawaan BusyBox dalam PATH. Jika wget tidak ada, build gagal. |
| `COPY --from=build /out/beam /usr/local/bin/beam` | Mengambil hanya binary dari tahap bernama build dan menempatkannya di path absolut runtime. |
| `ENV BEAM_ADDR=0.0.0.0:8080` | Menetapkan alamat default image. Nilainya dapat diganti ketika membuat container. |
| `USER 10001:10001` | Memilih ID pengguna dan grup numerik untuk menjalankan proses. Binary tetap milik root dan dapat dieksekusi oleh pengguna ini. |
| `EXPOSE 8080` | Mencatat port TCP yang diharapkan oleh aplikasi sebagai metadata. Publikasi ke host diatur saat membuat container. |
| `ENTRYPOINT ["/usr/local/bin/beam"]` | Bentuk array menjalankan binary langsung. Dalam praktikum ini proses tersebut menjadi PID 1 dan menerima sinyal stop secara langsung. |

**Latihan.** Temukan dua instruksi yang memasukkan kode dan satu yang memindahkan hasil kompilasi. Jika `COPY` gagal, periksa direktori konteks dan filter sebelum mengubah path.

## 3. Bangun image dan baca cache

```powershell
docker build --progress=plain -t beamp2p-backend:lab ./server
docker image ls beamp2p-backend:lab
docker image history beamp2p-backend:lab
docker ps -a
```

1. `docker build` meminta builder membaca Dockerfile. `--progress=plain` menampilkan langkah BuildKit sebagai teks. `-t` memberi nama dan tag lokal. Argumen terakhir `./server` adalah konteks, yaitu batas berkas lokal yang boleh dibaca COPY. Menjalankan dari akar dengan konteks titik akan mencari Dockerfile di lokasi berbeda.
2. Builder membaca .dockerignore. Pola `**` menolak secara umum. Awalan `!` mengizinkan kembali go.mod, go.sum dan sumber Go di cmd serta internal. Aturan akhir menyingkirkan tes dan direktori sementara. Berkas .env, kunci, log dan hasil build biasa tidak diperlukan. Tetap jauhkan rahasia dari kode Go. Menghapus rahasia di lapisan berikutnya bisa meninggalkan salinan di lapisan lama.
3. Builder memeriksa image dasar, menjalankan langkah yang diperlukan lalu mengekspor hasil tahap terakhir. Dua tahap ini disebut *multi-stage build*. Bayangkan bengkel yang mengirim sepeda jadi kepada pembeli. Pemotong logam dan meja kerja tetap di bengkel.
4. `docker image ls` menampilkan image lokal sesuai nama dan tag. Cari baris beamp2p-backend dengan tag lab. `docker image history` menunjukkan riwayat instruksi tahap akhir beserta ukuran. Instruksi metadata bisa berukuran 0 B. `docker ps -a` menampilkan semua container termasuk yang berhenti. Build saja belum membuat layanan BeamP2P yang berjalan.

Lapisan menyimpan perubahan sistem berkas. Cache build menyimpan hasil langkah agar dapat digunakan ulang bila instruksi dan masukan relevan sama. Perubahan pada handler mengubah hasil COPY internal dan menuntut kompilasi ulang. Karena go.mod dan go.sum disalin lebih awal, unduhan modul biasanya tetap dapat dipakai. Cache BuildKit dan cache indeks apk memiliki fungsi berbeda.

**Latihan.** Jalankan perintah build yang sama dua kali. Cari `CACHED` pada langkah download kedua. Untuk eksperimen, tambahkan `--no-cache` sesudah build agar builder mengulang langkah tanpa memakai cache build. Tambahkan `--pull` bila ingin memeriksa pembaruan image dasar. Jika unduhan gagal, identifikasi apakah sumbernya registry, Go proxy atau repositori apk dari nama langkah. Periksa DNS dan koneksi HTTPS. Pertahankan pemeriksaan sertifikat.

## 4. Dari kode Go menjadi program Linux

Kompiler menerjemahkan kode Go menjadi instruksi mesin. Linker menyatukan paket menjadi executable. Binary perlu cocok dengan OS dan arsitektur CPU. Program Windows biasanya berformat PE, sedangkan program Linux ini berformat ELF.

- `CGO_ENABLED=0` mematikan penghubung Go ke kode C untuk perintah build ini. Paket proyek saat ini bisa dibangun dengan Go murni sehingga tidak perlu membawa pustaka C milik builder. Dependensi baru yang mewajibkan C perlu dievaluasi ulang.
- `GOOS=linux` menargetkan Linux. GOARCH mengikuti arsitektur tahap build. Pada build biasa di Linux amd64 targetnya amd64. Jangan menyalin executable Windows dari laptop ke Alpine.
- `go build` mengompilasi paket `./cmd/server`. `-mod=readonly` mencegah perubahan otomatis go.mod. `-trimpath` menghapus path lokal dari informasi build. `-ldflags` meneruskan opsi ke linker. `-s` menghilangkan tabel simbol dan informasi debug, `-w` menonaktifkan DWARF dan sudah tersirat oleh -s. Ukuran berkurang dengan konsekuensi informasi untuk debugger juga berkurang. `-o` memilih tujuan /out/beam.

```powershell
docker build --target build -t beamp2p-builder:lab ./server
docker run --rm beamp2p-builder:lab go version -m /out/beam
```

`--target build` menghentikan build pada tahap bernama build agar bisa diperiksa. `go version -m` membaca informasi modul dan setelan build dari binary. Cari Go 1.27.5, GOOS=linux, CGO_ENABLED=0, GOARCH dan dependensi Gorilla. Jika muncul `exec format error`, bandingkan OS dan CPU dengan hasil uname. Jika go.mod perlu diperbarui, periksa konsistensi dependensi proyek sebelum membangun ulang.

**Latihan.** Cocokkan amd64 dengan x86_64 atau arm64 dengan aarch64. Tentukan tahap yang layak didistribusikan. Image builder memuat sumber sehingga simpan secara lokal. Untuk pengujian race di luar image, Go memerlukan CGO dan kompiler C yang sesuai.

## 5. Jalankan layanan pertama

```powershell
docker run -d --name beam-lab -p 127.0.0.1:8080:8080 beamp2p-backend:lab
docker ps
docker port beam-lab
```

Docker mencari image lokal, membuat lapisan tulis, menyiapkan jaringan serta pemetaan port, lalu menjalankan ENTRYPOINT dengan environment dan UID yang dipilih. `-d` berarti detached, sehingga terminal segera kembali dan mencetak ID container. `--name beam-lab` memberi nama yang mudah diketik. `-p` memublikasikan port dengan urutan IP host, port host, port container. `docker ps` menampilkan container aktif dengan status Up. `docker port` meminta daftar pemetaan untuk nama tersebut. Harapkan `8080/tcp -> 127.0.0.1:8080`.

**Latihan.** Bandingkan hasil ps dengan ps -a. Jika nama sudah dipakai, identifikasi container lama sebelum menghapus apa pun. Bila proses langsung keluar, lihat log di bagian 9. Jika port sibuk, gunakan `127.0.0.1:9080:8080` dan sesuaikan semua URL host. Port di dalam container tetap 8080.

## 6. Masuk ke Alpine dan periksa izin Linux

Alpine adalah distribusi Linux ringkas. Ia menyediakan pustaka musl, pengelola paket apk dan BusyBox, satu program yang menyediakan banyak utilitas termasuk sh dan wget. Basis kecil membantu mengurangi perangkat lunak yang harus dirawat. Paket tetap perlu diperbarui melalui rebuild.

```powershell
docker exec -it beam-lab sh
```

`docker exec` menjalankan proses tambahan di container yang aktif. `-i` menjaga masukan interaktif tetap terbuka dan `-t` menyediakan terminal. `sh` membuka shell Linux. Prompt mungkin terlihat seperti `/ $`. Jika bash tidak ditemukan, gunakan sh seperti contoh. Jika container berhenti, exec tidak akan bekerja.

Sekarang ketik di **shell Linux** berikut.

```sh
cat /etc/alpine-release
id
ls -ln /usr/local/bin/beam
command -v wget
command -v go
ps
echo "$BEAM_ADDR"
ip addr
wget -qO- http://127.0.0.1:8080/healthz
echo $?
exit
```

| Perintah | Makna dan hasil yang diharapkan |
| --- | --- |
| `cat /etc/alpine-release` | Membaca berkas versi. Cari 3.24.x. |
| `id` | Menampilkan identitas proses shell. Cari uid=10001 dan gid=10001. |
| `ls -ln` | Merinci berkas dengan -l dan menunjukkan nomor pemilik serta grup dengan -n. Cari pemilik 0 dan bit x yang memberi izin eksekusi kepada pengguna lain. |
| `command -v` | Mencari program dalam PATH. wget harus ditemukan, misalnya /usr/bin/wget. go semestinya tidak menghasilkan path karena kompiler tetap di builder. |
| `ps` | Menampilkan proses dalam ruang PID container. Cari /usr/local/bin/beam pada PID 1. Shell mempunyai PID lain. |
| `echo "$BEAM_ADDR"` | Mencetak hanya nilai variabel alamat, biasanya 0.0.0.0:8080. Hindari menyalin semua environment ke log. |
| `ip addr` | Menampilkan antarmuka dan alamat. Cari lo dan antarmuka bridge seperti eth0. Alamat aktual dapat berubah. |
| `wget -qO-` | Melakukan GET. -q meredam pesan, -O menentukan tujuan keluaran dan tanda minus terakhir berarti terminal. Harapkan {"status":"ok"}. |
| `echo $?` | Memeriksa kode keluar perintah sebelumnya. Jalankan segera setelah wget. Angka 0 menandakan sukses. JSON tanpa baris baru bisa membuat angka terlihat menempel. |
| `exit` | Menutup shell tambahan dan mengembalikan terminal ke PowerShell. Proses Go masih berjalan. |

UID adalah nomor pengguna. GID adalah nomor grup. Kernel memeriksa nomor ini beserta izin berkas, seperti petugas yang memeriksa nomor kartu akses. Root ber-UID 0 memiliki hak luas di dalam container. BeamP2P cukup membaca dan menjalankan binary serta membuka port 8080. Memakai UID 10001 membatasi dampak jika program bermasalah. Angka tersebut tidak harus punya nama di /etc/passwd. Karena itu `whoami`, yang mencari nama akun, bisa gagal walau id benar.

**Latihan.** Buka shell lagi. Bandingkan UID dari id dengan pemilik binary dari ls. Mengapa program bisa dijalankan tetapi tidak bisa ditimpa? Periksa izin x dan w. Jika mendapatkan permission denied, periksa izin dan lokasi mount lebih dulu. Pertahankan pengguna non-root. Keluar dengan exit.

## 7. Ikuti perjalanan paket

Antarmuka jaringan adalah jalur masuk dan keluar data pada suatu sistem. Loopback (lo) menghubungkan proses dengan lingkungan jaringannya sendiri. Komputer Windows, container backend dan container proxy masing-masing punya loopback sendiri.

```text
PowerShell di Windows
  GET http://127.0.0.1:8080/healthz
          |
          v
  port host 8080 yang dipublikasikan Docker
          |
          v
  antarmuka jaringan container, port 8080
          |
          v
  Go mendengarkan di 0.0.0.0:8080
          |
          v
  handler Health mengembalikan HTTP 200
```

- **127.0.0.1** seperti telepon internal dalam satu kantor. Default native membatasi akses ke komputer itu. Dari dalam backend, wget dapat memakai alamat ini untuk menghubungi dirinya sendiri.
- **0.0.0.0** pada bind berarti menerima di semua antarmuka IPv4 lokal, termasuk loopback dan antarmuka container. Untuk tujuan koneksi gunakan alamat konkret atau nama DNS. Publikasi di host dibatasi ke loopback supaya praktikum tidak sengaja membuka port pada semua antarmuka host.
- **EXPOSE** mirip label nomor pintu. **-p** membuat pemetaan dari luar ke pintu itu. Dalam jaringan Compose, proxy memakai nama service `backend` dengan port 8080 tanpa perlu publikasi ke host. Browser di luar jaringan menggunakan alamat aplikasi yang dapat diakses browser.

```powershell
Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8080/healthz
docker run -d --name beam-private beamp2p-backend:lab
docker port beam-private
docker exec beam-private wget -qO- http://127.0.0.1:8080/healthz
docker stop beam-private
docker rm beam-private
```

`Invoke-WebRequest` mengirim GET dari host. `-UseBasicParsing` memakai parser dasar di Windows PowerShell. Periksa StatusCode 200 dan Content JSON. Container kedua dibuat tanpa -p. Daftar pemetaannya kosong walau wget di dalam sukses. `docker stop` meminta proses utama berhenti dan `docker rm` menghapus container yang sudah berhenti.

**Latihan.** Tentukan container mana yang menjawab permintaan Windows selama keduanya aktif. Jika wget sukses tetapi host gagal, periksa pemetaan, port tujuan dan bind internal. Dua proses dalam satu host tidak bisa memakai pasangan IP dan port host yang sama pada saat bersamaan.

## 8. Ubah konfigurasi tanpa mengompilasi ulang

Environment variable adalah pasangan nama dan nilai yang diterima program saat mulai. Seperti alamat pengiriman pada paket, nilainya dapat berbeda untuk setiap instans. Tanpa variabel BEAM_ADDR, program Go memilih 127.0.0.1:8080. Dockerfile mengisi variabel untuk container. Mengubah environment PowerShell setelah proses berjalan tidak mengganti konfigurasi proses tersebut.

```powershell
docker run -d --name beam-alt -e BEAM_ADDR=0.0.0.0:9090 -p 127.0.0.1:9081:9090 beamp2p-backend:lab
Invoke-RestMethod http://127.0.0.1:9081/healthz
docker stop beam-alt
docker rm beam-alt
docker run --rm -e BEAM_ADDR=127.0.0.1:0 beamp2p-backend:lab
$LASTEXITCODE
```

`-e` memberi nilai variabel di container baru. Di sini host 9081 menuju container 9090. `Invoke-RestMethod` membaca JSON menjadi objek PowerShell dengan properti status bernilai ok. Contoh terakhir sengaja salah. Tanpa -d kita melihat langsung `invalid BEAM_ADDR`. `$LASTEXITCODE` membaca kode keluar program eksternal terakhir, di sini 1. Gunakan IP numerik serta port 1 sampai 65535. Bentuk IPv6 memakai kurung siku seperti `[::1]:8080`. Nilai kosong, hostname dan zona IPv6 ditolak. Pemeriksaan format belum menjamin alamat tersedia pada mesin.

**Latihan.** Prediksi hasil jika BEAM_ADDR diubah ke 127.0.0.1:9090 pada contoh pertama. Ulangi percobaan lalu bandingkan permintaan host dengan wget ke 127.0.0.1:9090 dari dalam beam-alt. Loopback internal masih bekerja, trafik yang tiba dari antarmuka bridge gagal. Hentikan dan hapus beam-alt setelah latihan.

### Batas kepercayaan

`BEAM_ALLOWED_ORIGINS` berisi daftar Origin browser yang dipisahkan koma. Jika tidak diisi melalui konfigurasi, biarkan variabel tidak disetel. Default mengizinkan HTTP localhost dan 127.0.0.1 pada 5173 dan 8080. Memberi nilai menggantikan daftar. Origin menyatakan asal halaman, misalnya `https://beam.example`. Alamat bind dan nama service internal tidak menentukan Origin. HTTP 403 saat upgrade bisa berarti Origin hilang atau tidak cocok.

`BEAM_TRUSTED_PROXY` hanya menerima satu IP proxy yang bisa dipercaya. Dari IP tersebut backend memerlukan tepat satu X-Real-IP berisi satu IP yang ditulis ulang proxy. Header yang salah dapat menghasilkan HTTP 400. Tanpa pengaturan ini, pengguna di balik satu proxy berbagi kuota IP. Jangan percaya semua pengirim atau mengandalkan X-Forwarded-For. Pertahankan TLS di proxy untuk HTTPS dan WSS.

```powershell
docker run --rm -e BEAM_ALLOWED_ORIGINS=* beamp2p-backend:lab
docker run --rm -e BEAM_TRUSTED_PROXY=backend beamp2p-backend:lab
```

**Latihan.** Kedua contoh sengaja harus gagal saat startup. Cocokkan nama variabel pada log dengan penyebabnya, yaitu wildcard dan nama DNS. Server tidak perlu mencetak nilai masukan. Baca [batas kuota dan validasi](../security/backend-security.md) sebelum menghubungkan proxy.

## 9. Periksa kesehatan dan baca log

Status Up menunjukkan ada proses yang berjalan. Healthcheck mengajukan pertanyaan lebih spesifik secara berkala. Apakah HTTP di dalam container bisa menjawab GET /healthz? Probe ini murah dan tidak membuat room. Ia belum menguji Origin, upgrade /ws, jaringan publik, pembentukan koneksi WebRTC atau performa transfer.

```powershell
docker run -d --name beam-probe --health-cmd "wget -qO- http://127.0.0.1:8080/healthz" --health-interval 10s --health-timeout 3s --health-retries 3 beamp2p-backend:lab
docker inspect --format '{{.State.Health.Status}}' beam-probe
docker logs --tail 20 --timestamps beam-probe
docker stop beam-probe
docker rm beam-probe
```

- `--health-cmd` mengatur perintah shell Linux yang akan dijalankan di dalam container. Docker memeriksa kode keluar wget. `--health-interval 10s` memberi jeda 10 detik, `--health-timeout 3s` membatasi satu pemeriksaan hingga 3 detik, dan `--health-retries 3` menetapkan tiga kegagalan berturut-turut sebelum unhealthy.
- `docker inspect` membaca status detail objek. Templat di sini memilih hanya status kesehatan. Jalankan ulang setelah sekitar 12 detik untuk melihat perubahan starting menjadi healthy. Image menyerahkan jadwal kepada operator atau Compose. Container beam-lab awal tidak memiliki probe otomatis.
- `docker logs` mengambil keluaran standar dan kesalahan standar yang ditangkap Docker. `--tail 20` membatasi ke 20 baris terakhir dan `--timestamps` menambahkan waktu. Cari pesan startup. Pemeriksaan sehat tidak harus menambah log. Pertahankan log tanpa IP, kode room, isi file, SDP atau kredensial ICE. Hindari membagikan keluaran inspect lengkap karena dapat memuat environment.

**Latihan.** Setelah beam-probe dihapus, ulangi contoh dengan path /salah. Tunggu tiga percobaan, periksa status, lalu hentikan dan hapus probe. Jika wget diam, hilangkan -q agar pesan kesalahan terlihat. Bedakan HTTP 404 dari kegagalan koneksi. Status unhealthy sendiri tidak otomatis menjalankan ulang container. Kembalikan probe ke /healthz. Contoh YAML ada di [panduan operasi](../docker/backend.md).

## 10. Amati CPU dan memori

CPU mengerjakan instruksi, sedangkan RAM menampung kode dan data aktif seperti antrean pesan, timer, room dan kuota IP. Cgroup mengelompokkan konsumsi proses container. Pengukuran sesaat tidak cukup untuk menyimpulkan kapasitas produksi.

```powershell
docker stats --no-stream beam-lab
docker stats beam-lab
```

`docker stats` menampilkan pemakaian sumber daya secara berulang. `--no-stream` mengambil satu sampel. Cari CPU %, MEM USAGE / LIMIT, NET I/O dan PIDS. CPU menunjukkan konsumsi waktu prosesor, penggunaan memori dibandingkan dengan batas yang berlaku, NET I/O menghitung lalu lintas masuk dan keluar, PIDS menghitung tugas sistem termasuk thread. Limit yang besar bisa berasal dari VM Docker jika container tidak diberi batas tersendiri. Tekan Ctrl+C untuk menghentikan tampilan stats. Proses server tetap aktif.

Buka PowerShell kedua saat stats berjalan.

```powershell
1..10 | ForEach-Object { Invoke-RestMethod http://127.0.0.1:8080/healthz }
```

`1..10` menghasilkan sepuluh angka. Pipa `|` mengirim tiap angka ke `ForEach-Object`, yang menjalankan isi kurung kurawal satu kali per angka. Harapkan sepuluh status ok. Permintaan singkat mungkin selesai di antara dua sampel.

**Latihan.** Catat NET I/O sebelum dan sesudah percobaan. Jika CPU tetap mendekati nol, perhatikan interval sampel. Jika container hilang dari stats, cari statusnya dengan ps -a dan periksa OOMKilled di langkah berikut. Memori yang dilaporkan Docker dan RSS proses Go memiliki cakupan berbeda. Praktikum ini belum mengukur target 100 room pada PRD.

## 11. Hentikan dengan tertib dan periksa hasilnya

Siklus hidup sederhananya adalah dibuat, berjalan, berhenti, lalu dihapus. Docker dapat menjalankan ulang container yang berhenti. Proses mendapat RAM baru. Menghapus container juga membuang lapisan tulis miliknya. Image masih bisa dipakai lagi.

```powershell
docker stop -t 12 beam-lab
docker inspect --format '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}}' beam-lab
docker logs --tail 5 beam-lab
docker start beam-lab
Invoke-RestMethod http://127.0.0.1:8080/healthz
docker stop -t 12 beam-lab
docker rm beam-lab
docker image rm beamp2p-builder:lab
```

1. Pada `docker stop`, `-t 12` memberi waktu 12 detik untuk berhenti. Docker mengirim SIGTERM sebagai permintaan berhenti ke proses utama image ini. Jika proses masih berjalan setelah batas waktu, Docker dapat mengirim SIGKILL. Proses tidak dapat menjalankan cleanup ketika dipaksa berhenti dengan SIGKILL.
2. Go menangani SIGTERM dan interupsi seperti Ctrl+C pada proses native. Ia memberikan anggaran bersama 8 detik. Handler WebSocket menghentikan penerimaan baru. HTTP Shutdown menutup listener dan koneksi idle serta menunggu permintaan aktif. Bayangkan petugas menutup loket, lalu menyelesaikan pesanan yang sudah masuk.
3. Setelah HTTP 101, koneksi WebSocket sudah berpindah pengelolaan. Shutdown HTTP tidak menunggu koneksi itu. Karena itu penulis WebSocket menerima sinyal terpisah, mencoba mengirim frame close 1001 (Going Away) lalu menutup transport. Pembaca keluar, handler melepaskan peer dan slot, lalu penghitung handler berkurang. Server menunggu handler selesai dalam anggaran tadi. Klien lambat atau jaringan putus dapat menghalangi pengiriman. Server tidak menunggu konfirmasi close dari semua peer.
4. Templat inspect meminta status, kode keluar dan indikator penghentian karena kehabisan memori. Target normal `exited 0 false` disertai log `BeamP2P signaling server stopped`. Kode 137 dapat menandakan SIGKILL. Periksa OOMKilled dan waktu stop sebelum menyimpulkan sebab. Jika log menyebut timeout, periksa koneksi lambat dan batas waktu.
5. `docker start` menjalankan lagi container yang sama dengan konfigurasi awal. Tunggu sebentar bila GET pertama terlalu cepat. Setelah stop dan rm, `docker image rm` menghapus tag image builder lokal. Biarkan image backend untuk latihan berikutnya. Jika penghapusan ditolak, periksa container yang masih menggunakannya.

**Latihan.** Bandingkan hasil ps -a sebelum dan sesudah rm. Lalu periksa image ls. Prediksi apakah room yang dibuat sebelum stop masih tersedia setelah start. Room hanya ada di memori proses sebelumnya.

### Uji perilaku WebSocket dari kode Go

Jika Go sesuai go.mod terpasang pada Windows, jalankan dari akar proyek.

```powershell
Push-Location ./server
go test -v -count=1 -run '^TestShutdownDrainsUpgradedConnection$' ./internal/websocket
Pop-Location
```

`Push-Location` menyimpan direktori saat ini lalu masuk ke server. `go test` menjalankan pengujian paket internal/websocket. `-v` menampilkan nama tes, `-count=1` menjalankan sekali tanpa memakai hasil cache, dan `-run` memilih nama tes dengan pola yang dibatasi awal ^ serta akhir $. `Pop-Location` kembali ke direktori sebelumnya. Harapkan PASS. Jika muncul no tests to run, periksa nama dan direktori paket.

Tes ini membuat room sungguhan pada server uji loopback, memeriksa close 1001 dan slot yang dilepas, lalu memeriksa HTTP 503 untuk percobaan upgrade baru saat shutdown. Pengujian sinyal Docker tetap memerlukan container yang sedang berjalan.

## Bahan bacaan

- [Multi-stage build Docker](https://docs.docker.com/build/building/multi-stage/) menjelaskan pemisahan builder dan runtime.
- [Docker container stop](https://docs.docker.com/reference/cli/docker/container/stop/) membahas sinyal dan waktu tunggu.
- [Go net/http Server.Shutdown](https://pkg.go.dev/net/http#Server.Shutdown) menjelaskan batas pengelolaan koneksi yang sudah di-upgrade.
