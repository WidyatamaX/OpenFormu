#!/usr/bin/env node
/**
 * Generator Booklet Panduan Lengkap OpenFormu v1.0.0 (HTML + CSS + SVG -> Headless Edge Skia/PDF).
 * Menggunakan format editorial modern setara edisi v0.9.1 namun diperluas penuh ke v1.0.0
 * dengan 3 diagram arsitektur vektor SVG lengkap & pembahasan seluruh fitur secara mendalam.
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

const logoDataUri = `data:image/png;base64,${fs.readFileSync(LOGO_PATH).toString("base64")}`;

function findEdgeBinary() {
  const candidates = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Microsoft Edge / Chrome tidak ditemukan untuk rendering Skia/PDF.");
}

function pageFrame(pageNum, totalPages, innerHtml) {
  return `
  <section class="page">
    <header class="run-head">
      <span>OpenFormu v1.0.0 - Booklet Panduan Lengkap &amp; Spesifikasi Teknis</span>
      <span>Offline-First Least-Cost Ration Engine</span>
    </header>
    <div class="page-body">
      ${innerHtml}
    </div>
    <footer class="run-foot">
      <span>WidyatamaX / OpenFormu | MIT Open Source</span>
      <strong>Halaman ${pageNum} dari ${totalPages}</strong>
    </footer>
  </section>`;
}

const TOTAL_PAGES = 13;

const pages = [
  // ================= PAGE 1: FULL-BLEED COVER =================
  `
  <section class="page cover-page">
    <div class="cover-top">
      <div class="cover-brand">
        <img src="${logoDataUri}" alt="Logo OpenFormu" class="cover-logo" />
        <div>
          <div class="cover-wordmark">Open<span>Formu</span></div>
          <div class="cover-sub">Precision Feed Formulation Engine</div>
        </div>
      </div>
      <div class="cover-pill">Edisi Resmi - v1.0.0</div>
    </div>

    <div class="cover-divider"></div>

    <div class="cover-hero">
      <div class="cover-eyebrow">BOOKLET SPESIFIKASI, ARSITEKTUR &amp; PANDUAN SELURUH FITUR</div>
      <h1>Panduan Lengkap<br/>Formulasi Ransum Presisi<br/>OpenFormu v1.0.0</h1>
      <p class="cover-lead">
        Referensi menyeluruh dari arsitektur komputasi <em>offline-first</em>, diagram alur mesin solver
        Linear Programming (<strong>HiGHS WASM</strong>), penjelasan detail setiap kolom &amp; tombol antarmuka
        (termasuk <strong>Min/Max %</strong>, <strong>Inklusi %</strong>, <strong>Bahan Custom</strong>,
        <strong>Update Database GitHub</strong>, dan <strong>Ref. Literatur EE/CF</strong>), hingga panduan
        keputusan fitur <em>Advance</em> dan praktik terbaik di kandang.
      </p>

      <div class="cover-metrics">
        <div class="metric-card">
          <div class="metric-val">HiGHS<br/>WASM</div>
          <div class="metric-desc">Solver LP Lokal di Web Worker (Verifikasi 1e-6)</div>
        </div>
        <div class="metric-card">
          <div class="metric-val">344 Bahan</div>
          <div class="metric-desc">8 Kelas IFN + Bahan Custom &amp; GitHub Sync</div>
        </div>
        <div class="metric-card">
          <div class="metric-val">161+ Profil</div>
          <div class="metric-desc">SNI, Kearl 82, NRC 88/94 + Rentang EE &amp; CF</div>
        </div>
        <div class="metric-card">
          <div class="metric-val">100%<br/>Offline</div>
          <div class="metric-desc">Web PWA, Windows .exe &amp; Android .apk</div>
        </div>
      </div>

      <div class="cover-callout">
        <div class="cover-callout-title">Apa yang dibahas lengkap dalam booklet v1.0.0 ini?</div>
        <p>
          1) Arsitektur sistem lengkap dengan 3 diagram SVG (Multi-Platform, Mesin LP, &amp; Ekosistem GitHub Sync) ·
          2) Cara kerja konversi basis As-Fed/BK, Mode Optimasi 1-5 &amp; pengaman matematis <code>1e-6</code> ·
          3) Kamus lengkap seluruh elemen UI, Min/Max %, Inklusi %, Bahan Custom, dan catatan kadar air lapangan ·
          4) Panduan keputusan fitur <em>Advance</em> (Harga Bayangan, Tangga Harga, What-If, Stokastik SLP, Fraksional,
          Multi-Enzim, Evaluator Rumen &amp; Minimal IIS) · 5) Panduan praktis maintainer GitHub &amp; ekspor laporan.
        </p>
      </div>
    </div>

    <div class="cover-footer">
      <span>Repositori: github.com/WidyatamaX/OpenFormu</span>
      <span>Lisensi Terbuka MIT - Dokumen Referensi Pengguna &amp; Formulator</span>
    </div>
  </section>`,

  // ================= PAGE 2: TABLE OF CONTENTS =================
  pageFrame(
    2,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">NAVIGASI DOKUMEN</div>
      <h2>Daftar Isi Lengkap (Edisi v1.0.0)</h2>
    </div>

    <div class="toc-box">
      <div class="toc-group">
        <div class="toc-main"><span>BAB 1</span><strong>Spesifikasi Sistem, Arsitektur Lengkap &amp; Pustaka Data</strong><em>3</em></div>
        <div class="toc-sub"><span>1.1</span>Platform, Stack Teknologi &amp; Prinsip 100% Offline-First<em>3</em></div>
        <div class="toc-sub"><span>1.2</span>Diagram Arsitektur Sistem End-to-End (Multi-Platform &amp; Sync)<em>3</em></div>
        <div class="toc-sub"><span>1.3</span>Pustaka 344 Bahan, 161+ Standar + Kelengkapan EE/CF (Ref. Literatur)<em>4</em></div>
        <div class="toc-sub"><span>1.4</span>Aturan Akurasi Matematis &amp; Garis Pengaman (Safety Guards)<em>4</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>BAB 2</span><strong>Cara Kerja Mesin Formulasi HiGHS WASM &amp; Mode 1-5</strong><em>5</em></div>
        <div class="toc-sub"><span>2.1</span>Diagram Alur Solver LP, Konversi Basis &amp; Sensitivitas Ekonomi<em>5</em></div>
        <div class="toc-sub"><span>2.2</span>Rumus Model LP, Basis As-Fed vs Bahan Kering (BK / DM)<em>5</em></div>
        <div class="toc-sub"><span>2.3</span>Lima Mode Optimasi (1. Hemat hingga 5. Presisi Tinggi)<em>6</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>BAB 3</span><strong>Panduan Lengkap Seluruh Elemen UI, Min/Max &amp; Hasil</strong><em>7</em></div>
        <div class="toc-sub"><span>3.1</span>Contoh Nyata: Apa Itu Inklusi %, Min/Max %, dan Anti-Nol?<em>7</em></div>
        <div class="toc-sub"><span>3.2</span>Elemen Toolbar Formulasi &amp; Kalkulator Dinamis Sapi<em>7</em></div>
        <div class="toc-sub"><span>3.3</span>Tabel Bahan Pakan, Target Nutrien (Rentang vs 1 Angka) &amp; Panel Hasil<em>8</em></div>
        <div class="toc-sub"><span>3.4</span>Catatan Penting Lapangan: Variasi Bahan &amp; Kadar Air (BK)<em>8</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>BAB 4</span><strong>Fitur Lanjutan (Advance): Kapan Efektif &amp; Tidak Efektif</strong><em>9</em></div>
        <div class="toc-sub"><span>4.1</span>Harga Bayangan (Shadow Price), Rentang Aman &amp; Tangga Harga Beli<em>9</em></div>
        <div class="toc-sub"><span>4.2</span>Simulasi What-If (Manual Lock &amp; Tukar Bahan Cepat)<em>9</em></div>
        <div class="toc-sub"><span>4.3</span>Mode Lanjutan (AA, SID Lys, AvP, NDF, BETN) &amp; Nutrien Kustom<em>10</em></div>
        <div class="toc-sub"><span>4.4</span>Optimasi Fraksional (Biaya / Nutrien) &amp; Keseimbangan dEB/DCAD<em>10</em></div>
        <div class="toc-sub"><span>4.5</span>Formulasi Stokastik SLP (Varians Bahan &amp; Kurva Cantelli)<em>10</em></div>
        <div class="toc-sub"><span>4.6</span>Matriks Multi-Enzim Sub-Aditif &amp; Evaluator Biologis Rumen<em>11</em></div>
        <div class="toc-sub"><span>4.7</span>Diagnostik Konflik (Minimal IIS) &amp; Toleransi Target (cf +15%)<em>11</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>BAB 5</span><strong>Database Bahan Custom, Ekosistem Update GitHub &amp; Ekspor</strong><em>12</em></div>
        <div class="toc-sub"><span>5.1</span>Diagram Ekosistem Update Database via GitHub (Tanpa Backend)<em>12</em></div>
        <div class="toc-sub"><span>5.2</span>Bahan Custom (Highlight Kuning &amp; Filter) + Update Link Trakteer<em>12</em></div>
        <div class="toc-sub"><span>5.3</span>Ekspor PDF Profesional Berlogo, Excel 4-Sheet &amp; Optimasi Android<em>12</em></div>
      </div>

      <div class="toc-group">
        <div class="toc-main"><span>LAMPIRAN</span><strong>Matriks Keputusan Cepat Lapangan &amp; Checklist Gudang</strong><em>13</em></div>
      </div>
    </div>

    <div class="info-box blue">
      <div class="box-title">Apa yang Baru di Rilis Stabil OpenFormu v1.0.0?</div>
      <p>
        <strong>(1) Update Database via GitHub tanpa server</strong> dengan proteksi penuh <strong>Bahan Custom</strong> (highlight kuning &amp; tab khusus) ·
        <strong>(2) Perbaikan matematis Harga Bayangan &amp; Tangga Harga</strong> bebas distorsi Mode 2-5 ·
        <strong>(3) Kelengkapan rentang normal Lemak Kasar (EE) &amp; Serat Kasar (CF)</strong> bertanda <code>Ref. Literatur</code> ·
        <strong>(4) Ekspor PDF profesional berlogo APK</strong> + catatan lapangan kadar air ·
        <strong>(5) Perbaikan Android</strong> (modal portal bebas tertindih header &amp; auto-collapse header lanskap saat scroll).
      </p>
    </div>

    <div class="info-box slate">
      <div class="box-title">Cara Membaca Booklet Ini</div>
      <p>
        <strong>Peternak &amp; Operator Harian:</strong> Fokus pada <strong>Bab 2</strong>, <strong>Bab 3</strong> (contoh Inklusi %, Min/Max %, catatan kadar air), dan <strong>Lampiran</strong>.<br/>
        <strong>Formulator, Konsultan &amp; Maintainer:</strong> Pelajari <strong>Bab 1</strong>, <strong>Bab 4</strong> (matriks keputusan fitur <em>Advance</em>), serta <strong>Bab 5</strong> (pengelolaan katalog GitHub &amp; ekspor).
      </p>
    </div>`,
  ),

  // ================= PAGE 3: BAB 1.1 & 1.2 (FULL ARCHITECTURE SVG) =================
  pageFrame(
    3,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 1</div>
      <h2>Spesifikasi Sistem, Arsitektur Lengkap &amp; Pustaka Data</h2>
    </div>

    <h3>1.1 Platform, Stack Teknologi &amp; Prinsip 100% Offline-First</h3>
    <p>
      <strong>OpenFormu</strong> adalah mesin formulasi ransum pakan ternak biaya termurah (<em>least-cost ration formulation</em>)
      yang berjalan <strong>100% lokal di perangkat</strong>. Tidak ada akun cloud, tidak ada API solver berbayar, dan tidak ada data
      formula yang dikirim ke server luar. Internet hanya digunakan secara opsional bila pengguna menekan tombol <code>Update Database</code>.
    </p>

    <table class="data-table">
      <thead>
        <tr><th style="width:20%">Komponen</th><th style="width:36%">Teknologi &amp; Spesifikasi Aktual</th><th>Peran bagi Pengguna</th></tr>
      </thead>
      <tbody>
        <tr><td><strong>Mesin Solver LP</strong></td><td><code>highs</code> (HiGHS WebAssembly) di Web Worker</td><td>Menghitung solusi LP optimal presisi ganda (Dual Simplex) di background tanpa membuat UI lag.</td></tr>
        <tr><td><strong>Frontend &amp; Tipe</strong></td><td>React 19, TypeScript (<code>strict: true</code>), Tailwind CSS v4</td><td>Antarmuka responsif PC &amp; Android dengan validasi skema ketat bebas pembulatan internal.</td></tr>
        <tr><td><strong>Penyimpanan Lokal</strong></td><td>IndexedDB (<code>openformul-db</code>) via <code>idb</code> + <code>localStorage</code></td><td>Katalog bahan, Bahan Custom, harga lokal, profil ternak, dan resep tersimpan aman offline.</td></tr>
        <tr><td><strong>Platform Target</strong></td><td>Web PWA (Service Worker precache), Windows <code>.exe</code> (Tauri v2), Android <code>.apk</code> (Capacitor 8)</td><td>Jalan mulus di browser, PC pabrik/gudang pakan, maupun HP Android langsung di kandang.</td></tr>
        <tr><td><strong>Katalog &amp; Ekspor</strong></td><td>GitHub Static JSON Sync, PDF 1.4 Berlogo, Excel <code>.xlsx</code> 4-Sheet, CSV, TSV, <code>.feed.json</code></td><td>Pembaruan katalog gratis tanpa backend + dokumen siap cetak profesional &amp; kompatibel Excel.</td></tr>
      </tbody>
    </table>

    <h3>1.2 Diagram Arsitektur Sistem Lengkap (End-to-End Offline-First)</h3>
    <p>Diagram berikut memetakan seluruh lapisan arsitektur OpenFormu v1.0.0 dari perangkat pengguna hingga ekosistem katalog statis GitHub:</p>

    <div class="diagram-card">
      <svg viewBox="0 0 740 278" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="Segoe UI, system-ui, sans-serif">
        <defs>
          <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569"/>
          </marker>
          <marker id="arrGreen" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669"/>
          </marker>
        </defs>

        <!-- Layer 1: Platforms -->
        <rect x="8" y="8" width="724" height="52" rx="8" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="1"/>
        <text x="18" y="23" font-size="8.5" font-weight="700" fill="#475569">LAPISAN 1 - PLATFORM RUNTIME (100% LOKAL DI PERANGKAT)</text>
        <rect x="18" y="29" width="222" height="24" rx="5" fill="#0F3D3E"/>
        <text x="129" y="44" font-size="9.5" font-weight="700" fill="#FFFFFF" text-anchor="middle">Web PWA (Service Worker + Cache)</text>
        <rect x="256" y="29" width="226" height="24" rx="5" fill="#1E293B"/>
        <text x="369" y="44" font-size="9.5" font-weight="700" fill="#FFFFFF" text-anchor="middle">Windows Desktop .exe (Tauri v2)</text>
        <rect x="498" y="29" width="224" height="24" rx="5" fill="#065F46"/>
        <text x="610" y="44" font-size="9.5" font-weight="700" fill="#FFFFFF" text-anchor="middle">Android .apk (Capacitor 8 + Edge2Edge)</text>

        <!-- Arrows L1 -> L2 -->
        <line x1="370" y1="60" x2="370" y2="76" stroke="#475569" stroke-width="1.5" marker-end="url(#arr)"/>

        <!-- Layer 2: UI + Pure Domain -->
        <rect x="8" y="78" width="724" height="64" rx="8" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1"/>
        <text x="18" y="93" font-size="8.5" font-weight="700" fill="#0F3D3E">LAPISAN 2 - ANTARMUKA REACT 19 &amp; LOGIKA DOMAIN MURNI (BEBAS REACT)</text>
        <rect x="18" y="100" width="166" height="34" rx="6" fill="#EFF6FF" stroke="#93C5FD"/>
        <text x="101" y="114" font-size="9" font-weight="700" fill="#1E3A8A" text-anchor="middle">Workbench &amp; Database UI</text>
        <text x="101" y="126" font-size="7.8" fill="#3B82F6" text-anchor="middle">8 Kelas, Custom, Target, Hasil</text>

        <rect x="196" y="100" width="170" height="34" rx="6" fill="#ECFDF5" stroke="#6EE7B7"/>
        <text x="281" y="114" font-size="9" font-weight="700" fill="#065F46" text-anchor="middle">Normalizer &amp; Kalkulator</text>
        <text x="281" y="126" font-size="7.8" fill="#047857" text-anchor="middle">As-Fed &lt;-&gt; BK | Kearl/NRC | EE/CF</text>

        <rect x="378" y="100" width="168" height="34" rx="6" fill="#FEFCE8" stroke="#FCD34D"/>
        <text x="462" y="114" font-size="9" font-weight="700" fill="#854D0E" text-anchor="middle">LP Model Builder &amp; IIS</text>
        <text x="462" y="126" font-size="7.8" fill="#A16207" text-anchor="middle">Mode 1-5, SLP, Enzim, Rumen</text>

        <rect x="558" y="100" width="164" height="34" rx="6" fill="#F5F3FF" stroke="#C4B5FD"/>
        <text x="640" y="114" font-size="9" font-weight="700" fill="#4C1D95" text-anchor="middle">Generator Ekspor Offline</text>
        <text x="640" y="126" font-size="7.8" fill="#6D28D9" text-anchor="middle">PDF Berlogo, .xlsx 4-Sheet, JSON</text>

        <!-- Arrows L2 -> L3 -->
        <line x1="281" y1="142" x2="281" y2="158" stroke="#475569" stroke-width="1.5" marker-end="url(#arr)"/>
        <line x1="462" y1="142" x2="462" y2="158" stroke="#475569" stroke-width="1.5" marker-end="url(#arr)"/>

        <!-- Layer 3: Web Worker + Local Storage -->
        <rect x="8" y="160" width="358" height="54" rx="8" fill="#0F172A" stroke="#334155" stroke-width="1.2"/>
        <text x="20" y="176" font-size="8.5" font-weight="700" fill="#BEF264">LAPISAN 3A - KOMPUTASI BACKGROUND (WEB WORKER)</text>
        <text x="20" y="191" font-size="9.5" font-weight="700" fill="#FFFFFF">HiGHS WebAssembly (highs.wasm)</text>
        <text x="20" y="204" font-size="7.8" fill="#CBD5E1">Dual Simplex + Ranging + Stale-Ticket Cancel + Verifikasi 1e-6</text>

        <rect x="378" y="160" width="354" height="54" rx="8" fill="#F8FAFC" stroke="#0F3D3E" stroke-width="1.2"/>
        <text x="390" y="176" font-size="8.5" font-weight="700" fill="#0F3D3E">LAPISAN 3B - PENYIMPANAN LOKAL PERANGKAT</text>
        <text x="390" y="191" font-size="9.5" font-weight="700" fill="#0F172A">IndexedDB (openformul-db) + Service Worker</text>
        <text x="390" y="204" font-size="7.8" fill="#475569">Katalog 344 Bahan, Bahan Custom, Resep, Preferensi &amp; Cache WASM</text>

        <!-- Arrow L3B <-> L4 (Optional Online) -->
        <line x1="555" y1="214" x2="555" y2="230" stroke="#059669" stroke-width="1.5" stroke-dasharray="4 3" marker-end="url(#arrGreen)" marker-start="url(#arrGreen)"/>

        <!-- Layer 4: Optional GitHub Static Ecosystem -->
        <rect x="8" y="232" width="724" height="40" rx="8" fill="#ECFDF5" stroke="#10B981" stroke-width="1" stroke-dasharray="5 3"/>
        <text x="20" y="247" font-size="8.2" font-weight="700" fill="#065F46">LAPISAN 4 (OPSIONAL SAAT ONLINE) - EKOSISTEM STATIS GITHUB (TANPA BACKEND / HOSTING)</text>
        <text x="20" y="261" font-size="8.2" fill="#047857">GitHub Pages / Raw CDN: public/catalog/manifest.json + feeds-catalog.json (Non-Destructive Sync) | public/support.html (Redirect Trakteer)</text>
      </svg>
    </div>`,
  ),

  // ================= PAGE 4: BAB 1.3 & 1.4 =================
  pageFrame(
    4,
    TOTAL_PAGES,
    `
    <h3>1.3 Pustaka Bahan Pakan &amp; Standar Kebutuhan Ternak (v1.0.0)</h3>
    <ul class="clean-list">
      <li>
        <strong>344 Bahan Pakan Terkalibrasi (<code>HARTADI_FEEDS</code>):</strong> Menggabungkan Hartadi et al. (1980) Tabel 12-15,
        pakan tropis Kearl (1982) Tabel 26/27/32, serta konsentrat &amp; asam amino NRC (1994) dengan <strong>0 duplikat IFN</strong>.
        Tersusun dalam <strong>8 kelas bahan pakan standar internasional</strong> (1. Hijauan Kering, 2. Hijauan Segar, 3. Silase,
        4. Sumber Energi, 5. Sumber Protein, 6. Sumber Mineral, 7. Sumber Vitamin, 8. Aditif) lengkap dengan 25 parameter nutrien
        (<code>SID Lys</code>, <code>AvP</code>, <code>Na</code>, <code>K</code>, <code>Cl</code>, <code>S</code>, <code>NDF</code>, <code>ADF</code>, <code>BETN</code>).
      </li>
      <li>
        <strong>161+ Standar Kebutuhan Ternak Bawaan:</strong> 22 profil <strong>SNI</strong> (unggas &amp; ruminansia),
        17 profil <strong>NRC 1994</strong> unggas (Broiler, Layer, Breeder, Kalkun, Itik Pekin, Puyuh, Angsa),
        98 profil <strong>Kearl 1982</strong> ruminansia (Sapi, Domba, Kambing, Kerbau), dan 24 profil <strong>NRC 1988</strong> sapi perah.
      </li>
      <li>
        <strong>Kelengkapan Rentang Normal Lemak Kasar (EE) &amp; Serat Kasar (CF) - Baru di v1.0.0:</strong>
        Tabel primer seperti Kearl (1982), NRC (1988), dan NRC (1994) tidak mencantumkan kolom EE/CF di tabel utamanya.
        OpenFormu v1.0.0 melengkapi kolom kosong tersebut dengan rentang fisiologis resmi dari literatur ilmiah dan menandainya
        secara transparan menggunakan lencana <code>Ref. Literatur</code> beserta sitasinya:
      </li>
    </ul>

    <table class="data-table compact">
      <thead>
        <tr><th>Kelompok Ternak</th><th>Lemak Kasar (EE)</th><th>Serat Kasar (CF)</th><th>Sumber Literatur Resmi</th></tr>
      </thead>
      <tbody>
        <tr><td><strong>Sapi Perah (TMR BK)</strong></td><td>2,0 - 7,0% BK</td><td>15,0 - 28,0% BK</td><td>NASEM (2021) Dairy Cattle 8th Ed. &amp; NRC (1988)</td></tr>
        <tr><td><strong>Sapi Potong (TMR BK)</strong></td><td>2,0 - 6,0% BK</td><td>12,0 - 30,0% BK</td><td>NASEM (2016) Beef Cattle 8th Ed. &amp; SNI 3148-2:2017</td></tr>
        <tr><td><strong>Domba &amp; Kambing (BK)</strong></td><td>2,0 - 6,0% BK</td><td>14,0 - 32,0% BK</td><td>NRC (2007) Small Ruminants &amp; SNI 8819:2019</td></tr>
        <tr><td><strong>Kerbau (BK)</strong></td><td>2,0 - 6,0% BK</td><td>16,0 - 32,0% BK</td><td>Kearl (1982) &amp; ICAR (2013) Buffaloes</td></tr>
        <tr><td><strong>Konsentrat Ruminansia</strong></td><td>2,0 - 6,0%</td><td>Maks 14,0%</td><td>SNI 3148:2017 &amp; SNI 8819:2019</td></tr>
        <tr><td><strong>Broiler / Layer / Itik (AF)</strong></td><td>2,5 - 8,0% AF</td><td>Maks 5,0 - 7,0% AF</td><td>SNI 8173/8290/3908 &amp; Leeson &amp; Summers (2005)</td></tr>
      </tbody>
    </table>

    <h3>1.4 Aturan Akurasi Matematis &amp; Garis Pengaman (Safety Guards)</h3>
    <div class="info-box amber">
      <div class="box-title">Garis Pengaman Matematis Wajib OpenFormu</div>
      <ul class="clean-list tight">
        <li><strong>Basis As-Fed &amp; BK Tidak Pernah Dicampur:</strong> Semua kandungan &amp; harga dinormalisasi dulu ke satu basis model sebelum masuk ke solver HiGHS.</li>
        <li><strong>Pembedaan Ketat <code>0</code> vs <code>N/A (null)</code>:</strong> Data lab kosong (<code>null</code>) tidak pernah diam-diam dianggap nol; mode Lanjutan memunculkan peringatan <code>ADVANCE_NULL_DATA</code>.</li>
        <li><strong>Verifikasi Pasca-Solve (<code>1e-6</code>):</strong> Setiap solusi HiGHS dihitung ulang secara manual dari <code>x_i</code>; bila menyimpang &gt; <code>1e-6</code> atau gagal, solusi ditolak.</li>
        <li><strong>Plafon Keras Serat Kasar (<code>cf &lt;= max * 1.15</code>):</strong> Saat <em>Toleransi Target</em> aktif, kekurangan serat di bawah <code>min</code> boleh longgar, namun kelebihan di atas <code>max</code> dibatasi mutlak maksimal +15%.</li>
        <li><strong>Sensitivitas Ekonomi Murni (v1.0.0):</strong> Pada Mode 2-5, Harga Bayangan &amp; Tangga Harga dievaluasi pada objektif biaya murni (Mode 1) agar angka Rupiah/kg tidak pernah terdistorsi bobot deviasi Chebyshev.</li>
      </ul>
    </div>`,
  ),

  // ================= PAGE 5: BAB 2.1 & 2.2 (SOLVER PIPELINE SVG) =================
  pageFrame(
    5,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 2</div>
      <h2>Cara Kerja Mesin Formulasi HiGHS WASM &amp; Mode 1-5</h2>
    </div>

    <h3>2.1 Diagram Alur Mesin Solver &amp; Sensitivitas Ekonomi</h3>
    <p>
      Setiap kali Anda mengubah harga, batas <code>Min/Max %</code>, target nutrien, atau mencentang bahan aktif, OpenFormu
      menjalankan pipeline formulasi otomatis (<em>debounced</em> dengan pembatalan tiket usang agar hasil lama tidak menimpa hasil terbaru):
    </p>

    <div class="diagram-card">
      <svg viewBox="0 0 740 165" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="Segoe UI, system-ui, sans-serif">
        <defs>
          <marker id="a2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#2563EB"/>
          </marker>
          <marker id="a2g" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669"/>
          </marker>
        </defs>

        <!-- Row 1: Main Pipeline -->
        <rect x="8" y="14" width="128" height="58" rx="8" fill="#EFF6FF" stroke="#3B82F6" stroke-width="1.2"/>
        <text x="72" y="31" font-size="9" font-weight="700" fill="#1D4ED8" text-anchor="middle">1. Input Pengguna</text>
        <text x="72" y="45" font-size="7.8" fill="#334155" text-anchor="middle">Bahan Aktif, Harga,</text>
        <text x="72" y="57" font-size="7.8" fill="#334155" text-anchor="middle">Min/Max &amp; Target</text>

        <line x1="136" y1="43" x2="154" y2="43" stroke="#2563EB" stroke-width="1.6" marker-end="url(#a2)"/>

        <rect x="156" y="14" width="132" height="58" rx="8" fill="#ECFDF5" stroke="#10B981" stroke-width="1.2"/>
        <text x="222" y="31" font-size="9" font-weight="700" fill="#047857" text-anchor="middle">2. Normalisasi Basis</text>
        <text x="222" y="45" font-size="7.8" fill="#334155" text-anchor="middle">As-Fed &lt;-&gt; BK (DM)</text>
        <text x="222" y="57" font-size="7.8" fill="#334155" text-anchor="middle">Precheck &amp; Enzim</text>

        <line x1="288" y1="43" x2="306" y2="43" stroke="#2563EB" stroke-width="1.6" marker-end="url(#a2)"/>

        <rect x="308" y="14" width="132" height="58" rx="8" fill="#0F172A" stroke="#334155" stroke-width="1.2"/>
        <text x="374" y="31" font-size="9" font-weight="700" fill="#BEF264" text-anchor="middle">3. LP Model Builder</text>
        <text x="374" y="45" font-size="7.8" fill="#E2E8F0" text-anchor="middle">CPLEX LP + Rasio Ca:P</text>
        <text x="374" y="57" font-size="7.8" fill="#E2E8F0" text-anchor="middle">Mode 1-5 &amp; Plafon CF</text>

        <line x1="440" y1="43" x2="458" y2="43" stroke="#2563EB" stroke-width="1.6" marker-end="url(#a2)"/>

        <rect x="460" y="14" width="132" height="58" rx="8" fill="#EEF2FF" stroke="#6366F1" stroke-width="1.2"/>
        <text x="526" y="31" font-size="9" font-weight="700" fill="#4338CA" text-anchor="middle">4. Web Worker</text>
        <text x="526" y="45" font-size="7.8" fill="#334155" text-anchor="middle">HiGHS WASM Offline</text>
        <text x="526" y="57" font-size="7.8" fill="#334155" text-anchor="middle">(Anti-Lag + Batal Usang)</text>

        <line x1="592" y1="43" x2="610" y2="43" stroke="#2563EB" stroke-width="1.6" marker-end="url(#a2)"/>

        <rect x="612" y="14" width="120" height="58" rx="8" fill="#ECFDF5" stroke="#059669" stroke-width="1.4"/>
        <text x="672" y="31" font-size="9" font-weight="700" fill="#065F46" text-anchor="middle">5. Verifikasi 1e-6</text>
        <text x="672" y="45" font-size="7.8" fill="#334155" text-anchor="middle">Cek Ulang Manual</text>
        <text x="672" y="57" font-size="7.8" fill="#334155" text-anchor="middle">Inklusi %, Batch, Rumen</text>

        <!-- Row 2: Economic Sensitivity & IIS branches -->
        <line x1="672" y1="72" x2="672" y2="96" stroke="#059669" stroke-width="1.4" marker-end="url(#a2g)"/>
        <rect x="380" y="98" width="352" height="54" rx="8" fill="#FEFCE8" stroke="#F59E0B" stroke-width="1"/>
        <text x="394" y="115" font-size="8.5" font-weight="700" fill="#92400E">PASS SENSITIVITAS EKONOMI MURNI (MODE 1 LEAST-COST)</text>
        <text x="394" y="129" font-size="7.9" fill="#78350F">Mengekstrak Shadow Price, Rentang Harga Aman, Harga Impas &amp; Peta Tangga Harga</text>
        <text x="394" y="141" font-size="7.9" fill="#78350F">dalam Rp/kg akurat (bebas distorsi skala penalti Mode 2-5 / Chebyshev).</text>

        <rect x="8" y="98" width="354" height="54" rx="8" fill="#FEF2F2" stroke="#EF4444" stroke-width="1"/>
        <text x="22" y="115" font-size="8.5" font-weight="700" fill="#991B1B">CABANG KONFLIK (BILA INFEASIBLE)</text>
        <text x="22" y="129" font-size="7.9" fill="#7F1D1D">Chinneck Minimal IIS mengisolasi tepat kendala yang bentrok + Saran Bahan Indonesia.</text>
        <text x="22" y="141" font-size="7.9" fill="#7F1D1D">Jika Toleransi Target ON: relaksasi L1 bertingkat (Tier 1-3) dengan plafon CF &lt;= 1.15x.</text>
      </svg>
    </div>

    <h3>2.2 Rumus Model Linear Programming &amp; Konversi Basis As-Fed vs BK</h3>
    <div class="code-box">
      <div><strong>Model LP Standar:</strong>  Minimalkan Biaya  Z = Σ (c_i · x_i)</div>
      <div><strong>Kendala Total:</strong>     Σ x_i = 1   (Total proporsi = 100%, dengan L_i &lt;= x_i &lt;= U_i)</div>
      <div><strong>Kendala Nutrien:</strong>   b_k^min &lt;= Σ (a_ki · x_i) &lt;= b_k^max   |   <strong>Rasio Ca:P:</strong> Σ (Ca_i - R·P_i)·x_i &gt;= 0</div>
      <div><strong>Konversi Basis:</strong>    a^DM = a^AF · (100 / BK_i)   |   x_i^AF = (x_i / BK_i) / Σ (x_j / BK_j)</div>
    </div>

    <p>
      <strong>Mengapa konversi basis sangat penting?</strong> Pada unggas, pakan kering umumnya diformulasi pada basis
      <strong>As-Fed</strong> (apa adanya sesuai berat karung). Sebaliknya, pada ruminansia (sapi/kambing/domba/kerbau) yang
      mencampur hijauan basah (<code>BK ~18-22%</code>) dengan konsentrat kering (<code>BK ~88%</code>), formulasi wajib memakai
      basis <strong>Bahan Kering (BK / DM)</strong> agar perbandingan gizi tidak bias oleh kadar air. Setelah solver menemukan
      komposisi optimal dalam BK, OpenFormu otomatis mengonversi hasilnya ke <strong>As-Fed %</strong> dan <strong>Takaran Segar (kg)</strong>
      supaya operator gudang langsung menimbang bahan fisiknya.
    </p>`,
  ),

  // ================= PAGE 6: BAB 2.3 (5 MODES) =================
  pageFrame(
    6,
    TOTAL_PAGES,
    `
    <h3>2.3 Lima Mode Optimasi (1. Hemat hingga 5. Presisi Tinggi)</h3>
    <p>
      Pemilih <strong>Mode</strong> di toolbar mengatur keseimbangan antara penekanan biaya pakan per kg dan seberapa rapat
      hasil nutrisi mendekati titik tengah ideal standar ternak:
    </p>

    <table class="data-table">
      <thead>
        <tr><th style="width:16%">Mode</th><th style="width:32%">Perilaku Matematis Solver</th><th style="width:27%">Kapan Efektif Dipakai</th><th style="width:25%">Kapan Sebaiknya Dihindari</th></tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>1. Hemat</strong><br/><span class="muted">(Least-Cost)</span></td>
          <td>Objektif biaya murni (100% biaya). Menekan harga per kg serendah mungkin selama seluruh batas terpenuhi.</td>
          <td>Formulasi komersial harian saat harga bahan fluktuatif atau margin usaha ketat.</td>
          <td>Jika ingin gizi selalu berada di tengah rentang (bukan menempel batas minimal).</td>
        </tr>
        <tr>
          <td><strong>2. Agak Hemat</strong><br/><span class="muted">(Cost-Aware)</span></td>
          <td>Bobot 70% biaya / 30% kedekatan target. Tetap hemat namun mulai memberi margin keamanan nutrisi ringan.</td>
          <td>Produksi harian ekonomis dengan cadangan keamanan nutrisi moderat.</td>
          <td>Saat ingin mengaudit harga termurah absolut.</td>
        </tr>
        <tr>
          <td><strong>3. Seimbang</strong><br/><span class="muted">(Default)</span></td>
          <td>Bobot 50% biaya / 50% deviasi target. Kompromi seimbang antara efisiensi biaya dan kualitas gizi.</td>
          <td>Pemakaian umum sehari-hari untuk sebagian besar peternakan unggas maupun ruminansia.</td>
          <td>Saat riset laboratorium ketat atau pemangkasan biaya ekstrem.</td>
        </tr>
        <tr>
          <td><strong>4. Presisi</strong><br/><span class="muted">(Precision)</span></td>
          <td>Bobot 20% biaya / 80% deviasi target. Akurasi gizi menjadi prioritas utama di atas penghematan harga.</td>
          <td>Fase kritis (pre-starter, indukan, sapi perah puncak laktasi) yang sensitif selisih gizi.</td>
          <td>Saat anggaran bahan baku sangat terbatas.</td>
        </tr>
        <tr>
          <td><strong>5. Presisi Tinggi</strong><br/><span class="muted">(Chebyshev)</span></td>
          <td>Minimasi deviasi terbesar (<em>Chebyshev minimax</em>) ke midpoint target, nyaris mengabaikan harga bahan.</td>
          <td>Riset akademik, uji coba pakan lab, atau formulasi target 1 angka tanpa kompromi gizi.</td>
          <td>Jangan dipakai untuk mencari harga pakan termurah komersial.</td>
        </tr>
      </tbody>
    </table>

    <div class="info-box green">
      <div class="box-title">Tips Pemilihan Mode Optimal</div>
      <p>
        Mulailah dari <strong>Mode 1 (Hemat)</strong> untuk mengetahui batas bawah biaya ransum Anda, lalu bandingkan dengan
        <strong>Mode 3 (Seimbang)</strong>. Jika selisih biayanya kecil (mis. Rp 50-150/kg) tetapi profil nutrisinya jauh lebih aman,
        Mode 3 biasanya memberikan keseimbangan performa ternak dan keuntungan usaha terbaik.
      </p>
    </div>`,
  ),

  // ================= PAGE 7: BAB 3.1 & 3.2 =================
  pageFrame(
    7,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 3</div>
      <h2>Panduan Lengkap Seluruh Elemen UI, Min/Max &amp; Hasil</h2>
    </div>

    <h3>3.1 Contoh Nyata: Apa Itu <code>Inklusi %</code>, <code>Min/Max %</code>, dan <code>Anti-Nol</code>?</h3>
    <div class="info-box green">
      <div class="box-title">Penjelasan &amp; Contoh Hitungan Praktis Inklusi % vs Min/Max %</div>
      <p>
        <strong>Arti <code>Inklusi %</code>:</strong> Persentase porsi setiap bahan pakan dalam <strong>100% total ransum</strong>
        hasil perhitungan otomatis solver. Jumlah seluruh kolom <code>Inklusi %</code> selalu tepat <strong>100,00%</strong>.
      </p>
      <p>
        <strong>Contoh Hitungan:</strong> Untuk membuat <strong>100 kg</strong> pakan Broiler Starter, solver menghasilkan:
        <code>Jagung Giling 50,00%</code> + <code>Bungkil Kedelai 35,00%</code> + <code>Dedak Padi 10,00%</code> +
        <code>Minyak/Mineral/Premiks 5,00%</code>. Artinya untuk 1 adukan 100 kg, operator menimbang <strong>50 kg Jagung + 35 kg SBM + 10 kg Dedak + 5 kg lainnya</strong>.
        Jika skala adukan diubah ke <strong>500 kg</strong>, semua berat otomatis dikalikan 5.
      </p>
      <ul class="clean-list tight">
        <li><strong><code>Min %</code> (Batas Minimal):</strong> Memaksa bahan masuk minimal sekian persen (mis. Premiks <code>Min 0,5%</code>, Garam <code>Min 0,25%</code>, atau menghabiskan stok wajib pakai). <em>Hati-hati:</em> total semua <code>Min %</code> tidak boleh &gt; 100%.</li>
        <li><strong><code>Max %</code> (Batas Maksimal):</strong> Membatasi pemakaian tertinggi demi palatabilitas/antinutrisi (mis. Dedak Padi <code>Max 15%</code>, Molases <code>Max 8%</code>, Urea <code>Max 1%</code>). <em>Hati-hati:</em> total semua <code>Max %</code> tidak boleh &lt; 100%.</li>
        <li><strong><code>Anti-Nol</code>:</strong> Mencegah bahan makro terpilih dalam porsi terlalu kecil untuk ditimbang (mis. 0,1%). Otomatis hanya berlaku bagi bahan makro agar mineral/premix tidak terpaksa masuk berlebihan.</li>
      </ul>
    </div>

    <h3>3.2 Elemen Toolbar Formulasi &amp; Kalkulator Dinamis Sapi</h3>
    <table class="data-table compact">
      <thead>
        <tr><th style="width:24%">Elemen UI</th><th style="width:38%">Fungsi &amp; Arti</th><th>Cara Menggunakan / Catatan Praktis</th></tr>
      </thead>
      <tbody>
        <tr><td><strong>Standar Ternak &amp; Fase</strong></td><td>Memilih kelompok komoditas (Ayam Pedaging, Petelur, Sapi Potong, Sapi Perah, Lainnya) &amp; profilnya.</td><td>Memilih standar ruminansia otomatis beralih ke basis <code>BK</code> dan mengaktifkan bahan starter yang sesuai.</td></tr>
        <tr><td><strong>BB, PBBH, Susu, Lemak, Kering</strong></td><td>Input dinamis sapi: Bobot Badan (<code>kg</code>), Pertambahan Bobot (<code>kg/hr</code>), Susu (<code>L</code>), Lemak (<code>%</code>), &amp; Kering Kandang.</td><td>Setiap angka diubah, target <code>CP</code>, <code>TDN</code>, <code>EE</code>, <code>CF</code>, <code>Ca</code>, <code>P</code>, <code>FCM 4%</code> &amp; <code>DMI</code> terkalibrasi otomatis via Kearl 82 / NRC 88.</td></tr>
        <tr><td><strong>Sakelar <code>As-Fed</code> vs <code>BK</code></strong></td><td>Menentukan apakah target &amp; perhitungan dievaluasi berdasarkan berat segar atau bahan kering bebas air.</td><td>Gunakan <code>As-Fed</code> untuk pakan kering unggas; gunakan <code>BK (DM)</code> untuk sapi/kambing dengan hijauan basah.</td></tr>
        <tr><td><strong>Toleransi Target</strong></td><td>Mengizinkan relaksasi lembut L1 jika target terlalu ketat agar solusi terdekat tetap keluar.</td><td>Aman dipakai saat darurat bahan terbatas; serat kasar (<code>cf</code>) tetap dikunci keras <code>&lt;= max * 1.15</code>.</td></tr>
        <tr><td><strong>Biaya/kg &amp; Status</strong></td><td>Menampilkan harga pokok per kg, total biaya batch, serta status <code>Optimal</code> / <code>Mendekati Target</code> / <code>Formula Tidak Ditemukan</code>.</td><td>Jika <code>Formula Tidak Ditemukan</code>, cek banner merah diagnostik (IIS) di panel Hasil atau longgarkan batas.</td></tr>
      </tbody>
    </table>`,
  ),

  // ================= PAGE 8: BAB 3.3 & 3.4 (MOISTURE DISCLAIMER) =================
  pageFrame(
    8,
    TOTAL_PAGES,
    `
    <h3>3.3 Tabel Bahan Pakan, Panel Target Nutrien &amp; Panel Hasil</h3>
    <table class="data-table compact">
      <thead>
        <tr><th style="width:24%">Elemen UI</th><th>Fungsi, Arti &amp; Perilaku Lengkap</th></tr>
      </thead>
      <tbody>
        <tr><td><strong>Pakan Digunakan vs Semua Bahan</strong></td><td>Tabel atas berisi bahan yang dicentang aktif dan masuk ke solver. Panel bawah memuat 344+ katalog bahan; mencentang bahan di bawah memindahkannya ke tabel aktif.</td></tr>
        <tr><td><strong>Edit Harga/kg, BK % &amp; Paste TSV</strong></td><td>Semua angka dapat dikosongkan lalu diketik desimal (koma <code>,</code> atau titik <code>.</code>) hingga presisi <code>0,00x</code>. Mendukung copy-paste multi-sel langsung dari Excel/Google Sheets.</td></tr>
        <tr><td><strong>Tampilan Kolom &amp; Popover <code>Kolom</code></strong></td><td><code>Dasar</code> tampil ringkas; <code>Standar</code> menampilkan BK % &amp; Min/Max; <code>Lanjutan</code> membuka Asam Amino (<code>SID Lys</code>, <code>Met</code>), <code>AvP</code>, <code>NDF</code>, <code>BETN</code>, Elektrolit &amp; ANF.</td></tr>
        <tr><td><strong>Target Nutrien: <code>Rentang</code> vs <code>1 Angka</code></strong></td><td><code>Rentang</code> memakai batas Min-Max; <code>1 Angka</code> menargetkan satu nilai pendekatan ideal (khusus SK dijaga <code>&lt;= target</code>). Dilengkapi tombol <code>0,00</code>, <code>Rincian Hitung</code>, lencana <code>Ref. Literatur</code> (EE/CF), rasio <code>Ca:P</code>, <code>+ Kustom</code>, dan Saran Bahan Indonesia.</td></tr>
        <tr><td><strong>Batch Mixer &amp; Konsumsi Harian</strong></td><td>Menghitung takaran timbang otomatis untuk skala <code>50 / 100 / 500 / 1.000 kg</code> atau kustom dengan presisi 2 desimal, dilengkapi kartu <strong>Konsumsi BK/Hari</strong> &amp; <strong>Konsumsi Segar (As-Fed)/Hari</strong> serta sakelar Mode Operator.</td></tr>
        <tr><td><strong>Grafik, Harga Bayangan &amp; What-If</strong></td><td>Sub-tab di panel Hasil untuk melihat komposisi visual, porsi biaya (%), sensitivitas ekonomi per 1 kg ransum, serta simulasi kunci porsi bahan secara instan.</td></tr>
      </tbody>
    </table>

    <h3>3.4 Catatan Penting Lapangan: Variasi Bahan &amp; Kadar Air (Bahan Kering)</h3>
    <div class="info-box amber">
      <div class="box-title">Mengapa Hasil Lapangan Bisa Sedikit Berbeda dari Angka Tabel?</div>
      <p>
        Mulai v1.0.0, OpenFormu menyertakan <strong>Catatan Lapangan</strong> baik di panel Hasil maupun di dokumen PDF ekspor.
        Perlu dipahami bahwa seluruh perhitungan formulasi berbasis tabel komposisi bahan merupakan <strong>estimasi ilmiah</strong>:
      </p>
      <ul class="clean-list tight">
        <li><strong>Variasi Alami Bahan (+/- 0,5%):</strong> Kadar protein, energi, dan mineral tanaman dapat sedikit berbeda tergantung varietas, kesuburan tanah, musim, dan umur panen.</li>
        <li><strong>Faktor Paling Berpengaruh - KADAR AIR (Bahan Kering):</strong> Peternak umumnya tidak mengukur kadar air bahan segar secara langsung saat menimbang. Padahal perubahan kadar air hijauan segar (mis. rumput gajah saat musim hujan BK 16% vs kemarau BK 23%) atau ampas tahu dapat menggeser keseimbangan porsi Bahan Kering secara drastis dibanding variasi nutrien lainnya.</li>
        <li><strong>Langkah Praktis:</strong> Lakukan pelayuan hijauan secara konsisten (mis. 6-12 jam sebelum dicacah) dan perbarui angka <code>BK %</code> bahan di tabel jika kondisi bahan jauh lebih basah/kering dari biasanya.</li>
      </ul>
    </div>`,
  ),

  // ================= PAGE 9: BAB 4.1 & 4.2 =================
  pageFrame(
    9,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 4 - PANDUAN KEPUTUSAN PRAKTIS</div>
      <h2>Fitur Lanjutan (Advance): Kapan Efektif &amp; Tidak Efektif</h2>
    </div>
    <p>
      Fitur lanjutan di menu <strong>Modul Lanjutan</strong>, tab <strong>Hasil (Harga Bayangan / What-If)</strong>, dan dialog
      <strong>Pengaturan Presisi LP</strong> dirancang untuk skenario khusus. Mengaktifkan semuanya tanpa kebutuhan justru bisa
      memperlambat kerja atau memicu formula gagal (<code>infeasible</code>).
    </p>

    <div class="feature-card">
      <div class="fc-head"><h4>4.1 Harga Bayangan (Shadow Price), Rentang Harga Aman &amp; Peta Tangga Harga</h4><span class="pill">Tab Hasil -&gt; Harga Bayangan</span></div>
      <p class="fc-desc">
        <strong>Apa Fungsinya (Berbasis per 1 kg Campuran Ransum):</strong> Menampilkan (a) <strong>Shadow Price</strong> kendala nutrien
        (perubahan biaya Rp/kg ransum jika batas nutrien digeser 1 unit), (b) <strong>Rentang Harga Aman</strong> (selama harga pasar bahan terpilih
        di dalam rentang ini, komposisi tidak perlu diubah; label <em>Tanpa batas atas</em> berarti bahan wajib ada tanpa pengganti setara),
        (c) <strong>Harga Impas</strong> bahan yang belum dipakai (0%), dan (d) <strong>Peta Tangga Harga Beli</strong>. Mulai v1.0.0, seluruh nilai
        dievaluasi pada basis biaya murni Mode 1 agar angka Rupiah akurat di semua mode.
      </p>
      <div class="two-col">
        <div class="do-box">
          <strong>Efektif Digunakan Saat:</strong>
          <ul>
            <li>Negosiasi harga pemasok untuk tahu harga batas impas bahan alternatif (mis. kapan Bungkil Kopra layak menggantikan SBM).</li>
            <li>Mengaudit nutrien mana yang paling mahal biayanya agar targetnya dapat ditinjau ulang.</li>
          </ul>
        </div>
        <div class="dont-box">
          <strong>Tidak Efektif / Hindari Saat:</strong>
          <ul>
            <li>Status formula masih <code>Formula Tidak Ditemukan</code> (tidak ada basis optimal valid).</li>
            <li>Terlalu banyak batas kunci manual sehingga tidak ada ruang substitusi antar bahan.</li>
          </ul>
        </div>
      </div>
    </div>

    <div class="feature-card">
      <div class="fc-head"><h4>4.2 Simulasi What-If (Manual Lock &amp; Tukar Bahan Cepat)</h4><span class="pill">Tab Hasil -&gt; What-If</span></div>
      <p class="fc-desc">
        <strong>Apa Fungsinya:</strong> Mengunci persentase bahan tertentu (misal mengunci Dedak <code>15%</code> atau Jagung <code>45%</code>)
        lalu memaksa solver menghitung ulang sisa bahan lainnya secara otomatis untuk melihat dampak biaya dan kecukupan gizi.
      </p>
      <div class="two-col">
        <div class="do-box">
          <strong>Efektif Digunakan Saat:</strong>
          <ul>
            <li>Menghabiskan stok gudang yang menumpuk atau menguji substitusi bahan sebelum produksi massal.</li>
            <li>Mencari kompromi praktis lapangan antara resep teoretis dan ketersediaan fisik di kandang.</li>
          </ul>
        </div>
        <div class="dont-box">
          <strong>Tidak Efektif / Hindari Saat:</strong>
          <ul>
            <li>Mengunci terlalu banyak bahan hingga total kunci mendekati/melebihi <code>100%</code>.</li>
            <li>Mengunci bahan rendah gizi terlalu tinggi sehingga target energi/protein mustahil tercapai.</li>
          </ul>
        </div>
      </div>
    </div>`,
  ),

  // ================= PAGE 10: BAB 4.3, 4.4 & 4.5 =================
  pageFrame(
    10,
    TOTAL_PAGES,
    `
    <div class="feature-card">
      <div class="fc-head"><h4>4.3 Mode Lanjutan (AA, SID Lys, AvP, NDF, BETN) &amp; Nutrien Kustom</h4><span class="pill">Kolom Lanjutan &amp; Pengaturan</span></div>
      <p class="fc-desc">
        <strong>Apa Fungsinya:</strong> Membuka kendala &amp; kolom nutrisi mendalam: Asam Amino total &amp; tercerna (<code>SID Lys</code>),
        Fosfor tersedia (<code>AvP</code>), Serat <code>NDF/ADF</code>, <code>BETN</code>, Elektrolit (<code>Na/K/Cl/S</code>), <code>ANF</code>, serta nutrien kustom pengguna (<code>+ Kustom</code>).
      </p>
      <div class="two-col">
        <div class="do-box">
          <strong>Efektif Digunakan Saat:</strong>
          <ul>
            <li>Formulasi unggas komersial padat nutrisi (Broiler/Layer modern) yang memakai asam amino sintetis &amp; data lab SID/AvP lengkap.</li>
            <li>Memantau batas toksin/ANF atau parameter khusus riset via Nutrien Kustom.</li>
          </ul>
        </div>
        <div class="dont-box">
          <strong>Tidak Efektif / Hindari Saat:</strong>
          <ul>
            <li>Banyak bahan lokal belum punya nilai <code>SID Lys</code> / <code>AvP</code> (memicu <code>ADVANCE_NULL_DATA</code>).</li>
            <li>Formulasi sapi rakyat berbasis hijauan dasar (mode Dasar/Standar jauh lebih cepat &amp; tepat).</li>
          </ul>
        </div>
      </div>
    </div>

    <div class="feature-card">
      <div class="fc-head"><h4>4.4 Optimasi Fraksional (Biaya per Energi / Nutrien) &amp; dEB/DCAD</h4><span class="pill">Pengaturan Presisi LP (PR-03)</span></div>
      <p class="fc-desc">
        <strong>Apa Fungsinya:</strong> Mengubah tujuan dari biaya termurah per kg pakan menjadi biaya termurah per unit nutrisi
        (mis. <code>Rp / Mcal ME</code>) via iterasi Dinkelbach. Turunan <code>dEB / DCAD</code> menghitung keseimbangan elektrolit otomatis.
      </p>
      <div class="two-col">
        <div class="do-box">
          <strong>Efektif Digunakan Saat:</strong>
          <ul>
            <li>Meracik pakan unggas <em>ad libitum</em> dengan rentang energi lebar untuk mengejar efisiensi FCR per ekor.</li>
          </ul>
        </div>
        <div class="dont-box">
          <strong>Tidak Efektif / Hindari Saat:</strong>
          <ul>
            <li>Rentang nutrien penyebut dikunci sempit (<code>Min ~ Max</code>) atau ransum sapi dengan jatah BK tetap.</li>
          </ul>
        </div>
      </div>
    </div>

    <div class="feature-card">
      <div class="fc-head"><h4>4.5 Formulasi Stokastik SLP (Varians Bahan &amp; Kurva Cantelli)</h4><span class="pill">Pengaturan Presisi LP (PR-04)</span></div>
      <p class="fc-desc">
        <strong>Apa Fungsinya:</strong> Memperhitungkan fluktuasi kualitas bahan antar kiriman (<code>sigma</code> pada Detail Bahan) agar peluang
        terpenuhinya gizi mencapai <code>90%-99%</code> menggunakan kuantil Gaussian atau batas bebas-distribusi Cantelli via SLP Munford.
      </p>
      <div class="two-col">
        <div class="do-box">
          <strong>Efektif Digunakan Saat:</strong>
          <ul>
            <li>Bahan baku berasal dari banyak pemasok dengan variasi protein/air tinggi dan Anda punya data <code>sigma</code> uji lab.</li>
            <li>Menjamin keamanan mutu pakan komersial terhadap risiko gizi di bawah standar.</li>
          </ul>
        </div>
        <div class="dont-box">
          <strong>Tidak Efektif / Hindari Saat:</strong>
          <ul>
            <li>Nilai <code>sigma</code> bahan masih 0, atau memakai batas 99% Cantelli di banyak nutrien sekaligus (biaya melonjak/gagal).</li>
          </ul>
        </div>
      </div>
    </div>`,
  ),

  // ================= PAGE 11: BAB 4.6 & 4.7 =================
  pageFrame(
    11,
    TOTAL_PAGES,
    `
    <div class="feature-card">
      <div class="fc-head"><h4>4.6 Matriks Multi-Enzim Sub-Aditif &amp; Evaluator Biologis Rumen</h4><span class="pill">Presisi LP &amp; Hasil Ruminansia (PR-05)</span></div>
      <p class="fc-desc">
        <strong>Apa Fungsinya:</strong> <em>Multi-Enzim</em> menambahkan kontribusi pelepasan nutrien dari <code>Fitase</code>, <code>Xilanase</code>,
        dan <code>Protease</code> yang dibatasi substrat (<code>phytateP</code>), Retensi Termal peleting (<code>50%-100%</code>), serta plafon anti hitung ganda.
        <em>Evaluator Rumen</em> menghitung <code>peuNDF240</code>, laju alir <code>kp</code>, protein mikroba <code>MCP</code>, metana <code>eCH4</code>, dan risiko asidosis (CNCPS/NASEM).
      </p>
      <div class="two-col">
        <div class="do-box">
          <strong>Efektif Digunakan Saat:</strong>
          <ul>
            <li><strong>Multi-Enzim:</strong> Pada pakan unggas yang benar-benar mencampur enzim fisik di mixer dengan retensi termal terkalibrasi.</li>
            <li><strong>Evaluator Rumen:</strong> Pada seluruh formulasi sapi, kambing, domba &amp; kerbau untuk mencegah asidosis rumen.</li>
          </ul>
        </div>
        <div class="dont-box">
          <strong>Tidak Efektif / Hindari Saat:</strong>
          <ul>
            <li><strong>Multi-Enzim:</strong> Diaktifkan di aplikasi tapi tidak dicampur fisik ke pakan (risiko defisiensi P/Ca!), atau dipakai pada sapi dewasa.</li>
            <li><strong>Evaluator Rumen:</strong> Tidak berlaku pada unggas murni tanpa hijauan.</li>
          </ul>
        </div>
      </div>
    </div>

    <div class="feature-card">
      <div class="fc-head"><h4>4.7 Diagnostik Konflik (Minimal IIS) &amp; Toleransi Target (Plafon cf +15%)</h4><span class="pill">Diagnostik &amp; Toolbar (PR-01)</span></div>
      <p class="fc-desc">
        <strong>Apa Fungsinya:</strong> Saat formulasi gagal, algoritma <em>Chinneck Deletion Filter</em> (<code>Minimal IIS</code>) mengisolasi
        himpunan terkecil kendala yang bentrok. Sakelar <code>Toleransi Target</code> melonggarkan batas secara bertingkat (Tier 1-3)
        sambil mengunci batas keras serat kasar <code>cf &lt;= max * 1.15</code>.
      </p>
      <div class="two-col">
        <div class="do-box">
          <strong>Efektif Digunakan Saat:</strong>
          <ul>
            <li>Status <code>Formula Tidak Ditemukan</code>: baca daftar IIS untuk tahu persis nutrien atau batas Min/Max pemicu bentrok.</li>
            <li>Kondisi bahan darurat di lapangan agar peternak tetap mendapat racikan terdekat yang aman dicerna.</li>
          </ul>
        </div>
        <div class="dont-box">
          <strong>Tidak Efektif / Hindari Saat:</strong>
          <ul>
            <li>Produksi pakan komersial yang wajib mematuhi batas baku mutu ketat (matikan <code>Toleransi Target</code> agar pelanggaran langsung terlihat).</li>
          </ul>
        </div>
      </div>
    </div>`,
  ),

  // ================= PAGE 12: BAB 5 (GITHUB SYNC SVG + CUSTOM + EXPORT) =================
  pageFrame(
    12,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">BAB 5 - EKOSISTEM v1.0.0</div>
      <h2>Database Bahan Custom, Update GitHub &amp; Ekspor Profesional</h2>
    </div>

    <h3>5.1 Diagram Ekosistem Update Database via GitHub (Tanpa Backend / Hosting)</h3>
    <p>
      OpenFormu tidak memerlukan server database atau hosting berbayar. Katalog bahan resmi disimpan sebagai file JSON statis di GitHub
      dan diperbarui otomatis lewat GitHub Actions, sehingga aplikasi tetap <strong>100% offline-first</strong>:
    </p>

    <div class="diagram-card">
      <svg viewBox="0 0 740 132" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="Segoe UI, system-ui, sans-serif">
        <defs>
          <marker id="a5" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#0F3D3E"/>
          </marker>
        </defs>
        <rect x="8" y="16" width="162" height="98" rx="8" fill="#F8FAFC" stroke="#64748B" stroke-width="1.2"/>
        <text x="89" y="34" font-size="8.8" font-weight="700" fill="#0F172A" text-anchor="middle">1. Maintainer (Web GitHub)</text>
        <text x="89" y="50" font-size="7.8" fill="#334155" text-anchor="middle">Edit 1 baris di file:</text>
        <text x="89" y="64" font-size="8" font-weight="700" fill="#0F3D3E" text-anchor="middle">catalog-source/additions.csv</text>
        <text x="89" y="80" font-size="7.6" fill="#64748B" text-anchor="middle">(atau ubah link Trakteer di</text>
        <text x="89" y="92" font-size="7.6" fill="#64748B" text-anchor="middle">support.html &amp; manifest.json)</text>

        <line x1="170" y1="65" x2="192" y2="65" stroke="#0F3D3E" stroke-width="1.5" marker-end="url(#a5)"/>

        <rect x="194" y="16" width="164" height="98" rx="8" fill="#0F172A" stroke="#334155" stroke-width="1.2"/>
        <text x="276" y="34" font-size="8.8" font-weight="700" fill="#BEF264" text-anchor="middle">2. GitHub Actions Otomatis</text>
        <text x="276" y="50" font-size="7.8" fill="#E2E8F0" text-anchor="middle">sync-catalog.yml menjalankan</text>
        <text x="276" y="64" font-size="8" font-weight="700" fill="#FFFFFF" text-anchor="middle">scripts/build-catalog.mjs</text>
        <text x="276" y="80" font-size="7.6" fill="#94A3B8" text-anchor="middle">Validasi skema, cek IFN,</text>
        <text x="276" y="92" font-size="7.6" fill="#94A3B8" text-anchor="middle">publish JSON ke GitHub Pages</text>

        <line x1="358" y1="65" x2="380" y2="65" stroke="#0F3D3E" stroke-width="1.5" marker-end="url(#a5)"/>

        <rect x="382" y="16" width="164" height="98" rx="8" fill="#ECFDF5" stroke="#10B981" stroke-width="1.2"/>
        <text x="464" y="34" font-size="8.8" font-weight="700" fill="#065F46" text-anchor="middle">3. Tombol Update Database</text>
        <text x="464" y="50" font-size="7.8" fill="#047857" text-anchor="middle">User (opsional saat online)</text>
        <text x="464" y="64" font-size="7.8" fill="#047857" text-anchor="middle">klik Update Database di</text>
        <text x="464" y="78" font-size="7.8" fill="#047857" text-anchor="middle">sebelah Tambah Bahan</text>
        <text x="464" y="94" font-size="7.5" fill="#065F46" text-anchor="middle">(Offline tetap jalan 100%)</text>

        <line x1="546" y1="65" x2="568" y2="65" stroke="#0F3D3E" stroke-width="1.5" marker-end="url(#a5)"/>

        <rect x="570" y="16" width="162" height="98" rx="8" fill="#FEFCE8" stroke="#F59E0B" stroke-width="1.3"/>
        <text x="651" y="34" font-size="8.8" font-weight="700" fill="#92400E" text-anchor="middle">4. Merge Non-Destruktif</text>
        <text x="651" y="50" font-size="7.8" fill="#78350F" text-anchor="middle">+ Tambah bahan resmi baru</text>
        <text x="651" y="64" font-size="7.8" fill="#78350F" text-anchor="middle">✓ Bahan Custom (kuning)</text>
        <text x="651" y="78" font-size="7.8" fill="#78350F" text-anchor="middle">  TIDAK PERNAH DIHAPUS</text>
        <text x="651" y="94" font-size="7.6" fill="#78350F" text-anchor="middle">✓ Harga lokal user aman</text>
      </svg>
    </div>

    <h3>5.2 Bahan Custom (Highlight Kuning) &amp; Pembaruan Link Trakteer</h3>
    <ul class="clean-list">
      <li><strong>Bahan Custom:</strong> Setiap bahan yang ditambah manual via <code>Tambah Bahan</code> otomatis mendapat latar <strong>highlight kuning</strong>, lencana <code>Custom</code>, dan filter tab khusus <strong>Bahan Custom</strong>, sambil tetap dikelompokkan dalam kelas bahan pakannya (Kelas 1-8).</li>
      <li><strong>Update Link Trakteer (<code>Traktir cendol kreator</code>):</strong> Tombol dukungan mengarah ke <code>public/support.html</code> (redirect GitHub Pages) &amp; membaca <code>supportUrl</code> dari <code>manifest.json</code>. Mengubah URL di GitHub langsung memperbarui tujuan seluruh APK/EXE lama tanpa perlu rilis ulang.</li>
    </ul>

    <h3>5.3 Ekspor Laporan PDF Profesional Berlogo, Excel 4-Sheet &amp; Optimasi Android</h3>
    <ul class="clean-list">
      <li><strong>PDF Laporan Formulasi &amp; Lembar Timbang Gudang:</strong> Kini menyertakan <strong>logo resmi OpenFormu tertanam di kop surat</strong>, 4 kartu KPI eksekutif (Biaya/kg, Total Batch, Konsumsi Harian, Status &amp; Basis), tabel penimbangan presisi &amp; bulat, profil nutrien, catatan kadar air lapangan, dan 3 kolom pengesahan.</li>
      <li><strong>Excel <code>.xlsx</code> 4-Sheet &amp; <code>.feed.json</code>:</strong> Menyediakan workbook 4 lembar kerja lengkap termasuk matriks 25 nutrien seluruh bahan dan transfer resep portabel.</li>
      <li><strong>Penyempurnaan Android v1.0.0:</strong> Seluruh dialog di-portal ke lapisan teratas agar tidak pernah tertindih header, serta mode lanskap Android otomatis menyembunyikan header logo saat di-scroll ke bawah agar menyisakan tab <code>Bahan | Target | Hasil</code> di paling atas.</li>
    </ul>`,
  ),

  // ================= PAGE 13: LAMPIRAN =================
  pageFrame(
    13,
    TOTAL_PAGES,
    `
    <div class="chapter-banner">
      <div class="ch-eyebrow">LAMPIRAN REFERENSI CEPAT</div>
      <h2>Matriks Keputusan: Situasi Lapangan -&gt; Fitur yang Tepat</h2>
    </div>

    <table class="data-table">
      <thead>
        <tr><th style="width:27%">Situasi / Tujuan di Lapangan</th><th style="width:37%">Fitur yang Disarankan</th><th>Yang Sebaiknya Dihindari / Dimatikan</th></tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Racikan harian peternak mandiri (hemat &amp; praktis)</strong></td>
          <td>Mode <code>1. Hemat</code> atau <code>3. Seimbang</code>, Kolom <code>Dasar/Standar</code>, Batch Mixer 2 desimal.</td>
          <td>Matikan Stokastik SLP, Fraksional, dan Multi-Enzim bila tidak ada data lab <code>sigma</code> atau enzim fisik.</td>
        </tr>
        <tr>
          <td><strong>Sapi perah laktasi / penggemukan sapi potong</strong></td>
          <td>Basis <code>BK (DM)</code>, Kalkulator Dinamis BB / Susu / PBBH, cek lencana <code>Ref. Literatur</code> EE/CF &amp; Evaluator Rumen.</td>
          <td>Jangan pakai basis <code>As-Fed</code> saat mencampur hijauan basah dengan konsentrat kering.</td>
        </tr>
        <tr>
          <td><strong>Pemasok menawarkan bahan baru (CGM / DDGS / Kopra)</strong></td>
          <td>Tab <code>Harga Bayangan</code> (cek Harga Impas &amp; Peta Tangga Harga Beli per 1 kg ransum).</td>
          <td>Jangan menilai kelayakan bahan hanya dari harga/kg mentah tanpa melihat nilai nutrisinya.</td>
        </tr>
        <tr>
          <td><strong>Stok bahan menumpuk di gudang</strong></td>
          <td>Tab <code>What-If</code> (kunci porsi bahan tersebut lalu amati kenaikan biaya &amp; status nutrien).</td>
          <td>Jangan mengunci terlalu banyak bahan sekaligus agar solver masih punya derajat kebebasan.</td>
        </tr>
        <tr>
          <td><strong>Pabrik pakan komersial / unggas fase starter</strong></td>
          <td>Kolom <code>Lanjutan</code> (<code>SID Lys</code>, <code>AvP</code>), Multi-Enzim (jika pakai fisik + retensi termal), Stokastik <code>95%</code>.</td>
          <td>Jangan aktifkan <code>Toleransi Target</code> untuk sertifikasi mutu ketat; waspadai nilai <code>N/A</code>.</td>
        </tr>
        <tr>
          <td><strong>Status <code>Formula Tidak Ditemukan</code> (Infeasible)</strong></td>
          <td>Baca <code>Minimal IIS</code> pada banner diagnostik, cek bahan aktif &amp; tombol <code>Saran Bahan Indonesia</code>.</td>
          <td>Jangan langsung memaksa <code>Toleransi Target</code> sebelum mengecek salah ketik <code>Min &gt; Max</code>.</td>
        </tr>
      </tbody>
    </table>

    <div class="info-box green">
      <div class="box-title">Checklist Praktis Pencampuran di Kandang &amp; Gudang</div>
      <ul class="clean-list tight">
        <li><strong>1. Cek Kadar Air Bahan Segar:</strong> Pelayuan hijauan konsisten menjaga bobot Bahan Kering tetap akurat sesuai formula.</li>
        <li><strong>2. Pencampuran Bertahap (Pre-Mix):</strong> Bahan mikro (&lt; 2%: premiks, mineral, garam, asam amino) wajib dicampur dengan sedikit dedak/jagung dulu sebelum masuk mixer utama.</li>
        <li><strong>3. Cetak Lembar Timbang Gudang:</strong> Gunakan mode <code>Lembar Timbang Gudang</code> agar operator fokus pada berat kg tanpa terganggu kolom harga.</li>
        <li><strong>4. Sinkron Katalog Berkala:</strong> Saat terhubung Wi-Fi, tekan <code>Update Database</code> di menu Database untuk memperoleh bahan baru (Bahan Custom kuning Anda tetap aman).</li>
      </ul>
    </div>

    <div class="info-box blue">
      <div class="box-title">Ringkasan Pengaturan Default Lintas Perangkat (v1.0.0)</div>
      <p>
        <strong>PC / Desktop:</strong> Palet <code>Indigo Glasial</code> · Tema <strong>Gelap</strong> · Mode Antarmuka <strong>Enhanced</strong> · Performa <strong>Smooth</strong>.<br/>
        <strong>Android (APK / Mobile Web):</strong> Palet <code>Indigo Glasial</code> · Tema <strong>Terang</strong> · Mode Antarmuka <strong>Enhanced</strong> · Performa <strong>Ringan</strong> (menonaktifkan blur berat &amp; noise SVG sambil menjaga warna, modal portal, dan scroll lanskap mulus).
      </p>
    </div>`,
  ),
];

const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="UTF-8" />
<title>OpenFormu v1.0.0 - Booklet Panduan Lengkap</title>
<style>
  @page { size: A4 portrait; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body {
    margin: 0; padding: 0;
    font-family: "Plus Jakarta Sans", "Segoe UI", system-ui, -apple-system, sans-serif;
    color: #0F172A; background: #FFFFFF; font-size: 9.4pt; line-height: 1.48;
  }
  .page {
    width: 210mm; height: 297mm; position: relative; overflow: hidden;
    page-break-after: always; break-after: page;
    display: flex; flex-direction: column;
  }
  .page:last-child { page-break-after: auto; break-after: auto; }

  /* COVER PAGE */
  .cover-page {
    background: radial-gradient(circle at 82% 18%, rgba(56, 78, 178, 0.35), transparent 48%),
                radial-gradient(circle at 22% 88%, rgba(16, 185, 129, 0.28), transparent 52%),
                linear-gradient(160deg, #0D1426 0%, #111C33 52%, #0B2627 100%);
    color: #F8FAFC; padding: 18mm 18mm 14mm 18mm; justify-content: space-between;
  }
  .cover-top { display: flex; align-items: center; justify-content: space-between; }
  .cover-brand { display: flex; align-items: center; gap: 12px; }
  .cover-logo { width: 48px; height: 48px; border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,0.4); }
  .cover-wordmark { font-size: 21pt; font-weight: 800; letter-spacing: -0.03em; color: #FFFFFF; line-height: 1.05; }
  .cover-wordmark span { color: #BEF264; }
  .cover-sub { font-size: 8.5pt; color: #94A3B8; margin-top: 2px; }
  .cover-pill {
    padding: 5px 14px; border-radius: 999px; border: 1px solid rgba(190, 242, 100, 0.55);
    background: rgba(190, 242, 100, 0.12); color: #BEF264; font-size: 8.5pt; font-weight: 700;
  }
  .cover-divider { height: 1px; background: rgba(148, 163, 184, 0.25); margin: 14px 0 22px 0; }
  .cover-hero { flex: 1; display: flex; flex-direction: column; justify-content: center; }
  .cover-eyebrow {
    font-size: 8.2pt; font-weight: 700; letter-spacing: 0.16em; color: #93C5FD; margin-bottom: 10px;
  }
  .cover-hero h1 {
    margin: 0 0 14px 0; font-size: 29pt; font-weight: 800; line-height: 1.13; letter-spacing: -0.025em; color: #FFFFFF;
  }
  .cover-lead { font-size: 10.2pt; line-height: 1.58; color: #CBD5E1; max-width: 96%; margin: 0 0 24px 0; }
  .cover-lead strong { color: #FFFFFF; }
  .cover-metrics { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
  .metric-card {
    background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(148, 163, 184, 0.24);
    border-radius: 10px; padding: 13px 12px;
  }
  .metric-val { font-size: 13.5pt; font-weight: 800; color: #BEF264; line-height: 1.18; margin-bottom: 5px; }
  .metric-desc { font-size: 7.8pt; color: #CBD5E1; line-height: 1.38; }
  .cover-callout {
    background: rgba(15, 23, 42, 0.58); border: 1px solid rgba(99, 102, 241, 0.35);
    border-left: 3.5px solid #818CF8; border-radius: 10px; padding: 14px 16px;
  }
  .cover-callout-title { font-size: 9pt; font-weight: 700; color: #FFFFFF; margin-bottom: 5px; }
  .cover-callout p { margin: 0; font-size: 8.4pt; color: #CBD5E1; line-height: 1.52; }
  .cover-callout code { background: #FFFFFF; color: #0F172A; padding: 1px 5px; border-radius: 4px; font-weight: 700; font-size: 7.8pt; }
  .cover-footer {
    display: flex; justify-content: space-between; font-size: 7.8pt; color: #94A3B8;
    border-top: 1px solid rgba(148, 163, 184, 0.2); padding-top: 10px;
  }

  /* INNER PAGES CHROME */
  .run-head {
    display: flex; justify-content: space-between; padding: 10mm 16mm 3mm 16mm;
    font-size: 7.6pt; color: #64748B; border-bottom: 1px solid #E2E8F0;
  }
  .page-body { flex: 1; padding: 6mm 16mm 4mm 16mm; }
  .run-foot {
    display: flex; justify-content: space-between; padding: 3mm 16mm 9mm 16mm;
    font-size: 7.6pt; color: #64748B; border-top: 1px solid #E2E8F0;
  }
  .run-foot strong { color: #0F172A; }

  /* CHAPTER BANNER */
  .chapter-banner {
    background: linear-gradient(120deg, #0F172A 0%, #1E293B 100%);
    border-left: 4px solid #818CF8; border-radius: 10px;
    padding: 12px 16px; margin-bottom: 14px; color: #FFFFFF;
  }
  .ch-eyebrow { font-size: 7.4pt; font-weight: 800; letter-spacing: 0.1em; color: #BEF264; margin-bottom: 3px; }
  .chapter-banner h2 { margin: 0; font-size: 14.5pt; font-weight: 800; letter-spacing: -0.015em; }

  h3 {
    margin: 12px 0 6px 0; font-size: 10.6pt; font-weight: 800; color: #0F172A;
    border-bottom: 1px solid #E2E8F0; padding-bottom: 3px;
  }
  p { margin: 0 0 8px 0; color: #1E293B; }
  code {
    font-family: "JetBrains Mono", Consolas, monospace; font-size: 8.1pt;
    background: #F1F5F9; border: 1px solid #E2E8F0; color: #0F3D3E;
    padding: 0.5px 4px; border-radius: 4px;
  }
  .muted { color: #64748B; font-size: 8pt; font-weight: 500; }

  /* TOC */
  .toc-box {
    border: 1px solid #CBD5E1; border-radius: 10px; padding: 12px 16px;
    background: #F8FAFC; margin-bottom: 12px;
  }
  .toc-group { margin-bottom: 8px; }
  .toc-group:last-child { margin-bottom: 0; }
  .toc-main {
    display: flex; align-items: baseline; gap: 10px; font-size: 9.2pt; color: #0F172A;
    border-bottom: 1px dotted #CBD5E1; padding-bottom: 2px; margin-bottom: 3px;
  }
  .toc-main span { font-weight: 800; color: #4338CA; min-width: 56px; font-size: 8.4pt; }
  .toc-main strong { flex: 1; }
  .toc-main em { font-style: normal; font-weight: 800; color: #0F172A; }
  .toc-sub {
    display: flex; align-items: baseline; gap: 10px; font-size: 8.4pt; color: #334155;
    padding: 1.5px 0 1.5px 16px;
  }
  .toc-sub span { color: #059669; font-weight: 700; min-width: 28px; }
  .toc-sub em { margin-left: auto; font-style: normal; font-weight: 700; color: #475569; }

  /* TABLES */
  .data-table {
    width: 100%; border-collapse: collapse; margin: 6px 0 10px 0; font-size: 8.4pt;
    border: 1px solid #CBD5E1; border-radius: 6px; overflow: hidden;
  }
  .data-table th {
    background: #1E293B; color: #FFFFFF; text-align: left; padding: 6.5px 8px;
    font-weight: 700; font-size: 8.1pt;
  }
  .data-table td {
    padding: 6px 8px; border-top: 1px solid #E2E8F0; vertical-align: top; color: #1E293B;
  }
  .data-table tbody tr:nth-child(even) { background: #F8FAFC; }
  .data-table.compact td { padding: 5px 7px; font-size: 8.1pt; }

  /* LISTS */
  .clean-list { margin: 4px 0 10px 0; padding-left: 16px; }
  .clean-list li { margin-bottom: 5px; color: #1E293B; }
  .clean-list.tight li { margin-bottom: 3.5px; font-size: 8.6pt; }

  /* CALLOUTS & DIAGRAMS */
  .diagram-card {
    border: 1px solid #CBD5E1; border-radius: 10px; background: #FFFFFF;
    padding: 8px; margin: 6px 0 10px 0;
  }
  .code-box {
    background: #0F172A; color: #E2E8F0; border-radius: 8px; padding: 10px 14px;
    font-family: "JetBrains Mono", Consolas, monospace; font-size: 8pt; line-height: 1.65;
    margin: 6px 0 10px 0;
  }
  .code-box strong { color: #BEF264; }
  .info-box {
    border-radius: 9px; padding: 10px 13px; margin: 8px 0; font-size: 8.6pt;
    border: 1px solid #CBD5E1; border-left-width: 4px;
  }
  .info-box .box-title { font-weight: 800; font-size: 9pt; margin-bottom: 4px; }
  .info-box p { margin: 0 0 4px 0; }
  .info-box p:last-child { margin-bottom: 0; }
  .info-box.blue { background: #EEF2FF; border-color: #C7D2FE; border-left-color: #4F46E5; }
  .info-box.blue .box-title { color: #312E81; }
  .info-box.green { background: #ECFDF5; border-color: #A7F3D0; border-left-color: #059669; }
  .info-box.green .box-title { color: #065F46; }
  .info-box.amber { background: #FFFBEB; border-color: #FDE68A; border-left-color: #D97706; }
  .info-box.amber .box-title { color: #92400E; }
  .info-box.slate { background: #F8FAFC; border-color: #CBD5E1; border-left-color: #334155; }
  .info-box.slate .box-title { color: #0F172A; }

  /* FEATURE CARDS (BAB 4) */
  .feature-card {
    border: 1px solid #CBD5E1; border-radius: 10px; padding: 10px 12px;
    margin-bottom: 10px; background: #FFFFFF;
  }
  .fc-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 5px; }
  .fc-head h4 { margin: 0; font-size: 9.8pt; font-weight: 800; color: #0F172A; }
  .pill {
    font-size: 7.4pt; font-weight: 700; color: #4338CA; background: #EEF2FF;
    border: 1px solid #C7D2FE; border-radius: 999px; padding: 2px 9px; white-space: nowrap;
  }
  .fc-desc { font-size: 8.4pt; margin: 0 0 7px 0; color: #334155; }
  .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .do-box, .dont-box { border-radius: 7px; padding: 7px 9px; font-size: 8pt; }
  .do-box { background: #ECFDF5; border: 1px solid #A7F3D0; }
  .do-box strong { color: #065F46; display: block; margin-bottom: 3px; }
  .dont-box { background: #FEF2F2; border: 1px solid #FECACA; }
  .dont-box strong { color: #991B1B; display: block; margin-bottom: 3px; }
  .do-box ul, .dont-box ul { margin: 0; padding-left: 14px; }
  .do-box li, .dont-box li { margin-bottom: 2.5px; color: #1E293B; }
</style>
</head>
<body>
${pages.join("\n")}
</body>
</html>`;

const tmpHtml = path.join(os.tmpdir(), `openformu-booklet-v1-${Date.now()}.html`);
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

fs.rmSync(tmpHtml, { force: true });
const stat = fs.statSync(OUT_PDF);
console.log(
  `[generate-guidebook-v1] Rendered ${TOTAL_PAGES}-page Skia/PDF -> ${OUT_PDF} (${stat.size} bytes)`,
);
