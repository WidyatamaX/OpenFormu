# Panduan Pengajuan Android OpenFormu ke F-Droid

Dokumen ini merangkum persiapan repositori, resep `metadata/io.github.widyatamax.openformu.yml` untuk **`fdroiddata`**, serta langkah rilis APK bertanda tangan resmi (_release-signed_) di GitHub Releases.

---

## 1. Status Kesiapan Repositori

Hal-hal berikut sudah disiapkan langsung di repositori ini:

- **Package ID Kanonik:** `io.github.widyatamax.openformu` pada `capacitor.config.json`, `android/app/build.gradle`, `strings.xml`, dan `MainActivity.java`.
- **Bebas Plugin Proprietary GMS:** Plugin `com.google.gms:google-services` yang tidak terpakai telah dihapus dari `android/build.gradle` dan `android/app/build.gradle`.
- **Nonaktif `dependenciesInfo` Google:** `includeInApk = false` dan `includeInBundle = false` sudah aktif di `android/app/build.gradle` agar AGP tidak menyisipkan blok metadata terenkripsi Google Play ke dalam APK.
- **Dukungan `assembleRelease` Ganda:**
  - Di server build **F-Droid** (tanpa environment variable keystore), `./gradlew assembleRelease` otomatis menghasilkan `app-release-unsigned.apk` yang siap ditandatangani oleh F-Droid.
  - Di **GitHub Actions** (saat GitHub Secrets keystore diisi), workflow `.github/workflows/release-offline.yml` otomatis membangun APK _release-signed_ (`app-release.apk`).
- **Metadata Fastlane Upstream:** Tersedia di `fastlane/metadata/android/en-US/` (bahasa dasar wajib F-Droid) dan `fastlane/metadata/android/id/` (Bahasa Indonesia), lengkap dengan `title.txt`, `short_description.txt` (`< 80` karakter tanpa titik), `full_description.txt`, `changelogs/`, `images/icon.png` (`512x512`), dan 5 tangkapan layar `images/phoneScreenshots/1.png`–`5.png`.
- **Izin Minimal (_Least Privilege_):** `AndroidManifest.xml` hanya meminta `android.permission.INTERNET` (opsional untuk fitur sinkronisasi katalog JSON statis GitHub).

---

## 2. Langkah yang Perlu Anda Lakukan Sebelum Mengajukan MR

1. **Tangkapan Layar (_Screenshots_) Android Sudah Tersedia:**
   Lima tangkapan layar aplikasi Android sudah disimpan di `fastlane/metadata/android/en-US/images/phoneScreenshots/1.png`–`5.png` dan `fastlane/metadata/android/id/images/phoneScreenshots/1.png`–`5.png`.
2. **Merge ke `main` dan Buat Tag Rilis `v1.2.0`:**
   Versi proyek (`1.2.0` / `versionCode 13`) beserta `fastlane/metadata/android/{en-US,id}/changelogs/13.txt` sudah diterapkan di branch ini. Setelah seluruh target rilis `v1.2.0` di-merge ke `main`, buat dan push tag `v1.2.0` agar F-Droid mengambil commit yang sudah memakai `io.github.widyatamax.openformu`, pembersihan Gradle, dan seluruh aset `fastlane/`.
3. **Siapkan Akun GitLab & Fork `fdroiddata`:**
   - Buat/masuk akun di [GitLab F-Droid](https://gitlab.com/fdroid) lalu _fork_ repositori **`fdroid/fdroiddata`**.
   - Buat branch baru (misalnya `add-openformu`) dan tambahkan file `metadata/io.github.widyatamax.openformu.yml` memakai draf di bawah ini (pastikan `commit`, `versionName`, dan `versionCode` cocok dengan tag `v1.2.0`).
   - Buka **Merge Request (MR)** ke `fdroid/fdroiddata` dan pantau hasil CI/scanner serta masukan _maintainer_ F-Droid.

---

## 3. Draf Resep `metadata/io.github.widyatamax.openformu.yml`

```yaml
Categories:
  - Science & Education
License: MIT
AuthorName: Reza Widya Utama
WebSite: https://widyatamax.github.io/OpenFormu/
SourceCode: https://github.com/WidyatamaX/OpenFormu
IssueTracker: https://github.com/WidyatamaX/OpenFormu/issues
Changelog: https://github.com/WidyatamaX/OpenFormu/blob/main/CHANGELOG.md

AutoName: OpenFormu

RepoType: git
Repo: https://github.com/WidyatamaX/OpenFormu.git

Builds:
  - versionName: 1.2.0
    versionCode: 13
    commit: v1.2.0
    subdir: android/app
    sudo:
      - curl -Lo /tmp/node.tar.gz https://nodejs.org/download/release/v22.14.0/node-v22.14.0-linux-x64.tar.gz
      - echo "9d942932535988091034dc94cc5f42b6dc8784d6366df3a36c4c9ccb3996f0c2  /tmp/node.tar.gz" | sha256sum -c -
      - tar xzf /tmp/node.tar.gz --strip-components=1 -C /usr/local/
      - rm -f /tmp/node.tar.gz
      - echo "deb https://deb.debian.org/debian trixie main" > /etc/apt/sources.list.d/trixie.list
      - apt-get update
      - apt-get install -y -t trixie openjdk-21-jdk-headless
      - update-alternatives --auto java
    prebuild:
      - cd ../..
      - npm ci
      - npm run build:native
      - npx cap sync android
      # Pertahankan hanya 3 subproyek Gradle Capacitor yang direferensikan oleh
      # android/capacitor.settings.gradle, lalu bersihkan paket node_modules lain
      # dan folder dist/ sebelum fase scan & gradle.
      - mkdir -p .fdroid-cap/@capacitor
      - mv node_modules/@capacitor/android node_modules/@capacitor/filesystem node_modules/@capacitor/share .fdroid-cap/@capacitor/
      - rm -rf node_modules dist
      - mv .fdroid-cap node_modules
    gradle:
      - yes
    output: build/outputs/apk/release/app-release-unsigned.apk

AutoUpdateMode: Version v%v
UpdateCheckMode: Tags
CurrentVersion: 1.2.0
CurrentVersionCode: 13
```

> **Catatan Pembersihan `node_modules` (`capacitor.settings.gradle`):**
> Jangan menaruh `node_modules` secara penuh di `scandelete`, karena `fdroidserver` menjalankan `scandelete` setelah `prebuild` dan sebelum `gradle: yes`. Berkas `android/capacitor.settings.gradle` tetap membutuhkan subproyek sumber Java/Gradle di `../node_modules/@capacitor/{android,filesystem,share}`. Langkah `prebuild` di atas hanya mempertahankan ketiga paket Capacitor tersebut dan menghapus paket npm lainnya beserta `dist/` sebelum pemindaian biner berjalan.

> **Catatan Penting Saat Review F-Droid (`highs.wasm`):**
> OpenFormu menggunakan paket npm open-source berlisensi MIT `highs` (`https://github.com/lovasoa/highs-js`) yang memuat berkas `build/highs.wasm` hasil kompilasi Emscripten. Saat peninjauan di repositori utama **F-Droid**, _maintainer_ dapat meminta agar `highs.wasm` dikompilasi ulang dari kode sumber `highs-js` memakai `emscripten` di langkah `sudo`/`prebuild`.
>
> Sebagai pelengkap (atau jalur distribusi FOSS cepat yang juga kompatibel penuh dengan aplikasi klien F-Droid sembari menunggu proses review F-Droid utama), Anda juga dapat mengajukan OpenFormu ke **IzzyOnDroid** di [Codeberg IzzyOnDroid](https://codeberg.org/IzzyOnDroid) setelah GitHub Releases Anda menghasilkan APK _release-signed_.

---

## 4. Menyiapkan APK _Release-Signed_ untuk GitHub Releases & IzzyOnDroid

Agar APK di GitHub Releases tidak lagi memakai _debug signature_ (`app-debug.apk`), buat satu _release keystore_ milik Anda sendiri di komputer lokal (jangan pernah di-_commit_ ke Git!):

```bash
keytool -genkeypair -v \
  -keystore openformu-release.keystore \
  -alias openformu \
  -keyalg RSA \
  -keysize 4096 \
  -validity 10000
```

Konversi file keystore tersebut ke Base64 lalu simpan 4 nilai berikut di **GitHub Repository > Settings > Secrets and variables > Actions**:

1. `ANDROID_KEYSTORE_BASE64` — isi Base64 dari `openformu-release.keystore`
2. `ANDROID_KEYSTORE_PASSWORD` — kata sandi keystore
3. `ANDROID_KEY_ALIAS` — `openformu`
4. `ANDROID_KEY_PASSWORD` — kata sandi key alias

> **Backup Wajib:** Simpan salinan `openformu-release.keystore` dan kata sandinya di tempat aman (offline/password manager). Jika hilang, pengguna lama yang memasang dari GitHub Releases / IzzyOnDroid tidak dapat memperbarui aplikasi secara langsung tanpa memasang ulang.
