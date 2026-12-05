# OpenFormu Release Binaries (v1.2.0)

Branch khusus ini menyimpan salinan file installer dan paket siap pakai **OpenFormu** dalam struktur folder (`v1.2.0/`) agar mudah ditelusuri dan diunduh langsung dari repositori, sementara branch `main` tetap bersih berisi kode sumber untuk F-Droid, Flathub, dan SignPath.

## Isi Folder `v1.2.0/`

- `OpenFormu-Windows-x64-setup.exe` — Installer desktop Windows 64-bit (Tauri v2 NSIS)
- `OpenFormu-Windows-x86-32bit-setup.exe` — Installer desktop Windows 32-bit
- `OpenFormu-Windows-arm64-setup.exe` — Installer desktop Windows ARM64
- `OpenFormu-Android.apk` — APK Android _release-signed_ (Capacitor 8, `io.github.widyatamax.openformu`)
- `OpenFormu-Linux-x64.deb` — Paket Debian/Ubuntu/Mint/Pop!_OS (64-bit)
- `OpenFormu-Linux-x64.rpm` — Paket Fedora/RHEL/openSUSE (64-bit)
- `OpenFormu-Linux-x64.AppImage` — Aplikasi Linux portabel lintas distro
- `openformu-offline-portable.zip` — Bundel PWA/web offline portabel (`dist/` + `server.mjs` + skrip launcher Windows/Mac/Linux)
- `SHA256SUMS.txt` — Checksum SHA-256 resmi seluruh artefak

Halaman rilis utama: https://github.com/WidyatamaX/OpenFormu/releases/tag/v1.2.0