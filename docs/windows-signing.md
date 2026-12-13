# Panduan Tanda Tangan Digital Windows

Dokumen ini merangkum tiga jalur legal dan gratis untuk menandatangani paket Windows **OpenFormu** (`x64`, `32-bit x86`, dan `ARM64`) agar peringatan Windows Defender / SmartScreen berkurang secara wajar.

## Persiapan yang Sudah Ada di Repositori

- Workflow [.github/workflows/release-offline.yml](../.github/workflows/release-offline.yml) membangun tiga installer NSIS pada runner `windows-latest`: `OpenFormu-Windows-x64-setup.exe`, `OpenFormu-Windows-x86-32bit-setup.exe`, dan `OpenFormu-Windows-arm64-setup.exe`.
- Jika Secrets dan Variables SignPath terisi, workflow otomatis mengirim artefak `.exe` ke `signpath/github-action-submit-signing-request@v3` lalu membuat `SHA256SUMS.txt`.
- [CODE_SIGNING_POLICY.md](../CODE_SIGNING_POLICY.md) tersedia di root repositori dan ditautkan dari `README.md` serta `SECURITY.md` sesuai syarat evaluasi SignPath Foundation.
- Konfigurasi WebView2 di `src-tauri/tauri.conf.json` sudah tidak memakai flag penonaktifan SmartScreen agar lolos tinjauan SignPath dan Microsoft Store.

## Jalur 1: SignPath Foundation untuk GitHub Releases

Jalur ini dipakai untuk menandatangani langsung file `.exe` yang dibagikan di halaman GitHub Releases.

### Prasyarat

1. Akun GitHub maintainer (`@WidyatamaX`) harus mengaktifkan 2FA / MFA.
2. Repositori bersifat publik dan berlisensi OSI (`MIT`) tanpa bagian proprietary.
3. Sudah ada rilis publik di [GitHub Releases](https://github.com/WidyatamaX/OpenFormu/releases) beserta `CODE_SIGNING_POLICY.md` di branch `main`.

### Pendaftaran dan Konfigurasi

1. Daftar di [signpath.org/apply](https://signpath.org/apply) dengan data berikut:
   - Repository URL: `https://github.com/WidyatamaX/OpenFormu`
   - License: `MIT`
   - Code Signing Policy URL: `https://github.com/WidyatamaX/OpenFormu/blob/main/CODE_SIGNING_POLICY.md`
   - Build System: GitHub Actions (`.github/workflows/release-offline.yml`)
2. Setelah disetujui, buka dashboard SignPath: catat **Organization ID**, buat Project dengan slug `openformu`, sambungkan **Trusted Build System** ke `WidyatamaX/OpenFormu`, dan aktifkan Signing Policy `release-signing`.
3. Pastikan **Artifact Configuration** memuat elemen root `<zip-file>` yang mencocokkan `*.exe`, karena `actions/upload-artifact@v4` membungkus artefak ke dalam `.zip`.
4. Buat Submitter User khusus CI dan salin API Token-nya.
5. Simpan konfigurasi di **GitHub Repo -> Settings -> Secrets and variables -> Actions**:
   - Secret: `SIGNPATH_API_TOKEN`
   - Variables: `SIGNPATH_ORGANIZATION_ID`, plus opsional `SIGNPATH_PROJECT_SLUG` (default `openformu`), `SIGNPATH_SIGNING_POLICY_SLUG` (default `release-signing`), dan `SIGNPATH_ARTIFACT_CONFIGURATION_SLUG`.
6. Saat tag rilis baru didorong, workflow menunggu persetujuan manual di dashboard SignPath hingga 60 menit (`wait-for-completion-timeout-in-seconds: 3600`) untuk ketiga arsitektur. Setelah disetujui, file `.exe` bertanda tangan otomatis diunduh kembali dan dilampirkan ke GitHub Releases.

### Verifikasi Tanda Tangan di Windows

Setelah mengunduh installer, cek tanda tangannya lewat PowerShell:

```powershell
Get-AuthenticodeSignature .\OpenFormu-Windows-x64-setup.exe | Format-List Status, SignerCertificate, TimeStamperCertificate
```

Installer bertanda tangan resmi akan menampilkan `Status : Valid` dengan penerbit **SignPath Foundation**.

## Jalur 2: Microsoft Store via MSIX

Bagi pengguna Windows umum yang ingin memasang langsung tanpa peringatan _Unknown Publisher_, Microsoft Store menandatangani ulang paket `.msix` secara otomatis setelah lulus sertifikasi.

1. Daftar akun pengembang individu gratis di [storedeveloper.microsoft.com](https://storedeveloper.microsoft.com) dengan verifikasi identitas.
2. Di [Microsoft Partner Center](https://partner.microsoft.com/dashboard/), buat produk baru (**MSIX or PWA app**), pesan nama **OpenFormu**, lalu catat `Package/Identity/Name`, `Package/Identity/Publisher` (`CN=...`), dan `PublisherDisplayName` dari menu **Product identity**.
3. Kemas hasil build Tauri (`openformu.exe`) bersama `AppxManifest.xml` menjadi paket `.msix` memakai WinApp CLI (`winget install Microsoft.winappcli --source winget`) atau MSIX Packaging Tool.
4. Unggah `.msix` ke Partner Center. Setelah sertifikasi selesai, Microsoft melakukan _re-signing_ dengan sertifikat resmi Store tanpa perlu membeli sertifikat komersial.

## Jalur 3: Laporan False Positive Windows Defender (WDSI)

Rilis baru yang belum punya riwayat unduhan luas kadang tetap memicu peringatan sementara di Windows Defender atau SmartScreen. Ajukan peninjauan gratis lewat Microsoft Security Intelligence:

1. Buka [Microsoft Security Intelligence (WDSI) File Submission](https://www.microsoft.com/en-us/wdsi/filesubmission/).
2. Masuk memakai akun Microsoft lalu pilih **Software developer/vendor**.
3. Unggah installer `.exe` rilis resmi dan pilih _"Incorrectly detected as malware or PUA"_.
4. Cantumkan tautan repositori `https://github.com/WidyatamaX/OpenFormu` dan simpan **Submission ID** untuk memantau pembaruan definisi Defender.
