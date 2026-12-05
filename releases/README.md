# Folder File Installer & Paket Siap Pakai OpenFormu

Folder ini disediakan sebagai direktori seragam untuk menyimpan hasil build rilis resmi **OpenFormu** di komputer lokal (`releases/v1.2.0/`) tanpa mencemari branch sumber `main` dengan file biner besar (yang juga harus tetap bersih untuk verifikasi **F-Droid**, **Flathub**, dan **SignPath**).

## Lokasi File Rilis di GitHub

1. **Halaman GitHub Releases (Utama):**
   https://github.com/WidyatamaX/OpenFormu/releases/tag/v1.2.0
2. **Folder di Dalam Repositori (Branch `releases`):**
   https://github.com/WidyatamaX/OpenFormu/tree/releases/v1.2.0

## Daftar File & Kegunaannya

| File                                    | Platform / Target                 | Keterangan                                      |
| :-------------------------------------- | :-------------------------------- | :---------------------------------------------- |
| `OpenFormu-Windows-x64-setup.exe`       | Windows 64-bit (`x64`)            | Installer desktop Tauri v2 (NSIS)               |
| `OpenFormu-Windows-x86-32bit-setup.exe` | Windows 32-bit (`x86`)            | Installer desktop untuk Windows 32-bit          |
| `OpenFormu-Windows-arm64-setup.exe`     | Windows ARM64                     | Installer desktop untuk Snapdragon / ARM64      |
| `OpenFormu-Android.apk`                 | Android 7.0+                      | APK _release-signed_ (Capacitor 8)              |
| `OpenFormu-Linux-x64.deb`               | Debian / Ubuntu / Mint / Pop!\_OS | Paket `.deb` 64-bit                             |
| `OpenFormu-Linux-x64.rpm`               | Fedora / RHEL / openSUSE          | Paket `.rpm` 64-bit                             |
| `OpenFormu-Linux-x64.AppImage`          | Linux lintas distro               | Aplikasi portabel tanpa instalasi               |
| `openformu-offline-portable.zip`        | PWA / Server Offline Portabel     | Bundel web `dist/` + launcher Windows/Mac/Linux |
| `SHA256SUMS.txt`                        | Semua                             | Checksum SHA-256 resmi seluruh file rilis       |
