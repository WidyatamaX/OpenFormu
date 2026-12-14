# Linux and Flathub Distribution Guide

This document covers **OpenFormu** Linux packaging, **Flathub** submission steps, verifying `.deb`, `.rpm`, and `.AppImage` artifacts from GitHub Releases, and testing Flatpak builds locally on Linux.

## Repository setup

- Canonical application ID `io.github.widyatamax.openformu` is aligned across [src-tauri/tauri.conf.json](../src-tauri/tauri.conf.json), [packaging/linux/io.github.widyatamax.openformu.metainfo.xml](../packaging/linux/io.github.widyatamax.openformu.metainfo.xml), and [packaging/linux/io.github.widyatamax.openformu.yml](../packaging/linux/io.github.widyatamax.openformu.yml).
- AppStream 1.0 metadata in [io.github.widyatamax.openformu.metainfo.xml](../packaging/linux/io.github.widyatamax.openformu.metainfo.xml) declares `MIT` project license, `CC0-1.0` metadata license, `oars-1.1` content rating, English and Indonesian descriptions, and desktop screenshot links.
- The Flatpak manifest [io.github.widyatamax.openformu.yml](../packaging/linux/io.github.widyatamax.openformu.yml) targets `org.gnome.Platform` / `org.gnome.Sdk` version `51` (Freedesktop SDK `26.08` with WebKitGTK 4.1 and `libsoup 3.0`), SDK extensions `rust-stable` and `node22`, and minimal sandbox permissions (Wayland, X11 fallback, IPC, DRI, optional network access, and file exports via XDG Desktop Portals without `--filesystem=home`).
- Workflow [.github/workflows/release-offline.yml](../.github/workflows/release-offline.yml) builds `OpenFormu-Linux-x64.deb`, `OpenFormu-Linux-x64.rpm`, and `OpenFormu-Linux-x64.AppImage` on `ubuntu-latest`, publishing `SHA256SUMS.txt` and SLSA build provenance attestations via `actions/attest-build-provenance@v2`.

## Submitting to Flathub

Once accepted on Flathub, Flathub build servers compile OpenFormu directly from source and sign the OSTree repository with Flathub's official GPG key.

### Before opening a pull request

1. Make sure `src-tauri/Cargo.lock` is committed before tagging a release, since the manifest runs `cargo build --release --offline --locked`:

   ```bash
   cargo generate-lockfile --manifest-path src-tauri/Cargo.toml
   git add src-tauri/Cargo.lock
   git commit -m "chore(tauri): commit Cargo.lock for reproducible Flatpak builds"
   ```

   If a tag was created without `Cargo.lock`, copy the generated `Cargo.lock` into the root of your `flathub` fork and uncomment the `type: file` fallback block under `sources:` in `io.github.widyatamax.openformu.yml`.

2. Update the `<releases>` section in `metainfo.xml`, merge to `main`, create the release tag (for example, `v1.4.2`), and record its 40-character commit hash for the manifest:

   ```bash
   git rev-parse v1.4.2^{commit}
   ```

3. Four 16:9 desktop screenshots (`1280x720`) are stored in `packaging/linux/screenshots/`. Keep `<image>` URLs in `metainfo.xml` pinned to an immutable release tag rather than a moving branch.

4. Generate offline dependency manifests (`generated-sources-npm.json` and `generated-sources-cargo.json`) because Flathub builders run without internet access:

   ```bash
   python3 -m venv .venv-flathub
   source .venv-flathub/bin/activate
   pip install aiohttp tomlkit "git+https://github.com/flatpak/flatpak-builder-tools.git#subdirectory=node"

   # If package-lock.json was generated on Windows, run `npm install --package-lock-only`
   # on Linux first so Linux optional dependencies are included.
   flatpak-node-generator npm package-lock.json -o generated-sources-npm.json

   curl -fsSLO https://raw.githubusercontent.com/flatpak/flatpak-builder-tools/master/cargo/flatpak-cargo-generator.py
   python3 flatpak-cargo-generator.py src-tauri/Cargo.lock -o generated-sources-cargo.json
   ```

### Opening a pull request to `flathub/flathub`

1. Fork [github.com/flathub/flathub](https://github.com/flathub/flathub) and branch off `new-pr` (Flathub requires new apps to target `new-pr`, not `master`):

   ```bash
   git clone --branch new-pr https://github.com/<GITHUB_USERNAME>/flathub.git
   cd flathub
   git checkout -b add-openformu new-pr
   ```

2. Copy `packaging/linux/io.github.widyatamax.openformu.yml`, `generated-sources-npm.json`, and `generated-sources-cargo.json` into the root of the fork. Fill in the 40-character release `commit:` hash and uncomment `- generated-sources-npm.json` and `- generated-sources-cargo.json`.
3. Push the branch and open a PR against `flathub/flathub` with base `new-pr`. Watch automated build checks from `@flathubbot` and `flatpak-builder-lint` output.
4. After publication, sign in to [flathub.org](https://flathub.org) with `@WidyatamaX` to claim `io.github.widyatamax.openformu` and enable Verified status.

## Installing and verifying packages from GitHub Releases

Quick installation from [GitHub Releases](https://github.com/WidyatamaX/OpenFormu/releases):

- Debian / Ubuntu / Mint: `sudo apt install ./OpenFormu-Linux-x64.deb`
- Fedora / RHEL / openSUSE: `sudo dnf install ./OpenFormu-Linux-x64.rpm`
- Cross-distro AppImage: `chmod +x OpenFormu-Linux-x64.AppImage && ./OpenFormu-Linux-x64.AppImage` (add `--appimage-extract-and-run` if `libfuse2` is not installed)

### SHA-256 checksum verification

Download the package and `SHA256SUMS.txt` from the same release page, then run:

```bash
sha256sum -c --ignore-missing SHA256SUMS.txt
```

### Build provenance verification (GitHub CLI or Cosign)

To verify that a binary was built by GitHub Actions from `WidyatamaX/OpenFormu`:

```bash
gh attestation verify OpenFormu-Linux-x64.AppImage --repo WidyatamaX/OpenFormu
gh attestation verify OpenFormu-Linux-x64.deb --repo WidyatamaX/OpenFormu
gh attestation verify OpenFormu-Linux-x64.rpm --repo WidyatamaX/OpenFormu
```

Or offline with `cosign`:

```bash
gh attestation download OpenFormu-Linux-x64.AppImage --repo WidyatamaX/OpenFormu

cosign verify-blob-attestation \
  --bundle ./sha256-*.jsonl \
  --type https://slsa.dev/provenance/v1 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/WidyatamaX/OpenFormu/\.github/workflows/release-offline\.yml@refs/(tags|heads)/.*$' \
  OpenFormu-Linux-x64.AppImage
```

## Testing a Flatpak build locally

1. Install the GNOME 51 runtime, SDK extensions, and Flatpak Builder:

   ```bash
   flatpak remote-add --if-not-exists --user flathub https://dl.flathub.org/repo/flathub.flatpakrepo

   flatpak install --user flathub \
     org.gnome.Platform//51 \
     org.gnome.Sdk//51 \
     org.freedesktop.Sdk.Extension.rust-stable//26.08 \
     org.freedesktop.Sdk.Extension.node22//26.08 \
     org.flatpak.Builder
   ```

2. Validate the AppStream file and manifest:

   ```bash
   appstreamcli validate --pedantic packaging/linux/io.github.widyatamax.openformu.metainfo.xml

   flatpak run --command=flatpak-builder-lint org.flatpak.Builder appstream \
     packaging/linux/io.github.widyatamax.openformu.metainfo.xml

   flatpak run --command=flatpak-builder-lint org.flatpak.Builder manifest \
     packaging/linux/io.github.widyatamax.openformu.yml
   ```

3. Build, install locally, lint the OSTree repo, and launch the app:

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

If WebKitGTK renders a blank window on some proprietary NVIDIA drivers under Wayland, test disabling the DMABUF renderer:

```bash
flatpak run --env=WEBKIT_DISABLE_DMABUF_RENDERER=1 io.github.widyatamax.openformu
```
