# Panduan Distribusi Android dan F-Droid

Dokumen ini merangkum konfigurasi Android **OpenFormu**, draf resep `metadata/io.github.widyatamax.openformu.yml` untuk **`fdroiddata`**, serta pembuatan keystore untuk APK bertanda tangan di GitHub Releases.

## Persiapan di Repositori

- Package ID kanonik `io.github.widyatamax.openformu` sudah diseragamkan pada `capacitor.config.json`, `android/app/build.gradle`, `strings.xml`, dan `MainActivity.java`.
- Plugin `com.google.gms:google-services` yang tidak terpakai telah dihapus dari Gradle.
- Blok metadata Google Play `dependenciesInfo` dimatikan (`includeInApk = false`, `includeInBundle = false`) pada `android/app/build.gradle`.
- `./gradlew assembleRelease` mendukung dua skenario: tanpa variabel environment keystore (lingkungan build F-Droid) menghasilkan `app-release-unsigned.apk`, sedangkan di GitHub Actions saat Secrets keystore terisi menghasilkan `app-release.apk` bertanda tangan resmi.
- Metadata Fastlane tersedia di `fastlane/metadata/android/en-US/` dan `fastlane/metadata/android/id/`, lengkap dengan deskripsi, changelog, ikon `512x512`, dan 5 tangkapan layar ponsel.
- `AndroidManifest.xml` hanya meminta izin `android.permission.INTERNET` (opsional untuk sinkronisasi katalog bahan statis dari GitHub).

## Langkah Pengajuan ke `fdroiddata`

1. Pastikan seluruh perubahan dan metadata Fastlane sudah di-merge ke `main`, lalu buat dan push tag rilis (misalnya `v1.4.0` dengan `versionCode 17` sesuai `android/app/build.gradle`).
2. Masuk ke [GitLab F-Droid](https://gitlab.com/fdroid) lalu fork repositori `fdroid/fdroiddata`.
3. Buat branch baru (misalnya `add-openformu`) dan tambahkan berkas `metadata/io.github.widyatamax.openformu.yml` mengikuti draf di bawah ini, sesuaikan `commit`, `versionName`, dan `versionCode` dengan tag rilis terbaru.
4. Buka Merge Request ke `fdroid/fdroiddata` dan pantau hasil pemindaian CI serta catatan maintainer.

## Draf Resep `metadata/io.github.widyatamax.openformu.yml`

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
  - versionName: 1.4.0
    versionCode: 17
    commit: v1.4.0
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
      # Pertahankan 4 subproyek Gradle Capacitor yang dirujuk android/capacitor.settings.gradle,
      # lalu bersihkan paket node_modules lain dan folder dist/ sebelum scan & gradle.
      - mkdir -p .fdroid-cap/@capacitor
      - mv node_modules/@capacitor/android node_modules/@capacitor/filesystem node_modules/@capacitor/haptics node_modules/@capacitor/share .fdroid-cap/@capacitor/
      - rm -rf node_modules dist
      - mv .fdroid-cap node_modules
    gradle:
      - yes
    output: build/outputs/apk/release/app-release-unsigned.apk

AutoUpdateMode: Version v%v
UpdateCheckMode: Tags
CurrentVersion: 1.4.0
CurrentVersionCode: 17
```

Catatan penting saat peninjauan:

- Jangan menaruh `node_modules` utuh di `scandelete`, karena `fdroidserver` menjalankan `scandelete` sebelum `gradle: yes` sementara `android/capacitor.settings.gradle` membutuhkan keempat modul Capacitor tersebut.
- OpenFormu memakai paket npm berlisensi MIT `highs` (`github.com/lovasoa/highs-js`) yang membawa berkas `highs.wasm` hasil kompilasi Emscripten. Maintainer F-Droid utama bisa meminta kompilasi ulang `highs.wasm` dari sumber lewat `emscripten` pada tahap `prebuild`.
- Sembari menunggu proses tinjauan F-Droid utama, APK bertanda tangan dari GitHub Releases juga dapat diajukan ke **IzzyOnDroid** di [Codeberg IzzyOnDroid](https://codeberg.org/IzzyOnDroid) agar langsung muncul di klien F-Droid.

## Menyiapkan Keystore untuk GitHub Releases

Buat satu release keystore lokal (jangan pernah di-commit ke Git):

```bash
keytool -genkeypair -v \
  -keystore openformu-release.keystore \
  -alias openformu \
  -keyalg RSA \
  -keysize 4096 \
  -validity 10000
```

Konversi file keystore ke Base64 lalu simpan keempat secret berikut di **GitHub Repository -> Settings -> Secrets and variables -> Actions**:

1. `ANDROID_KEYSTORE_BASE64`: isi Base64 dari `openformu-release.keystore`
2. `ANDROID_KEYSTORE_PASSWORD`: kata sandi keystore
3. `ANDROID_KEY_ALIAS`: `openformu`
4. `ANDROID_KEY_PASSWORD`: kata sandi key alias

Simpan salinan cadangan `openformu-release.keystore` dan kata sandinya di tempat aman secara offline. Jika keystore hilang, pengguna lama tidak bisa memperbarui aplikasi secara langsung tanpa mencopot versi sebelumnya.
