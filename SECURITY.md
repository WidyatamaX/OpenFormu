# Security Policy

## Supported versions

| Version           | Support status |
| ----------------- | -------------- |
| `main` / `v1.4.x` | Supported      |
| `< 1.4`           | Not maintained |

## Reporting a vulnerability

Do not open public issues for security vulnerabilities. Report them privately through [GitHub Private Vulnerability Reporting](https://github.com/WidyatamaX/OpenFormu/security/advisories/new) under the **Security -> Advisories** tab in this repository.

Include the following details to speed up triage:

- Description of the issue and its impact
- Reproduction steps or a sample trigger file
- Affected application version or commit hash
- A suggested fix, if you have one

## Response timeline

Reports are acknowledged within 72 hours, with an initial assessment within 7 days. Once a fix is ready, an advisory is published alongside the release notes, crediting the reporter if they wish.

## Scope

Because OpenFormu runs entirely client-side with no backend server, the main security areas are potential XSS via imported user files (`.feed.json`, CSV, TSV), supply-chain security for npm/Rust/Gradle dependencies, integrity of `highs.wasm`, and Service Worker cache handling.

## Release code signing

Signing rules for official release binaries and certificate revocation procedures are documented in [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md).
