## Ringkasan

<!-- Apa yang diubah dan mengapa? -->

Closes #

## Jenis Perubahan

- [ ] Fitur baru
- [ ] Perbaikan bug
- [ ] Solver / matematika formulasi
- [ ] Data bahan pakan / profil nutrien
- [ ] UI / UX
- [ ] Dokumentasi
- [ ] Refactor / chore

## Checklist Sebelum Merge

### Umum

- [ ] Judul PR mengikuti Conventional Commits
- [ ] `npm run format:check`, `npm run typecheck`, `npm run lint`, `npm test`, dan `npm run build` lulus
- [ ] Tidak ada `any` / `@ts-ignore` tanpa alasan jelas
- [ ] Tidak menambah ketergantungan runtime ke jaringan (offline-first tetap terjaga)

### Akurasi Formulasi (jika relevan)

- [ ] Unit test mencakup kasus feasible dan infeasible
- [ ] Basis As-Fed / BK konsisten dan satuan benar
- [ ] Hasil diverifikasi terhadap hitungan manual atau referensi

### Data (jika relevan)

- [ ] Sumber data dicantumkan
- [ ] Sesuai skema di `docs/data-schema.md`

### UI (jika relevan)

- [ ] Responsif di mobile dan desktop
- [ ] Aksesibel (label, kontras, navigasi keyboard)
- [ ] Screenshot atau rekaman singkat dilampirkan

### Dokumentasi

- [ ] `README.md`, `CHANGELOG.md`, atau dokumen terkait di `docs/` sudah disesuaikan
