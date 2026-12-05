# Changelog

All notable changes to **OpenFormu** are documented in this file.

## [1.2.0] - 2026-12-04

**Summary:** Completes the canonical **OpenFormu** (`WidyatamaX`) brand and package ID unification, expands official distribution to multi-architecture Windows, Linux (`.deb`, `.rpm`, `.AppImage`, Flathub Flatpak), and F-Droid-ready Android builds, adds cryptographic release verification (`SHA256SUMS.txt`, SignPath Foundation integration, and GitHub build provenance attestations), and cleans up UTF-8 mojibake symbols in the UI.

### Added — Multi-Platform Distribution, Signing & Supply-Chain Integrity

- **Windows Multi-Architecture & SignPath Foundation Integration:** Builds NSIS installers for `x64` (`OpenFormu-Windows-x64-setup.exe`), 32-bit `x86` (`OpenFormu-Windows-x86-32bit-setup.exe`), and `ARM64` (`OpenFormu-Windows-arm64-setup.exe`) via GitHub Actions with optional SignPath Foundation signing, published [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md), and [docs/windows-signing.md](docs/windows-signing.md).
- **Linux Desktop Packaging & Flathub Readiness:** Adds automated `ubuntu-latest` CI builds producing `OpenFormu-Linux-x64.deb`, `OpenFormu-Linux-x64.rpm`, and `OpenFormu-Linux-x64.AppImage`, plus AppStream metainfo (`packaging/linux/io.github.widyatamax.openformu.metainfo.xml`), Flathub Flatpak manifest (`packaging/linux/io.github.widyatamax.openformu.yml`), and [docs/flathub-submission.md](docs/flathub-submission.md).
- **F-Droid Compliance & Fastlane Metadata:** Strips proprietary Google Play Services Gradle hooks and disables encrypted Google Play `dependenciesInfo` metadata blocks (`includeInApk = false`, `includeInBundle = false`), adds bilingual Fastlane metadata (`fastlane/metadata/android/en-US/` and `id/`) with 5 Android screenshots per locale, supports optional Android release keystore signing in CI, and documents submission in [docs/fdroid-submission.md](docs/fdroid-submission.md).
- **Release Checksums & Cryptographic Provenance:** Generates `SHA256SUMS.txt` covering all Windows, Linux, Android, and portable offline artifacts and signs release assets with GitHub build provenance attestations (`actions/attest-build-provenance`).

### Changed & Fixed — Brand Unification & UI Encoding

- **Full OpenFormu & WidyatamaX Rebrand:** Unifies package identifier (`io.github.widyatamax.openformu`), repository links (`WidyatamaX/OpenFormu`), Tauri/Capacitor manifests, IndexedDB identifiers (`openformu-db`), and documentation under **OpenFormu**.
  - **Upgrade / Backup Note:** Self-hosted/localhost or `openformu-offline-portable.zip` users upgrading from `v1.0.x`–`v1.1.x` on the same browser origin should export their saved recipes & custom ingredients (`.feed.json` / **Unduh Cadangan Data**) before upgrading, as `v1.2.0` opens a fresh `openformu-db` IndexedDB store and does not automatically migrate the legacy v1.x database.
- **UI UTF-8 Mojibake Cleanup:** Fixes broken UTF-8 mojibake glyphs (e.g., `↔`, `×`, `·`) across the desktop ingredient table, mobile ingredient cards, theme switcher UI, and PDF/diagnostics utilities.

---

## [1.1.0] — 2026-12-02

**Summary:** Adds the **Rubber Band LP soft-target balancing system** and completes comprehensive mathematical, nutritional, basis-consistency, and economic-sensitivity hardening across the entire solver, ingredient advisor, exporters, and precision UI.

### Added — Rubber Band Soft-Target System

- **Domain-Aware Convex 2-Stage Linear Rubber Band ([`src/solver/rubberBand.ts`](src/solver/rubberBand.ts)):** Prevents extreme nutrient over-formulation (e.g., CP climbing far above `min`) and extreme fiber collapse (e.g., CF dropping far below `max` in layer/ruminant diets) across Modes 1–4 Range mode without tightening hard constraints or causing false infeasibility.
- **Cross-Unit Normalization & Weighted-Median Price Calibration:** Normalizes nutrient deviations relative to active targets (with a signed reference floor of `50` for `deb`/`dcad`) and scales penalties using a capacity-weighted **median feed price anchor** (`priceAnchor`, prioritizing macro categories with a `1e-3` floor), keeping behavior resistant to expensive unused micro/premix outliers and invariant across currencies (IDR, USD, etc.).
- **Physiological Nutrient Profiles:**
  - **Energy (`me_poultry`, `tdn`, etc.):** tight `+4%` over-buffer (`1.25×`).
  - **Macro Minerals:** tighter `ca` (`+8%`) vs `p`/`avp` (`+10%`), weighted at `1.45×`.
  - **Protein & Amino Acids:** `+10%–12%` over-buffer (`under` inactive).
  - **Species-Specific Crude Fiber (`cf`, `ndf`, `adf`):** active under-floor at `75%` (`1.15×`) for ruminants and `55%` (`0.55×`) for laying poultry/ducks/quail, and **disabled (`penalizeUnder: false`) for broilers / meat poultry** so low-fiber corn–SBM starter diets are never forced to add fibrous fillers.
  - **ANF & Signed Bounds:** Moisture, Ash, Tannin, Liquid Fat, and ANF nutrients remain strictly untouched; negative signed bounds (such as close-up dairy `dcad: [-150, -50] mEq/kg`) never generate one-sided upward pulls toward negative minima.
  - **`idealTarget` & Goal Mode Damping:** Raises `soft_max` to protect `idealTarget` / `goalTarget` even on open-ended `min`-only bounds, and applies `RUBBER_BAND_GOAL_MODE_DAMPING = 0.35` in Modes 2–4 to prevent double penalty stacking.
- **User Controls & Cost Transparency:**
  - Selectable **`Seimbang` (`Balanced`) / `Halus` (`Gentle`) / `Mati` (`Off`)** pull strength in [`PrecisionEngineDialog.tsx`](src/components/formulation/PrecisionEngineDialog.tsx), with explicit `Auto-Paused` status banners in Mode 5, Single-Target mode, and Fractional LP mode.
  - Real feed costs (`costPerKg`, `costPerKgAsFed`, `batchTotalCost`) remain pure $\sum x_i c_i$; `rubberBandPenalty` is reported in consistent `Rp/kg` model-basis equivalent units, and [`ResultsPanel.tsx`](src/components/analytics/ResultsPanel.tsx) surfaces the pure-cost reference delta (`pureCostPerKg`) cleanly.
- **Rubber-Band-Aware Ingredient Advisor ([`src/solver/ingredientAdvisor.ts`](src/solver/ingredientAdvisor.ts)):** Detects soft-zone gaps, scores balanced feeds with multi-nutrient side-effect penalties (including negative-bound DCAD guards), aligns SLP `stochasticMargin` and `goalTarget` thresholds, and converts candidate/active prices to the active model basis (`DM` vs `As-Fed`).

### Improved — Overall Mathematical, Solver & Export Hardening

- **Pure Economic Sensitivity & Coherent `priceRange` ([`src/solver/solveFormulation.ts`](src/solver/solveFormulation.ts), [`src/solver/parseResult.ts`](src/solver/parseResult.ts), [`src/solver/criticalStepping.ts`](src/solver/criticalStepping.ts)):** Mode 1 + Rubber Band extracts `priceRange` directly from the active $x_{\text{RB}}^*$ vertex (preventing `0%`-basis range contradictions), while Modes 2–5 only inherit pure-cost `priceRange` when active basis membership matches. Pure-cost `shadowPrice`, directional duals under basis degeneracy, `boundDuals` (normalized to DM basis when active), and parametric price stepping avoid Mode 2–5 scaling distortions.
- **Dimensional Cost & Basis Consistency ([`src/utils/basis.ts`](src/utils/basis.ts)):** Synchronizes `costPerKgAsFed` and `batchTotalCost = costPerKgAsFed × batchSizeKg` under Dry Matter formulation, automatically normalizes target requirements when switching basis (`convertRequirementToBasis` + `BASIS_MISMATCH` diagnostics), and aligns PDF/XLSX batch subtotals (`weight × priceAf`).
- **Stationary Stochastic SLP & Deletion Filter IIS ([`src/solver/iis.ts`](src/solver/iis.ts)):** Freezes `rubberBandAnchorX` from the seed solve across Munford SLP iterations and Chinneck Deletion Filter IIS checks, preserving accurate single-sided, elastic, group, inclusion, and ratio (`Ca:P` with denominator floor) conflict isolation.
- **Sub-Additive Enzyme Uplift & Algebraic Rumen Evaluator ([`src/solver/enzymes.ts`](src/solver/enzymes.ts), [`src/solver/rumenEvaluator.ts`](src/solver/rumenEvaluator.ts)):** Bounds enzyme nutrient release strictly by available substrate pool (`pool === null → 0`), basis/unit conversion, and sub-additive caps $\psi$, and updates ruminal passage rates (`kp`), `peuNDF240`, `MCP`, `eCH4`, and acidosis risk using DM-normalized Seo et al. (2006) / CNCPS v6.5 / NASEM 2021 equations.
- **Numerical Input, Reference Data & Validation ([`src/utils/locale-number.ts`](src/utils/locale-number.ts), [`src/utils/validators.ts`](src/utils/validators.ts)):** Improved US/ID locale & negative-number parsing, strict `0` vs `null` (`N/A`) separation, clean calibration across the 344 Hartadi/Kearl/NRC feeds and 160+ livestock standards, and expanded test coverage (`34` test files, including `19` dedicated Rubber Band tests and `60+` audit regression tests).

---

## [1.0.0] — 2026-12-01

- Official **OpenFormu** brand, smooth squircle icon assets, Windows `.exe` (Tauri v2), Android `.apk` (Capacitor 8), and PWA (`vite-plugin-pwa`).
- Three isolated UI modes (`Biasa`, `Enhanced`, `Anti-Slop` WCAG AA) across 5 curated palettes × Light / Dark / AMOLED Dark.
- Zero-backend GitHub catalog sync (`Update Database`) with protected custom ingredients (`isCustom`).
- Literature-cited `EE` & `CF` ranges across all 160+ standards, 3 premium PDF 1.4 templates (`Executive Slate`, `Swiss Minimalist`, `Botanical Atelier`), 4-sheet OOXML `.xlsx` exports, and dynamic Kearl 1982 / NRC 1988 cattle calculators.
