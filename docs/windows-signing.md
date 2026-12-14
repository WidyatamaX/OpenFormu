# Windows Code Signing Guide

This document outlines three free ways to sign and distribute **OpenFormu** Windows packages (`x64`, `32-bit x86`, and `ARM64`) and reduce Windows Defender / SmartScreen false warnings.

## Repository setup

- Workflow [.github/workflows/release-offline.yml](../.github/workflows/release-offline.yml) builds three NSIS installers on `windows-latest`: `OpenFormu-Windows-x64-setup.exe`, `OpenFormu-Windows-x86-32bit-setup.exe`, and `OpenFormu-Windows-arm64-setup.exe`.
- When SignPath secrets and variables are set, the workflow submits each `.exe` artifact via `signpath/github-action-submit-signing-request@v3` and generates `SHA256SUMS.txt`.
- Workflow [.github/workflows/build-msix.yml](../.github/workflows/build-msix.yml) packages unsigned multi-architecture `.msix` files and an `.msixbundle` from [packaging/windows/AppxManifest.template.xml](../packaging/windows/AppxManifest.template.xml) for Microsoft Store submission.
- [CODE_SIGNING_POLICY.md](../CODE_SIGNING_POLICY.md) lives at the repository root and is linked from `README.md` and `SECURITY.md` as required by SignPath Foundation.
- WebView2 flags in `src-tauri/tauri.conf.json` do not disable SmartScreen so builds pass SignPath and Microsoft Store checks.

## Path 1: SignPath Foundation for GitHub Releases

Used to sign `.exe` installers published directly on GitHub Releases.

### Prerequisites

1. Maintainer GitHub account (`@WidyatamaX`) has 2FA / MFA enabled.
2. Repository is public under an OSI-approved license (`MIT`) with no proprietary components.
3. Public releases exist on [GitHub Releases](https://github.com/WidyatamaX/OpenFormu/releases) alongside `CODE_SIGNING_POLICY.md` on `main`.

### Application and configuration

1. Apply at [signpath.org/apply](https://signpath.org/apply) with:
   - Repository URL: `https://github.com/WidyatamaX/OpenFormu`
   - License: `MIT`
   - Code Signing Policy URL: `https://github.com/WidyatamaX/OpenFormu/blob/main/CODE_SIGNING_POLICY.md`
   - Build System: GitHub Actions (`.github/workflows/release-offline.yml`)
2. After approval, open the SignPath dashboard: note the **Organization ID**, create a Project with slug `openformu`, connect **Trusted Build System** to `WidyatamaX/OpenFormu`, and enable Signing Policy `release-signing`.
3. Configure the **Artifact Configuration** with a `<zip-file>` root element matching `*.exe`, because `actions/upload-artifact@v4` wraps uploaded files in a `.zip` archive.
4. Create a CI-specific Submitter User and copy its API Token.
5. Save the values in **GitHub Repo -> Settings -> Secrets and variables -> Actions**:
   - Secret: `SIGNPATH_API_TOKEN`
   - Variables: `SIGNPATH_ORGANIZATION_ID`, plus optional `SIGNPATH_PROJECT_SLUG` (defaults to `openformu`), `SIGNPATH_SIGNING_POLICY_SLUG` (defaults to `release-signing`), and `SIGNPATH_ARTIFACT_CONFIGURATION_SLUG`.
6. When a new release tag is pushed, the workflow waits up to 60 minutes (`wait-for-completion-timeout-in-seconds: 3600`) for manual approval in SignPath across all three architectures. Once approved, signed `.exe` files are downloaded and attached to GitHub Releases.

### Verifying signatures on Windows

Check an installer's Authenticode signature in PowerShell:

```powershell
Get-AuthenticodeSignature .\OpenFormu-Windows-x64-setup.exe | Format-List Status, SignerCertificate, TimeStamperCertificate
```

An official signed installer prints `Status : Valid` with **SignPath Foundation** as the certificate subject/issuer.

## Path 2: Microsoft Store via MSIX

For Windows users who want installation without _Unknown Publisher_ prompts, Microsoft Store automatically re-signs uploaded `.msixbundle` packages after certification.

1. Register a free individual developer account at [storedeveloper.microsoft.com](https://storedeveloper.microsoft.com) with identity verification.
2. In [Microsoft Partner Center](https://partner.microsoft.com/dashboard/), create a new **MSIX or PWA app**, reserve the name **OpenFormu**, and confirm `Package/Identity/Name`, `Package/Identity/Publisher` (`CN=...`), and `PublisherDisplayName` under **Product identity** match [packaging/windows/AppxManifest.template.xml](../packaging/windows/AppxManifest.template.xml).
3. Download the unsigned `OpenFormu_<version>.0_MicrosoftStore.msixbundle` artifact produced by [.github/workflows/build-msix.yml](../.github/workflows/build-msix.yml) (or pack locally with `makeappx.exe` / WinApp CLI).
4. Upload the `.msixbundle` to Partner Center. After certification passes, Microsoft signs the package with its Store certificate without requiring a paid commercial certificate.

## Path 3: Windows Defender false positive submission (WDSI)

Fresh releases without established download reputation can still trigger temporary Windows Defender or SmartScreen warnings. Submit them for review through Microsoft Security Intelligence:

1. Open [Microsoft Security Intelligence (WDSI) File Submission](https://www.microsoft.com/en-us/wdsi/filesubmission/).
2. Sign in with a Microsoft account and select **Software developer/vendor**.
3. Upload the official release `.exe` installer and select _"Incorrectly detected as malware or PUA"_.
4. Include the repository link `https://github.com/WidyatamaX/OpenFormu` and save the **Submission ID** to track Defender definition updates.
