# Changelog

All notable changes to **OpenFormu** are documented in this file.
For the chronological product roadmap and PRD milestone log from project inception, see [DEVELOPMENT_HISTORY.md](DEVELOPMENT_HISTORY.md).

---

## [1.3.1] - 2026-12-06

**Summary:** Critical session-persistence, recalculation, and livestock-safety patch release. Persists active formulation ingredient overrides, extra ingredients, and `BK ↔ As-Fed` basis-conversion anchors in IndexedDB (with automatic self-healing for legacy v1.2.1/v1.3.0 sessions), wires the mobile _"Hitung Ulang"_ button to immediate solver execution, syncs dynamic cattle toolbar controls on reload, adds concentrate-only feeding safety caps (~40% DMI + companion-forage acidosis warning), fixes basis-switch hidden-nutrient inflation in the ingredient modal, enforces hard `0%` ceilings on ANF/toxin/physical and `P1` max bounds, raises default `limestone` max to `12%` for out-of-the-box Layer optimality, and upgrades farmer safety notes (removing `(+/- 0,5%)` and adding antinutrient & ruminant animal-protein warnings across UI and PDF/CSV/XLSX exports).

### Fixed — Session Persistence, Reload Parity & Mobile Recalculate

- **Persistent Formulation Session Overrides & Legacy Self-Heal:** Stores and validates `sessionIngredientOverrides`, `sessionExtraIngredients`, and `basisConversionSnapshot` in `active_session` IndexedDB (preserving explicit cleared-field sentinels while keeping `databaseIngredients` isolated), preventing ruminant/custom sessions from reverting to default poultry feeds after closing and reopening the app. Automatically self-heals legacy v1.2.1/v1.3.0 sessions missing `sessionIngredientOverrides`, gates solver execution on `isHydrated`, and prevents `BK ↔ As-Fed` round-trip target drift.
- **Working Mobile _"Hitung Ulang"_ (Recalculate) Button:** Adds `store.recalculate()` (immediate `0 ms` re-solve with stale-ticket invalidation) wired to `MobileStickyActionBar` with busy/disabled feedback while solving.
- **Dynamic Cattle Toolbar Sync & Batch Cost Alignment:** Passively syncs dynamic Beef (all 5 physiological states) and Dairy (`Kearl 1982`, `NRC 1988`, dry pregnant) toolbar inputs from `activeRequirement` on reload, clarifies the Reset (`↺`) tooltip, and synchronizes displayed batch total cost immediately when `batchSizeKg` changes.

### Added & Hardened — Livestock Nutrition & Farmer Safety

- **Safe Concentrate Feeding Advice (Acidosis Prevention):** Caps daily feeding advice for pure ruminant concentrate profiles (`sni-3148*`, `sni-8819*`, KSP) to `40%` of total DMI with an explicit companion-forage (`55–65%` BK) warning in `BatchMixerCalculator`, PDF, CSV, and XLSX exports, plus clearer `Porsi BK %` vs `Takaran Segar (kg)` labels.
- **Hard `0%` Ceiling on ANF/Toxin & `P1` Max Bounds:** Locks ANF/toxin/physical ceilings (`tannin`, `liquid_fat`, `ash`, `moisture`, custom `aflatoxin`/`mycotoxin`/`mimosin`/`hcn`) and `P1` maximum bounds to `0%` over-allowance even when _Toleransi Target_ is enabled, while preserving `+2.5%` tolerance for non-ANF `P2–P5` bounds.
- **Basis-Edit Conversion, Elastic `Ca:P` Conflicts, Enzyme Substrates & Layer Calcium:** Converts hidden advance nutrients/`stdDev`/`phytateP` via `normalizeIngredientToBasis` when changing `basis` in `AddEditIngredientModal`, reports elastic `Ca:P` ratio violations in `result.conflicts`, binds xylanase (`ndf`) and protease (`cp`) presets to substrates and `activeBasis`, and raises default `limestone.inclusion.max` from `3%` to `12%` so Layer Production presets solve `optimal` out of the box.
- **Upgraded Farmer Safety Notes (UI + PDF + CSV/XLSX):** Removes the fixed `(+/- 0,5%)` margin from field-variation disclaimers and adds bilingual antinutrient reminders plus ruminant animal-protein prohibition notes (with automatic high-visibility alerts when any of 29 animal-origin feeds is used in a ruminant ration).
- **Verification:** Expanded automated test coverage to **50 test files / 373 passing tests**.

---

## [1.3.0] - 2026-12-06

**Summary:** Major precision, formulation reliability, and data-integrity release unifying global `+2.5%` maximum-bound tolerance (strict `0%` in No-Tolerance mode) and `±2.5%` target attainment across solver, UI, and exports; upgrading Ingredient Advisor to two-stage live HiGHS verification; resolving SNI ruminant concentrate and basis-flip infeasibilities; calibrating dynamic cattle equations, rumen diagnostics, and price stepping; repairing 30+ catalog nutrition records; hardening numeric/CSV/TSV parsers; and adding non-destructive IndexedDB migration for returning users.

### Added & Improved — Core LP Solver, Tolerance & Status Alignment

- **Global `+2.5%` Max-Bound Tolerance & Strict `0%` No-Tolerance Mode:** Extends the `+2.5%` maximum-bound ceiling (`MAX_BOUND_OVER_TOLERANCE = 0.025`) consistently across all nutrients with an upper bound (including `P1` max) when _Toleransi Target_ is enabled, while rejecting violations `> +2.5%` as infeasible. _Mode No Toleransi_ enforces strict `0%` bounds and pulls deviations toward zero.
- **Unified `±2.5%` Target Attainment (`Terpenuhi`):** Centralizes target evaluation in `evaluateNutrientTargetStatus` across solver output, mock evaluator, `ResultsPanel` (now displaying relative `%` deviation alongside raw delta tooltips), `NutrientTargetsPanel`, proximity bars, and exports. Eliminates false-red badges on ruminant `cf` in Single Mode, non-broiler poultry `cf`, concentrate `cf`/`ee`/`ndf`/`adf` ceilings, and `idealTarget`-aligned `min`-only bounds while rejecting excessive overshoots (`+14%` / `+21%`).
- **PR-04 Stochastic SLP & Numerical Hardening:** Evaluates `allowBoundTolerance` per nutrient (preserving `+2.5%` tolerance on deterministic `stdDev = 0` bounds during SLP), restricts `hasStochasticData` to active constraints, separates `aboveMax` hard-ceiling checks from `belowMin` so simultaneous breaches cannot bypass infeasibility, aligns `dcad`/`deb` `|max| < 50` allowance via `resolveMaxBoundOverAllowance`, enforces symmetric `P1` equality bounds, restores USD/EUR currency invariance (`costScale >= 1e-3`), and suppresses raw Big-M `relaxationPenalty` / mismatched `econPass` metadata on elastic-optimal results.
- **Concentrate Starter Pools & DM ↔ As-Fed Stability:** Introduces `RUMINANT_CONCENTRATE_STARTER_IDS` (forage-free) for all 9 SNI ruminant concentrate presets (`sni-3148*`, `sni-8819*`), achieving **0 infeasible** across all 166 built-in presets under Toleransi ON, and scales wet-forage inclusion bounds proportionally during `dry_matter ↔ as_fed` flips so `beef-fattening` remains optimal across basis switches.

### Added & Improved — Ingredient Advisor, Cattle Math, Rumen & Sensitivity

- **Two-Stage Live-Verified Ingredient Advisor:** Proves natural `> 0%` inclusion without stripping Anti-Nol from active feeds, validates real-click activation under Anti-Nol / local `zeroInclusionRule`, enforces strict non-regression gates (never worsening status, unmet count, relative gap, or spiking cost), adds `AbortSignal` cancellation, deduplicates Indonesian feed families (`Lamtoro`, `Gamal`, `Kacang Tanah`, `Jerami Padi`, `Molases`), blocks animal/marine/bone meals for ruminants, and optimizes sync ranking below `5 ms` on the 355-feed catalog.
- **Dynamic Cattle & Nutrition Equations:** Calibrates NRC (1988) Dry Pregnant dairy cow intake (~1.5%–1.75% BW) and labels, aligns `ca.idealTarget / p.idealTarget >= 1.2` across dynamic calculators and all 98 static Kearl presets, stabilizes out-of-grid beef/dairy extrapolation, preserves explicit `deb`/`dcad` while propagating `NaN` in `resolveNutrientValue`, and guards Garrett `NEm`/`NEg` domain boundaries.
- **Rumen Evaluator & Shadow Price / Critical Stepping:** Prevents 75× MCP collapse on organic feeds with `tdn: null`, excludes poultry and monogastric diets from rumen evaluation, adds BETN/NFC starch proxy for SARA acidosis detection, smooths `kpForage` across 55% DM, filters `0%` feeds out of _Safe Price Range_, renders `"-"` instead of fabricated `"Rp 0 - Tanpa batas atas"` for undefined `priceRange`, aligns Single Mode `rhsRange` and elastic-optimal price ladders, and lifts price caps dynamically for micro-additives.

### Fixed — Catalog Data, Parsers, UI Deadlocks & Storage Migration

- **Hartadi Table 12 Catalog Calibration & JSON Sync:** Corrects 30+ corrupted OCR, dairy row-swap, mass-balance (`> 110% DM`), `ADF < CF`, and animal-meal plant-phytate `avp`/fiber entries in `src/data/hartadi-feeds.ts` and `cpo-oil` in `src/data/mock-state.ts`, regenerated cleanly into `public/catalog/feeds-catalog.json` and `public/catalog/manifest.json`.
- **Locale, CSV & TSV Parser Safety:** Fixes silent 1,000× corruption on single thousand-separator inputs (`"5,500"`, `"3.350"`, `"19.600"`, `"-1.200"`), parses and converts parenthesized CSV header units (`MJ/kg`, `%`, `g/kg`, `mg/kg`) with explicit mismatch errors, fixes `dry_matter → as_fed` partial-merge basis conversion order, supports RFC-4180 multiline quoted cells, and expands Indonesian XLSX header recognition.
- **What-If Deadlock Recovery, UI Alignment & Non-Destructive IndexedDB Migration:** Clamps What-If sliders/inputs to `[min, max]` with a one-click _"Reset Semua Kunci What-If"_ recovery button in `ConflictDiagnosticsBanner`, aligns progress bar hues strictly with status badges, preserves `recipe.result` and `customNutrients` across IndexedDB reload, clears incompatible `fractionalObjective` on preset switch, and adds automatic non-destructive IndexedDB migration for returning users without overwriting custom prices, active flags, or custom nutrients.
- **Verification:** Expanded automated test coverage to **45 test files / 341 passing tests**.

---

## [1.2.1] - 2026-12-05

**Summary:** Fixes first-switch UI mode hangs/force-closes on WebView/Android, upgrades constraint priorities to a 5-scale system (`P1`–`P5`) coupled directly to the LP solver, introduces dynamic `0–100` deviation-based nutrient target charts, isolates temporary formulation edits from permanent database entries, and adds practical guides for all 4 LP Precision Engine modules.

### Fixed & Improved

- **First-Switch UI Mode Stability (`Biasa` / `Enhanced` ↔ `Anti-Slop`):** Suppresses global `*` CSS transitions for 2 `requestAnimationFrame` frames during `uiMode` changes, removes synchronous `getComputedStyle` lookups in favor of direct palette resolution, deduplicates Android `setSystemBars` bridge calls, and prevents Framer Motion `reducedMotion` / `layoutId` single-frame reflow clashes.
- **5-Scale Constraint Priority (`P1`–`P5`) Connected to Solver:** Replaces `tier0`–`tier3` (with automatic backward-compatible migration) with a 5-option quick selector (`P1`–`P5`, `P3` default) visible in Standard and Advanced modes, dynamically weighting Goal Programming, Rubber Band, Mode 5 Chebyshev Minimax, Elastic/IIS relaxation (`P1` strictly hard), and Ingredient Advisor scores.
- **Dynamic Nutrient Target Chart (`0–100` Optimality & Continuous HSL):** Converts nutrient progress bars to absolute-deviation optimality scores (`clamp(100 - penalty, 0, 100)`) that shrink on both deficiency and excess, with synchronized continuous HSL (`0°`–`145°`) coloring.
- **Default `0,00` Precision in Standard & Advanced Modes:** Enables 2-decimal display by default in Standard and Advanced tiers while preserving manual user toggles across re-renders.
- **Database Protection & Ephemeral Session Edits:** Limits the Add/Edit Ingredient modal to the 7 basic nutrients; editing a built-in root ingredient in the Database duplicates it as `<Name> (Custom User N)` without modifying root data; edits in the Formulation table stay scoped to the active session with `"Sesi"`/`"Session"` badges and `"Reset ke DB"`/`"Reset to DB"` controls.
- **Practical LP Precision Guides:** Aligns all 4 precision modules (`Rubber Band`, `Fractional Objective`, `Stochastic SLP`, `Multi-Enzyme Matrix`) across Settings and `PrecisionEngineDialog` with collapsible plain-language explanations and field examples (ID & EN).

---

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

## [1.1.0] - 2026-12-02

**Summary:** Adds the **Rubber Band LP soft-target balancing system** and completes comprehensive mathematical, nutritional, basis-consistency, and economic-sensitivity hardening across the entire solver, ingredient advisor, exporters, and precision UI.

### Added — Rubber Band Soft-Target System

- **Domain-Aware Convex 2-Stage Linear Rubber Band ([`src/solver/rubberBand.ts`](src/solver/rubberBand.ts)):** Prevents extreme nutrient over-formulation and extreme fiber collapse across Modes 1–4 Range mode without tightening hard constraints or causing false infeasibility.
- **Cross-Unit Normalization & Weighted-Median Price Calibration:** Normalizes nutrient deviations relative to active targets (with a signed reference floor of `50` for `deb`/`dcad`) and scales penalties using a capacity-weighted **median feed price anchor** (`priceAnchor`, prioritizing macro categories), keeping behavior resistant to expensive micro/premix outliers and invariant across currencies.
- **Physiological Nutrient Profiles:** Separate profiles for energy (`+4%`), macro minerals (`ca +8%` vs `p`/`avp +10%`), protein/amino acids (`+10%–12%`), species-specific fiber (`75%` ruminants, `55%` layers, disabled under-pull for broilers), and strict exemption for ANF/physical ceilings and negative DCAD bounds.
- **User Controls & Cost Transparency:** Selectable `Seimbang` (`Balanced`) / `Halus` (`Gentle`) / `Mati` (`Off`) pull strength in `PrecisionEngineDialog.tsx`, pure real feed costs $\sum x_i c_i$, and `pureCostPerKg` reference delta in `ResultsPanel.tsx`.
- **Rubber-Band-Aware Ingredient Advisor:** Detects soft-zone gaps, applies multi-nutrient side-effect guards (including negative DCAD), and converts candidate/active prices to active model basis (`DM` vs `As-Fed`).

### Improved — Mathematical, Solver & Export Hardening

- **Pure Economic Sensitivity & Coherent `priceRange`:** Mode 1 + Rubber Band extracts `priceRange` directly from the active vertex; pure-cost `shadowPrice`, directional duals, `boundDuals`, and parametric price stepping avoid Mode 2–5 scaling distortions.
- **Dimensional Cost & Basis Consistency:** Synchronizes `costPerKgAsFed` and `batchTotalCost = costPerKgAsFed × batchSizeKg` under Dry Matter formulation, normalizes requirements on basis switches, and aligns PDF/XLSX batch subtotals.
- **Stationary SLP, IIS, Enzymes & Rumen Evaluator:** Freezes `rubberBandAnchorX` across SLP/IIS runs, bounds enzyme release strictly by substrate pool and sub-additive caps, and refines DM-normalized rumen equations.

---

## [1.0.0] - 2026-12-01

**Summary:** First stable public release of **OpenFormu** across Web PWA, Windows desktop, and Android with zero-backend GitHub catalog sync, 3 PDF report templates, and full literature-cited nutrient ranges.

- Official **OpenFormu** brand, squircle icon assets, Windows `.exe` (Tauri v2), Android `.apk` (Capacitor 8), and offline PWA (`vite-plugin-pwa`).
- Zero-backend GitHub catalog sync (`Update Database` via `public/catalog/manifest.json` and `feeds-catalog.json`) with protected custom ingredients (`isCustom`).
- Literature-cited `EE` & `CF` ranges across all 160+ livestock standards (`NASEM 2021`, `NASEM 2016`, `NRC 2007`, `SNI`, `Leeson & Summers`).
- Three PDF 1.4 report templates (`Executive Slate`, `Swiss Minimalist`, `Botanical Atelier`), 4-sheet OOXML `.xlsx` workbooks, complete `OpenFormu-Booklet-Panduan-Lengkap.pdf`, and resolved 60+ mathematical, basis, and export audit checks.

---

## [0.9.2] - 2026-11-24

- Fixed dynamic cattle calculator input overlap and refined mobile toolbar spacing.

## [0.9.1] - 2026-11-23

- Fixed mobile toolbar title clipping in `Enhanced` and `Biasa` UI modes.

## [0.9.0] - 2026-11-23

- Standardized 2-decimal batch summary formatting (`Konsumsi BK / Hari` & `Konsumsi Segar / Hari`), added `Inklusi %` hover explanations, introduced platform-aware theme defaults (`Indigo Glasial` Dark/Smooth on PC vs Light/Ringan on Android), and optimized low-overhead CSS performance mode (`Ringan`).

## [0.8.0] - 2026-11-23

- Added empty-safe numeric inputs (`NumericCellInput`) and `0.00x` significant-digit precision for micro-inclusions `< 1%`.
- Expanded deduplicated libraries to **344 feeds** (Hartadi 1980, Kearl 1982, NRC 1994), **98 Kearl 1982 profiles** (cattle, sheep, goat, buffalo), and **17 NRC 1994 poultry profiles** (broiler, layer, breeder, turkey, duck, quail, goose).
- Added 4-sheet `.xlsx` export, PDF `Head Kop` / `Tail Kop` letterhead & verification block, and the isolated 3-mode UI system (`Biasa`, `Enhanced`, `Anti-Slop` WCAG AA).

## [0.7.0] - 2026-11-21

- Rebranded application, storage keys (`openformu-db`), and Android/Tauri manifests to **OpenFormu** with squircle branding assets.
- Added initial asymmetric crude fiber ceiling, excluded DL-Methionine from automatic advisor recommendations, enabled Tauri v2 maximized window launch and external URL opener, and curated 5 core color palettes.

## [0.6.0] - 2026-11-21

- Shipped Android edge-to-edge system bars (`WindowCompat` + `OpenFormuSystemBars` bridge), landscape safe-area layout, upgraded mobile nutrient/ingredient cards, and dynamic `ee`/`cf` bounds in Beef & Dairy cattle calculators.

## [0.5.0] - 2026-11-20

- Introduced 3-layer acrylic glass `UI Enhancer`, smooth 120 FPS motion profiles, nutrient proximity meter, floating calculation status toast, and bilingual nutrient abbreviation toggles (`PK`, `EM`, `LK`, `SK`).

## [0.4.0] - 2026-11-20

- Added Range vs Single-Target (`Mode 1 Angka`) nutrient formulation, Indonesia-prioritized Ingredient Advisor with one-click activation, theme-unified `ThemedSelect` pickers, and comprehensive mobile responsiveness overhaul.

## [0.3.0] - 2026-11-19

- Integrated multi-theme palette system, SNI poultry & ruminant requirement presets, 8 international feed classes (IFN) with contextual icons, and farmer-focused desktop workspace polish.

## [0.2.0] - 2026-11-18

- Completed Phase 4A precision engineering modules (`PR-01`–`PR-05`): Chinneck Deletion Filter Minimal IIS, RHS validity ranging & critical-region price stepping, Charnes–Cooper fractional LP + active `dEB`/`DCAD` constraints, Munford stochastic SLP (`Gaussian` & `Cantelli`), sub-additive multi-enzyme matrix + algebraic rumen evaluator, and complete `ID`/`EN` internationalization.

## [0.1.1] - 2026-11-16

- Added Tauri v2 Windows `.exe` and Capacitor 8 Android `.apk` native wrappers alongside automated GitHub Releases packaging, refactored Light Mode UI, and organized `docs/` specifications (`prd.md`, `ROADMAP.md`, `architecture.md`).

## [0.1.0] - 2026-11-15

- Initial working release of the client-side LP formulation engine (`Vite` + `React` + strict `TypeScript` + `HiGHS` WebAssembly in a Web Worker), IndexedDB offline persistence (`idb`), installable PWA (`vite-plugin-pwa`), Hartadi/Kearl/NRC feed & requirement archives, nutrition equations (`basis.ts`, `equations.ts`), custom nutrients, batch mixer, and offline `.feed.json`/CSV/PDF export & import.

## [0.0.1] - 2026-11-12

- Initialized repository structure, foundational Product Requirements Document (`docs/prd.md`), architecture blueprint, data schema specification, and formulation math design.
