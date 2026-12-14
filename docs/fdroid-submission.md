# Android and F-Droid Distribution Guide

This document covers the **OpenFormu** Android configuration, the draft `metadata/io.github.widyatamax.openformu.yml` recipe for **`fdroiddata`**, and release keystore setup for signed APKs on GitHub Releases.

## Repository setup

- Canonical package ID `io.github.widyatamax.openformu` is aligned across `capacitor.config.json`, `android/app/build.gradle`, `strings.xml`, and `MainActivity.java`.
- The unused `com.google.gms:google-services` Gradle plugin has been removed.
- Google Play's `dependenciesInfo` block is disabled (`includeInApk = false`, `includeInBundle = false`) in `android/app/build.gradle`.
- `./gradlew assembleRelease` supports two build paths: without keystore environment variables (F-Droid build servers), it outputs `app-release-unsigned.apk`; in GitHub Actions with keystore secrets configured, it outputs a signed `app-release.apk`.
- Fastlane metadata lives in `fastlane/metadata/android/en-US/` and `fastlane/metadata/android/id/`, including descriptions, changelogs, a `512x512` icon, and 5 phone screenshots.
- `AndroidManifest.xml` requests only `android.permission.INTERNET` (used optionally when the user triggers static feed catalog sync from GitHub).

## Submitting to `fdroiddata`

1. Merge all changes and Fastlane metadata into `main`, then create and push a release tag (for example, `v1.4.2` with `versionCode 19` matching `android/app/build.gradle`).
2. Sign in to [F-Droid GitLab](https://gitlab.com/fdroid) and fork `fdroid/fdroiddata`.
3. Create a new branch (such as `add-openformu`) and add `metadata/io.github.widyatamax.openformu.yml` using the draft below, updating `commit`, `versionName`, and `versionCode` to match the latest release tag.
4. Open a Merge Request against `fdroid/fdroiddata` and follow CI scan results and reviewer feedback.

## Draft `metadata/io.github.widyatamax.openformu.yml` recipe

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
  - versionName: 1.4.2
    versionCode: 19
    commit: v1.4.2
    subdir: android/app
    sudo:
      - curl -Lo /tmp/node.tar.gz https://nodejs.org/download/release/v22.14.0/node-v22.14.0-linux-x64.tar.gz
      - echo "9d94293253988091034dc94cc5f42b6dc8784d6366df3a36c4c9ccb3996f0c2  /tmp/node.tar.gz" | sha256sum -c -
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
      # Keep the 4 Capacitor Gradle subprojects referenced by android/capacitor.settings.gradle,
      # then remove the rest of node_modules and dist/ before scanning and Gradle build.
      - mkdir -p .fdroid-cap/@capacitor
      - mv node_modules/@capacitor/android node_modules/@capacitor/filesystem node_modules/@capacitor/haptics node_modules/@capacitor/share .fdroid-cap/@capacitor/
      - rm -rf node_modules dist
      - mv .fdroid-cap node_modules
    gradle:
      - yes
    output: build/outputs/apk/release/app-release-unsigned.apk

AutoUpdateMode: Version v%v
UpdateCheckMode: Tags
CurrentVersion: 1.4.2
CurrentVersionCode: 19
```

Review notes:

- Do not put the entire `node_modules` folder in `scandelete`, because `fdroidserver` runs `scandelete` before `gradle: yes` and `android/capacitor.settings.gradle` needs those four Capacitor modules.
- OpenFormu uses the MIT-licensed `highs` npm package (`github.com/lovasoa/highs-js`), which ships an Emscripten-compiled `highs.wasm`. Mainline F-Droid reviewers may ask to compile `highs.wasm` from source via `emscripten` during `prebuild`.
- While mainline F-Droid review is pending, signed APKs from GitHub Releases can also be submitted to **IzzyOnDroid** via [Codeberg IzzyOnDroid](https://codeberg.org/IzzyOnDroid) so users can install them from F-Droid clients sooner.

## Setting up a keystore for GitHub Releases

Generate a local release keystore (never commit it to Git):

```bash
keytool -genkeypair -v \
  -keystore openformu-release.keystore \
  -alias openformu \
  -keyalg RSA \
  -keysize 4096 \
  -validity 10000
```

Base64-encode the keystore file and add these four secrets under **GitHub Repository -> Settings -> Secrets and variables -> Actions**:

1. `ANDROID_KEYSTORE_BASE64`: Base64 contents of `openformu-release.keystore`
2. `ANDROID_KEYSTORE_PASSWORD`: keystore password
3. `ANDROID_KEY_ALIAS`: `openformu`
4. `ANDROID_KEY_PASSWORD`: key alias password

Keep an offline backup of `openformu-release.keystore` and its passwords. If the keystore is lost, existing users cannot upgrade in place without uninstalling the previous version first.
