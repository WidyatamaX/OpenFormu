# Kebijakan Keamanan

## Versi yang Didukung

| Versi              | Didukung |
| ------------------ | -------- |
| `main` / `v1.2.x`  | ✅       |
| `< 1.2` (tag lama) | ❌       |

## Melaporkan Kerentanan

**Jangan** melaporkan kerentanan melalui issue publik.

Gunakan fitur [GitHub Private Vulnerability Reporting](../../security/advisories/new) pada tab **Security → Advisories** repositori ini dengan menyertakan:

- Deskripsi dan dampak kerentanan
- Langkah reproduksi / proof-of-concept
- Versi/commit yang terdampak
- Saran perbaikan (opsional)

## Proses

- Konfirmasi penerimaan dalam **72 jam**.
- Penilaian awal dalam **7 hari**.
- Perbaikan dan advisory dipublikasikan setelah patch tersedia; pelapor akan dikreditkan bila berkenan.

## Ruang Lingkup Khusus

Karena OpenFormu berjalan sepenuhnya di sisi klien, area yang relevan meliputi: XSS melalui data impor (JSON/CSV), _supply-chain_ dependensi npm, integritas file WASM, dan cache Service Worker.

## Kebijakan Code Signing

Kebijakan tanda tangan digital rilis biner resmi dan prosedur pencabutan sertifikat didokumentasikan di [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md).
