# Code Signing Policy

This policy covers official **OpenFormu** binary releases distributed through [github.com/WidyatamaX/OpenFormu](https://github.com/WidyatamaX/OpenFormu).

## Code Signing Attribution

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

## Project Roles and Access Control

| Role                                | GitHub Account                   | Responsibilities                                                                          |
| :---------------------------------- | :------------------------------- | :---------------------------------------------------------------------------------------- |
| Maintainer, Committer, and Approver | `@WidyatamaX` (Reza Widya Utama) | Reviews pull requests, publishes release tags, and approves signing requests in SignPath. |

All external pull requests require review and explicit approval from `@WidyatamaX` before merging. Every account with write access to the repository or approval access in SignPath must enable Multi-Factor Authentication (MFA). Private signing keys remain inside SignPath's Hardware Security Modules (HSM) and are never downloaded or held by maintainers.

## Scope of Signed Artifacts

Signing applies only to official Windows installers built from public, unmodified commits on GitHub-hosted runners via [`.github/workflows/release-offline.yml`](.github/workflows/release-offline.yml):

- `OpenFormu-Windows-x64-setup.exe` (`x86_64-pc-windows-msvc`)
- `OpenFormu-Windows-x86-32bit-setup.exe` (`i686-pc-windows-msvc`)
- `OpenFormu-Windows-arm64-setup.exe` (`aarch64-pc-windows-msvc`)

Every signed release publishes matching `SHA256SUMS.txt` checksums on GitHub Releases.

## Privacy and Runtime Behavior

OpenFormu runs locally on the user's device. Formulations, feed catalogs, custom prices, livestock standards, and saved recipes stay in local IndexedDB (`openformu-db`) and are never uploaded to a backend server. The app includes no analytics, crash telemetry, tracking identifiers, or ads.

Network requests occur only when the user explicitly clicks **Update Database** (which fetches static JSON catalog files from `https://widyatamax.github.io/OpenFormu/catalog/` or `https://raw.githubusercontent.com/WidyatamaX/OpenFormu/main/public/catalog/`) or opens an external documentation or support link in the default system browser.

## Incident Response and Revocation

If a maintainer account, GitHub Actions workflow, or released binary appears compromised:

1. Notify SignPath Support immediately to suspend signing policies and revoke affected certificates where needed.
2. Publish a notice through [GitHub Security Advisories](https://github.com/WidyatamaX/OpenFormu/security/advisories) and withdraw affected release binaries.
3. Follow the vulnerability disclosure process documented in [SECURITY.md](SECURITY.md).
