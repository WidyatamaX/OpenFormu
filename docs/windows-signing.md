# Panduan Mendapatkan Tanda Tangan Digital Windows (Gratis & Legal)

Dokumen ini menjelaskan 3 jalur resmi dan **100% gratis** agar aplikasi Windows **OpenFormu** (`x64`, `32-bit x86`, dan `ARM64`) mendapatkan tanda tangan digital (_code signing_) tepercaya dan meminimalkan peringatan Windows Defender / SmartScreen secara legal.

---

## Status Kesiapan Repositori

Hal-hal berikut sudah disiapkan langsung di repositori ini:

- **Multi-Arsitektur Windows di CI:** [.github/workflows/release-offline.yml](../.github/workflows/release-offline.yml) sudah dikonfigurasi untuk membangun 3 installer NSIS sekaligus di runner resmi `windows-latest`:
  - `OpenFormu-Windows-x64-setup.exe` (Windows 64-bit)
  - `OpenFormu-Windows-x86-32bit-setup.exe` (Windows 32-bit)
  - `OpenFormu-Windows-arm64-setup.exe` (Windows ARM64 / Snapdragon)
- **Integrasi Otomatis SignPath Foundation:** Workflow otomatis mengirim artefak `.exe` ke `signpath/github-action-submit-signing-request@v3` begitu Secrets & Variables SignPath diisi, lalu menghasilkan `SHA256SUMS.txt`.
- **Kebijakan Publik Code Signing:** [CODE_SIGNING_POLICY.md](../CODE_SIGNING_POLICY.md) sudah tersedia dan ditautkan di `README.md` serta `SECURITY.md` sesuai standar evaluasi SignPath Foundation.
- **Konfigurasi WebView2 Bersih:** Flag `--disable-features=msSmartScreenProtection` sudah dihapus dari `src-tauri/tauri.conf.json` agar lolos pemeriksaan keamanan Microsoft Store dan SignPath.

---

## Jalur 1 (Rekomendasi GitHub Releases): SignPath Foundation (Gratis)

Cocok untuk menandatangani langsung file installer `.exe` (`x64`, `32-bit x86`, `ARM64`) yang diunduh pengguna dari **GitHub Releases**.

### Syarat Wajib Sebelum Mendaftar

1. **Aktifkan MFA / 2FA di akun GitHub Anda (`@WidyatamaX`)** — SignPath Foundation mewajibkan 2FA pada seluruh maintainer repositori.
2. **Repositori publik berlisensi OSI (`MIT`)** tanpa kode proprietary/dual-licensing komersial — _sudah terpenuhi_.
3. **Sudah ada rilis publik yang bisa diunduh** di [GitHub Releases](https://github.com/WidyatamaX/OpenFormu/releases) beserta `CODE_SIGNING_POLICY.md` di branch `main` — pastikan perubahan ini sudah di-merge ke `main` sebelum mengirim formulir pengajuan.

### Langkah Pendaftaran & Aktivasi

1. **Ajukan Proyek di SignPath Foundation:**
   Buka [signpath.org/apply](https://signpath.org/apply) (halaman utama: [signpath.org](https://signpath.org/)) dan isi formulir pengajuan proyek Open Source dengan data:
   - **Repository URL:** `https://github.com/WidyatamaX/OpenFormu`
   - **License:** `MIT`
   - **Code Signing Policy URL:** `https://github.com/WidyatamaX/OpenFormu/blob/main/CODE_SIGNING_POLICY.md`
   - **Build System:** `GitHub Actions` (`.github/workflows/release-offline.yml`)
2. **Konfigurasi Proyek di Dashboard SignPath (Setelah Disetujui):**
   - Catat **Organization ID**, buat **Project** dengan slug `openformu`, hubungkan **Trusted Build System** ke repositori GitHub `WidyatamaX/OpenFormu` (branch/tag rilis), dan aktifkan **Signing Policy** `release-signing`.
   - Atur **Artifact Configuration** proyek SignPath (default atau slug khusus) dengan elemen root `<zip-file>` yang mencocokkan `*.exe` (karena `actions/upload-artifact@v4` selalu membungkus file artefak `.exe` ke dalam arsip `.zip` saat diunggah ke GitHub Actions).
   - Buat **Submitter User** khusus CI lalu buat **API Token** untuk GitHub Actions.
3. **Tambahkan Secrets & Variables di GitHub Repository:**
   Buka **GitHub Repo → Settings → Secrets and variables → Actions**:
   - Di tab **Secrets**, tambahkan:
     - `SIGNPATH_API_TOKEN` — API token submitter dari dashboard SignPath.
   - Di tab **Variables**, tambahkan:
     - `SIGNPATH_ORGANIZATION_ID` — Organization ID dari SignPath.
     - `SIGNPATH_PROJECT_SLUG` — `openformu` _(opsional, default workflow sudah `openformu`)_.
     - `SIGNPATH_SIGNING_POLICY_SLUG` — `release-signing` _(opsional, default workflow sudah `release-signing`)_.
     - `SIGNPATH_ARTIFACT_CONFIGURATION_SLUG` — slug Artifact Configuration khusus _(opsional; jika tidak diisi, SignPath memakai Artifact Configuration default proyek)_.
4. **Setujui (_Approve_) Permintaan Saat Rilis:**
   Saat Anda membuat tag rilis baru (misalnya `v1.2.0`), workflow akan berhenti sejenak menunggu persetujuan di dashboard SignPath dengan batas waktu **60 menit** (`wait-for-completion-timeout-in-seconds: 3600`) untuk ketiga arsitektur (`x64`, `x86-32bit`, `arm64`). Buka dashboard SignPath dalam rentang 60 menit tersebut, verifikasi commit & artefak, lalu klik **Approve** — setelah itu workflow otomatis mengekstrak dan mengunduh `.exe` bertanda tangan resmi lalu melampirkannya ke GitHub Releases.

### Cara Memverifikasi Tanda Tangan Digital di Windows

Setelah mengunduh installer hasil rilis, jalankan di PowerShell:

```powershell
Get-AuthenticodeSignature .\OpenFormu-Windows-x64-setup.exe | Format-List Status, SignerCertificate, TimeStamperCertificate
```

Hasil yang sah akan menampilkan `Status : Valid` dengan penerbit **SignPath Foundation**.

---

## Jalur 2 (Rekomendasi Pengguna Umum): Microsoft Store via MSIX (Gratis)

Jika Anda ingin pengguna Windows tinggal klik **Install** di **Microsoft Store** tanpa peringatan SmartScreen _Unknown Publisher_ sama sekali:

1. **Daftar Akun Pengembang Individu Gratis (\$0, Tanpa Kartu Kredit):**
   Buka portal pendaftaran baru di [storedeveloper.microsoft.com](https://storedeveloper.microsoft.com) _(gunakan alamat ini agar tidak diarahkan ke halaman lama yang menampilkan biaya)_. Siapkan dokumen identitas resmi (KTP/Paspor) dan _selfie_ untuk verifikasi identitas.
2. **Pesan Nama Produk di Microsoft Partner Center:**
   Masuk ke [Microsoft Partner Center](https://partner.microsoft.com/dashboard/), buat produk baru (**MSIX or PWA app**), pesan nama **OpenFormu**, lalu catat dari menu **Product identity**:
   - `Package/Identity/Name`
   - `Package/Identity/Publisher` (`CN=...`)
   - `PublisherDisplayName`
3. **Kemas Biner Tauri v2 ke Format `.msix`:**
   Microsoft menyediakan **WinApp CLI** (`winget install Microsoft.winappcli --source winget`) atau **MSIX Packaging Tool** (di Microsoft Store) untuk membungkus biner `openformu.exe` hasil `npx tauri build` beserta `AppxManifest.xml` (menggunakan `Identity Name` & `Publisher` dari Partner Center) menjadi paket `.msix`.
4. **Unggah ke Microsoft Partner Center (Re-Signing Gratis oleh Microsoft):**
   Anda **tidak perlu** membeli sertifikat komersial untuk Microsoft Store. Unggah file `.msix` ke Partner Center; saat lolos sertifikasi Store, **Microsoft otomatis menandatangani ulang (_re-sign_) paket `.msix` Anda dengan sertifikat tepercaya Microsoft**.

---

## Jalur 3 (Pelengkap Wajib): Pengajuan _False Positive_ Windows Defender / SmartScreen (Gratis)

Untuk rilis baru di GitHub Releases yang belum memiliki reputasi unduhan tinggi, Windows Defender / SmartScreen kadang tetap menampilkan peringatan sementara. Ajukan tinjauan resmi secara gratis:

1. Buka [Microsoft Security Intelligence (WDSI) File Submission](https://www.microsoft.com/en-us/wdsi/filesubmission/).
2. Masuk dengan akun Microsoft dan pilih **Software developer/vendor**.
3. Unggah file `.exe` rilis resmi Anda dan pilih _"Incorrectly detected as malware or PUA"_.
4. Cantumkan tautan repositori publik (`https://github.com/WidyatamaX/OpenFormu`) serta catatan bahwa aplikasi ini open-source offline-first, lalu catat **Submission ID** untuk memantau status pembaruan definisi Windows Defender.
