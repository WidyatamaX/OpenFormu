# OpenFormu

<p align="center">
  <img src="assets/banner.jpg" alt="OpenFormu - Formulasi Pakan Ternak" width="100%">
</p>

<p align="center">
  <a href="https://github.com/WidyatamaX/OpenFormu/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/WidyatamaX/OpenFormu/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status"></a>
  <a href="https://github.com/WidyatamaX/OpenFormu/releases"><img src="https://img.shields.io/github/v/release/WidyatamaX/OpenFormu?include_prereleases&style=flat-square&label=Release" alt="Releases"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3B82F6?style=flat-square" alt="MIT License"></a>
</p>

OpenFormu adalah aplikasi formulasi ransum ternak biaya terendah (_least-cost_) berbasis Linear Programming memakai **HiGHS WebAssembly**. Aplikasi ini bisa dipasang sebagai web PWA di browser, aplikasi desktop Windows dan Linux lewat Tauri v2, atau aplikasi Android lewat Capacitor 8.

Semua hitungan berjalan langsung di perangkat pengguna lewat Web Worker. Katalog bahan, harga harian, bahan tambahan sendiri, standar kebutuhan, sampai resep yang disimpan tinggal di IndexedDB perangkat bersama cache Service Worker untuk file `.wasm`. Tidak ada server backend, tidak perlu buat akun, dan tidak ada data yang dikirim keluar saat dipakai di kandang atau gudang tanpa internet.

Untuk panduan langkah demi langkah lengkap dengan contoh tampilan layar, unduh [Buku Panduan Lengkap OpenFormu (PDF)](docs/OpenFormu-Booklet-Panduan-Lengkap.pdf).

## Apa Saja yang Ada di Dalamnya

### Mesin Optimasi Offline (HiGHS WASM)

Model LP dibangun murni di TypeScript untuk keputusan proporsi bahan $x_i \in [0, 1]$ ($\sum x_i = 1$) pada basis **As-Fed** maupun **Bahan Kering (BK / Dry Matter)**, lalu dipecahkan di luar main thread dan diverifikasi pasca-solve hingga ketelitian `1e-6`. Tersedia lima mode optimasi, dari biaya termurah (Mode 1) sampai pendekatan titik tengah target Chebyshev minimax (Mode 5).

Target nutrien bisa diatur dalam bentuk rentang Min-Max atau pendekatan 1 angka (_Single Target_), termasuk pita serat kasar khusus unggas dan ruminansia. Di atas batas keras itu, penyeimbang lunak **Rubber Band** menjaga agar formulasi biaya terendah tidak mendorong protein atau energi terlalu berlebihan maupun menjatuhkan serat kasar terlalu dalam. Setiap kendala juga punya skala prioritas 5 tingkat (`P1` sampai `P5`). Jika kombinasi batas tidak mungkin dipenuhi, filter penghapusan Chinneck (Minimal IIS) melacak baris kendala mana yang saling bertabrakan.

### Pustaka Bahan dan Standar Ternak

Aplikasi membawa **355 bahan pakan** terkalibrasi yang dikelompokkan dalam 8 kelas pakan internasional (IFN), merangkum Hartadi dkk. (1980), Kearl (1982), dan NRC (1994). Nilai proksimat, `BETN`, asam amino total dan `SID Lys`, fosfor tersedia (`AvP`), serat (`NDF`, `ADF`), serta elektrolit (`Na`, `K`, `Cl`, `S`) dipisahkan antara data kosong (`null`) dan angka `0` sungguhan.

Di sisi kebutuhan ternak tersedia **166 standar bawaan** yang mencakup SNI unggas dan ruminansia, unggas NRC (1994), ruminansia Kearl (1982) untuk sapi, domba, kambing, dan kerbau, serta sapi perah NRC (1988), dilengkapi rentang fisiologis lemak kasar (`EE`) dan serat kasar (`CF`) berrujukan literatur. Untuk sapi potong dan sapi perah, tersedia juga kalkulator dinamis berdasarkan bobot badan, pertambahan bobot harian, produksi susu, dan kadar lemak susu (Kearl 1982 dan NRC 1988).

### Analisis Ekonomi, Presisi, dan Operasional Gudang

Selain komposisi persentase, halaman hasil menampilkan Harga Bayangan (_shadow price_), rentang harga aman, kurva tangga harga beli (_Buy/No-Buy_), serta simulasi kunci porsi manual (**What-If**). Pengguna tingkat lanjut bisa mengaktifkan optimasi biaya per satuan energi/nutrien (iterasi Dinkelbach) bersama kendala `dEB`/`DCAD`, formulasi stokastik SLP (kuantil Gaussian atau batas Cantelli) untuk mengantisipasi fluktuasi kadar bahan baku, dan matriks multi-enzim sub-aditif (fitase, xilanase, protease) disertai estimasi rumen berbasis CNCPS/NASEM.

Saat target belum tercapai, Saran Bahan memprioritaskan bahan pakan yang umum ditemukan di Indonesia dan mengujinya langsung ke solver HiGHS sebelum merekomendasikan tambahan bahan. Untuk keperluan timbang di gudang, tersedia kalkulator batch (kg per adukan beserta estimasi konsumsi harian BK dan segar), simpan dan impor/ekspor resep `.feed.json`, impor CSV atau tempel TSV, ekspor CSV, workbook Excel `.xlsx` 4 sheet, serta cetak PDF dalam 3 gaya tata letak (_Executive Slate_, _Swiss Minimalist_, dan _Botanical Atelier_).

Katalog bahan resmi bisa diperbarui sekali klik lewat tombol **Update Database** yang mengambil berkas JSON statis dari GitHub. Bahan buatan sendiri (`isCustom`) dan harga lokal yang sudah diubah tidak akan terhapus saat sinkronisasi.

### Tampilan, Warna, dan Bahasa

Antarmuka menyediakan tiga mode tampilan: **Standar** (mode biasa yang ringan dan datar), **Enhance** (mode bawaan dengan permukaan kaca solid dan animasi halus), serta **Profesional** (tata letak padat bergaya lembar kerja laboratorium). Ada **6 palet warna** teruji kontras WCAG 2.1 untuk mode Terang dan Gelap: _Indigo Glasial_, _Botani Emas_, _Karbon Sitrus_, _Terrakota Lempung_, _Kobalt Pesisir_, dan _Bordeaux Arsip_. Seluruh antarmuka tersedia dalam **8 bahasa**: Bahasa Indonesia, Inggris, Spanyol, Prancis, Jerman, Mandarin Sederhana, Jepang, dan Korea.

## Batas Perhitungan dan Pengaman Nutrisi

Beberapa aturan sengaja dikunci keras agar hasil di layar tidak menyesatkan di lapangan:

- Bila kendala keras saling bertentangan, solver melapor `infeasible` dan tidak mengarang campuran pakan.
- Data laboratorium yang kosong (`null`) tidak pernah dianggap `0`.
- Batas maksimum prioritas `P1` serta batas antinutrisi dan toksin (`tannin`, `liquid_fat`, `ash`, `moisture`, `aflatoxin`, `mycotoxin`, `mimosin`, `hcn`) dikunci `0%` tanpa kelonggaran, meskipun mode _Toleransi Target_ sedang aktif.
- Di luar batas keras `0%` tersebut, _Toleransi Target_ membatasi kelonggaran batas atas hingga `+2,5%` secara global, sedangkan kelebihan Serat Kasar (`cf`) dibatasi keras pada maksimum `<= 1,15 x max`.
- Biaya per kilogram dan biaya batch selalu dihitung murni dari harga bahan riil ($\sum x_i c_i$), terpisah dari penalti virtual Rubber Band atau relaksasi.
- Profil konsentrat murni ruminansia (SNI 3148 dan SNI 8819) membatasi saran pemberian harian konsentrat pada kisaran `40%` konsumsi bahan kering disertai pengingat wajib pemberian hijauan pendamping. Peringatan larangan protein hewani bagi ruminansia juga muncul otomatis bila bahan asal hewan ikut diaktifkan.

## Alur Singkat Mesin Hitung

```mermaid
flowchart LR
  Input["Bahan + Target + Basis"] --> Norm["Normalisasi Basis & Enzim (As-Fed / BK)"]
  Norm --> Precheck["Precheck (Cek Awal & Kecocokan Basis)"]
  Precheck --> Model["Builder LP + Rubber Band (buildModel)"]
  Model --> Worker["Web Worker (HiGHS WASM Simplex / SLP)"]
  Worker --> Econ["Pass Ekonomi Murni (Shadow Price & Tangga Harga)"]
  Worker --> Verify["Verifikasi Pasca-Solve (1e-6 + Plafon Keras)"]
  Econ --> Verify
  Verify --> Output["Panel Hasil + Saran Bahan + IndexedDB"]
  Worker -. "jika infeasible" .-> IIS["Chinneck Deletion Filter (Minimal IIS)"]
```

## Unduhan dan Platform

Semua paket rilis resmi tersedia di halaman [GitHub Releases](https://github.com/WidyatamaX/OpenFormu/releases) lengkap dengan berkas checksum `SHA256SUMS.txt` dan atestasi build GitHub.

| Platform         | Paket Rilis                                                               | Catatan                                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web (PWA)        | [widyatamax.github.io/OpenFormu](https://widyatamax.github.io/OpenFormu/) | Bisa langsung dipasang dari Chrome, Edge, atau Safari                                                                                                                                                          |
| Windows Desktop  | `OpenFormu-Windows-x64-setup.exe`, `x86-32bit`, `arm64`                   | Tauri v2. Tanda tangan kode gratis disediakan oleh [SignPath.io](https://signpath.io/) dengan sertifikat [SignPath Foundation](https://signpath.org/) (lihat [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md)) |
| Linux Desktop    | `OpenFormu-Linux-x64.deb`, `.rpm`, `.AppImage`                            | Tauri v2; panduan paket Flatpak/Flathub di [docs/flathub-submission.md](docs/flathub-submission.md)                                                                                                            |
| Android          | `OpenFormu-Android.apk`                                                   | Capacitor 8; persiapan build F-Droid di [docs/fdroid-submission.md](docs/fdroid-submission.md)                                                                                                                 |
| Offline Portabel | `openformu-offline-portable.zip`                                          | Berisi hasil build statis + skrip peluncur lokal                                                                                                                                                               |

## Menjalankan secara Lokal

Prasyarat utama cukup Node.js 22+ dan npm.

```bash
git clone https://github.com/WidyatamaX/OpenFormu.git
cd OpenFormu
npm install
npm run dev
```

Sebelum mengirim perubahan, jalankan pemeriksaan berikut:

```bash
npm run format:check
npm run typecheck
npm run lint
npm test
npm run build
```

Untuk membangun aset aplikasi native (`.exe` / `.apk`) atau membangun ulang berkas katalog statis setelah mengubah `catalog-source/additions.csv`:

```bash
npm run build:native
node scripts/build-catalog.mjs
```

## Rencana ke Depan

Pengembangan berikutnya tetap menjaga prinsip 100% offline di perangkat pengguna:

1. Pembulatan hasil takaran ke kelipatan karung dan resolusi timbangan gudang (ekstensi MILP _single-mix_).
2. Koreksi susut kadar air pasca-peleting (_moisture shrink_) dan pemisahan batas lemak mixer vs _post-pellet coater_.
3. Peringatan kombinasi aditif/obat yang tidak boleh dicampur serta batas akumulasi mikotoksin lintas bahan.
4. Pemisahan mesin hitung ke paket mandiri (`@openformu/core`) agar bisa dipakai di skrip riset atau pengujian otomatis tanpa antarmuka web.

## Dokumentasi

- [Buku Panduan Lengkap OpenFormu (PDF)](docs/OpenFormu-Booklet-Panduan-Lengkap.pdf)
- [Catatan Perubahan (Changelog)](CHANGELOG.md)
- [Matematika Formulasi dan Persamaan Nutrisi](docs/formulation-math.md)
- [Arsitektur Sistem](docs/architecture.md)
- [Skema Data](docs/data-schema.md)
- [Panduan Kontribusi](CONTRIBUTING.md)
- [Kebijakan Keamanan](SECURITY.md) dan [Kebijakan Code Signing](CODE_SIGNING_POLICY.md)
- Panduan distribusi: [Windows Code Signing](docs/windows-signing.md), [Linux & Flathub](docs/flathub-submission.md), dan [Android & F-Droid](docs/fdroid-submission.md)

## Lisensi

Hak cipta (c) 2026 **Reza Widya Utama**. Dirilis di bawah [Lisensi MIT](LICENSE).
