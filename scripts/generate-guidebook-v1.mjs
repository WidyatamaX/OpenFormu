#!/usr/bin/env node
/**
 * Generator Booklet Panduan Lengkap OpenFormu v1.0.0 (PDF 1.4 murni, tanpa dependensi eksternal).
 * Menulis langsung ke `docs/OpenFormu-Booklet-Panduan-Lengkap.pdf`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_PDF = path.join(ROOT, "docs", "OpenFormu-Booklet-Panduan-Lengkap.pdf");

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_L = 44;
const MARGIN_R = 44;
const CONTENT_W = PAGE_W - MARGIN_L - MARGIN_R;
const TOP_Y = 784;
const BOTTOM_Y = 56;

function cleanAscii(text) {
  return String(text)
    .replace(/[–—]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/≥/g, ">=")
    .replace(/≤/g, "<=")
    .replace(/±/g, "+/-")
    .replace(/×/g, "x")
    .replace(/·/g, "|")
    .replace(/[^\x20-\x7E]/g, "?");
}

function escPdf(text) {
  return cleanAscii(text).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function estWidth(text, size, bold = false) {
  const s = cleanAscii(text);
  let u = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if ("ilI.,:|! ".includes(ch)) u += 0.28;
    else if ("mwMW%".includes(ch)) u += 0.78;
    else if (ch >= "A" && ch <= "Z") u += 0.65;
    else u += 0.52;
  }
  return u * size * (bold ? 1.05 : 1);
}

function wrapText(text, maxWidthPt, fontSize, bold = false) {
  const words = cleanAscii(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (estWidth(candidate, fontSize, bold) <= maxWidthPt) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : [""];
}

// Structured document blocks
const blocks = [];

function addPageBreak() {
  blocks.push({ kind: "page_break" });
}
function addChapter(num, title, subtitle) {
  blocks.push({ kind: "chapter", num, title, subtitle });
}
function addH2(title) {
  blocks.push({ kind: "h2", title });
}
function addP(text) {
  blocks.push({ kind: "p", text });
}
function addBullet(title, text) {
  blocks.push({ kind: "bullet", title, text });
}
function addCallout(tone, title, text) {
  blocks.push({ kind: "callout", tone, title, text });
}
function addTable(headers, rows, colWidths) {
  blocks.push({ kind: "table", headers, rows, colWidths });
}

// ======================== CONTENT ========================

// TOC Page
addChapter("0", "DAFTAR ISI & RINGKASAN RILIS v1.0.0", "Peta lengkap panduan arsitektur, penggunaan, dan seluruh fitur OpenFormu.");
addTable(
  ["Bab", "Topik Utama", "Fokus Pembahasan"],
  [
    ["Bab 1", "Arsitektur & Fondasi Ilmiah", "Offline-first, HiGHS WASM, Web Worker, LP, basis BK vs As-Fed, 0 vs N/A"],
    ["Bab 2", "Panduan Penggunaan Dasar", "Alur kerja 4 langkah, Min/Max inklusi, standar nutrien, catatan kadar air"],
    ["Bab 3", "Referensi Lengkap Seluruh Fitur", "Mode 1-5, Rentang vs 1 Angka, Toleransi Target, Harga Bayangan, Modul Presisi"],
    ["Bab 4", "Database, Bahan Custom & GitHub Sync", "Highlight kuning, filter Custom, Update Database, cara tambah bahan & link Trakteer"],
    ["Bab 5", "Ekspor Premium & Praktik Lapangan", "3 gaya PDF mewah, Excel 4-sheet, .feed.json, checklist pencampuran kandang"],
  ],
  [54, 175, 278],
);
addCallout(
  "info",
  "Apa yang Baru di OpenFormu v1.0.0",
  "Pembaruan besar v1.0.0 menghadirkan: (1) Ekosistem Update Database via GitHub tanpa backend dengan proteksi penuh Bahan Custom ber-highlight kuning; (2) Perbaikan akurasi matematis Harga Bayangan & Peta Tangga Harga Beli; (3) Kelengkapan rentang fisiologis Lemak Kasar (EE) & Serat Kasar (CF) bersumber literatur resmi; (4) Desain ulang ekspor dengan 3 gaya PDF premium & catatan kadar air; (5) Penyempurnaan UI Android (modal portal & scroll lanskap).",
);

// CHAPTER 1
addPageBreak();
addChapter("1", "ARSITEKTUR SISTEM & FONDASI ILMIAH", "Mengapa OpenFormu cepat, akurat, dan 100% berjalan tanpa internet.");

addH2("1.1 Prinsip 100% Offline-First & Multi-Platform");
addP(
  "OpenFormu dirancang agar peternak, formulator, dan penyuluh lapangan dapat meracik pakan di kandang atau gudang tanpa sinyal internet sama sekali. Seluruh perhitungan berjalan lokal di perangkat Anda (PWA Browser, Windows Desktop via Tauri v2, dan Android APK via Capacitor 8). Data katalog bahan, harga pasaran, standar nutrien, dan resep tersimpan aman di IndexedDB perangkat, sementara aset inti (termasuk mesin solver highs.wasm) di-cache oleh Service Worker.",
);

addH2("1.2 Apa Itu HiGHS WebAssembly (WASM) dan Mengapa Dipakai?");
addP(
  "HiGHS adalah solver Linear Programming (LP) kelas industri berlisensi open-source (MIT) yang dikembangkan oleh University of Edinburgh. OpenFormu memilih HiGHS WASM karena: (a) kecepatan tinggi dengan algoritma Dual Simplex presisi ganda; (b) mampu menghasilkan informasi dual (Harga Bayangan, Harga Impas, dan Rentang Harga Aman) secara eksak; (c) ukuran ringkas untuk dijalankan langsung di browser & HP melalui WebAssembly tanpa perlu mengirim data rahasia formula ke server cloud.",
);
addBullet(
  "Web Worker Non-Blocking",
  "Solver HiGHS dijalankan di thread terpisah (Web Worker) sehingga tampilan antarmuka tetap responsif dan tidak membeku meski memformulasi ratusan bahan atau menjalankan iterasi stokastik/tangga harga.",
);
addBullet(
  "Verifikasi Matematis Pasca-Solve (Toleransi 1e-6)",
  "Setiap solusi yang keluar dari HiGHS dihitung ulang secara mandiri dari fraksi x_i untuk memastikan jumlah proporsi tepat 100% (sum x_i = 1 +/- 1e-6) dan seluruh batas nutrien terpenuhi. Status selain Optimal tidak pernah disajikan sebagai hasil valid penuh.",
);

addH2("1.3 Model Matematika, Basis BK vs As-Fed, dan Aturan 0 vs N/A");
addBullet(
  "Variabel Keputusan & Kesetimbangan Massa",
  "Setiap bahan aktif direpresentasikan sebagai fraksi x_i dalam rentang [Min%/100, Max%/100] dengan kendala wajib sum(x_i) = 1 (total 100%).",
);
addBullet(
  "Normalisasi Basis (As-Fed vs Bahan Kering / BK)",
  "OpenFormu tidak pernah mencampur angka As-Fed dan Bahan Kering dalam satu persamaan. Sebelum masuk ke solver, seluruh bahan dan harga otomatis dinormalisasi ke basis aktif (As-Fed untuk unggas/babi, atau BK untuk ruminansia), lalu berat timbang gudang dikonversi kembali ke kg segar (As-Fed) agar siap ditimbang operator.",
);
addBullet(
  "Perbedaan Ketat Nilai 0 vs N/A (Kosong)",
  "Nilai null (N/A) berarti data laboratorium tidak tersedia, BUKAN berarti kandungannya nol. Pada mode nutrisi lanjutan (asam amino/mineral mikro), sistem memberi peringatan jika bahan terpilih belum memiliki data lab.",
);
addBullet(
  "Plafon Keras Serat Kasar (CF <= max * 1.15)",
  "Bahkan saat Mode Toleransi Target aktif, kelebihan Serat Kasar dibatasi keras maksimal +15% di atas batas atas agar ransum tetap aman secara biologis bagi saluran cerna ternak.",
);

// CHAPTER 2
addPageBreak();
addChapter("2", "PANDUAN PENGGUNAAN LANGKAH DEMI LANGKAH", "Alur kerja praktis meracik pakan optimal dari nol hingga siap timbang.");

addH2("2.1 Langkah 1 - Memilih & Mengatur Bahan Pakan");
addP(
  "Buka tab Formulasi (panel Bahan) atau menu Database. OpenFormu menyertakan 344 bahan terkalibrasi (Hartadi et al. 1980, Kearl 1982, NRC 1994) yang terbagi ke dalam 8 kelas bahan pakan standar internasional: (1) Hijauan Kering, (2) Hijauan Segar, (3) Silase, (4) Sumber Energi, (5) Sumber Protein, (6) Sumber Mineral, (7) Sumber Vitamin, dan (8) Aditif/Imbuhan.",
);
addBullet(
  "Harga/kg (As-Fed)",
  "Masukkan harga beli aktual di lokasi Anda (Rp/kg bahan segar apa adanya). Perubahan harga langsung memperbarui hasil formulasi secara otomatis.",
);
addBullet(
  "Batas Inklusi Min % dan Max %",
  "Min % memaksa bahan masuk minimal sekian persen (berguna untuk stok wajib pakai atau premix/garam, mis. 0,25%). Max % membatasi pemakaian maksimal agar tidak mengganggu palatabilitas, antinutrisi, atau tekstur (mis. dedak padi maks 15%, molases maks 5-8%, urea maks 1%).",
);

addCallout(
  "warn",
  "Kesalahan Umum pada Min % dan Max %",
  "Jangan mengatur total seluruh Min % melebihi 100%, atau total seluruh Max % kurang dari 100%, karena secara matematis mustahil (Infeasible). Hindari pula memberi Min % tinggi pada bahan berserat sangat tinggi jika target energi tinggi.",
);

addH2("2.2 Langkah 2 - Memilih Standar Nutrien & Membaca Penanda Ref. Literatur");
addP(
  "Pilih standar ternak pada panel Target Nutrien (tersedia SNI unggas & ruminansia, NRC 1994 unggas, Kearl 1982 sapi/domba/kambing/kerbau, NRC 1988 sapi perah, serta Kalkulator Dinamis Sapi Potong & Sapi Perah berbasis bobot badan, PBBH, dan produksi susu).",
);
addBullet(
  "Penanda Ref. Literatur pada Lemak Kasar (EE) & Serat Kasar (CF)",
  "Beberapa tabel primer (seperti Kearl 1982 & NRC 1994) tidak mencantumkan kolom EE atau CF di tabel aslinya. Mulai v1.0.0, OpenFormu melengkapi nilai kosong tersebut memakai rentang fisiologis normal dari literatur resmi (NASEM 2021, NASEM 2016, NRC 2007, SNI, Leeson & Summers) dan menandainya dengan badge 'Ref. Literatur' beserta sitasi lengkapnya.",
);

addH2("2.3 Langkah 3 - Membaca Hasil, Batch Adukan & Catatan Kadar Air");
addP(
  "Setelah status menunjukkan Optimal (hijau), periksa tab Hasil: Anda akan melihat biaya per kg, total biaya adukan batch (mis. 100 kg atau 1.000 kg), berat timbang presisi (xx,xxx kg) maupun bulat, estimasi konsumsi harian (BK & As-Fed), serta ringkasan capaian setiap nutrien.",
);
addCallout(
  "warn",
  "Penting: Variasi Bahan & Faktor Kadar Air di Lapangan",
  "Hasil formulasi adalah estimasi berbasis tabel komposisi bahan. Nilai nutrisi aktual di lapangan dapat bergeser sekitar +/- 0,5% tergantung varietas, umur panen, dan asal bahan. Faktor PALING berpengaruh yang sering terlewat peternak adalah KADAR AIR (Bahan Kering) pada hijauan/bahan segar. Pastikan hijauan dilayukan konsisten atau periksa kadar BK secara berkala.",
);

// CHAPTER 3
addPageBreak();
addChapter("3", "REFERENSI LENGKAP SELURUH FITUR & TIPS OPTIMAL", "Penjelasan detail setiap kontrol, kapan digunakan, dan kapan sebaiknya dihindari.");

addH2("3.1 Lima Mode Optimasi (Mode 1 s/d Mode 5)");
addTable(
  ["Mode", "Nama & Cara Kerja", "Kapan Digunakan", "Kapan Dihindari"],
  [
    ["Mode 1", "Hemat (Least-Cost murni): biaya serendah mungkin yang memenuhi batas.", "Formulasi komersial harian & audit efisiensi biaya.", "Jika ingin nutrisi selalu tepat di tengah rentang."],
    ["Mode 2", "Agak Hemat (70% biaya / 30% presisi): hemat dengan margin aman.", "Peternakan menengah yang butuh biaya rendah + aman.", "Saat ingin harga absolut termurah."],
    ["Mode 3", "Seimbang (50% biaya / 50% presisi): kompromi default seimbang.", "Pemakaian umum sehari-hari (direkomendasikan).", "Saat perbandingan biaya ekstrem diperlukan."],
    ["Mode 4", "Presisi (20% biaya / 80% presisi): utamakan kedekatan target.", "Pakan starter sensitif, indukan, atau riset nutrisi.", "Jika anggaran bahan baku sangat ketat."],
    ["Mode 5", "Presisi Tinggi (Chebyshev minimax): minimalkan deviasi terbesar.", "Riset, uji coba formula, atau target 1 angka ketat.", "Jangan dipakai untuk mencari harga termurah."],
  ],
  [48, 175, 145, 139],
);

addH2("3.2 Mode Target: Rentang (Min-Max) vs Pendekatan 1 Angka");
addBullet(
  "Mode Rentang (Disarankan untuk Komersial)",
  "Memberi solver ruang gerak antara batas Min dan Max sehingga lebih mudah menemukan formula murah yang tetap memenuhi standar.",
);
addBullet(
  "Mode 1 Angka (Single Target)",
  "Cocok bila Anda punya 1 angka acuan pasti (mis. PK 16%, TDN 65%, SK maks 20%). Untuk Serat Kasar/ANF, angka tersebut otomatis diperlakukan sebagai batas atas (<= target).",
);

addH2("3.3 Toleransi Target, Prioritas Tier & Diagnostik Konflik (IIS)");
addBullet(
  "Toleransi Target (Flexible Bounds)",
  "Bila kombinasi bahan lokal tidak sanggup memenuhi 100% target secara kaku, aktifkan Toleransi Target agar solver mencari solusi terdekat (status 'Mendekati Target') dengan melonggarkan kendala secara bertingkat sesuai Tier (Tier 0 kaku -> Tier 3 paling longgar), sambil tetap menjaga plafon keras SK <= max * 1.15.",
);
addBullet(
  "Diagnostik Konflik Minimal (IIS)",
  "Saat formula Infeasible (Toleransi Target mati), algoritma Chinneck Deletion Filter mengisolasi tepat kendala mana yang saling bertabrakan beserta saran perbaikan bahan.",
);

addH2("3.4 Aturan Anti-Nol & Kunci Manual (What-If Lock)");
addBullet(
  "Aturan Anti-Nol (Zero Inclusion)",
  "Mencegah bahan makro terpilih dalam jumlah sangat kecil yang tidak praktis ditimbang (mis. 0,1%). Otomatis hanya berlaku bagi bahan makro agar mineral/premix tidak terpaksa masuk berlebihan.",
);
addBullet(
  "What-If Manual Lock",
  "Memungkinkan Anda mengunci persentase bahan tertentu (mis. kunci jagung 45%) untuk melihat langsung dampak perubahan biaya dan profil nutrien terhadap sisa racikan.",
);

addH2("3.5 Harga Bayangan, Rentang Harga Aman & Peta Tangga Harga Beli");
addP(
  "Seluruh angka pada tab Harga Bayangan dihitung per 1 kg campuran ransum berbasis model ekonomi Least-Cost (Mode 1) sehingga angka Rupiah/kg selalu akurat dan bebas distorsi bobot presisi.",
);
addBullet(
  "Harga Bayangan (Shadow Price)",
  "Menunjukkan berapa Rupiah/kg biaya ransum berubah bila batas suatu nutrien digeser 1 satuan. Nilai Rp 0 (Longgar) berarti batas nutrien tersebut tidak sedang menekan biaya.",
);
addBullet(
  "Rentang Harga Aman",
  "Kisaran harga beli suatu bahan terpilih di mana komposisi racikan tetap optimal. Jika tertulis 'Tanpa batas atas', artinya bahan tersebut wajib ada untuk memenuhi nutrien dan belum memiliki pengganti setara pada daftar bahan aktif.",
);
addBullet(
  "Harga Impas (Opportunity Cost) & Peta Tangga Harga Beli",
  "Harga Impas memberi tahu pada harga berapa bahan yang saat ini 0% mulai layak dibeli. Peta Tangga Harga Beli memetakan titik-titik harga pasar di mana persentase pemakaian suatu bahan akan naik atau turun.",
);

addH2("3.6 Modul Presisi Lanjutan (Precision Engine)");
addBullet(
  "Objektif Fraksional (Biaya / Nutrien)",
  "Meminimalkan biaya per satuan energi atau protein (mis. Rp per Mcal ME) menggunakan iterasi Dinkelbach - ideal saat mengejar efisiensi konversi pakan (FCR).",
);
addBullet(
  "Formulasi Stokastik (SLP Munford & Cantelli)",
  "Memperhitungkan variasi/standar deviasi (sigma) kandungan nutrien bahan baku agar peluang terpenuhinya target tetap tinggi (mis. 90-95%) meski kualitas bahan fluktuatif.",
);
addBullet(
  "Multi-Enzim Sub-Aditif, dEB/DCAD & Evaluator Rumen (CNCPS / NASEM)",
  "Memodelkan kontribusi enzim (fitase, xilanase, protease) yang dibatasi ketersediaan substrat & retensi suhu pelet; menghitung keseimbangan elektrolit (Na+K-Cl-S); serta mengevaluasi risiko asidosis rumen, pasase pakan, dan estimasi metana (eCH4) untuk ruminansia.",
);

// CHAPTER 4
addPageBreak();
addChapter("4", "DATABASE, BAHAN CUSTOM & EKOSISTEM UPDATE GITHUB", "Cara menjaga bahan buatan sendiri tetap aman dan memperbarui katalog tanpa server.");

addH2("4.1 Bahan Custom (Highlight Kuning & Filter Khusus)");
addP(
  "Setiap bahan yang Anda tambahkan secara manual melalui tombol 'Tambah Bahan' otomatis diberi penanda Bahan Custom:",
);
addBullet(
  "Highlight Kuning & Badge Custom",
  "Di tabel Database, bahan buatan Anda langsung terlihat berbeda berkat warna latar kuning lembut, garis tepi kiri amber, dan lencana 'Custom' di samping namanya.",
);
addBullet(
  "Tetap Masuk Kelas Bahan Pakannya + Tab Filter Bahan Custom",
  "Bahan custom tetap dikelompokkan sesuai kelas bahan pakan aslinya (Kelas 1 s/d 8), sekaligus dapat disaring cepat melalui tab khusus 'Bahan Custom' di samping 'Semua 8 Kelas'.",
);
addBullet(
  "Terlindungi Saat Update Database",
  "Saat Anda menekan tombol 'Update Database', sistem hanya menambahkan atau menyelaraskan katalog resmi. Bahan custom Anda serta perubahan harga/status aktif lokal TIDAK pernah dihapus atau ditimpa.",
);

addH2("4.2 Ekosistem Update Database via GitHub (Tanpa Backend / Tanpa Hosting)");
addP(
  "OpenFormu tidak memerlukan server database atau hosting berbayar. Katalog resmi disajikan sebagai file JSON statis gratis melalui GitHub Pages dan GitHub Raw (`public/catalog/manifest.json` dan `public/catalog/feeds-catalog.json`). Aplikasi tetap 100% offline-first: internet hanya dipakai saat Anda secara sukarela menekan tombol 'Update Database'.",
);
addBullet(
  "Cara Praktis Maintainer Menambah Bahan Baru (3 Langkah di Web GitHub)",
  "1) Buka file `catalog-source/additions.csv` di repositori GitHub Anda dan klik ikon pensil (Edit). 2) Tambahkan 1 baris bahan baru sesuai kolom header (id, name, category, feedClass, basis, pricePerKg, dryMatter, cp, dst., lalu source). 3) Klik Commit. GitHub Actions (`sync-catalog.yml`) otomatis memvalidasi data, memperbarui `feeds-catalog.json` & `manifest.json`, dan bahan baru langsung bisa diunduh pengguna lewat tombol 'Update Database'.",
);

addH2("4.3 Cara Mengubah Link Trakteer pada Aplikasi Offline-First");
addP(
  "Tombol dukungan 'Traktir cendol kreator' mengarah ke halaman redirect statis `https://widyatama-pro.github.io/OpenFormu/support.html` dan juga membaca field `supportUrl` di `public/catalog/manifest.json`. Jika suatu saat link Trakteer Anda berubah, Anda cukup mengedit URL di dua file tersebut langsung dari GitHub Web UI dalam 10 detik - seluruh APK Android & EXE Windows lama tetap otomatis mengarah ke link baru tanpa perlu rilis ulang!",
);

// CHAPTER 5
addPageBreak();
addChapter("5", "EKSPOR LAPORAN PREMIUM & CHECKLIST LAPANGAN", "Tiga pilihan desain dokumen siap cetak, Excel 4-sheet, dan panduan pencampuran.");

addH2("5.1 Tiga Pilihan Gaya Desain PDF Premium");
addP(
  "Dialog Ekspor di v1.0.0 dilengkapi pemilih 3 gaya PDF siap cetak berlatar kertas putih bersih yang estetik, simpel, dan profesional:",
);
addBullet("1. Executive Slate (Default)", "Kop obsidian gelap dengan aksen garis emas tipis - tegas, modern, dan berkelas untuk laporan manajemen atau klien.");
addBullet("2. Swiss Minimalist", "Tipografi editorial bersih di atas kertas putih dengan garis grafit halus - hemat tinta dan sangat rapi untuk arsip teknis.");
addBullet("3. Botanical Atelier", "Hijau zamrud gelap berpadu aksen gading hangat - mencerminkan identitas laboratorium nutrisi pakan.");

addH2("5.2 Jenis Dokumen Ekspor yang Tersedia");
addBullet("PDF Laporan Formula Lengkap", "Memuat ringkasan biaya, tabel komposisi & berat timbang, profil nutrien presisi vs bulat, Harga Bayangan, catatan variasi lapangan & kadar air, serta kolom pengesahan 3 pihak.");
addBullet("PDF Lembar Timbang Gudang (Batch Only)", "Khusus operator adukan: hanya menampilkan daftar bahan, berat kg, dan kotak centang penimbangan tanpa menampilkan harga atau rahasia profil nutrisi. Terkunci hingga status Optimal.");
addBullet("Workbook Excel (.xlsx) 4-Sheet & Portable .feed.json", "Menghasilkan 4 sheet lengkap (Komposisi & Timbang + Konsumsi Harian, Profil Nutrien, Harga Bayangan, dan Matriks 25 Nutrien) serta ekspor/impor resep portabel `.feed.json`.");

addH2("5.3 Checklist Praktik Terbaik di Kandang & Gudang Pakan");
addBullet("1. Periksa Kadar Air Bahan Segar", "Hijauan segar, ampas tahu, dan onggok memiliki fluktuasi kadar air tinggi. Lakukan pelayuan konsisten atau uji oven sederhana agar rasio Bahan Kering sesuai formula.");
addBullet("2. Pencampuran Bertahap (Pre-Mix)", "Bahan mikro (< 2% seperti mineral, premix, asam amino, garam) wajib dicampur terlebih dahulu dengan sedikit dedak/jagung sebelum dimasukkan ke mixer utama agar homogen.");
addBullet("3. Evaluasi Berkala saat Harga Berubah", "Bandingkan harga pasar baru terhadap Rentang Harga Aman di tab Harga Bayangan; selama masih dalam rentang aman, komposisi tidak perlu diubah.");

// ======================== PDF LAYOUT ENGINE ========================

function renderAllPages() {
  const pageStreams = [];

  // PAGE 1: COVER PAGE
  const cover = [];
  // Deep obsidian luxury full top block
  cover.push(`0.067 0.094 0.153 rg 0 510 ${PAGE_W.toFixed(2)} 332 re f`);
  // Gold accent strip
  cover.push(`0.784 0.635 0.290 rg 0 506 ${PAGE_W.toFixed(2)} 4 re f`);
  // Subtle geometric emerald side accent
  cover.push(`0.063 0.725 0.506 rg 44 776 38 4 re f`);
  cover.push(
    `0.784 0.949 0.878 rg BT /F2 9.5 Tf 44 756 Td (${escPdf("BUKU PANDUAN RESMI | RILIS STABIL v1.0.0")}) Tj ET`,
  );
  cover.push(
    `1 1 1 rg BT /F2 34 Tf 44 698 Td (${escPdf("OpenFormu")}) Tj ET`,
  );
  cover.push(
    `0.847 0.769 0.565 rg BT /F1 14 Tf 44 670 Td (${escPdf("Formulasi Pakan Ternak Presisi - Offline-First")}) Tj ET`,
  );
  const coverDesc = wrapText(
    "Panduan lengkap arsitektur mesin Linear Programming (HiGHS WASM), langkah penggunaan harian, penjelasan mendalam seluruh fitur optimasi & sensitivitas harga, ekosistem update database GitHub, hingga praktik terbaik di lapangan.",
    CONTENT_W - 20,
    10.5,
    false,
  );
  coverDesc.forEach((ln, idx) => {
    cover.push(
      `0.82 0.87 0.93 rg BT /F1 10.5 Tf 44 ${(628 - idx * 16).toFixed(1)} Td (${escPdf(ln)}) Tj ET`,
    );
  });

  // Lower white section: Specification Summary Cards
  const cardTop = 456;
  const cardW = (CONTENT_W - 16) / 2;
  const specs = [
    ["Mesin Optimasi", "HiGHS WebAssembly (LP & Goal Programming) di Web Worker dengan verifikasi 1e-6"],
    ["Database & Standar", "344 bahan (8 kelas IFN), 160+ standar SNI / NRC / Kearl + rentang EE & CF bersumber"],
    ["Ekosistem Offline", "PWA + IndexedDB + Windows Desktop (Tauri v2) + Android (Capacitor 8) + GitHub Sync"],
    ["Ekspor & Pelaporan", "3 gaya PDF siap cetak, Lembar Timbang Gudang, Excel .xlsx 4-sheet & .feed.json"],
  ];
  specs.forEach(([title, body], idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = MARGIN_L + col * (cardW + 16);
    const y = cardTop - row * 94;
    cover.push(`0.976 0.980 0.988 rg ${x.toFixed(1)} ${(y - 76).toFixed(1)} ${cardW.toFixed(1)} 76 re f`);
    cover.push(`0.86 0.89 0.93 RG 0.6 w ${x.toFixed(1)} ${(y - 76).toFixed(1)} ${cardW.toFixed(1)} 76 re S`);
    cover.push(`0.784 0.635 0.290 rg ${x.toFixed(1)} ${(y - 76).toFixed(1)} 3 76 re f`);
    cover.push(`0.067 0.094 0.153 rg BT /F2 10 Tf ${(x + 12).toFixed(1)} ${(y - 20).toFixed(1)} Td (${escPdf(title)}) Tj ET`);
    const lines = wrapText(body, cardW - 22, 8.6, false);
    lines.forEach((ln, li) => {
      cover.push(`0.28 0.34 0.42 rg BT /F1 8.6 Tf ${(x + 12).toFixed(1)} ${(y - 36 - li * 12).toFixed(1)} Td (${escPdf(ln)}) Tj ET`);
    });
  });

  // Cover footer strip
  cover.push(`0.067 0.094 0.153 RG 1.0 w ${MARGIN_L} 92 m ${(MARGIN_L + CONTENT_W).toFixed(1)} 92 l S`);
  cover.push(`0.784 0.635 0.290 RG 0.5 w ${MARGIN_L} 89.5 m ${(MARGIN_L + CONTENT_W).toFixed(1)} 89.5 l S`);
  cover.push(`0.067 0.094 0.153 rg BT /F2 8.5 Tf ${MARGIN_L} 72 Td (${escPdf("OpenFormu v1.0.0 - Lisensi MIT Open-Source")}) Tj ET`);
  cover.push(`0.38 0.44 0.52 rg BT /F1 8 Tf ${MARGIN_L} 58 Td (${escPdf("Repositori: https://github.com/Widyatama-Pro/OpenFormu | Web PWA: https://widyatama-pro.github.io/OpenFormu/")}) Tj ET`);
  pageStreams.push(cover.join("\n"));

  // BODY PAGES
  let ops = [];
  let y = TOP_Y;

  function flushPage() {
    if (ops.length > 0) {
      pageStreams.push(ops.join("\n"));
      ops = [];
    }
    y = TOP_Y;
  }

  function ensureSpace(h) {
    if (y - h < BOTTOM_Y) {
      flushPage();
    }
  }

  for (const b of blocks) {
    if (b.kind === "page_break") {
      flushPage();
      continue;
    }

    if (b.kind === "chapter") {
      ensureSpace(64);
      const boxH = 48;
      const boxY = y - boxH;
      ops.push(`0.067 0.094 0.153 rg ${MARGIN_L} ${boxY.toFixed(1)} ${CONTENT_W.toFixed(1)} ${boxH} re f`);
      ops.push(`0.784 0.635 0.290 rg ${MARGIN_L} ${boxY.toFixed(1)} 3.5 ${boxH} re f`);
      const badge = b.num === "0" ? "PANDUAN RESMI OPENFORMU v1.0.0" : `BAB ${b.num}`;
      ops.push(`0.847 0.769 0.565 rg BT /F2 8 Tf ${(MARGIN_L + 12).toFixed(1)} ${(boxY + 34).toFixed(1)} Td (${escPdf(badge)}) Tj ET`);
      ops.push(`1 1 1 rg BT /F2 12.5 Tf ${(MARGIN_L + 12).toFixed(1)} ${(boxY + 19).toFixed(1)} Td (${escPdf(b.title)}) Tj ET`);
      ops.push(`0.82 0.87 0.93 rg BT /F1 8.2 Tf ${(MARGIN_L + 12).toFixed(1)} ${(boxY + 7).toFixed(1)} Td (${escPdf(b.subtitle)}) Tj ET`);
      y = boxY - 14;
      continue;
    }

    if (b.kind === "h2") {
      ensureSpace(34);
      y -= 4;
      ops.push(`0.067 0.094 0.153 rg BT /F2 10.5 Tf ${MARGIN_L} ${(y - 10).toFixed(1)} Td (${escPdf(b.title)}) Tj ET`);
      ops.push(`0.784 0.635 0.290 RG 0.8 w ${MARGIN_L} ${(y - 14).toFixed(1)} m ${(MARGIN_L + CONTENT_W).toFixed(1)} ${(y - 14).toFixed(1)} l S`);
      y -= 24;
      continue;
    }

    if (b.kind === "p") {
      const lines = wrapText(b.text, CONTENT_W, 9.2, false);
      const h = lines.length * 13 + 6;
      ensureSpace(h);
      lines.forEach((ln, idx) => {
        ops.push(`0.14 0.18 0.25 rg BT /F1 9.2 Tf ${MARGIN_L} ${(y - 9 - idx * 13).toFixed(1)} Td (${escPdf(ln)}) Tj ET`);
      });
      y -= h;
      continue;
    }

    if (b.kind === "bullet") {
      const fullText = `${b.title}: ${b.text}`;
      const lines = wrapText(fullText, CONTENT_W - 14, 9.0, false);
      const h = lines.length * 12.5 + 5;
      ensureSpace(h);
      ops.push(`0.784 0.635 0.290 rg ${(MARGIN_L + 2).toFixed(1)} ${(y - 8).toFixed(1)} 4 4 re f`);
      lines.forEach((ln, idx) => {
        if (idx === 0) {
          const colonIdx = ln.indexOf(":");
          if (colonIdx > 0) {
            const head = ln.slice(0, colonIdx + 1);
            const rest = ln.slice(colonIdx + 1);
            const headW = estWidth(head, 9.0, true);
            ops.push(`0.067 0.094 0.153 rg BT /F2 9.0 Tf ${(MARGIN_L + 11).toFixed(1)} ${(y - 9).toFixed(1)} Td (${escPdf(head)}) Tj ET`);
            ops.push(`0.18 0.22 0.29 rg BT /F1 9.0 Tf ${(MARGIN_L + 11 + headW + 2).toFixed(1)} ${(y - 9).toFixed(1)} Td (${escPdf(rest.trimStart())}) Tj ET`);
            return;
          }
        }
        ops.push(`0.18 0.22 0.29 rg BT /F1 9.0 Tf ${(MARGIN_L + 11).toFixed(1)} ${(y - 9 - idx * 12.5).toFixed(1)} Td (${escPdf(ln)}) Tj ET`);
      });
      y -= h;
      continue;
    }

    if (b.kind === "callout") {
      const lines = wrapText(b.text, CONTENT_W - 22, 8.7, false);
      const boxH = 22 + lines.length * 12;
      ensureSpace(boxH + 8);
      const boxY = y - boxH;
      const bg = b.tone === "warn" ? "0.996 0.969 0.902" : "0.945 0.965 0.976";
      const bar = b.tone === "warn" ? "0.851 0.467 0.024" : "0.063 0.725 0.506";
      const titleCol = b.tone === "warn" ? "0.573 0.251 0.055" : "0.059 0.239 0.243";
      ops.push(`${bg} rg ${MARGIN_L} ${boxY.toFixed(1)} ${CONTENT_W.toFixed(1)} ${boxH.toFixed(1)} re f`);
      ops.push(`${bar} rg ${MARGIN_L} ${boxY.toFixed(1)} 3 ${boxH.toFixed(1)} re f`);
      ops.push(`${titleCol} rg BT /F2 8.8 Tf ${(MARGIN_L + 10).toFixed(1)} ${(y - 13).toFixed(1)} Td (${escPdf(b.title)}) Tj ET`);
      lines.forEach((ln, idx) => {
        ops.push(`0.20 0.25 0.33 rg BT /F1 8.7 Tf ${(MARGIN_L + 10).toFixed(1)} ${(y - 26 - idx * 12).toFixed(1)} Td (${escPdf(ln)}) Tj ET`);
      });
      y = boxY - 10;
      continue;
    }

    if (b.kind === "table") {
      const headerH = 20;
      ensureSpace(headerH + 30);
      // Table Header
      ops.push(`0.935 0.949 0.965 rg ${MARGIN_L} ${(y - headerH).toFixed(1)} ${CONTENT_W.toFixed(1)} ${headerH} re f`);
      ops.push(`0.067 0.094 0.153 RG 0.8 w ${MARGIN_L} ${(y - headerH).toFixed(1)} m ${(MARGIN_L + CONTENT_W).toFixed(1)} ${(y - headerH).toFixed(1)} l S`);
      let cx = MARGIN_L + 6;
      b.headers.forEach((hdr, i) => {
        ops.push(`0.067 0.094 0.153 rg BT /F2 8.2 Tf ${cx.toFixed(1)} ${(y - 13).toFixed(1)} Td (${escPdf(hdr)}) Tj ET`);
        cx += b.colWidths[i];
      });
      y -= headerH;

      b.rows.forEach((row, rIdx) => {
        const wrappedCols = row.map((cell, cIdx) => wrapText(cell, b.colWidths[cIdx] - 10, 8.1, cIdx === 0));
        const maxLines = Math.max(...wrappedCols.map((c) => c.length));
        const rowH = Math.max(18, maxLines * 11 + 7);
        if (y - rowH < BOTTOM_Y) {
          flushPage();
        }
        const rowY = y - rowH;
        if (rIdx % 2 === 1) {
          ops.push(`0.980 0.984 0.992 rg ${MARGIN_L} ${rowY.toFixed(1)} ${CONTENT_W.toFixed(1)} ${rowH.toFixed(1)} re f`);
        }
        ops.push(`0.88 0.90 0.93 RG 0.4 w ${MARGIN_L} ${rowY.toFixed(1)} m ${(MARGIN_L + CONTENT_W).toFixed(1)} ${rowY.toFixed(1)} l S`);
        let rx = MARGIN_L + 6;
        wrappedCols.forEach((lines, cIdx) => {
          const fontKey = cIdx === 0 ? "/F2" : "/F1";
          const colRgb = cIdx === 0 ? "0.067 0.094 0.153" : "0.18 0.22 0.29";
          lines.forEach((ln, li) => {
            ops.push(`${colRgb} rg BT ${fontKey} 8.1 Tf ${rx.toFixed(1)} ${(y - 11.5 - li * 11).toFixed(1)} Td (${escPdf(ln)}) Tj ET`);
          });
          rx += b.colWidths[cIdx];
        });
        y = rowY;
      });
      y -= 10;
    }
  }
  flushPage();

  // Add running header & footer to pages 2..N
  const totalPages = pageStreams.length;
  return pageStreams.map((stream, idx) => {
    if (idx === 0) return stream;
    const pNum = idx + 1;
    const chrome = [
      `0.38 0.44 0.52 rg BT /F2 7.5 Tf ${MARGIN_L} 810 Td (${escPdf("OpenFormu v1.0.0 - Buku Panduan Lengkap")}) Tj ET`,
      `0.784 0.635 0.290 RG 0.6 w ${MARGIN_L} 804 m ${(MARGIN_L + CONTENT_W).toFixed(1)} 804 l S`,
      `0.067 0.094 0.153 RG 0.7 w ${MARGIN_L} 40 m ${(MARGIN_L + CONTENT_W).toFixed(1)} 40 l S`,
      `0.38 0.44 0.52 rg BT /F1 7.3 Tf ${MARGIN_L} 28 Td (${escPdf("OpenFormu - Offline-First Precision Feed Formulation | MIT License")}) Tj ET`,
      `0.067 0.094 0.153 rg BT /F2 7.5 Tf ${(MARGIN_L + CONTENT_W - 62).toFixed(1)} 28 Td (${escPdf(`Halaman ${pNum} / ${totalPages}`)}) Tj ET`,
    ].join("\n");
    return `${chrome}\n${stream}`;
  });
}

function assemblePdf(streams) {
  const objects = [];
  const pageIds = streams.map((_, i) => 5 + i * 2);
  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>\nendobj\n`);
  objects.push("3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n");
  objects.push("4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n");

  streams.forEach((stream, i) => {
    const pId = 5 + i * 2;
    const cId = pId + 1;
    const len = Buffer.byteLength(stream, "utf8");
    objects.push(`${pId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${cId} 0 R >>\nendobj\n`);
    objects.push(`${cId} 0 obj\n<< /Length ${len} >>\nstream\n${stream}\nendstream\nendobj\n`);
  });

  const chunks = ["%PDF-1.4\n"];
  const offsets = [0];
  let byteOffset = Buffer.byteLength(chunks[0], "utf8");
  for (const obj of objects) {
    offsets.push(byteOffset);
    chunks.push(obj);
    byteOffset += Buffer.byteLength(obj, "utf8");
  }
  const xrefStart = byteOffset;
  chunks.push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= objects.length; i += 1) {
    chunks.push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  chunks.push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);
  return Buffer.from(chunks.join(""), "utf8");
}

const streams = renderAllPages();
const pdfBytes = assemblePdf(streams);
fs.writeFileSync(OUT_PDF, pdfBytes);
console.log(`[generate-guidebook-v1] Wrote ${OUT_PDF} (${streams.length} pages, ${pdfBytes.length} bytes)`);
