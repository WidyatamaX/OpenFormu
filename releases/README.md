# Local OpenFormu Release Directory

This directory is for storing downloaded official **OpenFormu** release artifacts locally (for example, `releases/v1.4.2/`) without committing large binaries to the `main` source branch. Keeping binaries out of `main` makes source verification simpler for F-Droid, Flathub, and SignPath.

## Official download location

- GitHub Releases: https://github.com/WidyatamaX/OpenFormu/releases

## Release artifacts

| File                                    | Target platform               | Description                                |
| :-------------------------------------- | :---------------------------- | :----------------------------------------- |
| `OpenFormu-Windows-x64-setup.exe`       | Windows 64-bit (`x64`)        | Tauri v2 NSIS desktop installer            |
| `OpenFormu-Windows-x86-32bit-setup.exe` | Windows 32-bit (`x86`)        | Windows 32-bit desktop installer           |
| `OpenFormu-Windows-arm64-setup.exe`     | Windows ARM64                 | Snapdragon / ARM64 desktop installer       |
| `OpenFormu-Android.apk`                 | Android 7.0+                  | Release-signed APK (Capacitor 8)           |
| `OpenFormu-Linux-x64.deb`               | Debian, Ubuntu, Mint, Pop!_OS | 64-bit `.deb` package                      |
| `OpenFormu-Linux-x64.rpm`               | Fedora, RHEL, openSUSE        | 64-bit `.rpm` package                      |
| `OpenFormu-Linux-x64.AppImage`          | Cross-distro Linux            | Portable executable without installation   |
| `openformu-offline-portable.zip`        | Portable Offline Web PWA      | Static `dist/` build with local launchers  |
| `SHA256SUMS.txt`                        | All                           | SHA-256 checksums for all release binaries |
