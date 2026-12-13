# Kebijakan Keamanan

## Versi yang Didukung

| Versi              | Status Dukungan       |
| ------------------ | --------------------- |
| `main` / `v1.3.x`  | Didukung              |
| `< 1.3` (tag lama) | Tidak lagi diperbarui |

## Cara Melaporkan Kerentanan

Jangan menulis laporan celah keamanan di issue publik. Laporkan secara privat lewat [GitHub Private Vulnerability Reporting](https://github.com/WidyatamaX/OpenFormu/security/advisories/new) pada tab **Security -> Advisories** di repositori ini.

Sertakan informasi berikut agar penelusuran lebih cepat:

- Penjelasan celah dan potensi dampaknya
- Langkah reproduksi atau contoh berkas pemicu
- Versi aplikasi atau hash commit yang terdampak
- Saran perbaikan jika sudah ada

## Penanganan Laporan

Laporan yang masuk akan dikonfirmasi maksimal dalam 72 jam, dengan penilaian awal dalam 7 hari. Setelah perbaikan siap, advisory dipublikasikan bersama catatan rilis, dan nama pelapor dicantumkan bila berkenan.

## Area yang Relevan

Karena OpenFormu berjalan penuh di sisi klien tanpa server backend, fokus keamanan utama mencakup potensi XSS lewat impor berkas pengguna (`.feed.json`, CSV, TSV), keamanan rantai pasok dependensi npm/Rust/Gradle, integritas berkas `highs.wasm`, serta penanganan cache Service Worker.

## Tanda Tangan Digital Rilis

Aturan tanda tangan kode untuk biner rilis resmi dan prosedur pencabutan sertifikat dicatat di [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md).
