# OpenFormu — Development History & Product Roadmap

Dokumen ini mencatat perjalanan pengembangan **OpenFormu** secara kronologis—mulai dari penyusunan PRD & spesifikasi arsitektur awal hingga rilis terbaru—sekaligus merangkum arah pengembangan ke depan. Untuk rincian teknis per versi, lihat [CHANGELOG.md](CHANGELOG.md).

---

## Ringkasan Lini Masa

| Tanggal                | Tonggak / Versi                                                        | Ringkasan Pencapaian                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **2026-11-12**         | **Inisiasi & PRD (`v0.0.1`)**                                          | Inisiasi repositori, perumusan PRD (`docs/prd.md`), skema data kanonik (`docs/data-schema.md`), arsitektur 4 lapis (`docs/architecture.md`), dan formulasi matematis LP (`docs/formulation-math.md`).                                                                                                                                                                                                                                        |
| **2026-11-15**         | **Fase 1–3 Core Engine (`v0.1.0`)**                                    | Implementasi mesin formulasi LP sisi klien berbasis HiGHS WebAssembly (Web Worker), penyimpanan lokal offline-first IndexedDB, PWA, konversi basis `As-Fed ↔ BK`, persamaan nutrisi, nutrien kustom, arsip awal Hartadi/Kearl/NRC, dan ekspor `.feed.json`/CSV/PDF.                                                                                                                                                                          |
| **2026-11-16**         | **Distribusi Lintas Platform (`v0.1.1`)**                              | Penambahan pembungkus native Windows (Tauri v2) & Android (Capacitor 8), workflow GitHub Pages & Releases, serta penataan dokumentasi resmi di `docs/`.                                                                                                                                                                                                                                                                                      |
| **2026-11-18**         | **Fase 4A Modul Presisi (`v0.2.0`)**                                   | Penyelesaian 5 modul optimasi lanjutan (`PR-01`–`PR-05`): Minimal IIS, RHS ranging & kurva tangga harga, Fractional LP (`Cost/Nutrient`) + `dEB`/`DCAD`, Stochastic SLP, matriks Multi-Enzim, evaluator rumen aljabar, dan i18n penuh (`ID`/`EN`).                                                                                                                                                                                           |
| **2026-11-19**         | **Pustaka SNI & UX Peternak (`v0.3.0`)**                               | Integrasi standar ternak SNI, klasifikasi 8 kelas bahan pakan (IFN), sistem multi-tema, dan penyempurnaan antarmuka kerja desktop.                                                                                                                                                                                                                                                                                                           |
| **2026-11-20**         | **Mode 1 Angka, Saran Bahan & UI Enhancer (`v0.4.0`–`v0.5.0`)**        | Peluncuran mode target tunggal (_Pendekatan 1 Angka_), Saran Bahan prioritas Indonesia, indikator kedekatan nutrien, perombakan responsivitas mobile, dan sistem tema kaca akrilik.                                                                                                                                                                                                                                                          |
| **2026-11-21**         | **Android Full-Bleed & Rebrand OpenFormu (`v0.6.0`–`v0.7.0`)**         | Dukungan edge-to-edge & mode lanskap Android, kalkulator dinamis Sapi Potong/Perah (`LK`/`SK`), serta penyeragaman identitas resmi **OpenFormu**.                                                                                                                                                                                                                                                                                            |
| **2026-11-23 – 11-24** | **Ekspansi Pustaka & 3 Mode UI (`v0.8.0`–`v0.9.2`)**                   | Kalibrasi pustaka bebas-duplikat (**344 bahan**, **98 profil Kearl**, **17 profil unggas NRC 1994**), presisi `0.00x`, workbook `.xlsx` 4-sheet, PDF berkop surat, 3 mode UI (`Biasa`, `Enhanced`, `Anti-Slop` WCAG AA), serta profil performa lintas platform PC/Android.                                                                                                                                                                   |
| **2026-12-01**         | **Rilis Stabil Pertama (`v1.0.0`)**                                    | Peluncuran resmi `v1.0.0` dengan sinkronisasi katalog GitHub tanpa backend (`Update Database`), perlindungan bahan kustom, rentang literatur `EE`/`CF` di 160+ standar, 3 template PDF premium, dan buku panduan lengkap.                                                                                                                                                                                                                    |
| **2026-12-02**         | **Rubber Band LP & Audit Matematis (`v1.1.0`)**                        | Penambahan penyeimbang soft-target _Rubber Band_ sadar domain biologis, penyelarasan biaya/basis `BK ↔ As-Fed`, perbaikan sensitivitas ekonomi, dan verifikasi 60+ kasus uji regresi matematis.                                                                                                                                                                                                                                              |
| **2026-12-04 – 12-05** | **Distribusi Multi-OS & Prioritas 5 Skala (`v1.2.0`–`v1.2.1`)**        | Paket rilis resmi Windows (x64/x86/ARM64 + SignPath), Linux (`.deb`/`.rpm`/`.AppImage`/Flathub), Android siap F-Droid, `SHA256SUMS.txt` & provenance attestation; peningkatan prioritas 5 skala (`P1`–`P5`) dan isolasi edit sesi vs database.                                                                                                                                                                                               |
| **2026-12-06**         | **Toleransi Global ±2,5%, Advisor Live & Audit Data Penuh (`v1.3.0`)** | Penyatuan toleransi batas atas `+2,5%` global (`0%` di Mode No Toleransi) dan status `"Terpenuhi"` `±2,5%`, Saran Bahan terverifikasi HiGHS 2 tahap (`> 0%` & aman Anti-Nol), starter pool konsentrat SNI (**0 infeasible di 166 preset**), kalibrasi kalkulator sapi/rumen/stepping, koreksi 30+ data katalog Hartadi, pengamanan parser angka/CSV/TSV, dan migrasi IndexedDB non-destruktif untuk pengguna lama (**45 suite / 341 test**). |

---

## Detail Fase Pengembangan

### Fase 0 — Perancangan PRD & Arsitektur (2026-11-12)

- **Masalah yang Diselesaikan:** Biaya pakan menyumbang 60–70% biaya produksi peternakan, sementara formulasi manual rawan salah basis (`As-Fed` vs `BK`), kaku saat target konflik, dan perangkat lunak industri umumnya berbayar serta bergantung pada koneksi/lisensi desktop.
- **Keputusan Arsitektur Inti:** Seluruh mesin optimasi berjalan **100% lokal di sisi klien** (HiGHS WebAssembly di Web Worker + IndexedDB), bebas server backend, bebas akun, dan dapat dipasang sebagai PWA maupun aplikasi native Windows, Linux, dan Android.
- **Dokumen Rujukan:** [docs/prd.md](docs/prd.md) · [docs/architecture.md](docs/architecture.md) · [docs/data-schema.md](docs/data-schema.md) · [docs/formulation-math.md](docs/formulation-math.md).

### Fase 1–3 — Mesin LP Inti, Konversi Basis & Pustaka Nutrisi (2026-11-15 s/d 2026-11-16)

- Membangun builder LP ketat (`strict` TypeScript), 5 mode optimasi (Biaya Termurah hingga Chebyshev Minimax), relaksasi elastik $\ell_1$, aturan Anti-Nol, kunci What-If, rasio nutrien terlinearisasi (`Ca:P`), dan verifikasi pasca-solve.
- Menyusun konversi dua arah `As-Fed ↔ Bahan Kering (BK)`, persamaan energi & elektrolit (`dEB`, `DCAD`), nutrien kustom, dan pustaka awal berbasis Hartadi (1980), Kearl (1982), serta NRC (1988/1994).

### Fase 4 & 4A — Modul Presisi Industri & Publikasi Lintas Platform (2026-11-18 s/d 2026-12-01)

- Menetapkan batas lingkup _offline-first_ (`In-Scope` vs `Out-of-Scope` PWA) dan menyelesaikan seluruh modul presisi `PR-01` sampai `PR-05` secara murni di Web Worker.
- Memperluas pustaka menjadi 344 bahan terkalibrasi (8 kelas IFN) dan 160+ standar ternak (SNI, NRC 1994, Kearl 1982, NRC 1988) plus kalkulator sapi dinamis.
- Merilis versi stabil `v1.0.0` lengkap dengan sinkronisasi katalog GitHub, 3 template PDF, ekspor `.xlsx` 4-sheet, dan paket installer Windows/Android/PWA.

### Fase Pemantapan — Rubber Band, Multi-OS & Kalibrasi Menyeluruh (2026-12-02 s/d 2026-12-06)

- **`v1.1.0`:** Memperkenalkan _Rubber Band_ LP untuk mencegah kelebihan nutrien ekstrem atau anjloknya serat kasar tanpa merusak kelayakan solusi.
- **`v1.2.0`–`v1.2.1`:** Memperluas distribusi resmi ke Linux & F-Droid dengan verifikasi integritas kriptografis, meningkatkan sistem prioritas menjadi 5 skala (`P1`–`P5`), serta memisahkan edit sesi formulasi dari database permanen.
- **`v1.3.0`:** Menuntaskan audit menyeluruh pada mesin optimasi, saran bahan, rumus sapi dinamis, evaluator rumen, tangga harga sensitivitas, 355 bahan katalog, 166 preset, parser angka/CSV/TSV, serta menambahkan migrasi IndexedDB otomatis yang aman bagi pengguna lama.

---

## Rencana Pengembangan Selanjutnya (Roadmap)

Status: 🕒 _Opsional / Tahap Berikutnya_ · 🔧 _Paket Terpisah_ · 🚫 _Di Luar Lingkup PWA Offline_

| Kode                         | Area Pengembangan                                                          | Status              | Catatan Lingkup                                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------- |
| **ML-01**                    | Anti-Nol Semi-Continuous & Pembulatan Timbangan MILP                       | 🕒 Opsional         | Ekstensi MILP _single-mix_ untuk resolusi timbangan mikro & kelipatan karung.                                         |
| **ML-02**                    | Koreksi Susut Peleting (_Moisture Shrink_) & Indeks PDI                    | 🕒 Opsional         | Neraca massa pasca-peleting serta pemisahan lemak mixer vs _post-pellet coater_.                                      |
| **ML-03**                    | Larangan Bentrok Aditif & Batas Akumulasi Mikotoksin                       | 🕒 Opsional         | Aturan MILP pasangan aditif inkompatibel dan indeks batas kumulatif mikotoksin.                                       |
| **EN-01**                    | Paket Engine Terpisah (`@openformu/core`)                                  | 🔧 Terpisah         | Paket CLI/NPM bebas DOM untuk riset otomasi dan kurasi dataset terbuka.                                               |
| **ML-04 / ML-05 / EN-02–05** | Eco-LCA Berlisensi, IOFC Non-Linear, Multi-Plant / Silo & Integrasi FT-NIR | 🚫 Out of Scope PWA | Membutuhkan server multi-pengguna, perangkat keras pabrik/lab, atau solver non-linear di luar arsitektur PWA offline. |

Rincian teknis lanjutan tersedia pada [docs/ROADMAP.md](docs/ROADMAP.md) dan [docs/advanced-feature-research-plan.md](docs/advanced-feature-research-plan.md).
