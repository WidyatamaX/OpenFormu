# Panduan Kontribusi OpenFormu

OpenFormu dibangun di persimpangan dua bidang: pengembangan perangkat lunak dan ilmu nutrisi ternak. Kontribusi kode, perbaikan bug, verifikasi rumus, maupun tambahan data bahan pakan lokal sama-sama membantu proyek ini.

## Alur Kerja

1. Cek daftar _issue_ terlebih dahulu atau buat issue baru bila belum ada.
2. Fork repositori, lalu buat branch baru sesuai jenis perubahan (`feat/...`, `fix/...`, `docs/...`, `data/...`).
3. Terapkan perubahan, tambahkan unit test bila relevan, dan perbarui dokumentasi yang terdampak.
4. Gunakan format [Conventional Commits](https://www.conventionalcommits.org/), misalnya `feat(solver): add bag rounding constraint` atau `data(ingredients): add palm kernel meal`.
5. Buka Pull Request dan isi checklist yang tersedia.

## Untuk Pengembang

- Kode memakai TypeScript ketat (`strict`); hindari `any` kecuali memang terpaksa dan beri alasan singkat di komentar.
- Logika solver dan persamaan nutrisi di `src/solver/` dan `src/utils/` harus tetap murni tanpa ketergantungan React agar bisa diuji deterministik di Vitest.
- Setiap perubahan pada model LP atau persamaan nutrisi wajib disertai unit test yang hasilnya bisa dicek manual, mencakup kasus layak (_feasible_) dan tidak layak (_infeasible_).
- Jangan menambahkan dependensi yang membutuhkan koneksi internet atau server saat aplikasi berjalan. Prinsip _offline-first_ adalah batas yang tidak ditawar.
- Pastikan seluruh gerbang lolos sebelum membuka PR:

```bash
npm run format:check
npm run typecheck
npm run lint
npm test
npm run build
```

- Perubahan UI perlu responsif di layar HP maupun desktop, memakai label aksesibel, menjaga rasio kontras warna, dan bisa dioperasikan lewat keyboard.

## Untuk Praktisi dan Ahli Nutrisi Ternak

Tambahan bahan pakan lokal maupun koreksi profil kebutuhan ternak sangat berguna, terutama bila disertai angka yang bisa dipertanggungjawabkan. Aturannya sederhana:

- Sertakan sumber data yang jelas (SNI, NRC, Hartadi, Kearl, Feedipedia, jurnal ilmiah, atau hasil uji laboratorium proksimat).
- Nyatakan basis pengukuran nilai (`as_fed` atau `dry_matter`) beserta kadar Bahan Kering (`BK` dalam `%`).
- Gunakan satuan baku: `%` untuk PK, SK, LK, Ca, P, TDN, dan asam amino; `kcal/kg` untuk EM unggas; `mg/kg` untuk mineral mikro/elektrolit `Na`, `K`, `Cl`, `S`.

### Cara Mengusulkan Bahan Pakan Baru

Untuk bahan baru yang akan masuk ke katalog sinkronisasi resmi, tambahkan baris pada `catalog-source/additions.csv` lalu bangun ulang JSON katalog dengan `node scripts/build-catalog.mjs`. Untuk sampel atau skema JSON rujukan, ikuti struktur di [docs/data-schema.md](docs/data-schema.md):

```json
{
  "id": "corn-ground",
  "name": "Jagung Giling",
  "nameEn": "Ground Corn",
  "category": "energy",
  "pricePerKg": 5500,
  "dryMatter": 86,
  "basis": "as_fed",
  "nutrients": { "cp": 8.5, "me_poultry": 3350, "cf": 2.2, "ca": 0.02, "p": 0.28 },
  "source": "NRC (1994) Nutrient Requirements of Poultry"
}
```

Kalau lebih nyaman tidak menyentuh kode atau CSV, kirim datanya lewat template issue **Feed Ingredient Data**.

## Melaporkan Bug Perhitungan

Saat melaporkan hitungan yang terasa janggal, lampirkan berkas ekspor `.feed.json` (atau daftar bahan, harga, basis, dan target nutrien), angka yang diharapkan menurut hitungan manual, dan angka yang keluar dari aplikasi.

## Sikap di Diskusi

Jaga diskusi di issue dan Pull Request tetap sopan, langsung ke pokok persoalan, dan saling menghargai antara latar belakang programmer maupun praktisi peternakan.
