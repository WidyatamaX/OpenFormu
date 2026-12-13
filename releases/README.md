# Direktori Paket Rilis Lokal OpenFormu

Folder ini dipakai untuk menyimpan hasil unduhan paket rilis resmi **OpenFormu** di mesin lokal (misalnya `releases/v1.3.1/`) tanpa memasukkan file biner besar ke branch sumber `main`. Branch sumber tetap bersih agar mudah diverifikasi oleh F-Droid, Flathub, dan SignPath.

## Lokasi Unduhan Resmi

1. GitHub Releases: https://github.com/WidyatamaX/OpenFormu/releases
2. Arsip biner di branch `releases`: https://github.com/WidyatamaX/OpenFormu/tree/releases

## Daftar Berkas Rilis

| Berkas                                  | Target Platform               | Keterangan                            |
| :-------------------------------------- | :---------------------------- | :------------------------------------ |
| `OpenFormu-Windows-x64-setup.exe`       | Windows 64-bit (`x64`)        | Installer desktop Tauri v2 (NSIS)     |
| `OpenFormu-Windows-x86-32bit-setup.exe` | Windows 32-bit (`x86`)        | Installer desktop Windows 32-bit      |
| `OpenFormu-Windows-arm64-setup.exe`     | Windows ARM64                 | Installer desktop Snapdragon / ARM64  |
| `OpenFormu-Android.apk`                 | Android 7.0+                  | APK release-signed (Capacitor 8)      |
| `OpenFormu-Linux-x64.deb`               | Debian, Ubuntu, Mint, Pop!_OS | Paket `.deb` 64-bit                   |
| `OpenFormu-Linux-x64.rpm`               | Fedora, RHEL, openSUSE        | Paket `.rpm` 64-bit                   |
| `OpenFormu-Linux-x64.AppImage`          | Linux lintas distro           | Aplikasi portabel tanpa instalasi     |
| `openformu-offline-portable.zip`        | Web PWA Offline Portabel      | Bundel `dist/` + skrip peluncur lokal |
| `SHA256SUMS.txt`                        | Semua                         | Checksum SHA-256 seluruh aset rilis   |
