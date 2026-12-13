#!/usr/bin/env node
/**
 * Generator Booklet Panduan Lengkap OpenFormu v1.4.0 (HTML + CSS + SVG + Retina Screenshots -> Edge Skia/PDF).
 *
 * Penggunaan:
 *   node scripts/generate-guidebook-v1.mjs --shots-dir="<folder-png>"
 *   atau atur environment variable GUIDEBOOK_SHOTS_DIR.
 *
 * Output: docs/OpenFormu-Booklet-Panduan-Lengkap.pdf
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const LOGO_PATH = path.join(ROOT, "src", "assets", "logo-squircle.png");
const OUT_PDF = path.join(ROOT, "docs", "OpenFormu-Booklet-Panduan-Lengkap.pdf");

function resolveShotsDir() {
  const cliArg = process.argv.find((arg) => arg.startsWith("--shots-dir="));
  if (cliArg) {
    return path.resolve(cliArg.slice("--shots-dir=".length).replace(/^["']|["']$/g, ""));
  }
  const flagIdx = process.argv.indexOf("--shots-dir");
  if (flagIdx !== -1 && process.argv[flagIdx + 1]) {
    return path.resolve(process.argv[flagIdx + 1]);
  }
  if (process.env.GUIDEBOOK_SHOTS_DIR) {
    return path.resolve(process.env.GUIDEBOOK_SHOTS_DIR);
  }
  return path.join(os.tmpdir(), "openformu-guidebook-shots");
}

const SHOTS_DIR = resolveShotsDir();

function loadImageDataUri(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(
      `Gambar tidak ditemukan: ${filePath}. Jalankan capture screenshot terlebih dahulu dan berikan --shots-dir.`,
    );
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png";
  return `data:${mime};base64,${fs.readFileSync(filePath).toString("base64")}`;
}

function shotUri(baseName) {
  const stem = baseName.replace(/\.(png|jpe?g)$/i, "");
  for (const ext of [".jpg", ".jpeg", ".png"]) {
    const candidate = path.join(SHOTS_DIR, `${stem}${ext}`);
    if (fs.existsSync(candidate)) {
      return loadImageDataUri(candidate);
    }
  }
  return loadImageDataUri(path.join(SHOTS_DIR, baseName));
}

const logoDataUri = loadImageDataUri(LOGO_PATH);

const SHOTS = {
  workbenchBroiler: shotUri("01-workbench-broiler.png"),
  resultsBatch: shotUri("02-results-batch.png"),
  resultsCharts: shotUri("03-results-charts.png"),
  shadowPrice: shotUri("04a-shadow-price.png"),
  whatIfLock: shotUri("04b-whatif-lock.png"),
  cattleDairy: shotUri("05-cattle-dynamic-dairy.png"),
  dbFeeds: shotUri("06a-database-feeds.png"),
  editFeedModal: shotUri("06b-edit-feed-modal.png"),
  reqProfiles: shotUri("07-requirements-profiles.png"),
  savedRecipes: shotUri("08a-saved-recipes.png"),
  exportDialog: shotUri("08b-export-dialog.png"),
  settingsGeneral: shotUri("09a-settings-general.png"),
  settingsThemes: shotUri("09b-settings-themes.png"),
  precisionDialog: shotUri("09c-precision-dialog.png"),
  mobileForm: shotUri("10a-mobile-formulation.png"),
  mobileResults: shotUri("10b-mobile-results.png"),
  mobileDb: shotUri("10c-mobile-database.png"),
};

function findEdgeBinary() {
  const candidates = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/microsoft-edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Microsoft Edge atau Chrome tidak ditemukan untuk rendering PDF.");
}

function pageFrame(pageNum, totalPages, innerHtml) {
  return `
  <section class="page">
    <header class="run-head">
      <span>OpenFormu v1.4.0 · Panduan Penggunaan &amp; Referensi Formulasi Pakan</span>
      <span>100% Offline · HiGHS WebAssembly</span>
    </header>
    <div class="page-body">
      ${innerHtml}
    </div>
    <footer class="run-foot">
      <span>github.com/WidyatamaX/OpenFormu · Lisensi Terbuka MIT</span>
      <strong>Halaman ${pageNum} dari ${totalPages}</strong>
    </footer>
  </section>`;
}

function figureBlock(src, caption, imgClass = "shot-img") {
  return `
  <figure class="shot-figure">
    <div class="shot-frame">
      <img src="${src}" alt="${caption.replace(/"/g, "&quot;")}" class="${imgClass}" />
    </div>
    <figcaption>${caption}</figcaption>
  </figure>`;
}

const TOTAL_PAGES = 16;

const pages = [
  // ================= HALAMAN 1: SAMPUL =================
  `
  <section class="page cover-page">
    <div class="cover-top">
      <div class="cover-brand">
        <img src="${logoDataUri}" alt="Logo OpenFormu" class="cover-logo" />
        <div>
          <div class="cover-wordmark">Open<span>Formu</span></div>
          <div class="cover-sub">Aplikasi Formulasi Ransum Pakan Ternak Offline</div>
        </div>
      </div>
      <div class="cover-pill">Edisi Resmi · v1.4.0</div>
    </div>

    <div class="cover-divider"></div>

    <div class="cover-hero">
      <div class="cover-eyebrow">BUKU PANDUAN PENGGUNA, NUTRISI &amp; OPERASIONAL KANDANG</div>
      <h1>Panduan Lengkap<br/>Menyusun Ransum<br/>dengan OpenFormu</h1>
      <p class="cover-lead">
        Buku saku praktis untuk peternak, formulator pakan, dan mahasiswa peternakan.
        Membahas langkah demi langkah mulai dari membaca perbedaan basis <strong>As-Fed</strong>
        dan <strong>Bahan Kering (BK)</strong>, memilih standar unggas atau kalkulator dinamis sapi,
        menafsirkan status hasil dan prioritas <strong>P1-P5</strong>, hingga menimbang adukan di gudang
        serta mengekspor lembar kerja PDF dan Excel tanpa koneksi internet.
      </p>

      <div class="cover-metrics">
        <div class="metric-card">
          <div class="metric-val">HiGHS<br/>WASM</div>
          <div class="metric-desc">Mesin Linear Programming lokal di perangkat (cek ulang 1e-6)</div>
        </div>
        <div class="metric-card">
          <div class="metric-val">355 Bahan</div>
          <div class="metric-desc">8 kelas pakan IFN + bahan kustom &amp; sinkron katalog GitHub</div>
        </div>
        <div class="metric-card">
          <div class="metric-val">166 Profil</div>
          <div class="metric-desc">SNI, NRC 1994, Kearl 1982, NRC 1988 + Sapi Dinamis</div>
        </div>
        <div class="metric-card">
          <div class="metric-val">100%<br/>Offline</div>
          <div class="metric-desc">Web PWA, Windows .exe, Linux, dan Android .apk</div>
        </div>
      </div>

      <div class="cover-callout">
        <div class="cover-callout-title">Cakupan isi panduan edisi v1.4.0</div>
        <p>
          (1) Cara kerja mesin hitung offline dan garis pengaman perhitungan ·
          (2) Perbedaan As-Fed vs BK dan pemilihan 5 Mode Optimasi ·
          (3) Panduan layar Formulasi, Target Nutrien (Rentang vs 1 Angka), prioritas P1 ketat 0%, dan Rasio Ca:P ·
          (4) Kalkulator Batch Mixer, Grafik, Harga Bayangan, What-If, dan Sapi Dinamis Kearl/NRC ·
          (5) Database 355 bahan, Impor Resep, Ekspor PDF/Excel, Pengaturan 6 palet &amp; 8 bahasa, serta pemakaian di Android.
        </p>
      </div>
    </div>

    <div class="cover-footer">
      <span>Repositori: github.com/WidyatamaX/OpenFormu</span>
      <span>Lisensi MIT · Disusun untuk Peternak, Formulator &amp; Akademisi</span>
    </div>
  </section>`,

  // ================= HALAMAN 2: DAFTAR ISI =================
  pageFrame(
    2,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">NAVIGASI BUKU PANDUAN</div>
      <h2>Daftar Isi Edisi v1.4.0</h2>
    </div>

    <div class="toc-box">
      <div class="toc-group">
        <div class="toc-main"><span>BAB 1</span><strong>Mengenal OpenFormu &amp; Cara Kerja Offline-First</strong><em>3</em></div>
        <div class="toc-sub"><span>1.1</span>Platform, penyimpanan lokal &amp; arsitektur aplikasi<em>3</em></div>
        <div class="toc-sub"><span>1.2</span>Lima garis pengaman perhitungan yang selalu dijaga<em>3</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>BAB 2</span><strong>Basis As-Fed vs Bahan Kering (BK) &amp; 5 Mode Optimasi</strong><em>4</em></div>
        <div class="toc-sub"><span>2.1</span>Alur kerja mesin solver HiGHS WASM di belakang layar<em>4</em></div>
        <div class="toc-sub"><span>2.2</span>Kapan memakai As-Fed dan kapan wajib Bahan Kering (BK)<em>4</em></div>
        <div class="toc-sub"><span>2.3</span>Memilih 5 Mode Optimasi (1. Biaya Minimum hingga 5. Presisi Tinggi)<em>4</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>BAB 3</span><strong>Layar Utama Formulasi Ransum</strong><em>5</em></div>
        <div class="toc-sub"><span>3.1</span>Mengenal toolbar, tabel bahan aktif, Inklusi %, Min/Max % &amp; Anti-Nol<em>5</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>BAB 4</span><strong>Target Nutrien, Prioritas P1-P5, Mode 1 Angka &amp; Status Hasil</strong><em>6</em></div>
        <div class="toc-sub"><span>4.1</span>Membaca status Optimal, Mendekati Target &amp; Formula Tidak Ditemukan<em>6</em></div>
        <div class="toc-sub"><span>4.2</span>Prioritas P1 ketat 0% vs P2-P5, Toleransi Target, Rasio Ca:P &amp; Mode 1 Angka<em>6</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>BAB 5</span><strong>Panel Hasil, Batch Mixer &amp; Konsumsi Harian Ternak</strong><em>7</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>BAB 6</span><strong>Grafik Komposisi, Harga Bayangan &amp; Simulasi What-If</strong><em>8 - 9</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>BAB 7</span><strong>Kalkulator Sapi Dinamis (Kearl 1982 / NRC 1988) &amp; Rumen</strong><em>10</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>BAB 8</span><strong>Database 355 Bahan Pakan, Bahan Custom &amp; Update GitHub</strong><em>11</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>BAB 9</span><strong>Profil 166 Standar, Resep Tersimpan, Impor Resep &amp; Ekspor Offline</strong><em>12 - 13</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>BAB 10</span><strong>Empat Modul Presisi LP &amp; Diagnostik Minimal IIS</strong><em>13</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>BAB 11</span><strong>Pengaturan Tampilan, 6 Palet Warna, 8 Bahasa &amp; Data Lokal</strong><em>14</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>BAB 12</span><strong>Pemakaian di HP Android &amp; Tampilan Lapangan</strong><em>15</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>LAMPIRAN</span><strong>Matriks Keputusan Lapangan &amp; Checklist Pencampuran Gudang</strong><em>16</em></div>
      </div>
    </div>

    <div class="info-box blue">
      <div class="box-title">Pembaruan penting di edisi v1.4.0</div>
      <p>
        Edisi ini merangkum seluruh penyempurnaan terbaru OpenFormu: 355 bahan pakan terkalibrasi dan 166 profil ternak,
        kunci batas ketat <strong>0%</strong> pada prioritas <strong>P1</strong> serta parameter ANF/toksin walau Toleransi Target aktif,
        penyelarasan <strong>Keseimbangan Nutrien (Rubber Band)</strong> pada mode <strong>1 Angka</strong> beserta zona aman serat kasar ruminansia,
        konversi basis otomatis <code>As-Fed &lt;-&gt; BK</code> saat mengedit bahan, tombol hapus khusus bahan kustom, tombol
        <strong>Impor Resep</strong>, pilihan <strong>3 mode tampilan</strong> (Standar/Biasa, Enhance, Profesional), <strong>6 palet warna</strong>,
        dan dukungan <strong>8 bahasa</strong>.
      </p>
    </div>

    <div class="info-box slate">
      <div class="box-title">Mulai membaca dari mana?</div>
      <p>
        Bila Anda meracik pakan harian di kandang, cukup fokus dulu pada <strong>Bab 2, Bab 3, Bab 5</strong>, dan <strong>Lampiran</strong> di halaman terakhir.
        Bila Anda konsultan pakan, pengelola pabrik kecil, atau mahasiswa peternakan yang sedang menyusun ransum riset dan analisis biaya,
        lanjutkan ke <strong>Bab 4, Bab 6, Bab 7</strong>, dan <strong>Bab 10</strong>.
      </p>
    </div>`,
  ),

  // ================= HALAMAN 3: BAB 1 (ARSITEKTUR & SAFETY GUARDS) =================
  pageFrame(
    3,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 1 · FONDASI APLIKASI</div>
      <h2>Mengenal OpenFormu &amp; Cara Kerja Offline-First</h2>
    </div>

    <h3>1.1 Platform, penyimpanan lokal, dan arsitektur aplikasi</h3>
    <p>
      OpenFormu menghitung racikan pakan biaya terendah (<em>least-cost ration formulation</em>) langsung di perangkat Anda.
      Tidak perlu membuat akun, tidak ada biaya langganan, dan data resep tidak pernah dikirim ke server luar.
      Semua daftar bahan, harga pasar lokal, bahan kustom, standar ternak, serta resep tersimpan aman di penyimpanan lokal
      perangkat (<code>IndexedDB</code>). Internet hanya dibutuhkan jika Anda sendiri menekan tombol <code>Update Database</code>
      untuk mengambil tambahan katalog bahan dari GitHub.
    </p>

    <table class="data-table compact">
      <thead>
        <tr><th style="width:22%">Bagian</th><th style="width:36%">Teknologi di Balik Layar</th><th>Manfaat Langsung di Lapangan</th></tr>
      </thead>
      <tbody>
        <tr><td><strong>Mesin Solver LP</strong></td><td><code>HiGHS</code> WebAssembly di Web Worker</td><td>Menghitung solusi Linear Programming di jalur terpisah agar layar tidak macet saat harga diubah.</td></tr>
        <tr><td><strong>Antarmuka</strong></td><td>React 19, TypeScript ketat, Tailwind CSS v4</td><td>Nyaman dipakai di layar lebar PC gudang maupun HP Android satu tangan di dekat kandang.</td></tr>
        <tr><td><strong>Data Offline</strong></td><td>IndexedDB (<code>openformu-db</code>) + Service Worker</td><td>Aplikasi tetap terbuka dan menghitung normal walau kandang berada di daerah tanpa sinyal.</td></tr>
        <tr><td><strong>Perangkat</strong></td><td>Web PWA, Windows <code>.exe</code>, Linux, Android <code>.apk</code></td><td>Satu pengalaman kerja yang sama lintas komputer kantor, laptop, dan ponsel Android.</td></tr>
        <tr><td><strong>Dokumen Ekspor</strong></td><td>PDF Laporan Lengkap, Lembar Timbang, Excel <code>.xlsx</code></td><td>Menghasilkan dokumen siap cetak dan file 4-sheet Excel 100% lokal tanpa internet.</td></tr>
      </tbody>
    </table>

    <div class="diagram-card">
      <svg viewBox="0 0 740 218" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="Segoe UI, system-ui, sans-serif">
        <defs>
          <marker id="arr1" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569"/>
          </marker>
          <marker id="arr1g" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669"/>
          </marker>
        </defs>
        <rect x="6" y="6" width="728" height="46" rx="8" fill="#F1F5F9" stroke="#CBD5E1"/>
        <text x="16" y="20" font-size="8.2" font-weight="700" fill="#475569">PERANGKAT PENGGUNA (BERJALAN 100% LOKAL)</text>
        <rect x="16" y="25" width="168" height="21" rx="5" fill="#1A2B44"/>
        <text x="100" y="39" font-size="8.8" font-weight="700" fill="#FFFFFF" text-anchor="middle">Web PWA (Browser Offline)</text>
        <rect x="194" y="25" width="174" height="21" rx="5" fill="#1E293B"/>
        <text x="281" y="39" font-size="8.8" font-weight="700" fill="#FFFFFF" text-anchor="middle">Windows .exe (Tauri v2)</text>
        <rect x="378" y="25" width="168" height="21" rx="5" fill="#334155"/>
        <text x="462" y="39" font-size="8.8" font-weight="700" fill="#FFFFFF" text-anchor="middle">Linux .deb / .AppImage</text>
        <rect x="556" y="25" width="168" height="21" rx="5" fill="#115E3E"/>
        <text x="640" y="39" font-size="8.8" font-weight="700" fill="#FFFFFF" text-anchor="middle">Android .apk (Capacitor 8)</text>

        <line x1="370" y1="52" x2="370" y2="66" stroke="#475569" stroke-width="1.4" marker-end="url(#arr1)"/>

        <rect x="6" y="68" width="728" height="50" rx="8" fill="#FFFFFF" stroke="#94A3B8"/>
        <text x="16" y="82" font-size="8.2" font-weight="700" fill="#1A2B44">ANTARMUKA &amp; LOGIKA NUTRISI</text>
        <rect x="16" y="88" width="168" height="24" rx="5" fill="#EEF2FF" stroke="#A5B4FC"/>
        <text x="100" y="103" font-size="8.5" font-weight="700" fill="#312E81" text-anchor="middle">Formulasi, Bahan &amp; Target</text>
        <rect x="194" y="88" width="174" height="24" rx="5" fill="#ECFDF5" stroke="#6EE7B7"/>
        <text x="281" y="103" font-size="8.5" font-weight="700" fill="#065F46" text-anchor="middle">Konversi As-Fed &lt;-&gt; BK &amp; Kearl</text>
        <rect x="378" y="88" width="168" height="24" rx="5" fill="#FFFBEB" stroke="#FCD34D"/>
        <text x="462" y="103" font-size="8.5" font-weight="700" fill="#92400E" text-anchor="middle">LP Builder, P1-P5 &amp; IIS</text>
        <rect x="556" y="88" width="168" height="24" rx="5" fill="#F8FAFC" stroke="#94A3B8"/>
        <text x="640" y="103" font-size="8.5" font-weight="700" fill="#0F172A" text-anchor="middle">PDF Berlogo &amp; Excel 4-Sheet</text>

        <line x1="230" y1="118" x2="230" y2="132" stroke="#475569" stroke-width="1.4" marker-end="url(#arr1)"/>
        <line x1="510" y1="118" x2="510" y2="132" stroke="#475569" stroke-width="1.4" marker-end="url(#arr1)"/>

        <rect x="6" y="134" width="356" height="44" rx="8" fill="#0F172A" stroke="#334155"/>
        <text x="18" y="149" font-size="8" font-weight="700" fill="#BEF264">WEB WORKER (HITUNG DI BELAKANG LAYAR)</text>
        <text x="18" y="164" font-size="9" font-weight="700" fill="#FFFFFF">HiGHS WASM · Dual Simplex + Verifikasi 1e-6</text>

        <rect x="376" y="134" width="358" height="44" rx="8" fill="#F8FAFC" stroke="#1A2B44"/>
        <text x="388" y="149" font-size="8" font-weight="700" fill="#1A2B44">PENYIMPANAN LOKAL (INDEXEDDB)</text>
        <text x="388" y="164" font-size="8.8" font-weight="700" fill="#0F172A">355 Bahan, Bahan Custom, 166 Profil &amp; Resep</text>

        <line x1="555" y1="178" x2="555" y2="190" stroke="#059669" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#arr1g)" marker-start="url(#arr1g)"/>

        <rect x="6" y="191" width="728" height="23" rx="6" fill="#ECFDF5" stroke="#10B981" stroke-dasharray="4 3"/>
        <text x="370" y="206" font-size="8" font-weight="700" fill="#065F46" text-anchor="middle">OPSIONAL SAAT ONLINE: Tombol Update Database mengambil JSON katalog statis GitHub tanpa menghapus Bahan Custom atau harga lokal Anda</text>
      </svg>
    </div>

    <h3>1.2 Lima garis pengaman perhitungan yang selalu dijaga</h3>
    <p>
      Di lapangan, kesalahan kecil pada satuan atau pembulatan bisa membuat biaya bengkak atau ternak kekurangan gizi.
      Karena itu OpenFormu menerapkan lima aturan pengaman ketat setiap kali Anda menghitung ransum:
    </p>
    <div class="info-box amber">
      <ul class="clean-list tight">
        <li><strong>Basis As-Fed dan BK tidak pernah dicampur.</strong> Sebelum masuk ke solver, semua kandungan nutrien (termasuk nutrien kustom) dan harga per kg dikonversi dulu ke satu basis yang sama.</li>
        <li><strong>Data kosong (<code>N/A</code>) berbeda dari nol (<code>0</code>).</strong> Nilai uji lab yang belum ada tidak pernah dianggap nol secara diam-diam agar tidak menipu hasil.</li>
        <li><strong>Hitung ulang manual pasca-solve (<code>1e-6</code>).</strong> Setiap hasil dari HiGHS dicek ulang dari proporsi bahan <code>x_i</code>. Jika ada batas wajib yang meleset, aplikasi melaporkannya secara jujur dan tidak memalsukan status <code>Optimal</code>.</li>
        <li><strong>Batas P1 dan ANF/toksin terkunci 0%.</strong> Meski tombol <code>Toleransi Target</code> dinyalakan, batas maksimal prioritas <code>P1</code> serta zat antinutrisi (tanin, mikotoksin, mimosin, HCN, lemak cair) tetap tidak boleh terlampaui.</li>
        <li><strong>Biaya pakan selalu murni.</strong> Penalti keseimbangan <em>Rubber Band</em> dan bobot pendekatan target tidak pernah dicampur ke angka Rupiah per kg pakan atau Harga Bayangan.</li>
      </ul>
    </div>`,
  ),

  // ================= HALAMAN 4: BAB 2 (AS-FED VS BK & 5 MODE) =================
  pageFrame(
    4,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 2 · LOGIKA NUTRISI &amp; OPTIMASI</div>
      <h2>Basis As-Fed vs Bahan Kering (BK) &amp; 5 Mode Optimasi</h2>
    </div>

    <h3>2.1 Alur kerja mesin formulasi HiGHS WASM</h3>
    <div class="diagram-card">
      <svg viewBox="0 0 740 142" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="Segoe UI, system-ui, sans-serif">
        <defs>
          <marker id="a2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#433CD0"/>
          </marker>
          <marker id="a2g" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669"/>
          </marker>
        </defs>
        <rect x="6" y="10" width="130" height="52" rx="7" fill="#EEF2FF" stroke="#6366F1"/>
        <text x="71" y="27" font-size="8.8" font-weight="700" fill="#312E81" text-anchor="middle">1. Input Pengguna</text>
        <text x="71" y="40" font-size="7.6" fill="#334155" text-anchor="middle">Bahan aktif, harga,</text>
        <text x="71" y="51" font-size="7.6" fill="#334155" text-anchor="middle">Min/Max &amp; target</text>
        <line x1="136" y1="36" x2="152" y2="36" stroke="#433CD0" stroke-width="1.5" marker-end="url(#a2)"/>

        <rect x="154" y="10" width="132" height="52" rx="7" fill="#ECFDF5" stroke="#10B981"/>
        <text x="220" y="27" font-size="8.8" font-weight="700" fill="#065F46" text-anchor="middle">2. Samakan Basis</text>
        <text x="220" y="40" font-size="7.6" fill="#334155" text-anchor="middle">As-Fed &lt;-&gt; BK (DM)</text>
        <text x="220" y="51" font-size="7.6" fill="#334155" text-anchor="middle">Cek awal &amp; enzim</text>
        <line x1="286" y1="36" x2="302" y2="36" stroke="#433CD0" stroke-width="1.5" marker-end="url(#a2)"/>

        <rect x="304" y="10" width="134" height="52" rx="7" fill="#0F172A" stroke="#334155"/>
        <text x="371" y="27" font-size="8.8" font-weight="700" fill="#BEF264" text-anchor="middle">3. Susun Model LP</text>
        <text x="371" y="40" font-size="7.6" fill="#E2E8F0" text-anchor="middle">Mode 1-5, Rasio Ca:P</text>
        <text x="371" y="51" font-size="7.6" fill="#E2E8F0" text-anchor="middle">P1-P5 &amp; Rubber Band</text>
        <line x1="438" y1="36" x2="454" y2="36" stroke="#433CD0" stroke-width="1.5" marker-end="url(#a2)"/>

        <rect x="456" y="10" width="130" height="52" rx="7" fill="#EEF2FF" stroke="#6366F1"/>
        <text x="521" y="27" font-size="8.8" font-weight="700" fill="#312E81" text-anchor="middle">4. HiGHS WASM</text>
        <text x="521" y="40" font-size="7.6" fill="#334155" text-anchor="middle">Cari solusi termurah</text>
        <text x="521" y="51" font-size="7.6" fill="#334155" text-anchor="middle">di Web Worker lokal</text>
        <line x1="586" y1="36" x2="602" y2="36" stroke="#433CD0" stroke-width="1.5" marker-end="url(#a2)"/>

        <rect x="604" y="10" width="130" height="52" rx="7" fill="#ECFDF5" stroke="#059669" stroke-width="1.3"/>
        <text x="669" y="27" font-size="8.8" font-weight="700" fill="#065F46" text-anchor="middle">5. Cek Ulang 1e-6</text>
        <text x="669" y="40" font-size="7.6" fill="#334155" text-anchor="middle">Konversi ke kg segar</text>
        <text x="669" y="51" font-size="7.6" fill="#334155" text-anchor="middle">Batch &amp; Evaluasi Rumen</text>

        <line x1="669" y1="62" x2="669" y2="82" stroke="#059669" stroke-width="1.4" marker-end="url(#a2g)"/>
        <rect x="378" y="84" width="356" height="48" rx="7" fill="#FFFBEB" stroke="#F59E0B"/>
        <text x="390" y="99" font-size="8.2" font-weight="700" fill="#92400E">ANALISIS EKONOMI MURNI (BIAYA MINIMUM)</text>
        <text x="390" y="112" font-size="7.6" fill="#78350F">Menghitung Harga Bayangan, Rentang Harga Aman, Harga Impas,</text>
        <text x="390" y="123" font-size="7.6" fill="#78350F">dan Peta Tangga Harga Beli dalam Rupiah/kg tanpa distorsi mode.</text>

        <rect x="6" y="84" width="358" height="48" rx="7" fill="#FEF2F2" stroke="#EF4444"/>
        <text x="18" y="99" font-size="8.2" font-weight="700" fill="#991B1B">DIAGNOSTIK KONFLIK (JIKA FORMULA TIDAK DITEMUKAN)</text>
        <text x="18" y="112" font-size="7.6" fill="#7F1D1D">Minimal IIS menunjukkan kendala yang saling bertabrakan + Saran Bahan.</text>
        <text x="18" y="123" font-size="7.6" fill="#7F1D1D">Saat Toleransi Target aktif: relaksasi P2-P5 (P1 &amp; ANF tetap 0% ketat).</text>
      </svg>
    </div>

    <h3>2.2 Kapan memakai As-Fed dan kapan wajib Bahan Kering (BK)?</h3>
    <p>
      <strong>Basis As-Fed (apa adanya)</strong> dipakai saat hampir semua bahan berbentuk kering dengan kadar air seragam,
      seperti pakan ayam broiler, ayam petelur, itik, dan puyuh (kadar BK sekitar 87%-90%). Angka persentase pada tabel
      langsung sama dengan berat karung yang Anda timbang.
    </p>
    <p>
      <strong>Basis Bahan Kering (BK / Dry Matter)</strong> wajib dipakai untuk sapi potong, sapi perah, kambing, domba, dan kerbau
      yang menggabungkan hijauan segar basah dengan konsentrat kering. Bayangkan mencampur <strong>Rumput Gajah segar (BK 20%)</strong>
      dengan <strong>Pollard gandum (BK 89%)</strong>. Dalam 10 kg rumput segar, 8 kg di antaranya hanyalah air dan hanya 2 kg yang berupa bahan kering bergizi.
      Jika dihitung dengan As-Fed, rumput seolah tampak sangat mendominasi porsi pakan padahal sumbangan gizinya kecil.
      Dengan basis <code>BK</code>, OpenFormu menyetarakan gizi ke kondisi bebas air (<code>a_BK = a_AF x 100 / BK%</code>),
      menemukan komposisi BK terbaik, lalu otomatis mengonversinya kembali menjadi <strong>takaran timbang segar (As-Fed kg)</strong>
      di Kalkulator Batch Mixer supaya operator kandang langsung bisa menimbang tanpa menghitung manual.
    </p>

    <h3>2.3 Memilih 5 Mode Optimasi</h3>
    <table class="data-table compact">
      <thead>
        <tr><th style="width:19%">Mode di Toolbar</th><th style="width:33%">Cara Kerja Solver</th><th style="width:26%">Cocok Dipakai Saat</th><th style="width:22%">Sebaiknya Hindari Saat</th></tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>1. Biaya Minimum</strong><br/><span class="muted">(Least-Cost)</span></td>
          <td>Menekan harga per kg serendah mungkin (100% bobot biaya) selama semua batas aktif terpenuhi.</td>
          <td>Harga bahan naik tajam, margin sempit, atau mencari harga lantai terendah.</td>
          <td>Ingin gizi berada agak di tengah rentang, bukan mepet batas bawah.</td>
        </tr>
        <tr>
          <td><strong>2. Efisien</strong><br/><span class="muted">(Cost-Efficient)</span></td>
          <td>70% bobot biaya, 30% kedekatan target. Tetap hemat dengan cadangan gizi tipis di atas batas minimal.</td>
          <td>Produksi harian komersial yang ingin hemat namun tetap punya margin aman.</td>
          <td>Menguji harga termurah absolut untuk tender bahan baku.</td>
        </tr>
        <tr>
          <td><strong>3. Seimbang</strong><br/><span class="muted">(Bawaan / Default)</span></td>
          <td>50% biaya dan 50% kedekatan target. Jalan tengah antara efisiensi ongkos dan kualitas gizi.</td>
          <td>Pemakaian rutin sebagian besar peternakan unggas maupun ruminansia.</td>
          <td>Riset pakan laboratorium ketat atau pemangkasan biaya ekstrem.</td>
        </tr>
        <tr>
          <td><strong>4. Presisi</strong><br/><span class="muted">(Precision)</span></td>
          <td>20% biaya, 80% kedekatan target. Mengutamakan akurasi gizi di atas penghematan harga.</td>
          <td>Fase rawan seperti DOC pre-starter, indukan, atau sapi perah puncak laktasi.</td>
          <td>Anggaran pakan sangat terbatas.</td>
        </tr>
        <tr>
          <td><strong>5. Presisi Tinggi</strong><br/><span class="muted">(Chebyshev)</span></td>
          <td>Memperkecil selisih terjauh ke titik tengah target, hampir tidak memedulikan harga bahan.</td>
          <td>Uji coba penelitian kampus atau formulasi target tunggal tanpa kompromi gizi.</td>
          <td>Jangan dipakai untuk mencari biaya pakan termurah harian.</td>
        </tr>
      </tbody>
    </table>`,
  ),

  // ================= HALAMAN 5: BAB 3 (WORKBENCH BROILER SCREENSHOT) =================
  pageFrame(
    5,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 3 · RUANG KERJA UTAMA</div>
      <h2>Layar Utama Formulasi Ransum</h2>
    </div>

    ${figureBlock(
      SHOTS.workbenchBroiler,
      "Gambar 3.1. Layar Formulasi Ransum (Broiler Starter 0-21 hari, Mode 3. Seimbang, basis As-Fed). Di kiri terdapat menu navigasi, di tengah tabel Pakan yang Digunakan dan Daftar Semua Bahan (355 bahan), dan di kanan panel Target Nutrien beserta indikator pemenuhan.",
      "shot-img shot-hero",
    )}

    <h3>3.1 Memahami bagian penting di layar Formulasi</h3>
    <p>
      Setiap kali Anda membuka OpenFormu, layar langsung menampilkan contoh ransum yang sudah siap dihitung.
      Dari bagian atas ke bawah, alur kerjanya selalu sama: pilih <strong>Standar Ternak</strong> dan fasenya,
      pastikan sakelar basis (<code>As-Fed</code> atau <code>BK</code>) sesuai jenis ternak, atur harga atau batas bahan,
      lalu baca biaya dan status di baris ringkasan. Tombol <strong>Reset</strong> (ikon panah memutar di kanan atas)
      kini dilengkapi dialog konfirmasi dan hanya mengembalikan sesi formulasi ke awal; bahan kustom serta resep tersimpan Anda tetap aman.
    </p>

    <div class="info-box green">
      <div class="box-title">Arti Inklusi %, Min/Max %, dan Anti-Nol dengan contoh hitungan</div>
      <p>
        Kolom <strong>Inklusi %</strong> menunjukkan porsi tiap bahan dalam <strong>100% total ransum</strong> hasil hitungan solver.
        Pada Gambar 3.1 di atas, Jagung Giling masuk sekitar <code>60%</code>, Bungkil Kedelai <code>29%</code>, Tepung Ikan <code>6%</code>,
        Minyak Sawit <code>1,865%</code>, serta sisanya dedak, kapur, DCP, dan premiks. Artinya untuk 1 adukan <strong>100 kg</strong>,
        Anda menimbang sekitar 60 kg jagung, 29 kg SBM, 6 kg tepung ikan, dan seterusnya hingga tepat 100 kg.
      </p>
      <ul class="clean-list tight">
        <li><strong><code>Min %</code> (batas minimal):</strong> memaksa bahan masuk minimal sekian persen (contoh: Premix <code>Min 0,5%</code> agar vitamin selalu hadir). Pastikan jumlah semua <code>Min %</code> tidak melebihi 100%.</li>
        <li><strong><code>Max %</code> (batas maksimal):</strong> membatasi bahan yang punya antinutrisi, kurang disukai ternak, atau tinggi serat (contoh: Dedak Padi <code>Max 15%</code>, Molases <code>Max 8%</code>). Jumlah semua <code>Max %</code> minimal harus 100%.</li>
        <li><strong>Aturan <code>Anti-Nol</code>:</strong> menjaga agar bahan makro (energi, protein, hijauan) yang sudah Anda centang tidak tiba-tiba bernilai <code>0,1%</code> yang merepotkan saat ditimbang. Bahan mikro (mineral, premiks, asam amino) otomatis dikecualikan agar tidak dipaksa masuk berlebihan.</li>
      </ul>
    </div>

    <p class="small-note">
      <strong>Tips input cepat:</strong> Semua kolom harga dan nutrien menerima koma (<code>12,5</code>) maupun titik (<code>12.5</code>),
      serta format ribuan Indonesia seperti <code>3.100</code> untuk energi 3.100 kcal/kg. Anda juga bisa menyalin beberapa angka
      dari Excel lalu langsung menempelnya (<em>paste</em>) ke tabel bahan. Beralihlah ke tampilan kolom <code>Standar</code> untuk
      mengedit <code>BK %</code> dan <code>Min/Max %</code>, atau <code>Lanjutan</code> untuk membuka asam amino, <code>AvP</code>, <code>NDF</code>, <code>BETN</code>, dan elektrolit.
    </p>`,
  ),

  // ================= HALAMAN 6: BAB 4 (TARGET, P1-P5, 1 ANGKA & STATUS) =================
  pageFrame(
    6,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 4 · ATURAN TARGET &amp; STATUS</div>
      <h2>Target Nutrien, Prioritas P1-P5, Mode 1 Angka &amp; Status</h2>
    </div>

    <h3>4.1 Cara membaca tiga status hasil formulasi</h3>
    <table class="data-table compact">
      <thead>
        <tr><th style="width:24%">Lencana Status di Layar</th><th style="width:41%">Artinya bagi Ransum Anda</th><th>Langkah yang Perlu Dilakukan</th></tr>
      </thead>
      <tbody>
        <tr>
          <td><span class="badge-pill green">Optimal</span></td>
          <td>Seluruh target nutrien aktif, rasio <code>Ca:P</code>, dan batas <code>Min/Max %</code> bahan terpenuhi pada biaya terbaik sesuai mode yang dipilih.</td>
          <td>Langsung lanjut ke panel <strong>Komposisi &amp; Batch</strong> untuk menimbang atau mencetak dokumen.</td>
        </tr>
        <tr>
          <td><span class="badge-pill amber">Mendekati Target</span><br/><span class="muted">(Mendekati Layak)</span></td>
          <td>Tidak ada kombinasi yang 100% pas di dalam batas asli, sehingga solver memberi racikan terdekat (biasanya saat <code>Toleransi Target</code> aktif atau target tunggal serat ruminansia sedikit meleset).</td>
          <td>Periksa baris nutrien berwarna kuning/merah di panel Target. Putuskan apakah selisihnya masih aman di kandang, atau tambah bahan pelengkap.</td>
        </tr>
        <tr>
          <td><span class="badge-pill red">Formula Tidak Ditemukan</span><br/><span class="muted">(Tidak Layak)</span></td>
          <td>Batas saling bertabrakan dan mustahil dipenuhi bersama (misalnya butuh PK 22% tapi semua bahan aktif PK-nya di bawah 16%, atau batas keras P1/ANF/Ca:P terlanggar).</td>
          <td>Baca kotak merah <strong>Diagnostik Konflik (Minimal IIS)</strong> di panel Hasil dan coba <strong>Saran Bahan</strong> yang direkomendasikan sistem.</td>
        </tr>
      </tbody>
    </table>

    <h3>4.2 Lima skala prioritas (P1-P5) dan sakelar Toleransi Target</h3>
    <p>
      Klik baris nutrien mana saja di panel <strong>Target Nutrien</strong> untuk membuka batas Min/Max dan pemilih prioritasnya.
      Skala <strong>P1 sampai P5</strong> memberi tahu solver nutrien mana yang tidak boleh ditawar dan mana yang boleh mengalah lebih dulu saat bahan baku sedang terbatas:
    </p>

    <table class="data-table compact">
      <thead>
        <tr><th style="width:18%">Prioritas</th><th style="width:44%">Perilaku Saat Toleransi Target MATI vs NYALA</th><th>Contoh Pemakaian Nyata</th></tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>P1 · Mutlak</strong></td>
          <td><strong>Ketat 0% di semua kondisi.</strong> Batas minimal maupun maksimal P1 tidak pernah dilonggarkan. Jika gagal dipenuhi, status langsung <code>Formula Tidak Ditemukan</code>.</td>
          <td>Protein minimal pre-starter, rasio <code>Ca:P</code> kritis, serta seluruh batas toksin/ANF.</td>
        </tr>
        <tr>
          <td><strong>P2 · Tinggi</strong></td>
          <td>Dijaga sangat ketat; menjadi batas terakhir yang dilonggarkan bila <code>Toleransi Target</code> dinyalakan (plafon maks +2,5%).</td>
          <td>Energi metabolis (EM) broiler atau TDN sapi perah laktasi.</td>
        </tr>
        <tr>
          <td><strong>P3 · Standar</strong></td>
          <td>Prioritas seimbang bawaan antara ketepatan gizi dan efisiensi biaya ransum.</td>
          <td>Sebagian besar nutrien dasar harian (PK, LK, Ca, P).</td>
        </tr>
        <tr>
          <td><strong>P4 · Fleksibel</strong></td>
          <td>Memberi ruang geser lebih longgar ketika harga bahan sedang melambung.</td>
          <td>Target lemak kasar atau parameter tambahan non-kritis.</td>
        </tr>
        <tr>
          <td><strong>P5 · Minimal</strong></td>
          <td>Paling awal mengalah demi mempertahankan kelayakan racikan saat bahan terbatas.</td>
          <td>Parameter pelengkap opsional atau pemantauan riset.</td>
        </tr>
      </tbody>
    </table>

    <div class="two-col">
      <div class="info-box blue compact-box">
        <div class="box-title">Mode Rentang vs Mode 1 Angka &amp; Zona SK</div>
        <p>
          <strong>Mode Rentang</strong> memakai batas <code>Min-Max</code> standar (misal PK 21%-23%).
          <strong>Mode 1 Angka</strong> cocok jika Anda terbiasa menuliskan satu angka target saja (misal PK 21%, EM 3.000).
          Untuk unggas, Serat Kasar (<code>SK</code>) dijaga sebagai plafon atas (<code>&lt;= target</code>).
          Khusus sapi, kambing, dan domba (ruminansia), <code>SK</code> pada Mode 1 Angka memakai <strong>zona aman internal 88%-100% dari target</strong>
          agar serat cukup merangsang rumen tanpa membuat formula gagal; jika keluar zona, status langsung ditandai secara transparan.
        </p>
      </div>
      <div class="info-box amber compact-box">
        <div class="box-title">Rasio Ca:P, ANF 0% &amp; Nutrien Kustom</div>
        <p>
          OpenFormu menjaga <strong>Rasio Ca:P</strong> secara linier (<code>Ca - R x P &gt;= 0</code>) dengan pelindung pembagi nol.
          Bila rasio gagal terpenuhi, lencana peringatan muncul jelas di Panel Hasil dan Dialog Ekspor.
          Seluruh batas ANF/fisik (<code>Tanin</code>, <code>Lemak Cair</code>, abu, kadar air, mikotoksin, mimosin, HCN)
          selalu dikunci <strong>0% over-allowance</strong>. Anda juga bisa menambah parameter sendiri lewat tombol <code>+ Kustom</code>
          (mendukung satuan <code>%</code>, <code>kcal/kg</code>, <code>mg/kg</code>, <code>mEq/kg</code> dan pilihan basis <code>As-Fed</code>/<code>BK</code>).
        </p>
      </div>
    </div>`,
  ),

  // ================= HALAMAN 7: BAB 5 (PANEL HASIL & BATCH MIXER) =================
  pageFrame(
    7,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 5 · PENIMBANGAN &amp; KONSUMSI HARIAN</div>
      <h2>Panel Hasil, Kalkulator Batch Mixer &amp; Konsumsi Harian</h2>
    </div>

    ${figureBlock(
      SHOTS.resultsBatch,
      "Gambar 5.1. Panel Hasil pada sub-tab Komposisi & Batch: pemilih Skala Adukan (50-1.000 kg atau angka kustom), Mode Operator, estimasi Konsumsi BK & Segar Harian, tabel takaran per bahan beserta kontribusi biaya, dan ringkasan Capaian Nutrien (6/6 Terpenuhi).",
      "shot-img shot-tall",
    )}

    <div class="two-col">
      <div class="info-box green compact-box">
        <div class="box-title">Menimbang praktis di gudang dengan Batch Mixer</div>
        <p>
          Pilih skala adukan cepat (<code>50</code>, <code>100</code>, <code>500</code>, atau <code>1.000 kg</code>) atau ketik kapasitas mixer Anda sendiri.
          Berat timbang langsung dihitung dalam basis <strong>segar (As-Fed)</strong> lengkap dengan ketelitian desimal agar bahan mikro di bawah 1 kg
          (seperti Premix <code>0,50 kg</code> = 500 gram atau Tepung Kapur <code>0,84 kg</code> = 840 gram) tidak hilang karena pembulatan kasar.
          Centang <strong>Mode Operator</strong> bila ingin menyembunyikan seluruh kolom harga saat lembar kerja diberikan ke petugas gudang.
        </p>
      </div>
      <div class="info-box amber compact-box">
        <div class="box-title">Konsumsi harian, konsentrat murni &amp; kadar air</div>
        <p>
          Kartu <strong>Total Konsumsi Harian Ternak</strong> memperkirakan jatah makan per ekor per hari dalam satuan <strong>BK</strong> dan <strong>Segar (As-Fed)</strong>.
          Khusus standar <strong>Konsentrat Ruminansia</strong> (SNI 3148 / SNI 8819), estimasi dibatasi ~40% BK disertai peringatan wajib menambahkan 55%-65% hijauan agar sapi tidak terkena asidosis.
          Ingat pula bahwa kadar air hijauan segar mudah berubah antara musim hujan dan kemarau: layukan rumput secara konsisten dan perbarui angka <code>BK %</code> bila kondisi bahan jauh lebih basah dari biasanya.
        </p>
      </div>
    </div>`,
  ),

  // ================= HALAMAN 8: BAB 6 (GRAFIK KOMPOSISI) =================
  pageFrame(
    8,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 6 · ANALISIS VISUAL &amp; EKONOMI</div>
      <h2>Grafik Komposisi, Harga Bayangan &amp; Simulasi What-If</h2>
    </div>

    <h3>6.1 Membaca sub-tab Grafik dalam sekali lihat</h3>
    ${figureBlock(
      SHOTS.resultsCharts,
      "Gambar 6.1. Sub-tab Grafik menampilkan Radar Target Ideal vs Aktual (kiri atas), perbandingan Porsi Berat % vs Porsi Biaya % (kanan atas), serta Indikator Rentang Pencapaian Nutrien Min-Max di bagian bawah.",
      "shot-img shot-wide",
    )}

    <p>
      Angka di tabel kadang terasa datar saat Anda sedang buru-buru mengevaluasi racikan. Sub-tab <strong>Grafik</strong>
      merangkum kesehatan racikan menjadi tiga bagian visual yang cepat dibaca:
    </p>
    <ul class="clean-list">
      <li>
        <strong>Radar Target Ideal vs Aktual:</strong> garis putus-putus menandai target ideal, sedangkan bidang hijau adalah hasil aktual racikan Anda.
        Semakin berimpit bentuknya, semakin seimbang profil nutrisinya. Sudut yang menjorok terlalu keluar atau ke dalam langsung terlihat tanpa perlu menyisir tabel baris demi baris.
      </li>
      <li>
        <strong>Porsi Berat (%) vs Porsi Biaya (%):</strong> sangat membantu untuk menemukan bahan paling boros.
        Pada Gambar 6.1, Jagung Giling mengisi <code>60%</code> berat pakan tetapi hanya menyumbang <code>47%</code> biaya.
        Sebaliknya, Tepung Ikan hanya <code>6%</code> berat pakan tetapi menyerap <code>12%</code> biaya ransum.
        Dari sini Anda tahu bahan mana yang paling berdampak bila dicari penggantinya atau dinegosiasikan harganya ke pemasok.
      </li>
      <li>
        <strong>Indikator Rentang Pencapaian Nutrien (Min-Max):</strong> titik hijau menunjukkan posisi aktual nutrien di antara batas minimal dan maksimal.
        Titik yang menempel ketat di pinggir batas minimal menandakan batas tersebut sedang menahan solver (artinya sangat memengaruhi biaya pakan).
      </li>
    </ul>

    <div class="info-box slate">
      <div class="box-title">Langkah lanjut setelah melihat grafik</div>
      <p>
        Begitu Anda melihat bahan berbiaya tinggi atau nutrien yang menempel batas di sub-tab Grafik, pindah ke sub-tab
        <strong>Harga Bayangan</strong> (halaman berikutnya) untuk mengecek berapa harga layak beli bahan pengganti,
        atau buka sub-tab <strong>What-If</strong> untuk menguji langsung dampak biaya saat porsi bahan diubah.
      </p>
    </div>`,
  ),

  // ================= HALAMAN 9: BAB 6 LANJUTAN (HARGA BAYANGAN & WHAT-IF) =================
  pageFrame(
    9,
    TOTAL_PAGES,
    `
    <h3>6.2 Harga Bayangan (Shadow Price) &amp; Simulasi What-If</h3>
    <div class="two-col shot-pair">
      <div>
        ${figureBlock(
          SHOTS.shadowPrice,
          "Gambar 6.2. Tab Harga Bayangan menampilkan biaya setiap kendala nutrien (Mengikat Biaya vs Longgar) serta Peta Tangga Harga Beli bahan.",
          "shot-img shot-pair-img",
        )}
      </div>
      <div>
        ${figureBlock(
          SHOTS.whatIfLock,
          "Gambar 6.3. Tab What-If saat Jagung Giling Kuning dikunci di 52%. Sisa bahan lain langsung dihitung ulang tanpa mengubah batas Min/Max asli.",
          "shot-img shot-pair-img",
        )}
      </div>
    </div>

    <div class="feature-card">
      <div class="fc-head"><h4>Membaca Harga Bayangan, Rentang Harga Aman &amp; Tangga Harga Beli</h4><span class="pill">Tab Hasil -&gt; Harga Bayangan</span></div>
      <p class="fc-desc">
        Semua angka Rupiah di tab ini dihitung per <strong>1 kg campuran ransum</strong> pada basis biaya termurah murni (Mode 1)
        agar nilainya tidak pernah terdistorsi oleh bobot Mode 2-5 atau Rubber Band.
        Contoh pada Gambar 6.2: Harga Bayangan <code>PK = Rp 156</code> berarti menurunkan target minimal protein 1% bisa menghemat sekitar Rp 156/kg pakan,
        sedangkan <code>SK = Rp 0 (Longgar)</code> artinya syarat serat kasar sedang tidak menambah biaya.
        Di bagian bawah, tekan <strong>Hitung Tangga Harga</strong> untuk melihat di titik harga berapa suatu bahan mulai naik atau turun porsinya,
        lalu lihat kartu <strong>Harga Impas</strong> untuk tahu harga maksimal bahan yang belum terpakai (0%) agar layak masuk ke racikan.
      </p>
    </div>

    <div class="feature-card">
      <div class="fc-head"><h4>Uji skenario cepat dengan Kunci Porsi (What-If)</h4><span class="pill">Tab Hasil -&gt; What-If</span></div>
      <p class="fc-desc">
        Stok dedak atau jagung di gudang sedang menumpuk dan ingin segera dihabiskan? Geser slider atau ketik angka di tab <strong>What-If</strong>
        (misalnya kunci Jagung Giling di <code>52%</code>). Solver langsung menyesuaikan sisa 48% porsi bahan lainnya dan memperlihatkan perubahan biaya
        serta kecukupan gizinya. Bila ingin melepas kunci satu bahan, cukup <strong>kosongkan kotak angkanya</strong> lalu tekan Enter/klik di luar
        (sistem melepas kunci ke bebas, bukan mengunci ke 0%), atau tekan <strong>Reset Semua Kunci</strong> untuk kembali normal.
      </p>
    </div>`,
  ),

  // ================= HALAMAN 10: BAB 7 (SAPI DINAMIS KEARL/NRC & RUMEN) =================
  pageFrame(
    10,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 7 · RUMINANSIA &amp; STANDAR LITERATUR</div>
      <h2>Kalkulator Sapi Dinamis (Kearl 1982 / NRC 1988) &amp; Rumen</h2>
    </div>

    ${figureBlock(
      SHOTS.cattleDairy,
      "Gambar 7.1. Mode Sapi Perah Dinamis (BB 450 kg, Susu 15,0 L, Lemak 3,8%, standar Kearl 82). Basis otomatis pindah ke BK (DM), menampilkan FCM 14,6 kg dan DMI 12,9 kg hasil interpolasi, serta biaya dalam satuan BK maupun As-Fed.",
      "shot-img shot-med",
    )}

    <h3>7.1 Cara memakai Kalkulator Dinamis Sapi Potong &amp; Sapi Perah</h3>
    <p>
      Kebutuhan gizi sapi berubah sesuai bobot badan, target kenaikan bobot, dan produksi susu. Anda tidak perlu mencari
      tabel manual satu per satu. Pilih <strong>Sapi Potong</strong> atau <strong>Sapi Perah</strong> pada pemilih Standar Ternak di toolbar:
    </p>
    <ul class="clean-list tight">
      <li><strong>Sapi Potong (Kearl 1982):</strong> masukkan Bobot Badan (<code>BB</code> 80-900 kg), Pertambahan Bobot Harian (<code>PBBH</code> 0-1,5 kg/hari), dan kondisi fisiologis (tumbuh, dara bunting, induk bunting, kerja sedang/berat).</li>
      <li><strong>Sapi Perah (Kearl 1982 / NRC 1988):</strong> masukkan <code>BB</code>, produksi <code>Susu</code> (liter/hari), kadar <code>Lemak %</code>, atau centang <code>Kering</code> untuk sapi kering kandang bunting. Tekan tombol <strong>Rincian Hitung</strong> di panel Target untuk melihat detail rumus interpolasi <code>FCM 4%</code> dan <code>DMI</code>.</li>
      <li><strong>Evaluator Biologis Rumen:</strong> di bagian bawah panel Hasil khusus ruminansia, OpenFormu menghitung indikator kesehatan rumen (<code>peuNDF240</code>, laju alir pakan <code>kp</code>, estimasi protein mikroba <code>MCP</code>, metana <code>eCH4</code>, dan status risiko asidosis) berdasarkan CNCPS/NASEM.</li>
    </ul>

    <h3>7.2 Rentang Lemak Kasar (LK/EE) &amp; Serat Kasar (SK/CF) bertanda Ref. Literatur</h3>
    <p class="small-note">
      Tabel asli Kearl (1982), NRC (1988), dan NRC (1994) tidak mencantumkan kolom LK dan SK secara penuh.
      OpenFormu melengkapinya dengan batas fisiologis aman dari pustaka ilmiah dan menandainya dengan lencana <code>Ref. Literatur</code>:
    </p>
    <table class="data-table compact">
      <thead>
        <tr><th>Kelompok Ternak</th><th>Lemak Kasar (LK / EE)</th><th>Serat Kasar (SK / CF)</th><th>Sumber Pustaka</th></tr>
      </thead>
      <tbody>
        <tr><td><strong>Sapi Perah (TMR BK)</strong></td><td>2,0 - 7,0% BK</td><td>15,0 - 28,0% BK</td><td>NASEM (2021) Dairy Cattle &amp; NRC (1988)</td></tr>
        <tr><td><strong>Sapi Potong (TMR BK)</strong></td><td>2,0 - 6,0% BK</td><td>12,0 - 30,0% BK</td><td>NASEM (2016) Beef Cattle &amp; SNI 3148-2:2017</td></tr>
        <tr><td><strong>Domba, Kambing &amp; Kerbau</strong></td><td>2,0 - 6,0% BK</td><td>14,0 - 32,0% BK</td><td>NRC (2007), Kearl (1982) &amp; ICAR (2013)</td></tr>
        <tr><td><strong>Konsentrat Ruminansia</strong></td><td>2,0 - 6,0%</td><td>Maks 14,0%</td><td>SNI 3148:2017 &amp; SNI 8819:2019</td></tr>
        <tr><td><strong>Unggas (Broiler / Layer / Itik)</strong></td><td>2,5 - 8,0% AF</td><td>Maks 5,0 - 7,0% AF</td><td>SNI 8173 / 8290 / 3908 &amp; Leeson &amp; Summers (2005)</td></tr>
      </tbody>
    </table>`,
  ),

  // ================= HALAMAN 11: BAB 8 (DATABASE 355 BAHAN & EDIT BASIS) =================
  pageFrame(
    11,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 8 · PUSTAKA BAHAN PAKAN</div>
      <h2>Database 355 Bahan, Bahan Custom &amp; Update GitHub</h2>
    </div>

    <div class="two-col shot-pair">
      <div>
        ${figureBlock(
          SHOTS.dbFeeds,
          "Gambar 8.1. Halaman Database Bahan menampilkan 355 bahan pakan dalam 8 kelas IFN, tab Bahan Custom, pencarian cepat, dan tombol Update Database.",
          "shot-img shot-pair-wide",
        )}
      </div>
      <div>
        ${figureBlock(
          SHOTS.editFeedModal,
          "Gambar 8.2. Dialog Edit & Gandakan Bahan Bawaan: katalog asli dilindungi (disimpan sebagai salinan Custom User) dengan konversi otomatis As-Fed <-> BK.",
          "shot-img shot-pair-wide",
        )}
      </div>
    </div>

    <h3>8.1 Susunan 8 kelas bahan pakan standar internasional (IFN)</h3>
    <p>
      Katalog bawaan berisi <strong>355 bahan pakan</strong> yang merangkum tabel Hartadi dkk. (1980), pakan tropis Kearl (1982),
      dan konsentrat/asam amino NRC (1994) dalam 8 kelas standar: (1) Hijauan Kering &amp; Jerami, (2) Pastura &amp; Hijauan Segar,
      (3) Silase, (4) Sumber Energi, (5) Sumber Protein, (6) Sumber Mineral, (7) Sumber Vitamin, dan (8) Aditif / Imbuhan Pakan.
      Kolom yang belum memiliki angka hasil uji lab tampil jujur sebagai <code>N/A</code>.
    </p>

    <h3>8.2 Menambah, menyunting, dan menghapus Bahan Custom dengan aman</h3>
    <ul class="clean-list tight">
      <li><strong>Perlindungan data bawaan:</strong> saat Anda menekan tombol <code>Edit</code> pada bahan katalog bawaan, OpenFormu tidak menimpa data aslinya, melainkan membuat salinan baru bernama <code>Nama Bahan (Custom User 1)</code> yang ditandai lencana <code>Custom</code> dan terkumpul di tab <strong>Bahan Custom</strong>.</li>
      <li><strong>Konversi basis otomatis di form edit:</strong> bila hasil lab Anda tertulis dalam <code>Bahan Kering (BK)</code> lalu Anda mengganti dropdown <em>Basis Data Lab</em> ke <code>As-Fed</code> (atau sebaliknya), nilai 7 nutrien dasar otomatis dikonversi sesuai angka <code>BK %</code> agar gizi tidak pernah tercampur antar-basis.</li>
      <li><strong>Validasi nama ganda &amp; tombol Hapus:</strong> sistem mencegah nama bahan kustom yang kembar secara tidak sengaja. Bahan buatan Anda sendiri kini bisa dihapus langsung lewat tombol hapus pada baris bahan, sementara 355 bahan katalog bawaan tetap terkunci aman.</li>
    </ul>

    <div class="info-box green">
      <div class="box-title">Cara kerja tombol Update Database via GitHub (tanpa server berbayar)</div>
      <p>
        Saat perangkat tersambung internet, tekan <strong>Update Database</strong> di kanan atas halaman Database Bahan.
        Aplikasi mengunduh berkas katalog statis terbaru dari repositori GitHub secara <strong>non-destruktif</strong>:
        bahan resmi baru ditambahkan ke katalog, sedangkan seluruh <strong>Bahan Custom</strong> dan <strong>harga pasar lokal</strong>
        yang sudah Anda ketik tetap utuh dan tidak pernah terhapus.
      </p>
    </div>`,
  ),

  // ================= HALAMAN 12: BAB 9 (166 PROFIL & RESEP + IMPOR RESEP) =================
  pageFrame(
    12,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 9 · STANDAR TERNAK, RESEP &amp; EKSPOR</div>
      <h2>Profil 166 Standar, Resep Tersimpan &amp; Impor Resep</h2>
    </div>

    ${figureBlock(
      SHOTS.reqProfiles,
      "Gambar 9.1. Halaman Profil Kebutuhan Pakan Ternak memuat 166 profil bawaan (SNI, NRC 1994, Kearl 1982, NRC 1988). Filter berdasarkan Standar SNI, Unggas, atau Sapi & Ruminansia, lalu tekan Gunakan atau + Buat Profil Baru.",
      "shot-img shot-half",
    )}

    ${figureBlock(
      SHOTS.savedRecipes,
      "Gambar 9.2. Halaman Project Resep Tersimpan lengkap dengan tombol Impor Resep, Ekspor PDF Aktif, + Simpan Sesi Saat Ini, serta tombol Ekspor PDF, Buka, dan Hapus di setiap baris resep.",
      "shot-img shot-half",
    )}

    <p>
      Di halaman <strong>Profil Kebutuhan Ternak</strong>, Anda bisa mencari standar berdasarkan fase umur atau kode SNI
      (misalnya <code>SNI 8173</code> untuk broiler atau <code>SNI 8290</code> untuk ayam petelur) lalu langsung memakainya dengan satu klik.
      Bila peternakan Anda memakai standar nutrisi internal sendiri, klik <strong>+ Buat Profil Baru</strong> untuk menyimpan target buatan sendiri.
    </p>
    <p>
      Sementara itu, halaman <strong>Resep &amp; Ekspor</strong> menyimpan seluruh proyek racikan favorit Anda secara offline.
      Mulai edisi ini tersedia tombol <strong>Impor Resep</strong> untuk membuka file resep portabel yang dibagikan rekan atau konsultan
      dari perangkat lain; jika ID resep kebetulan sama dengan proyek lama, OpenFormu otomatis memberi ID baru supaya resep lama tidak tertimpa.
    </p>`,
  ),

  // ================= HALAMAN 13: BAB 9.2 (EKSPOR) & BAB 10 (PRESISI LP) =================
  pageFrame(
    13,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 9 (LANJUTAN) &amp; BAB 10 · EKSPOR &amp; MODUL PRESISI</div>
      <h2>Ekspor Laporan Offline &amp; Empat Modul Presisi LP</h2>
    </div>

    <div class="two-col shot-pair">
      <div>
        ${figureBlock(
          SHOTS.exportDialog,
          "Gambar 9.3. Dialog Ekspor Hasil Formulasi: PDF Laporan Lengkap berlogo, Lembar Timbang Gudang khusus operator, dan Workbook Excel 4-Sheet.",
          "shot-img shot-pair-wide",
        )}
      </div>
      <div>
        ${figureBlock(
          SHOTS.precisionDialog,
          "Gambar 10.1. Dialog Pengaturan Presisi LP (Lanjutan) memuat 4 modul presisi yang masing-masing dilengkapi Panduan Praktis di dalamnya.",
          "shot-img shot-pair-wide",
        )}
      </div>
    </div>

    <h3>9.2 Tiga format dokumen offline siap pakai</h3>
    <table class="data-table compact">
      <thead>
        <tr><th style="width:26%">Pilihan Ekspor</th><th style="width:44%">Isi Dokumen</th><th>Cocok Dibagikan ke</th></tr>
      </thead>
      <tbody>
        <tr><td><strong>Laporan Formula Lengkap (PDF)</strong></td><td>Kop resmi berlogo OpenFormu, 4 kartu ringkasan biaya &amp; batch, komposisi presisi, capaian nutrien, catatan kadar air/keamanan, dan kolom pengesahan.</td><td>Pemilik peternakan, manajer kandang, atau arsip laporan praktikum.</td></tr>
        <tr><td><strong>Lembar Timbang Gudang (PDF)</strong></td><td>Daftar bahan, berat timbang kg/gram, kotak centang penimbangan, <strong>tanpa kolom harga bahan</strong>.</td><td>Operator mixer di gudang pakan agar fokus menimbang dengan akurat.</td></tr>
        <tr><td><strong>Workbook Excel (.xlsx) 4-Sheet</strong></td><td>Komposisi &amp; takaran (presisi &amp; bulat), konsumsi harian BK/As-Fed, profil nutrien, Harga Bayangan, dan matriks nutrien lengkap.</td><td>Analisis lanjutan di Excel/LibreOffice, pembukuan, atau tugas kuliah.</td></tr>
      </tbody>
    </table>

    <h3>10.1 Empat modul Presisi LP (aktifkan hanya saat dibutuhkan)</h3>
    <ul class="clean-list tight">
      <li><strong>1. Keseimbangan Nutrien (Rubber Band):</strong> aktif bawaan pada tingkat <code>Seimbang</code>. Menahan nutrien agar tidak melenceng ekstrem (misalnya protein terlalu meluber atau serat terlalu jatuh) tanpa mengubah batas keras maupun biaya riil pakan. Berjalan selaras secara teredam juga pada Mode <code>1 Angka</code>, dan otomatis jeda pada Mode 5 Chebyshev atau Optimasi Fraksional.</li>
      <li><strong>2. Sasaran Objektif Fraksional (Biaya / Nutrien):</strong> mencari biaya termurah per satuan energi (<code>Rp / Mcal</code>) atau per % nutrien, cocok untuk pakan unggas <em>ad libitum</em> dengan rentang energi lebar.</li>
      <li><strong>3. Formulasi Stokastik SLP:</strong> memperhitungkan simpangan baku bahan (<code>sigma</code> di Detail Bahan) agar peluang pemenuhan gizi tetap <code>90%-99%</code> walau mutu kiriman bahan naik-turun. Matikan bila belum memiliki data uji lab <code>sigma</code>.</li>
      <li><strong>4. Matriks Multi-Enzim Sub-Aditif:</strong> menghitung pelepasan nutrien dari <code>Fitase</code>, <code>Xilanase</code>, dan <code>Protease</code> yang dibatasi substrat serta retensi panas peleting. <strong>Penting:</strong> hanya aktifkan jika enzim fisik benar-benar dicampurkan ke mixer.</li>
    </ul>`,
  ),

  // ================= HALAMAN 14: BAB 11 (PENGATURAN, 3 MODE, 6 PALET, 8 BAHASA) =================
  pageFrame(
    14,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 11 · PERSONALISASI &amp; DATA LOKAL</div>
      <h2>Pengaturan Tampilan, 6 Palet Warna &amp; 8 Bahasa</h2>
    </div>

    <div class="two-col shot-pair">
      <div>
        ${figureBlock(
          SHOTS.settingsGeneral,
          "Gambar 11.1. Tab Pengaturan Dasar: pemilih 8 Bahasa Antarmuka, Desimal Angka, Singkatan Nutrien, Basis Default, dan Ukuran Batch Default.",
          "shot-img shot-pair-wide",
        )}
      </div>
      <div>
        ${figureBlock(
          SHOTS.settingsThemes,
          "Gambar 11.2. Panel Tema & Palet Warna (Terang/Gelap/Sistem, 6 palet warna, 3 mode tampilan) serta sakelar tunggal Efek Visual & Animasi.",
          "shot-img shot-pair-wide",
        )}
      </div>
    </div>

    <h3>11.1 Memilih Mode Tampilan, Palet Warna, dan Bahasa</h3>
    <div class="two-col">
      <div>
        <p class="small-note"><strong>Tiga Mode Tampilan Antarmuka:</strong></p>
        <ul class="clean-list tight">
          <li><strong>Standar (<code>Biasa</code>):</strong> tampilan bersih bernuansa matte dengan animasi ringan.</li>
          <li><strong>Enhance (Default):</strong> permukaan kaca solid (<em>Solid Glass</em>) dengan kapsul navigasi <em>Liquid Glass</em> halus.</li>
          <li><strong>Profesional:</strong> garis batas datar berkontras tinggi tanpa efek blur atau pendar, nyaman untuk kerja tabel berjam-jam.</li>
        </ul>
        <p class="small-note" style="margin-top:6px;">
          <strong>8 Bahasa Antarmuka:</strong> Bahasa Indonesia (<code>id</code>), English (<code>en</code>), Español (<code>es</code>),
          Français (<code>fr</code>), Deutsch (<code>de</code>), 简体中文 (<code>zh-CN</code>), 日本語 (<code>ja</code>), dan 한국어 (<code>ko</code>).
          Anda juga bisa beralih cepat dari ikon bahasa dan tema di pojok kanan atas layar.
        </p>
      </div>
      <div>
        <p class="small-note"><strong>Enam Palet Warna (masing-masing mendukung Terang &amp; Gelap):</strong></p>
        <table class="data-table compact">
          <thead>
            <tr><th>Nama Palet</th><th>Karakter Visual</th></tr>
          </thead>
          <tbody>
            <tr><td><strong>Indigo Glasial</strong></td><td>Biru glasial sejuk &amp; navy analitik (bawaan)</td></tr>
            <tr><td><strong>Botani Emas</strong></td><td>Hijau zamrud agraria &amp; linen hangat</td></tr>
            <tr><td><strong>Karbon Sitrus</strong></td><td>Kontras tinggi karbon &amp; aksen kuning sitrus</td></tr>
            <tr><td><strong>Terrakota Lempung</strong></td><td>Nuansa lempung hangat &amp; batu pasir alami</td></tr>
            <tr><td><strong>Kobalt Pesisir</strong></td><td>Biru kobalt mineral &amp; alabaster bersih</td></tr>
            <tr><td><strong>Bordeaux Arsip</strong></td><td>Merah anggur arsip &amp; gading tenang</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="info-box slate">
      <div class="box-title">Preferensi kerja, Efek Visual &amp; cadangan data lokal</div>
      <p>
        Atur <strong>Basis Perhitungan Default</strong> (<code>As-Fed</code> / <code>BK</code>) dan <strong>Ukuran Batch Adukan Default (kg)</strong>
        agar setiap sesi baru langsung memakai kebiasaan gudang Anda. Bila memakai perangkat lawas atau ingin hemat baterai,
        matikan sakelar <strong>Efek Visual &amp; Animasi</strong>. Di tab <strong>Pengaturan Lanjutan</strong>, gunakan tombol
        <strong>Unduh Cadangan Data</strong> secara berkala untuk menyimpan cadangan lokal; tombol <strong>Reset Data Bawaan</strong>
        menjaga resep Anda tetap aman, sedangkan <strong>Hapus Semua Data Lokal</strong> mengembalikan seluruh data dan tema ke kondisi awal pabrik.
      </p>
    </div>`,
  ),

  // ================= HALAMAN 15: BAB 12 (MOBILE ANDROID & LAPANGAN) =================
  pageFrame(
    15,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 12 · PENGGUNAAN DI PONSEL ANDROID</div>
      <h2>Tampilan Mobile Android &amp; Kerja Praktis di Kandang</h2>
    </div>

    <div class="mobile-trio">
      <div class="phone-card">
        <div class="phone-bezel">
          <img src="${SHOTS.mobileForm}" alt="Tampilan Mobile Formulasi Ransum" class="phone-img" />
        </div>
        <div class="phone-cap"><strong>A. Formulasi Ransum</strong><br/>Toolbar ringkas, tab 1. Bahan / 2. Target / 3. Hasil, dan bar estimasi biaya.</div>
      </div>
      <div class="phone-card">
        <div class="phone-bezel">
          <img src="${SHOTS.mobileResults}" alt="Tampilan Mobile Panel Hasil dan Batch Mixer" class="phone-img" />
        </div>
        <div class="phone-cap"><strong>B. Panel Hasil &amp; Batch</strong><br/>Toolbar bisa diringkas agar tombol skala adukan &amp; konsumsi harian lega.</div>
      </div>
      <div class="phone-card">
        <div class="phone-bezel">
          <img src="${SHOTS.mobileDb}" alt="Tampilan Mobile Database Bahan" class="phone-img" />
        </div>
        <div class="phone-cap"><strong>C. Database 355 Bahan</strong><br/>Pencarian cepat, filter 8 kelas IFN &amp; Bahan Custom, serta navigasi Liquid Glass.</div>
      </div>
    </div>

    <h3>12.1 Navigasi satu tangan &amp; kenyamanan di kandang</h3>
    <p>
      Saat dipakai di HP Android (baik lewat aplikasi <code>.apk</code> maupun browser PWA yang dipasang ke layar utama),
      OpenFormu otomatis memakai tema <strong>Terang</strong> agar tetap terbaca jelas di bawah sinar matahari kandang.
      Di bagian bawah layar terdapat <strong>4 tombol navigasi utama</strong> (<code>Formulasi</code>, <code>Bahan</code>, <code>Resep</code>, dan <code>Menu</code>
      untuk membuka Profil Ternak, Modul Lanjutan, dan Pengaturan).
    </p>
    <ul class="clean-list tight">
      <li><strong>Gestur tekan-geser Liquid Glass &amp; swipe layar:</strong> Anda bisa mengetuk tab bawah seperti biasa, atau menahan lalu menggeser kapsul indikator ke kiri/kanan untuk berpindah mulus antar-halaman <code>Formulasi</code>, <code>Bahan</code>, dan <code>Resep</code>.</li>
      <li><strong>Alur 3 langkah di layar sempit:</strong> di halaman Formulasi, pekerjaan dibagi rapi menjadi tab <code>1. Bahan</code>, <code>2. Target</code>, dan <code>3. Hasil</code>, disertai bar bawah berisi status <code>Optimal</code> dan tombol cepat <strong>Lihat Hasil</strong>.</li>
      <li><strong>Ringkas toolbar &amp; dialog aman:</strong> tekan ikon panah di kanan atas toolbar untuk meringkas kontrol saat memeriksa hasil timbangan. Seluruh dialog dan pemilih kolom tampil penuh di lapisan teratas sehingga tidak pernah terpotong atau tertutup menu bawah.</li>
    </ul>`,
  ),

  // ================= HALAMAN 16: LAMPIRAN (MATRIKS & CHECKLIST) =================
  pageFrame(
    16,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">LAMPIRAN · LEMBAR REFERENSI CEPAT</div>
      <h2>Matriks Keputusan Lapangan &amp; Checklist Gudang</h2>
    </div>

    <h3>A. Situasi di lapangan -&gt; fitur yang tepat dipakai</h3>
    <table class="data-table compact">
      <thead>
        <tr><th style="width:27%">Situasi atau Tujuan</th><th style="width:38%">Fitur yang Disarankan</th><th>Yang Sebaiknya Dimatikan / Dihindari</th></tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Racikan harian peternak mandiri</strong></td>
          <td>Mode <code>1. Biaya Minimum</code> atau <code>3. Seimbang</code>, kolom <code>Dasar/Standar</code>, Batch Mixer.</td>
          <td>Matikan Stokastik SLP, Fraksional, dan Multi-Enzim bila tidak ada data <code>sigma</code> atau enzim fisik.</td>
        </tr>
        <tr>
          <td><strong>Sapi perah atau penggemukan sapi potong</strong></td>
          <td>Basis <code>BK (DM)</code>, Kalkulator Sapi Dinamis (BB/PBBH/Susu), cek <code>Ref. Literatur</code> LK/SK &amp; Evaluator Rumen.</td>
          <td>Jangan memakai basis <code>As-Fed</code> saat mencampur hijauan segar basah dengan konsentrat kering.</td>
        </tr>
        <tr>
          <td><strong>Pemasok menawarkan bahan alternatif</strong></td>
          <td>Sub-tab <code>Harga Bayangan</code>: cek Harga Impas dan klik <strong>Hitung Tangga Harga</strong>.</td>
          <td>Jangan menilai bahan hanya dari harga per kg murah tanpa memperhitungkan kandungan gizi riilnya.</td>
        </tr>
        <tr>
          <td><strong>Menghabiskan stok bahan di gudang</strong></td>
          <td>Sub-tab <code>What-If</code>: kunci porsi bahan tersebut, lalu bandingkan selisih biaya dan nutriennya.</td>
          <td>Jangan mengunci terlalu banyak bahan sekaligus agar solver masih punya ruang mencari campuran layak.</td>
        </tr>
        <tr>
          <td><strong>Pakan starter komersial atau riset</strong></td>
          <td>Kolom <code>Lanjutan</code> (<code>SID Lisin</code>, <code>AvP</code>, <code>dEB</code>), Multi-Enzim (jika dicampur fisik), Stokastik 95%.</td>
          <td>Matikan <code>Toleransi Target</code> jika racikan harus memenuhi baku mutu ketat tanpa kelonggaran.</td>
        </tr>
        <tr>
          <td><strong>Muncul <code>Formula Tidak Ditemukan</code></strong></td>
          <td>Baca kotak <strong>Minimal IIS</strong> di Panel Hasil, cek bahan aktif, dan gunakan tombol <strong>Saran Bahan</strong>.</td>
          <td>Jangan langsung menyalakan <code>Toleransi Target</code> sebelum mengecek salah ketik <code>Min &gt; Max</code>.</td>
        </tr>
      </tbody>
    </table>

    <h3>B. Checklist lima langkah sebelum mengaduk pakan</h3>
    <div class="info-box green">
      <ul class="clean-list tight">
        <li><strong>1. Cek kondisi basah-kering bahan segar.</strong> Layukan hijauan dengan lama waktu yang seragam (misalnya 6-12 jam) sebelum dicacah, lalu sesuaikan angka <code>BK %</code> di tabel bila hujan membuat rumput jauh lebih basah.</li>
        <li><strong>2. Lakukan pre-mix untuk bahan mikro (&lt; 2%).</strong> Premiks vitamin-mineral, garam, kapur, DCP, dan asam amino sintetis sebaiknya dicampur dulu dengan 5-10 kg jagung atau dedak halus sebelum dituang ke mixer utama agar tersebar rata.</li>
        <li><strong>3. Cetak Lembar Timbang Gudang untuk operator.</strong> Gunakan opsi PDF <code>Lembar Timbang Gudang</code> (tanpa kolom harga) supaya petugas gudang cukup mencentang berat kg/gram tiap bahan yang sudah ditimbang.</li>
        <li><strong>4. Perhatikan peringatan konsentrat dan bahan berisiko.</strong> Jika memakai profil konsentrat murni ruminansia, pastikan ternak tetap mendapat 55%-65% hijauan. Batasi bahan ber-antinutrisi (lamtoro, singkong segar, bungkil biji kapas) pada <code>Max %</code> yang aman.</li>
        <li><strong>5. Simpan cadangan data secara berkala.</strong> Setelah memasukkan banyak harga pasar atau bahan kustom, buka <code>Pengaturan -&gt; Pengaturan Lanjutan -&gt; Unduh Cadangan Data</code> agar arsip Anda aman saat berganti perangkat.</li>
      </ul>
    </div>

    <div class="info-box blue">
      <div class="box-title">Akses kode sumber, pembaruan &amp; kontribusi terbuka</div>
      <p>
        OpenFormu dirilis di bawah <strong>Lisensi MIT</strong> dan bebas digunakan oleh peternak, koperasi, pabrik pakan kecil, maupun lembaga pendidikan.
        Versi terbaru untuk Windows, Linux, Android, dan kode sumber lengkap tersedia di <strong>github.com/WidyatamaX/OpenFormu</strong>.
        Pembaruan katalog bahan pakan dapat diunduh langsung dari tombol <code>Update Database</code> di dalam aplikasi.
      </p>
    </div>`,
  ),
];

const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="UTF-8" />
<title>OpenFormu v1.4.0 - Booklet Panduan Lengkap</title>
<style>
  @page { size: A4 portrait; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body {
    margin: 0; padding: 0;
    font-family: "Plus Jakarta Sans", "Segoe UI", system-ui, -apple-system, sans-serif;
    color: #0F172A; background: #FFFFFF; font-size: 9.1pt; line-height: 1.46;
  }
  .page {
    width: 210mm; height: 297mm; position: relative; overflow: hidden;
    page-break-after: always; break-after: page;
    display: flex; flex-direction: column; background: #FFFFFF;
  }
  .page:last-child { page-break-after: auto; break-after: auto; }

  /* SAMPUL */
  .cover-page {
    background:
      radial-gradient(circle at 82% 16%, rgba(67, 60, 208, 0.36), transparent 46%),
      radial-gradient(circle at 18% 88%, rgba(17, 94, 62, 0.30), transparent 50%),
      linear-gradient(158deg, #0D1526 0%, #152238 54%, #0B2524 100%);
    color: #F8FAFC; padding: 18mm 18mm 14mm 18mm; justify-content: space-between;
  }
  .cover-top { display: flex; align-items: center; justify-content: space-between; }
  .cover-brand { display: flex; align-items: center; gap: 12px; }
  .cover-logo { width: 50px; height: 50px; border-radius: 13px; box-shadow: 0 8px 22px rgba(0, 0, 0, 0.42); }
  .cover-wordmark { font-size: 21pt; font-weight: 800; letter-spacing: -0.03em; color: #FFFFFF; line-height: 1.05; }
  .cover-wordmark span { color: #BEF264; }
  .cover-sub { font-size: 8.5pt; color: #CBD5E1; margin-top: 2px; }
  .cover-pill {
    padding: 5px 14px; border-radius: 999px; border: 1px solid rgba(190, 242, 100, 0.55);
    background: rgba(190, 242, 100, 0.12); color: #BEF264; font-size: 8.4pt; font-weight: 700;
  }
  .cover-divider { height: 1px; background: rgba(148, 163, 184, 0.25); margin: 14px 0 22px 0; }
  .cover-hero { flex: 1; display: flex; flex-direction: column; justify-content: center; }
  .cover-eyebrow {
    font-size: 8pt; font-weight: 700; letter-spacing: 0.14em; color: #93C5FD; margin-bottom: 10px;
  }
  .cover-hero h1 {
    margin: 0 0 14px 0; font-size: 30pt; font-weight: 800; line-height: 1.12; letter-spacing: -0.025em; color: #FFFFFF;
  }
  .cover-lead { font-size: 10pt; line-height: 1.58; color: #CBD5E1; max-width: 96%; margin: 0 0 24px 0; }
  .cover-lead strong { color: #FFFFFF; }
  .cover-metrics { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
  .metric-card {
    background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(148, 163, 184, 0.24);
    border-radius: 10px; padding: 12px 11px;
  }
  .metric-val { font-size: 13pt; font-weight: 800; color: #BEF264; line-height: 1.18; margin-bottom: 5px; }
  .metric-desc { font-size: 7.7pt; color: #CBD5E1; line-height: 1.38; }
  .cover-callout {
    background: rgba(15, 23, 42, 0.58); border: 1px solid rgba(129, 140, 248, 0.36);
    border-left: 3.5px solid #818CF8; border-radius: 10px; padding: 13px 15px;
  }
  .cover-callout-title { font-size: 8.9pt; font-weight: 700; color: #FFFFFF; margin-bottom: 5px; }
  .cover-callout p { margin: 0; font-size: 8.2pt; color: #CBD5E1; line-height: 1.52; }
  .cover-footer {
    display: flex; justify-content: space-between; font-size: 7.7pt; color: #94A3B8;
    border-top: 1px solid rgba(148, 163, 184, 0.22); padding-top: 10px;
  }

  /* CHROME HALAMAN ISI */
  .run-head {
    display: flex; justify-content: space-between; padding: 9mm 15mm 2.8mm 15mm;
    font-size: 7.4pt; color: #64748B; border-bottom: 1px solid #E2E8F0;
  }
  .page-body { flex: 1; padding: 5.5mm 15mm 3.5mm 15mm; overflow: hidden; }
  .run-foot {
    display: flex; justify-content: space-between; padding: 2.8mm 15mm 8.5mm 15mm;
    font-size: 7.4pt; color: #64748B; border-top: 1px solid #E2E8F0;
  }
  .run-foot strong { color: #0F172A; }

  /* BANNER BAB & TIPOGRAFI */
  .chapter-banner {
    background: linear-gradient(120deg, #132238 0%, #1E293B 100%);
    border-left: 4px solid #6366F1; border-radius: 9px;
    padding: 10px 14px; margin-bottom: 11px; color: #FFFFFF; break-inside: avoid;
  }
  .ch-eyebrow { font-size: 7.2pt; font-weight: 800; letter-spacing: 0.1em; color: #BEF264; margin-bottom: 2px; }
  .chapter-banner h2 { margin: 0; font-size: 13.8pt; font-weight: 800; letter-spacing: -0.015em; line-height: 1.2; }

  h3 {
    margin: 9px 0 5px 0; font-size: 10.1pt; font-weight: 800; color: #0F172A;
    border-bottom: 1px solid #E2E8F0; padding-bottom: 2.5px; break-after: avoid;
  }
  p { margin: 0 0 6.5px 0; color: #1E293B; }
  .small-note { font-size: 8.3pt; line-height: 1.44; color: #334155; }
  code {
    font-family: "JetBrains Mono", Consolas, monospace; font-size: 7.9pt;
    background: #F1F5F9; border: 1px solid #E2E8F0; color: #0F3D3E;
    padding: 0.5px 3.5px; border-radius: 4px;
  }
  .muted { color: #64748B; font-size: 7.7pt; font-weight: 500; }

  /* DAFTAR ISI */
  .toc-box {
    border: 1px solid #CBD5E1; border-radius: 9px; padding: 10px 14px;
    background: #F8FAFC; margin-bottom: 10px;
  }
  .toc-group { margin-bottom: 6px; }
  .toc-group:last-child { margin-bottom: 0; }
  .toc-main {
    display: flex; align-items: baseline; gap: 9px; font-size: 8.8pt; color: #0F172A;
    border-bottom: 1px dotted #CBD5E1; padding-bottom: 2px; margin-bottom: 2px;
  }
  .toc-main span { font-weight: 800; color: #433CD0; min-width: 54px; font-size: 8pt; }
  .toc-main strong { flex: 1; }
  .toc-main em { font-style: normal; font-weight: 800; color: #0F172A; white-space: nowrap; }
  .toc-sub {
    display: flex; align-items: baseline; gap: 8px; font-size: 8pt; color: #334155;
    padding: 1px 0 1px 14px;
  }
  .toc-sub span { color: #059669; font-weight: 700; min-width: 24px; }
  .toc-sub em { margin-left: auto; font-style: normal; font-weight: 700; color: #475569; }

  /* TABEL */
  .data-table {
    width: 100%; border-collapse: collapse; margin: 5px 0 8px 0; font-size: 8.1pt;
    border: 1px solid #CBD5E1; border-radius: 6px; overflow: hidden; break-inside: avoid;
  }
  .data-table th {
    background: #1A2B44; color: #FFFFFF; text-align: left; padding: 5.5px 7px;
    font-weight: 700; font-size: 7.8pt;
  }
  .data-table td {
    padding: 4.8px 7px; border-top: 1px solid #E2E8F0; vertical-align: top; color: #1E293B;
  }
  .data-table tbody tr:nth-child(even) { background: #F8FAFC; }
  .data-table.compact td { padding: 4.4px 6.5px; font-size: 7.9pt; line-height: 1.38; }

  /* DAFTAR */
  .clean-list { margin: 3px 0 7px 0; padding-left: 15px; }
  .clean-list li { margin-bottom: 4px; color: #1E293B; }
  .clean-list.tight li { margin-bottom: 3px; font-size: 8.2pt; line-height: 1.4; }

  /* KOTAK INFO, DIAGRAM & LENCANA */
  .diagram-card {
    border: 1px solid #CBD5E1; border-radius: 9px; background: #FFFFFF;
    padding: 6px; margin: 5px 0 8px 0; break-inside: avoid;
  }
  .info-box {
    border-radius: 8px; padding: 8.5px 11px; margin: 6px 0; font-size: 8.2pt;
    border: 1px solid #CBD5E1; border-left-width: 3.5px; break-inside: avoid;
  }
  .info-box.compact-box { margin: 0; height: 100%; }
  .info-box .box-title { font-weight: 800; font-size: 8.6pt; margin-bottom: 3.5px; }
  .info-box p { margin: 0 0 3.5px 0; line-height: 1.42; }
  .info-box p:last-child { margin-bottom: 0; }
  .info-box.blue { background: #EEF2FF; border-color: #C7D2FE; border-left-color: #433CD0; }
  .info-box.blue .box-title { color: #312E81; }
  .info-box.green { background: #ECFDF5; border-color: #A7F3D0; border-left-color: #115E3E; }
  .info-box.green .box-title { color: #065F46; }
  .info-box.amber { background: #FFFBEB; border-color: #FDE68A; border-left-color: #D97706; }
  .info-box.amber .box-title { color: #92400E; }
  .info-box.slate { background: #F8FAFC; border-color: #CBD5E1; border-left-color: #334155; }
  .info-box.slate .box-title { color: #0F172A; }

  .badge-pill {
    display: inline-block; padding: 2px 7px; border-radius: 999px; font-weight: 700; font-size: 7.6pt;
    border: 1px solid transparent; white-space: nowrap;
  }
  .badge-pill.green { background: #ECFDF5; color: #065F46; border-color: #A7F3D0; }
  .badge-pill.amber { background: #FFFBEB; color: #92400E; border-color: #FDE68A; }
  .badge-pill.red { background: #FEF2F2; color: #991B1B; border-color: #FECACA; }

  /* KARTU FITUR & DUA KOLOM */
  .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; margin: 5px 0; align-items: stretch; }
  .feature-card {
    border: 1px solid #CBD5E1; border-radius: 9px; padding: 8.5px 11px;
    margin: 7px 0; background: #FFFFFF; break-inside: avoid;
  }
  .fc-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
  .fc-head h4 { margin: 0; font-size: 9.2pt; font-weight: 800; color: #0F172A; }
  .pill {
    font-size: 7.2pt; font-weight: 700; color: #433CD0; background: #EEF2FF;
    border: 1px solid #C7D2FE; border-radius: 999px; padding: 2px 8px; white-space: nowrap;
  }
  .fc-desc { font-size: 8.1pt; margin: 0; color: #334155; line-height: 1.44; }

  /* BINGKAI TANGKAPAN LAYAR */
  .shot-figure {
    margin: 4px 0 8px 0; break-inside: avoid;
  }
  .shot-frame {
    background: #F1F5F9; border: 1px solid #CBD5E1; border-radius: 8px;
    padding: 4px; box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
    display: flex; justify-content: center; align-items: center; overflow: hidden;
  }
  .shot-img {
    display: block; width: 100%; height: auto; border-radius: 5px; object-fit: contain;
  }
  .shot-hero { max-height: 105mm; }
  .shot-tall { max-height: 158mm; width: auto; max-width: 100%; }
  .shot-wide { max-height: 108mm; }
  .shot-med { max-height: 102mm; }
  .shot-half { max-height: 94mm; }
  .shot-pair { margin-top: 3px; margin-bottom: 7px; align-items: start; }
  .shot-pair-img { max-height: 112mm; width: auto; max-width: 100%; }
  .shot-pair-wide { max-height: 96mm; width: auto; max-width: 100%; }
  .shot-figure figcaption {
    margin-top: 4px; font-size: 7.5pt; color: #475569; line-height: 1.35; text-align: left;
  }

  /* TIGA FRAME MOBILE ANDROID */
  .mobile-trio {
    display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px;
    margin: 6px 0 10px 0; break-inside: avoid;
  }
  .phone-card { display: flex; flex-direction: column; align-items: center; }
  .phone-bezel {
    background: #0F172A; border-radius: 16px; padding: 5px;
    box-shadow: 0 5px 14px rgba(15, 23, 42, 0.16); border: 1px solid #334155;
    width: 100%; max-width: 54mm;
  }
  .phone-img {
    display: block; width: 100%; height: auto; border-radius: 11px;
  }
  .phone-cap {
    margin-top: 5px; font-size: 7.5pt; color: #334155; text-align: center; line-height: 1.36;
  }
  .phone-cap strong { color: #0F172A; }
</style>
</head>
<body>
${pages.join("\n")}
</body>
</html>`;

const emitHtmlArg = process.argv.find((arg) => arg.startsWith("--emit-html="));
const tmpHtml = emitHtmlArg
  ? path.resolve(emitHtmlArg.slice("--emit-html=".length).replace(/^["']|["']$/g, ""))
  : path.join(os.tmpdir(), `openformu-booklet-v140-${Date.now()}.html`);
fs.mkdirSync(path.dirname(tmpHtml), { recursive: true });
fs.writeFileSync(tmpHtml, html, "utf8");
const edgeBin = findEdgeBinary();
const fileUrl = pathToFileURL(tmpHtml).href;

execFileSync(
  edgeBin,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--print-to-pdf-no-header",
    `--print-to-pdf=${OUT_PDF}`,
    fileUrl,
  ],
  { stdio: "pipe" },
);

if (!emitHtmlArg) {
  fs.rmSync(tmpHtml, { force: true });
}
const stat = fs.statSync(OUT_PDF);
console.log(
  `[generate-guidebook-v1] Rendered ${TOTAL_PAGES}-page Skia/PDF -> ${OUT_PDF} (${stat.size} bytes)`,
);
