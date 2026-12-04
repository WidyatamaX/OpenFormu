# Panduan Distribusi Linux & Pengajuan OpenFormu ke Flathub

Dokumen ini merangkum kesiapan paket Linux **OpenFormu**, langkah pengajuan aplikasi ke **Flathub** secara **100% gratis** (lengkap dengan tanda tangan OSTree/GPG otomatis dari Flathub), cara verifikasi integritas & _cryptographic build provenance_ paket `.deb`, `.rpm`, dan `.AppImage` dari GitHub Releases, serta perintah uji build Flatpak di mesin Linux lokal.

---

## 1. Status Kesiapan Repositori

Hal-hal berikut sudah disiapkan langsung di repositori ini:

- **Application ID Kanonik:** `io.github.widyatamax.openformu` pada [src-tauri/tauri.conf.json](../src-tauri/tauri.conf.json), [packaging/linux/io.github.widyatamax.openformu.metainfo.xml](../packaging/linux/io.github.widyatamax.openformu.metainfo.xml), dan [packaging/linux/io.github.widyatamax.openformu.yml](../packaging/linux/io.github.widyatamax.openformu.yml).
- **Metadata AppStream 1.0:** [io.github.widyatamax.openformu.metainfo.xml](../packaging/linux/io.github.widyatamax.openformu.metainfo.xml) memuat lisensi `MIT`, metadata `CC0-1.0`, kategori `Science`/`Education`/`Utility`, rating konten `oars-1.1`, deskripsi bilingual (Inggris & Indonesia), tautan proyek resmi, serta riwayat rilis `1.2.0`.
- **Template Manifest Flatpak Tauri v2:** [io.github.widyatamax.openformu.yml](../packaging/linux/io.github.widyatamax.openformu.yml) menggunakan runtime `org.gnome.Platform` / `org.gnome.Sdk` versi `51` (berbasis Freedesktop SDK `26.08` yang aktif didukung dan sudah menyertakan **WebKitGTK 4.1** serta `libsoup 3.0`), ekstensi SDK `rust-stable` dan `node22`, serta izin sandbox minimal (_least privilege_: Wayland, fallback X11, IPC, DRI, jaringan opsional, dan ekspor file via XDG Desktop Portals tanpa `--filesystem=home`).
- **Build Paket Linux Otomatis di CI:** [.github/workflows/release-offline.yml](../.github/workflows/release-offline.yml) membangun 3 format Linux x64 secara otomatis di runner `ubuntu-latest`:
  - `OpenFormu-Linux-x64.deb` (Debian, Ubuntu, Linux Mint, Pop!_OS)
  - `OpenFormu-Linux-x64.rpm` (Fedora, RHEL, openSUSE, Rocky Linux)
  - `OpenFormu-Linux-x64.AppImage` (Portabel lintas distro tanpa instalasi)
- **Integritas & _Build Provenance_ Gratis:** Workflow rilis otomatis membuat `SHA256SUMS.txt` dan menandatangani _build provenance attestation_ menggunakan `actions/attest-build-provenance@v2` (berbasis OIDC GitHub + Sigstore, tanpa perlu membeli sertifikat).

---

## 2. Jalur 1 (Rekomendasi Linux): Pengajuan ke Flathub & _Signing_ Otomatis (Gratis)

Distribusi lewat **Flathub** adalah jalur terbaik dan **100% gratis** untuk pengguna Linux desktop (GNOME Software, KDE Discover, Mint Software Manager, maupun CLI `flatpak`). Setelah pengajuan disetujui, server build resmi Flathub akan membangun OpenFormu dari kode sumber di lingkungan terisolasi dan **menandatangani paket OSTree secara otomatis memakai kunci GPG resmi Flathub** sehingga tidak diperlukan pembelian sertifikat apa pun.

### Persiapan Sebelum Membuka Pull Request

1. **Buat dan Commit `src-tauri/Cargo.lock` Sebelum Tag Rilis untuk Flathub (Wajib untuk `--locked`):**
   `src-tauri/Cargo.lock` saat ini belum tersimpan di Git, sedangkan manifest Flatpak menjalankan `cargo build --release --offline --locked` dari checkout tag rilis. Tanpa `src-tauri/Cargo.lock` di commit tag tersebut, build sandbox Flathub akan langsung gagal.
   - **Cara Utama (Direkomendasikan):** Buat `src-tauri/Cargo.lock` di mesin yang memiliki Rust/Cargo (atau salin `Cargo.lock` yang dihasilkan oleh build CI GitHub Actions `build-linux`), lalu **commit ke `main` sebelum membuat tag rilis untuk Flathub**:

     ```bash
     cargo generate-lockfile --manifest-path src-tauri/Cargo.toml
     git add src-tauri/Cargo.lock
     git commit -m "chore(tauri): commit Cargo.lock for reproducible Flatpak builds"
     ```

   - **Alternatif _Fallback_ (Jika Tag Sudah Terlanjur Dibuat Tanpa `Cargo.lock`):** Sertakan file `Cargo.lock` (yang sama dengan yang dipakai `flatpak-cargo-generator`) di root fork `flathub`, lalu aktifkan blok komentar `type: file` (`path: Cargo.lock`, `dest: src-tauri`, `dest-filename: Cargo.lock`) pada bagian `sources:` di manifest `io.github.widyatamax.openformu.yml`.

2. **Merge ke `main`, Push Tag `v1.2.0`, dan Catat Hash Commit:**
   Setelah seluruh target `v1.2.0` (termasuk `src-tauri/Cargo.lock`) masuk ke `main` dan tag `v1.2.0` sudah di-push ke GitHub, ambil hash commit 40 karakter untuk disematkan di manifest:

   ```bash
   git rev-parse v1.2.0^{commit}
   ```

3. **Siapkan Tangkapan Layar Desktop Linux (16:9):**
   Saat ini `<screenshots>` di [io.github.widyatamax.openformu.metainfo.xml](../packaging/linux/io.github.widyatamax.openformu.metainfo.xml) merujuk ke tangkapan layar `fastlane/` sebagai metadata sementara. Sebelum mengirim PR ke Flathub, ambil tangkapan layar aplikasi OpenFormu versi desktop Linux (rasio 16:9, misalnya `1280x720` atau `1280x800`, tanpa status bar ponsel), simpan di repositori, lalu perbarui URL `<image>` agar mengarah ke tag rilis `v1.2.0` (bukan branch bergerak).

4. **Hasilkan Manifest Sumber Offline (`generated-sources-npm.json` & `generated-sources-cargo.json`):**
   Server build Flathub **tidak memiliki akses internet** saat menjalankan `build-commands`. Semua dependensi npm dan Cargo harus diekstrak ke file sumber Flatpak memakai [flatpak-builder-tools](https://github.com/flatpak/flatpak-builder-tools):

   ```bash
   # Siapkan environment Python untuk generator resmi Flathub
   python3 -m venv .venv-flathub
   source .venv-flathub/bin/activate
   pip install aiohttp tomlkit "git+https://github.com/flatpak/flatpak-builder-tools.git#subdirectory=node"

   # 1) Ekstrak cache npm offline dari package-lock.json
   # Catatan: jika package-lock.json dibuat di Windows, pastikan paket opsional Linux
   # (seperti rollup/esbuild/lightningcss/tailwindcss-oxide) ikut tercatat dengan
   # menjalankan `npm install --package-lock-only` di Linux terlebih dahulu.
   flatpak-node-generator npm package-lock.json -o generated-sources-npm.json

   # 2) Ekstrak crate Rust offline dari src-tauri/Cargo.lock
   curl -fsSLO https://raw.githubusercontent.com/flatpak/flatpak-builder-tools/master/cargo/flatpak-cargo-generator.py
   python3 flatpak-cargo-generator.py src-tauri/Cargo.lock -o generated-sources-cargo.json
   ```

### Langkah Membuka Pull Request ke `flathub/flathub`

1. **Fork & Checkout dari Branch `new-pr`:**
   Fork repositori [github.com/flathub/flathub](https://github.com/flathub/flathub), lalu buat branch baru **dari branch `new-pr`** (aturan wajib Flathub untuk aplikasi baru; jangan menargetkan `master`):

   ```bash
   git clone --branch new-pr https://github.com/<USERNAME_GITHUB>/flathub.git
   cd flathub
   git checkout -b add-openformu new-pr
   ```

2. **Salin Manifest & Sumber Offline:**
   - Salin `packaging/linux/io.github.widyatamax.openformu.yml`, `generated-sources-npm.json`, dan `generated-sources-cargo.json` ke root repositori fork `flathub` (tambahkan juga `Cargo.lock` dan aktifkan blok _fallback_ `type: file` jika tag rilis belum menyertakan `src-tauri/Cargo.lock`).
   - Buka `io.github.widyatamax.openformu.yml`, isi field `commit:` dengan hash 40 karakter dari tag `v1.2.0`, lalu hapus tanda komentar (`#`) pada baris:
     - `- generated-sources-npm.json`
     - `- generated-sources-cargo.json`
   - _(Opsional)_ Tambahkan `flathub.json` bila ingin membatasi arsitektur build tertentu (misalnya `{"only-arches": ["x86_64", "aarch64"]}`).
3. **Commit, Push, dan Buka PR ke `flathub/flathub` (`base: new-pr`):**
   - Setelah PR dibuka, pantau komentar otomatis **`@flathubbot`** yang menjalankan build uji di server Flathub beserta pemeriksaan `flatpak-builder-lint`.
   - Perbaiki bila ada catatan reviewer (biasanya terkait tangkapan layar desktop, deskripsi AppStream, atau perizinan sandbox).
4. **Aktifkan Lencana _Verified_ di Flathub (Gratis):**
   Setelah aplikasi resmi terbit, masuk ke [flathub.org](https://flathub.org) memakai akun GitHub `@WidyatamaX` dan hubungkan kepemilikan App ID `io.github.widyatamax.openformu` untuk memperoleh lencana **Verified** secara gratis.

---

## 3. Jalur 2: Verifikasi Paket `.deb`, `.rpm`, dan `.AppImage` dari GitHub Releases

Bagi pengguna Linux yang mengunduh langsung dari [GitHub Releases](https://github.com/WidyatamaX/OpenFormu/releases) tanpa Flathub, setiap rilis menyediakan verifikasi integritas berlapis secara gratis.

### A. Verifikasi Checksum `SHA256SUMS.txt`

Unduh paket Linux yang diinginkan beserta `SHA256SUMS.txt` dari halaman rilis yang sama, lalu verifikasi di terminal:

```bash
sha256sum -c --ignore-missing SHA256SUMS.txt
```

Output yang sah akan menampilkan status `OK` pada file yang Anda unduh (misalnya `OpenFormu-Linux-x64.AppImage: OK`).

### B. Verifikasi Kriptografis via GitHub Attestations / Cosign (Sigstore)

Workflow [.github/workflows/release-offline.yml](../.github/workflows/release-offline.yml) menghasilkan _SLSA Build Provenance Attestation_ melalui `actions/attest-build-provenance@v2` yang ditandatangani dengan kunci OIDC **Sigstore / Fulcio** dan dicatat di transparansi log **Rekor**. Verifikasi ini membuktikan secara kriptografis bahwa file benar-benar dibangun oleh GitHub Actions dari repositori resmi `WidyatamaX/OpenFormu` tanpa modifikasi pihak ketiga.

**Memakai GitHub CLI (`gh` — paling praktis):**

```bash
gh attestation verify OpenFormu-Linux-x64.AppImage --repo WidyatamaX/OpenFormu
gh attestation verify OpenFormu-Linux-x64.deb --repo WidyatamaX/OpenFormu
gh attestation verify OpenFormu-Linux-x64.rpm --repo WidyatamaX/OpenFormu
```

**Memakai `cosign` (Sigstore CLI) secara langsung:**

Jika lingkungan Anda lebih memilih verifikasi offline memakai `cosign`, unduh bundel attestation JSON dari GitHub lalu verifikasi dengan `cosign`:

```bash
# 1) Unduh bundel attestation Sigstore untuk artefak terkait
gh attestation download OpenFormu-Linux-x64.AppImage --repo WidyatamaX/OpenFormu

# 2) Verifikasi tanda tangan keyless OIDC GitHub Actions memakai cosign
cosign verify-blob-attestation \
  --bundle ./sha256-*.jsonl \
  --type https://slsa.dev/provenance/v1 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/WidyatamaX/OpenFormu/\.github/workflows/release-offline\.yml@refs/(tags|heads)/.*$' \
  OpenFormu-Linux-x64.AppImage
```

> **Catatan Instalasi Cepat di Linux:**
>
> - **Debian / Ubuntu:** `sudo apt install ./OpenFormu-Linux-x64.deb`
> - **Fedora / openSUSE:** `sudo dnf install ./OpenFormu-Linux-x64.rpm`
> - **AppImage:** `chmod +x OpenFormu-Linux-x64.AppImage && ./OpenFormu-Linux-x64.AppImage` _(jika distro terbaru tidak menyertakan `libfuse2`, jalankan dengan `./OpenFormu-Linux-x64.AppImage --appimage-extract-and-run`)_.

---

## 4. Perintah Uji Build Flatpak & Validasi Metadata Secara Lokal

Sebelum mengirim PR ke Flathub, uji manifest dan metadata AppStream secara lokal di komputer Linux (atau WSL2 Linux dengan dukungan Flatpak):

### 1. Pasang Runtime GNOME 51, SDK Extensions, dan Flatpak Builder

```bash
flatpak remote-add --if-not-exists --user flathub https://dl.flathub.org/repo/flathub.flatpakrepo

flatpak install --user flathub \
  org.gnome.Platform//51 \
  org.gnome.Sdk//51 \
  org.freedesktop.Sdk.Extension.rust-stable//26.08 \
  org.freedesktop.Sdk.Extension.node22//26.08 \
  org.flatpak.Builder
```

> **Catatan Runtime Flathub:** Cabang `org.gnome.Platform//51` (`Freedesktop 26.08`) adalah runtime stabil terbaru yang aktif didukung oleh Flathub (cabang `50` / `25.08` juga masih didukung, sedangkan cabang lama seperti `48` / `24.08` sudah EOL dan akan ditolak oleh pemeriksaan `runtime-is-eol` Flathub).

### 2. Validasi File AppStream Metainfo

```bash
# Validasi ketat memakai appstreamcli (paket: appstream)
appstreamcli validate --pedantic packaging/linux/io.github.widyatamax.openformu.metainfo.xml

# Validasi memakai linter resmi Flathub
flatpak run --command=flatpak-builder-lint org.flatpak.Builder appstream \
  packaging/linux/io.github.widyatamax.openformu.metainfo.xml
```

### 3. Build, Pasang, dan Jalankan Flatpak Uji

Pastikan `generated-sources-npm.json` dan `generated-sources-cargo.json` sudah dibuat di direktori yang sama dengan manifest serta kedua barisnya sudah diaktifkan (hapus `#`):

```bash
# Uji linter manifest sebelum build
flatpak run --command=flatpak-builder-lint org.flatpak.Builder manifest \
  packaging/linux/io.github.widyatamax.openformu.yml

# Build & instalasi lokal ke repositori Flatpak user
flatpak run org.flatpak.Builder \
  --force-clean \
  --sandbox \
  --user \
  --install \
  --install-deps-from=flathub \
  --ccache \
  --mirror-screenshots-url=https://dl.flathub.org/media/ \
  --repo=repo \
  builddir \
  packaging/linux/io.github.widyatamax.openformu.yml

# Audit hasil repositori OSTree dengan flatpak-builder-lint
flatpak run --command=flatpak-builder-lint org.flatpak.Builder repo repo

# Jalankan aplikasi hasil build Flatpak
flatpak run io.github.widyatamax.openformu
```

> **Troubleshooting Grafik NVIDIA / Wayland (WebKitGTK):**
> Jika layar WebKitGTK tampil kosong pada sebagian driver NVIDIA proprietari di Wayland, uji dengan menonaktifkan renderer DMABUF sementara saat menjalankan aplikasi:
> `flatpak run --env=WEBKIT_DISABLE_DMABUF_RENDERER=1 io.github.widyatamax.openformu`
