# Catatan Perubahan (Changelog)

Semua perubahan penting pada **OpenFormu** dicatat di halaman ini, diurutkan dari pembaruan paling baru ke rilis awal.

## [1.4.2] - 2026-12-14

Rilis tambalan yang menghilangkan lubang kosong saat scroll cepat di Database Bahan mobile, checkerboarding GPU, hilangnya sel sticky `Nama Bahan`, desync header horizontal, serta memoles tata letak kolom dan navigasi bawah mobile.

### Performa & Stabilitas Scroll Database Bahan

- Menyatukan `<thead>` (`sticky top-0`) dan `<tbody>` ke dalam satu `<table role="table">` dan satu kontainer gulir 2D (`overflow-auto`) sehingga sinkronisasi scroll horizontal header-data berjalan native `0 ms` tanpa lag JS.
- Meningkatkan overscan virtualisasi dari `5` ke `16` baris dan mengganti throttle `96ms` / `QUANTIZE_STEP_PX = 224` / `startTransition` dengan pembaruan per frame `requestAnimationFrame` agar scroll fling cepat tidak lagi meninggalkan layar putih kosong 2 detik.
- Menghapus `contain: size layout style`, `transform: translate3d` per baris, serta recycling `slotKey` (beralih ke posisi `top` + key stabil) dan melonggarkan `contain` pada `.mobile-carousel-pane`, sehingga menghilangkan checkerboarding kartu tabel dan bug hilangnya kolom sticky `Nama Bahan` pada baris daur ulang.

### Polish Antarmuka Mobile

- Menyembunyikan handle resize kolom yang tidak aktif di mobile (`hidden md:flex`), melebarkan `Nama Bahan` compact mobile ke `152px` (dari `132px`) sekaligus merampingkan `Edit`/`Basis`/`Harga`, dan memadatkan tombol `↔ Full`.
- Menambahkan scrim gradasi lembut di belakang kapsul navigasi bawah agar baris konten tidak bocor di bawah pil, menambahkan fade mask pada bilah tab 8 kelas pakan, serta menyingkat placeholder pencarian agar tidak terpotong di layar ponsel.

## [1.4.1] - 2026-12-14

Rilis tambalan untuk menyelaraskan mesin LP Mode Target Tunggal (_Single Mode_), menghidupkan kontrol prioritas `P1`–`P5`, merombak mesin Saran Bahan 3-tahap agar mencapai kondisi hijau dalam 1–2 klik tanpa jalan buntu, serta memperbaiki bug UI tabel Database Bahan dan antarmuka mobile.

### Solver LP Mode Single, Prioritas P1–P5, dan Saran Bahan

- Menyelaraskan batas kotak hijau `±2,5%` di dalam model LP (`resolveSingleModeGreenBounds`) dan evaluator UI (`parseResult.ts`), menghapus asimetri penalti defisit vs surplus, serta menjamin status `optimal` tidak pernah muncul ketika masih ada nutrien merah (`near_feasible` jujur).
- Menjadikan kontrol prioritas `P1`–`P5` aktif di seluruh mode (`16 / 4 / 1 / 0.25 / 0.0625`), menambahkan tie-breaker Chebyshev pada Mode 5, menjeda _Rubber Band_ otomatis di Mode Single, dan mencegah bom `infeasible` saat 1 klik `P1` dengan relaksasi prioritas tertinggi (`500×M`) ketika _Toleransi Target_ aktif (sementara ANF/toksin dan Mode Ketat tetap `0%`).
- Merancang ulang Saran Bahan menjadi 3 tahap berbasis shadow-price/dual dan verifikasi HiGHS nyata: mendukung pengenceran nutrien berlebih, mencari pasangan komplementer 2 bahan (**Masukkan 2 Bahan**) ketika 1 bahan tunggal belum cukup, serta menampilkan **Diagnostik Bottleneck** spesifik bila seluruh katalog terhalang batas inklusi atau konflik fisik.

### Antarmuka Database Bahan dan Mobile

- Menghilangkan celah kosong atas pada karusel Database Bahan mobile dengan pengukur tinggi `MutationObserver` penuh, menjaga header kolom nutrien tetap `sticky top-0` sinkron horizontal `1:1` saat tabel digeser, serta mem-pin kolom `Nama Bahan` secara ringkas di layar ponsel.
- Menghilangkan kedipan (_blink_) bottom-sheet `SheetDialog` dengan animasi slide-up solid opaque, merapikan halaman _Resep Tersimpan_ menjadi kartu mobile ringkas (`< 768px`) dan tabel desktop `820px` tanpa tumpang tindih tombol ekspor, serta menahan efek cahaya kapsul navigasi bawah (`overflow-hidden`).

## [1.4.0] - 2026-12-13

Rilis minor dengan pembaruan antarmuka lintas perangkat, optimasi performa 60-120 FPS, perbaikan akurasi audit nutrisi serta solver, dan pembaruan buku panduan serta dokumentasi publik.

### Antarmuka, Tema, dan Bahasa

- Memperluas pilihan tema menjadi 6 palet warna teruji kontras WCAG 2.1 untuk mode Terang dan Gelap (_Indigo Glasial_, _Botani Emas_, _Karbon Sitrus_, _Terrakota Lempung_, _Kobalt Pesisir_, _Bordeaux Arsip_) dengan migrasi otomatis dari palet lama.
- Memperbarui tiga mode tampilan menjadi `Standar` (`biasa`), `Enhance` (default, permukaan _Solid Glass_ tanpa blur berat di area scroll), dan `Profesional` (menggantikan mode `anti-slop` dengan tata letak padat bergaya instrumen laboratorium).
- Menambah dukungan lokalisasi antarmuka menjadi 8 bahasa (`id`, `en`, `es`, `fr`, `de`, `zh-CN`, `ja`, `ko`).
- Menambahkan kontrol _Impor Resep_ langsung di halaman Resep Tersimpan, konfirmasi sebelum Reset formulasi, dan tombol hapus khusus bahan pakan buatan pengguna (_custom_) tanpa menyentuh katalog bawaan.
- Memperbaiki interaksi sentuh Android WebView (gestur geser bilah navigasi bawah, karusel tab 1:1, portal dialog penuh layar, dan penahanan overscroll horizontal pada tabel).

### Performa dan Arsitektur

- Menyatukan virtualisasi 8 kelas bahan pakan memakai `@tanstack/react-virtual` dengan cache sel dan pemformatan `Intl` tersimpan, sehingga scroll tabel 355 bahan berjalan tanpa lonjakan layout (CLS mendekati nol).
- Memecah bundel ekspor PDF dan XLSX secara _lazy-load_ agar muat awal aplikasi lebih ringan, serta mengoptimalkan ulang probe solver HiGHS.

### Solver dan Akurasi Nutrisi

- Menambahkan optimasi pita Serat Kasar (`cf`/SK) internal untuk mode Target Tunggal (_Single Target_) unggas dan ruminansia, termasuk penyeimbangan bobot agar target `Ca`/`P` tetap terjaga dan status `near_feasible`/`infeasible` dilaporkan jujur.
- Memperbaiki pemisah ribuan titik ala Indonesia (misalnya input `"3.100"` pada ME tidak lagi salah terbaca `3,1`) serta dukungan nilai negatif untuk nutrien kustom.
- Menjaga konsistensi konversi basis Bahan Kering vs As-Fed saat mengedit bahan (mencegah korupsi basis campuran) dan menerapkan `defaultBasis` nutrien kustom dari input sampai solver HiGHS.
- Memastikan validasi status batas `P1` ketat `0%` tampil sinkron di panel hasil, mematikan label _"Dijeda Otomatis"_ yang keliru pada Rubber Band saat mode Target Tunggal, serta menyinkronkan bahasa dan ukuran batch pada ekspor PDF/XLSX.
- Memperbaiki guard klik ganda, pencegahan nama duplikat, batas klamping inklusi `[0, 100]`, pembatalan race condition pada tangga harga, dan pembersihan draft angka tidak valid saat Reset.

## [1.3.1] - 2026-12-06

Rilis tambalan untuk persistensi sesi formulasi, tombol hitung ulang mobile, dan pengaman nutrisi ternak.

### Perbaikan Sesi dan Hitung Ulang

- Menyimpan `sessionIngredientOverrides`, `sessionExtraIngredients`, dan jangkar konversi `BK <-> As-Fed` di store `active_session` IndexedDB (dengan pemulihan otomatis bagi sesi lama `v1.2.1`/`v1.3.0`), sehingga sesi ruminansia atau bahan tambahan tidak lagi kembali ke daftar ayam saat aplikasi dibuka ulang.
- Menghubungkan tombol _"Hitung Ulang"_ pada bilah aksi mobile ke eksekusi solver langsung (`recalculate()`) dengan pembatalan tiket usang.
- Menyelaraskan input toolbar Sapi Potong dan Sapi Perah dinamis saat reload serta memperbarui total biaya batch seketika ketika berat batch diubah.

### Pengaman Nutrisi dan Ekspor

- Membatasi saran pemberian harian untuk profil konsentrat murni ruminansia (`sni-3148*`, `sni-8819*`) pada `40%` total konsumsi bahan kering disertai peringatan wajib pemberian hijauan pendamping (`55-65%` BK) di kalkulator batch maupun ekspor PDF/CSV/XLSX.
- Mengunci batas maksimum antinutrisi/toksin (`tannin`, `liquid_fat`, `ash`, `moisture`, `aflatoxin`, `mycotoxin`, `mimosin`, `hcn`) serta kendala `P1` di angka `0%` kelonggaran walau _Toleransi Target_ aktif.
- Mengonversi nutrien lanjutan, `stdDev`, dan `phytateP` saat mengganti basis di modal edit bahan, melaporkan pelanggaran rasio `Ca:P` elastik di `result.conflicts`, mengikat preset xilanase (`ndf`) dan protease (`cp`) ke substrat serta basis aktif, dan menaikkan batas bawaan kapur (`limestone`) dari `3%` ke `12%` agar profil Ayam Petelur produksi langsung optimal.
- Menghapus margin tetap `(+/- 0,5%)` pada catatan lapangan serta menambahkan peringatan antinutrisi dan larangan protein hewani bagi ruminansia (dengan deteksi otomatis 29 bahan hewani) di UI, PDF, CSV, dan XLSX.

## [1.3.0] - 2026-12-06

Pembaruan besar untuk konsistensi toleransi, verifikasi Saran Bahan langsung ke HiGHS, kalibrasi 355 bahan, dan migrasi data aman bagi pengguna lama.

### Solver, Toleransi, dan Status Target

- Menyatukan plafon kelonggaran batas atas global `+2,5%` saat _Toleransi Target_ aktif (dan ketat `0%` di Mode No Toleransi) serta menyamakan evaluasi status `"Terpenuhi"` (`±2,5%`) di `evaluateNutrientTargetStatus` untuk solver, UI, dan ekspor.
- Memperbaiki SLP stokastik agar tetap menghormati kelonggaran per nutrien pada kendala deterministik, memisahkan pengecekan batas atas dari batas bawah, menjaga kesetaraan `P1`, dan memastikan invariansi mata uang (USD/EUR).
- Menambahkan starter pool bebas hijauan khusus 9 profil konsentrat ruminansia SNI sehingga seluruh 166 profil bawaan lulus tanpa `infeasible` pada Mode Toleransi aktif, serta menjaga stabilitas perpindahan basis `dry_matter <-> as_fed` pada sapi potong.

### Saran Bahan, Persamaan Sapi, Rumen, dan Sensitivitas

- Meningkatkan Saran Bahan ke verifikasi dua tahap langsung terhadap HiGHS (membuktikan inklusi alami `> 0%`, aman terhadap aturan Anti-Nol, menjaga agar status dan biaya tidak memburuk, dilengkapi `AbortSignal` dan deduplikasi keluarga bahan lokal Indonesia).
- Mengkalibrasi asupan sapi perah kering bunting NRC (1988), menyelaraskan rasio `Ca:P >= 1,2` pada kalkulator dinamis dan 98 profil Kearl, serta menjaga kestabilan ekstrapolasi di luar tabel.
- Memperbaiki perhitungan protein mikroba rumen saat `tdn` bernilai `null`, mengecualikan unggas/monogastrik dari evaluasi rumen, menambah proksi pati `BETN`/`NFC` untuk deteksi SARA, dan membersihkan tampilan rentang harga untuk bahan `0%` atau tak terbatas.

### Data Katalog, Parser, dan Migrasi Penyimpanan

- Memperbaiki lebih dari 30 catatan OCR, tukar baris, neraca massa (`> 110%` BK), `ADF < CF`, dan fosfor fitat pada katalog Hartadi Tabel 12 lalu membangun ulang `public/catalog/feeds-catalog.json`.
- Mengamankan parser angka lokal, konversi satuan header CSV (`MJ/kg`, `%`, `g/kg`, `mg/kg`), dukungan sel CSV multibaris RFC-4180, dan header XLSX berbahasa Indonesia.
- Menambahkan tombol pemulihan cepat _"Reset Semua Kunci What-If"_ saat deadlock, menyelaraskan warna batang progres dengan lencana status, dan menambahkan migrasi IndexedDB non-destruktif agar harga kustom dan bahan pengguna lama tetap utuh.

## [1.2.1] - 2026-12-05

- Memperbaiki jeda/hang pada perpindahan mode UI pertama di Android WebView dengan menahan transisi massal selama 2 frame `requestAnimationFrame` dan mengurangi pemanggilan bridge native berulang.
- Mengganti sistem prioritas `tier0`-`tier3` menjadi skala 5 tingkat (`P1`-`P5`, default `P3`) yang terhubung langsung ke pembobotan Goal Programming, Rubber Band, Mode 5 Chebyshev, relaksasi elastik/IIS, dan Saran Bahan.
- Mengubah grafik batang target nutrien menjadi skor kedekatan `0-100` dengan warna HSL kontinu, mengaktifkan presisi 2 desimal default di tampilan Standar dan Lanjutan, serta memisahkan edit bahan sementara di sesi formulasi dari data permanen di Database.
- Menambahkan panduan ringkas berbahasa sederhana untuk keempat modul presisi (_Rubber Band_, _Fractional Objective_, _Stochastic SLP_, _Multi-Enzyme_).

## [1.2.0] - 2026-12-04

- Menyatukan identitas merek dan package ID kanonik `io.github.widyatamax.openformu` pada seluruh manifest Tauri, Capacitor, IndexedDB (`openformu-db`), dan dokumentasi. Pengguna yang memperbarui dari `v1.0.x`-`v1.1.x` pada origin yang sama disarankan mengekspor cadangan `.feed.json` terlebih dahulu sebelum berpindah ke store baru.
- Memperluas rilis resmi ke Windows multi-arsitektur (`x64`, `x86-32bit`, `arm64`) dengan integrasi SignPath Foundation ([CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md)), paket Linux (`.deb`, `.rpm`, `.AppImage`, manifest Flathub), dan kesiapan F-Droid Android (menghapus hook GMS, menonaktifkan blok `dependenciesInfo`, menambah metadata Fastlane `en-US` dan `id`).
- Menambahkan `SHA256SUMS.txt` dan atestasi _build provenance_ GitHub pada aset rilis, serta membersihkan karakter mojibake UTF-8 di antarmuka.

## [1.1.0] - 2026-12-02

- Menambahkan sistem penyeimbang lunak **Rubber Band** 2-tahap linear di `src/solver/rubberBand.ts` untuk menahan kelebihan nutrien ekstrem dan anjloknya serat kasar tanpa mengubah batas keras.
- Menambahkan kalibrasi harga berbasis median tertimbang kapasitas inklusi, profil biologis terpisah per kelompok nutrien, pilihan kekuatan tarikan (`Seimbang` / `Halus` / `Mati`), serta pembanding biaya murni `pureCostPerKg` di panel hasil.
- Menyelaraskan sensitivitas ekonomi (`shadowPrice`, `priceRange`, tangga harga beli), konsistensi biaya batch As-Fed saat formulasi berbasis BK, stasioneritas SLP/IIS, batas substrat enzim, dan persamaan rumen.

## [1.0.0] - 2026-12-01

- Rilis stabil pertama **OpenFormu** untuk Web PWA, desktop Windows (`.exe` Tauri v2), dan Android (`.apk` Capacitor 8).
- Menambahkan sinkronisasi katalog bahan statis dari GitHub (_Update Database_) tanpa menghapus bahan kustom (`isCustom`), rentang literatur `EE` dan `CF` di 160+ standar ternak, 3 template ekspor PDF (_Executive Slate_, _Swiss Minimalist_, _Botanical Atelier_), ekspor Excel `.xlsx` 4 sheet, dan Buku Panduan Lengkap PDF.

## [0.9.0] - [0.9.2] - 2026-11-23 s.d. 2026-11-24

- Merapikan tata letak input kalkulator sapi dinamis dan judul toolbar mobile.
- Menyeragamkan format ringkasan batch 2 desimal (konsumsi BK dan segar harian), menambahkan penjelasan hover `Inklusi %`, menetapkan profil tema default berbeda antara PC dan Android, serta mengoptimalkan mode performa ringan.

## [0.8.0] - 2026-11-23

- Menambahkan input numerik bebas-kosong (`NumericCellInput`) dan tampilan presisi `0,00x` untuk bahan mikro `< 1%`.
- Memperluas katalog bebas-duplikat ke 344 bahan (Hartadi 1980, Kearl 1982, NRC 1994), 98 profil ruminansia Kearl 1982, dan 17 profil unggas NRC 1994.
- Menambahkan ekspor `.xlsx` 4 sheet, kop surat PDF, serta 3 mode tampilan antarmuka awal.

## [0.7.0] - 2026-11-21

- Menyeragamkan nama aplikasi menjadi **OpenFormu** dengan ikon squircle, plafon asimetris serat kasar `+15%`, peluncuran jendela Tauri maximized dengan opener tautan browser OS, dan 5 palet warna inti.

## [0.6.0] - 2026-11-21

- Menambahkan tampilan edge-to-edge Android, dukungan layar lanskap dengan _safe-area_, pembaruan kartu bahan mobile, serta batas `EE` dan `CF` otomatis pada kalkulator Sapi Potong dan Sapi Perah.

## [0.4.0] - [0.5.0] - 2026-11-20

- Memperkenalkan mode Target Tunggal (_Pendekatan 1 Angka_), Saran Bahan prioritas Indonesia, indikator kedekatan target nutrien, pemilih standar `ThemedSelect`, mode singkatan nama nutrien (`PK`, `EM`, `LK`, `SK`), dan perombakan responsivitas mobile.

## [0.2.0] - [0.3.0] - 2026-11-18 s.d. 2026-11-19

- Menyelesaikan 5 modul presisi di Web Worker HiGHS WASM: Minimal IIS, rentang validitas RHS & kurva tangga harga, optimasi rasio biaya/nutrien + `dEB`/`DCAD`, SLP stokastik (Gaussian & Cantelli), serta matriks multi-enzim + evaluator rumen.
- Menambahkan standar ternak SNI, klasifikasi 8 kelas pakan (IFN), sistem multi-tema, dan dukungan awal bilingual ID/EN.

## [0.1.0] - [0.1.1] - 2026-11-15 s.d. 2026-11-16

- Rilis kerja pertama mesin LP sisi klien (Vite, React, TypeScript strict, HiGHS WASM di Web Worker), penyimpanan offline IndexedDB, PWA, konversi basis `As-Fed <-> BK`, nutrien kustom, kalkulator batch, dan ekspor/impor `.feed.json`/CSV/PDF.
- Menambahkan pembungkus native Windows (Tauri v2) dan Android (Capacitor 8) bersama workflow GitHub Pages dan Releases.

## [0.0.1] - 2026-11-12

- Inisiasi repositori, perancangan arsitektur dasar, skema data, dan model matematika LP awal.
