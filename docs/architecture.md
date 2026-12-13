# Arsitektur OpenFormu

OpenFormu dibangun dengan tiga batasan arsitektur utama:

1. **Berjalan penuh di sisi klien.** Tidak ada backend atau API formulasi. Semua optimasi LP, perhitungan nutrisi, dan ekspor berkas dieksekusi lokal di browser atau WebView.
2. **Offline-first sejak muat pertama.** Aset aplikasi, font `@fontsource-variable/*`, dan berkas `highs-*.wasm` di-precache oleh Service Worker, sementara data kerja pengguna tersimpan di IndexedDB (`openformu-db`).
3. **Domain murni terpisah dari UI.** Folder `src/solver/` dan `src/utils/` tidak mengimpor React sehingga rumus dan solver bisa diaudit serta diuji langsung di Node/Vitest.

## Alur Data Formulasi

```mermaid
flowchart TD
  A["UI: Tabel Bahan Pakan (components)"] --> C["State: usePrototypeStore"]
  B["UI: Target Nutrien & Pengaturan Presisi"] --> C
  C --> D["Normalisasi Basis As-Fed/BK & Enzim (utils)"]
  D --> E["precheck: cek awal & BASIS_MISMATCH"]
  E -->|lolos| F["buildModel + rubberBand: matriks LP & zona lunak"]
  E -->|gagal| K["FormulationResult + IIS / Saran Bahan"]
  F --> G["toLpString: format CPLEX LP"]
  G --> H["Web Worker: HiGHS WASM solve()"]
  H --> I["solveFormulation: pass utama + pass ekonomi murni"]
  I --> J["parseResult + verifikasi 1e-6 + plafon keras"]
  J --> K
  K --> L["UI: ResultsPanel, ShadowPriceTab, Ekspor PDF/XLSX"]
  C <--> M[("IndexedDB (openformu-db)")]
```

## Urutan Eksekusi Solver

```mermaid
sequenceDiagram
  participant UI
  participant Hook as usePrototypeStore
  participant Client as solverClient
  participant W as highs.worker
  UI->>Hook: bahan, harga, target, atau opsi berubah
  Hook->>Hook: debounce 120 ms (tiket monotonic)
  Hook->>Client: solveFormulation(ingredients, req, config)
  Client->>W: postMessage(lpString, id) [Pass Utama / SLP + Rubber Band]
  W->>W: HiGHS simplex (presolve off) + ranging
  opt Rubber Band atau Mode 2-5 aktif
    Client->>W: postMessage(lpEconString, id) [Pass Ekonomi Murni]
    W-->>Client: dual & tangga harga biaya murni
  end
  W-->>Client: LpSolveOutput(id)
  Client-->>Hook: FormulationResult (verifikasi 1e-6, biaya riil terpisah)
  Hook->>Hook: abaikan hasil bila tiket sudah usang
  Hook-->>UI: perbarui hasil, grafik, dan saran bahan
```

## Pembagian Modul

| Folder           | Tanggung Jawab                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/types`      | Kontrak tipe domain kanonik (`Ingredient`, `Nutrient`, `Requirement`, `FormulationConfig`, `FormulationResult`, `Recipe`, `UserPreferences`, `ConstraintTier`, `UiMode`, `AppLanguage`).                                                                                                                                                                                                                                                                                     |
| `src/data`       | Katalog **355 bahan pakan** (11 bahan awal kerja + 344 bahan terkalibrasi Hartadi 1980, Kearl 1982, dan NRC 1994 di `hartadi-feeds.ts`), klasifikasi 8 kelas pakan IFN (`feed-classes.ts`), serta **166 standar kebutuhan ternak** (`sni-requirements.ts`, `kearl-requirements.ts`, `mock-state.ts`, ditambah rentang literatur `EE`/`CF` di `standard-nutrient-ranges.ts`).                                                                                                 |
| `src/solver`     | Mesin LP/SLP murni: `precheck`, `buildModel`, `modelHelpers`, `rubberBand`, `toLpString`, `parseResult`, `solveFormulation`, `highs.worker`, `solverClient`, `iis`, `criticalStepping`, `enzymes`, `stochastic`, `rumenEvaluator`, dan `ingredientAdvisor`.                                                                                                                                                                                                                  |
| `src/storage`    | Persistensi IndexedDB `openformu-db` via `idb` (`db.ts`, termasuk migrasi non-destruktif dan fallback memori), sinkronisasi katalog statis GitHub (`catalogSync.ts`), transfer resep `.feed.json` (`recipeTransfer.ts`), serta modul ekspor _lazy-loaded_ CSV/XLSX (`exportCsvXlsx.ts`) dan PDF 1.4 tiga template (`exportPdf.ts`).                                                                                                                                          |
| `src/i18n`       | Lokalisasi sinkron **8 bahasa** (`id`, `en`, `es`, `fr`, `de`, `zh-CN`, `ja`, `ko`) lewat `pickLang`, kamus statis di `src/i18n/locales/`, dan penerjemah pola dinamis `dynamic-patterns.ts`.                                                                                                                                                                                                                                                                                |
| `src/utils`      | Fungsi murni: konversi basis (`basis.ts`), persamaan energi dan elektrolit (`equations.ts`), kalkulator sapi dinamis Kearl/NRC (`cattle-requirements.ts`), prioritas `P1`-`P5` (`priorityTier.ts`), parser angka lokal (`locale-number.ts`), impor CSV/TSV (`ingredientCsvImport.ts`, `tsvPaste.ts`), validasi (`validators.ts`), pengunduhan lintas platform (`download.ts`), pembuka tautan eksternal (`external-link.ts`), dan umpan balik haptik Android (`haptics.ts`). |
| `src/hooks`      | State utama aplikasi (`usePrototypeStore` untuk sinkronisasi IndexedDB, sesi formulasi, dan antrean solve), status instalasi PWA (`usePwaStatus`), serta hook navigasi/gestur sentuh (`use-nav-pill-drag.ts`, `use-liquid-scroll.ts`).                                                                                                                                                                                                                                       |
| `src/theme`      | Sistem tema **6 palet warna × Terang/Gelap** (`palettes.ts`, `themes.css`, `ThemeProvider.tsx`, `use-theme.ts`) dengan **3 Mode Tampilan**: `biasa` (Standar), `enhanced` (Enhance, permukaan Solid Glass), dan `profesional` ([profesional.css](../src/theme/profesional.css)). Menyertakan sinkronisasi PWA `theme-color` (`pwa-theme-sync.ts`) dan jembatan status bar Android (`android-theme-bridge.ts`).                                                               |
| `src/components` | Antarmuka React 19 + Tailwind CSS v4: shell desktop dan navigasi kapsul mobile (`layout/`), workbench formulasi (`formulation/`), panel hasil/grafik/harga bayangan/batch mixer (`analytics/`), database bahan tervirtualisasi `@tanstack/react-virtual` dan pustaka kebutuhan (`database/`), resep tersimpan & impor/ekspor (`recipes/`), pengaturan (`settings/`), serta primitif UI aksesibel (`ui/`).                                                                    |

## Performa, Offline, dan Target Platform

Rute utama di `App.tsx` dimuat malas saat pertama dibuka lalu dipertahankan tetap terpasang (_keep-alive_) agar perpindahan tab tidak memicu render ulang penuh. Di Database Bahan dan tabel katalog, 355 baris bahan divirtualisasi memakai `@tanstack/react-virtual` bersama cache pemformatan `Intl` sehingga scroll tetap halus di HP maupun desktop.

Untuk akses offline, `vite-plugin-pwa` (`generateSW`, `autoUpdate`) men-cache aset statis beserta `highs-*.wasm` hingga batas `6 MB`. Path dasar mengikuti `VITE_BASE_PATH` (`/OpenFormu/` untuk GitHub Pages dan `./` untuk build native atau lokal). Data kerja disimpan di IndexedDB `"openformu-db"` dalam 5 _object store_: `ingredients`, `requirements`, `recipes`, `active_session`, dan `preferences`. Bila browser memblokir IndexedDB, aplikasi jatuh aman ke penyimpanan memori sementara dan menampilkan pemberitahuan di Pengaturan.

Untuk target native, pembungkus desktop Windows dan Linux di `src-tauri/` (Tauri v2) meluncurkan jendela maximized dan memakai plugin opener, dialog, serta filesystem agar tautan luar terbuka di browser sistem dan file ekspor memakai dialog simpan bawaan. Di sisi Android, proyek Capacitor 8 di `android/` berjalan edge-to-edge (`WindowCompat`), meneruskan `WindowInsets` ke variabel CSS `--android-inset-*`, memakai `@capacitor/haptics` untuk umpan balik sentuh ringan, serta `@capacitor/filesystem` dan `@capacitor/share` untuk ekspor. Jalur unduhan untuk semua platform dipusatkan di [download.ts](../src/utils/download.ts).
