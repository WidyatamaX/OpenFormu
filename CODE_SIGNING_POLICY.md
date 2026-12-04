# Code Signing Policy

This document defines the code signing policy for official **OpenFormu** binary releases distributed via [github.com/WidyatamaX/OpenFormu](https://github.com/WidyatamaX/OpenFormu).

## Code Signing Service Attribution

Free Windows code signing for eligible Open Source releases is requested through [SignPath.io](https://signpath.io/), using a certificate issued by the [SignPath Foundation](https://signpath.org/).

## Project Roles & Access Control

| Role                                  | GitHub Account                   | Responsibilities                                                                                               |
| :------------------------------------ | :------------------------------- | :------------------------------------------------------------------------------------------------------------- |
| **Maintainer / Committer / Approver** | `@WidyatamaX` (Reza Widya Utama) | Reviews source changes, publishes official release tags, and approves production signing requests in SignPath. |

- All external pull requests and third-party contributions require code review and explicit approval by `@WidyatamaX` before merge.
- Multi-Factor Authentication (MFA) is required for all team members with write access to the GitHub repository or access to SignPath signing approvals.
- Private code signing keys are managed exclusively inside SignPath's Hardware Security Modules (HSM) and are never downloaded or stored by project maintainers.

## Scope of Signed Artifacts

Only official Windows installers built strictly from public, unmodified commits on GitHub-hosted runners via [`.github/workflows/release-offline.yml`](.github/workflows/release-offline.yml) are eligible for signing:

- `OpenFormu-Windows-x64-setup.exe` (`x86_64-pc-windows-msvc`)
- `OpenFormu-Windows-x86-32bit-setup.exe` (`i686-pc-windows-msvc`)
- `OpenFormu-Windows-arm64-setup.exe` (`aarch64-pc-windows-msvc`)

All signed releases are accompanied by `SHA256SUMS.txt` checksums on GitHub Releases.

## Privacy Policy & Software Behavior

- **100% Local & Offline-First:** OpenFormu runs entirely on the user's device. Formulations, ingredient catalogs, custom prices, livestock requirements, and saved recipes are stored locally in IndexedDB (`openformu-db`) and never leave the device.
- **Zero Telemetry & Zero Ads:** OpenFormu does not collect analytics, crash telemetry, tracking identifiers, or advertising data.
- **Optional Network Requests:** Network access is strictly user-initiated when clicking **Update Database** (fetches static JSON feed catalogs from `https://widyatamax.github.io/OpenFormu/catalog/` or `https://raw.githubusercontent.com/WidyatamaX/OpenFormu/main/public/catalog/`) or clicking external documentation/support links opened in the user's default OS browser.

## Incident Response & Revocation

If a maintainer account, GitHub Actions workflow, or released binary is suspected of being compromised:

1. Immediately notify SignPath Support to suspend signing policies and revoke affected certificates if necessary.
2. Publish a security advisory via [GitHub Security Advisories](https://github.com/WidyatamaX/OpenFormu/security/advisories) and pull affected release binaries.
3. Follow our vulnerability reporting process in [SECURITY.md](SECURITY.md).
