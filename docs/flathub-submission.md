# Panduan Distribusi Linux dan Flathub

Dokumen ini mencakup konfigurasi paket Linux **OpenFormu**, cara pengajuan ke **Flathub**, verifikasi integritas berkas `.deb`, `.rpm`, dan `.AppImage` dari GitHub Releases, serta pengujian build Flatpak di mesin Linux lokal.

## Persiapan di Repositori

- Application ID kanonik `io.github.widyatamax.openformu` sudah diseragamkan pada [src-tauri/tauri.conf.json](../src-tauri/tauri.conf.json), [packaging/linux/io.github.widyatamax.openformu.metainfo.xml](../packaging/linux/io.github.widyatamax.openformu.metainfo.xml), dan [packaging/linux/io.github.widyatamax.openformu.yml](../packaging/linux/io.github.widyatamax.openformu.yml).
- Metadata AppStream 1.0 di [io.github.widyatamax.openformu.metainfo.xml](../packaging/linux/io.github.widyatamax.openformu.metainfo.xml) memuat lisensi `MIT`, metadata `CC0-1.0`, rating `oars-1.1`, deskripsi Inggris dan Indonesia, serta tautan tangkapan layar desktop.
- Manifest Flatpak [io.github.widyatamax.openformu.yml](../packaging/linux/io.github.widyatamax.openformu.yml) memakai runtime `org.gnome.Platform` / `org.gnome.Sdk` versi `51` (Freedesktop SDK `26.08` dengan WebKitGTK 4.1 dan `libsoup 3.0`), ekstensi SDK `rust-stable` dan `node22`, serta izin sandbox minimal (Wayland, fallback X11, IPC, DRI, jaringan opsional, dan ekspor berkas via XDG Desktop Portals tanpa `--filesystem=home`).
- Workflow [.github/workflows/release-offline.yml](../.github/workflows/release-offline.yml) membangun paket `OpenFormu-Linux-x64.deb`, `OpenFormu-Linux-x64.rpm`, dan `OpenFormu-Linux-x64.AppImage` secara otomatis di runner `ubuntu-latest`, lengkap dengan `SHA256SUMS.txt` dan atestasi SLSA lewat `actions/attest-build-provenance@v2`.

## Pengajuan ke Flathub

Jika diterima di Flathub, server build Flathub mengompilasi OpenFormu langsung dari kode sumber lalu menandatangani repositori OSTree dengan kunci GPG resmi Flathub.

### Langkah Sebelum Membuka Pull Request

1. Pastikan `src-tauri/Cargo.lock` sudah di-commit sebelum membuat tag rilis karena manifest menjalankan `cargo build --release --offline --locked`:

   ```bash
   cargo generate-lockfile --manifest-path src-tauri/Cargo.toml
   git add src-tauri/Cargo.lock
   git commit -m "chore(tauri): commit Cargo.lock for reproducible Flatpak builds"
   ```

   Jika tag sudah dibuat tanpa `Cargo.lock`, salin `Cargo.lock` yang sama dengan hasil generator ke root fork `flathub` lalu aktifkan blok fallback `type: file` di `sources:` pada `io.github.widyatamax.openformu.yml`.

2. Perbarui tag rilis pada `metainfo.xml`, merge ke `main`, buat tag rilis (misalnya `v1.4.2`), lalu catat hash commit 40 karakter untuk disematkan ke manifest:

   ```bash
   git rev-parse v1.4.2^{commit}
   ```

3. Empat tangkapan layar desktop 16:9 (`1280x720`) tersimpan di `packaging/linux/screenshots/`. Pastikan URL `<image>` di `metainfo.xml` menunjuk ke tag rilis tetap, bukan branch bergerak.

4. Buat daftar sumber offline (`generated-sources-npm.json` dan `generated-sources-cargo.json`) karena server build Flathub berjalan tanpa akses internet:

   ```bash
   python3 -m venv .venv-flathub
   source .venv-flathub/bin/activate
   pip install aiohttp tomlkit "git+https://github.com/flatpak/flatpak-builder-tools.git#subdirectory=node"

   # Jika package-lock.json dibuat di Windows, jalankan `npm install --package-lock-only`
   # di Linux terlebih dahulu agar paket opsional Linux ikut tercatat.
   flatpak-node-generator npm package-lock.json -o generated-sources-npm.json

   curl -fsSLO https://raw.githubusercontent.com/flatpak/flatpak-builder-tools/master/cargo/flatpak-cargo-generator.py
   python3 flatpak-cargo-generator.py src-tauri/Cargo.lock -o generated-sources-cargo.json
   ```

### Membuka Pull Request ke `flathub/flathub`

1. Fork [github.com/flathub/flathub](https://github.com/flathub/flathub) dan buat branch baru dari `new-pr` (aturan Flathub untuk aplikasi baru, bukan dari `master`):

   ```bash
   git clone --branch new-pr https://github.com/<USERNAME_GITHUB>/flathub.git
   cd flathub
   git checkout -b add-openformu new-pr
   ```

2. Salin `packaging/linux/io.github.widyatamax.openformu.yml`, `generated-sources-npm.json`, dan `generated-sources-cargo.json` ke root fork tersebut. Isi field `commit:` dengan hash 40 karakter dari tag rilis dan hapus tanda `#` pada baris `- generated-sources-npm.json` serta `- generated-sources-cargo.json`.
3. Dorong branch dan buka PR ke `flathub/flathub` dengan base `new-pr`. Pantau hasil uji otomatis dari `@flathubbot` beserta laporan `flatpak-builder-lint`.
4. Setelah aplikasi terbit, masuk ke [flathub.org](https://flathub.org) memakai akun `@WidyatamaX` untuk menghubungkan kepemilikan App ID `io.github.widyatamax.openformu` dan mengaktifkan status Verified.

## Instalasi dan Verifikasi Paket dari GitHub Releases

Instalasi cepat paket dari [GitHub Releases](https://github.com/WidyatamaX/OpenFormu/releases):

- Debian / Ubuntu / Mint: `sudo apt install ./OpenFormu-Linux-x64.deb`
- Fedora / RHEL / openSUSE: `sudo dnf install ./OpenFormu-Linux-x64.rpm`
- AppImage lintas distro: `chmod +x OpenFormu-Linux-x64.AppImage && ./OpenFormu-Linux-x64.AppImage` (bila distro tidak menyertakan `libfuse2`, tambahkan `--appimage-extract-and-run`)

### Verifikasi Checksum SHA-256

Unduh paket dan `SHA256SUMS.txt` dari halaman rilis yang sama, lalu jalankan:

```bash
sha256sum -c --ignore-missing SHA256SUMS.txt
```

### Verifikasi Build Provenance (GitHub CLI atau Cosign)

Untuk memastikan berkas benar-benar dibangun oleh GitHub Actions dari repositori `WidyatamaX/OpenFormu`:

```bash
gh attestation verify OpenFormu-Linux-x64.AppImage --repo WidyatamaX/OpenFormu
gh attestation verify OpenFormu-Linux-x64.deb --repo WidyatamaX/OpenFormu
gh attestation verify OpenFormu-Linux-x64.rpm --repo WidyatamaX/OpenFormu
```

Atau secara offline memakai `cosign`:

```bash
gh attestation download OpenFormu-Linux-x64.AppImage --repo WidyatamaX/OpenFormu

cosign verify-blob-attestation \
  --bundle ./sha256-*.jsonl \
  --type https://slsa.dev/provenance/v1 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/WidyatamaX/OpenFormu/\.github/workflows/release-offline\.yml@refs/(tags|heads)/.*$' \
  OpenFormu-Linux-x64.AppImage
```

## Uji Build Flatpak Secara Lokal

1. Pasang runtime GNOME 51, ekstensi SDK, dan Flatpak Builder:

   ```bash
   flatpak remote-add --if-not-exists --user flathub https://dl.flathub.org/repo/flathub.flatpakrepo

   flatpak install --user flathub \
     org.gnome.Platform//51 \
     org.gnome.Sdk//51 \
     org.freedesktop.Sdk.Extension.rust-stable//26.08 \
     org.freedesktop.Sdk.Extension.node22//26.08 \
     org.flatpak.Builder
   ```

2. Validasi file AppStream dan manifest:

   ```bash
   appstreamcli validate --pedantic packaging/linux/io.github.widyatamax.openformu.metainfo.xml

   flatpak run --command=flatpak-builder-lint org.flatpak.Builder appstream \
     packaging/linux/io.github.widyatamax.openformu.metainfo.xml

   flatpak run --command=flatpak-builder-lint org.flatpak.Builder manifest \
     packaging/linux/io.github.widyatamax.openformu.yml
   ```

3. Build, pasang lokal, cek repositori OSTree, lalu jalankan aplikasi:

   ```bash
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

   flatpak run --command=flatpak-builder-lint org.flatpak.Builder repo repo
   flatpak run io.github.widyatamax.openformu
   ```

Jika layar WebKitGTK tampil kosong pada sebagian driver NVIDIA proprietari di Wayland, uji sementara dengan mematikan renderer DMABUF:

```bash
flatpak run --env=WEBKIT_DISABLE_DMABUF_RENDERER=1 io.github.widyatamax.openformu
```
