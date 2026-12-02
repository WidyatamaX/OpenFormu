# OpenFormu - Offline-first least-cost feed formulation engine

<p align="center">
  <img src="assets/banner.jpg" alt="OpenFormu - Precision Feed Optimization" width="100%">
</p>

<p align="center">
  <a href="https://github.com/Widyatama-Pro/OpenFormu/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Widyatama-Pro/OpenFormu/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status"></a>
  <a href="https://github.com/Widyatama-Pro/OpenFormu/releases"><img src="https://img.shields.io/github/v/release/Widyatama-Pro/OpenFormu?include_prereleases&style=flat-square" alt="Releases"></a>
  <img src="https://img.shields.io/badge/solver-HiGHS%20WASM-10B981?style=flat-square" alt="HiGHS WASM">
  <img src="https://img.shields.io/badge/offline-PWA%20%2B%20IndexedDB-0F766E?style=flat-square" alt="Offline-First">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3B82F6?style=flat-square" alt="MIT License"></a>
</p>

**OpenFormu** is a client-side least-cost ration formulation engine powered by Linear Programming (HiGHS WebAssembly). It runs as an installable PWA in any modern browser, a native Windows desktop executable via Tauri v2, and an offline Android application via Capacitor 8. Under the hood, a pure TypeScript model builder compiles nutrient, ratio, and inclusion constraints into CPLEX LP models and solves them off the main thread in a Web Worker.

**100% local & offline-first.** Every ingredient catalog, custom ingredient, price override, nutrient standard, and saved ration stays on your device in IndexedDB with a precached `.wasm` Service Worker for zero-connectivity field work. No backend server, no cloud account, and zero telemetry leave your machine.

---

## Core System Specifications

- **Client-Side LP & Goal Programming (`HiGHS` WASM):** Compiles decision variables $x_i \in [0, 1]$ ($\sum x_i = 1$) in pure `As-Fed` or `Dry Matter (BK)` basis after automatic ingredient & requirement target normalization (`convertRequirementToBasis`), reporting dimensionally aligned physical As-Fed batch costs (`costPerKgAsFed`, `batchTotalCost`), and running off the main thread in a Web Worker with stale-ticket cancellation and `1e-6` post-solve mathematical verification. Supports **Modes 1-5** (pure Least-Cost through Chebyshev minimax deviation) plus **Range (Min-Max)** and **Single-Target** constraints.
- **Built-In Nutrition Libraries & Dynamic Cattle Calculators:**
  - **344** calibrated feeds across **8 international feed classes (IFN)** combining Hartadi et al. (1980), Kearl (1982), and NRC (1994) with derived `SID Lys`, `AvP`, `Na`, `K`, `Cl`, `S`, `NDF`, and `ADF`.
  - **160+** livestock nutrient standards: SNI poultry & ruminant standards, NRC (1994) poultry, Kearl (1982) cattle/sheep/goat/buffalo, and NRC (1988) dairy, supplemented with cited physiological `EE` (crude fat) and `CF` (crude fiber) ranges (`NASEM 2021`, `NASEM 2016`, `NRC 2007`, `SNI`, `Leeson & Summers`).
  - Dynamic **Beef Cattle (Kearl 1982)** and **Dairy Cattle (Kearl 1982 / NRC 1988)** piecewise interpolation & extrapolation calculators.
- **Optimization & Diagnostic Modules:**
  - **Minimal IIS & Priority Tiers:** Chinneck Deletion Filter isolates conflicting single-sided nutrient, ratio (`Ca:P` with denominator floor), ingredient-group, and inclusion-bound constraints across `tier0`-`tier3` (including elastic and stochastic SLP modes), with `Toleransi Target` ($\ell_1$ relaxation) guarded by an asymmetric **Crude Fiber (`cf`) hard ceiling (`<= max * 1.15`)**.
  - **Economic Sensitivity & Price Ladder:** Pure Least-Cost `shadowPrice` (including degenerate directional duals), `opportunityCosts`, `boundDuals`, safe price ranges, and parametric Buy/No-Buy price stepping (`computeCriticalRegionStepping`).
  - **Fractional Objective & `dEB/DCAD`:** Dinkelbach iteration minimizing `Cost / Nutrient` alongside dietary electrolyte balance calculation.
  - **Stochastic SLP (Munford):** Accounts for ingredient nutrient variance ($\sigma$) using Gaussian quantiles or Cantelli bounds.
  - **Sub-Additive Multi-Enzymes & Algebraic Rumen Evaluator:** Phytase/xylanase/protease uplift bounded by substrate (`phytateP`) and pelleting retention, plus CNCPS v6.5 / NASEM 2021 ruminal passage, microbial protein, `peuNDF240`, `eCH4`, and acidosis risk estimation.
- **Zero-Backend GitHub Database Sync & Custom Feed Protection:**
  - Users can add custom feeds (retained inside their assigned IFN feed class and protected during catalog updates).
  - Optional one-click **Update Database** fetches static JSON (`public/catalog/manifest.json` and `public/catalog/feeds-catalog.json`) from GitHub Pages/Raw and performs a non-destructive merge without deleting custom feeds or local price overrides.
  - Maintainers add new official feeds by editing `catalog-source/additions.csv` directly on GitHub; `.github/workflows/sync-catalog.yml` validates and publishes the static catalog automatically.
- **Data Exchange & Reporting:** Multi-cell TSV paste, CSV partial-merge, 4-sheet OOXML `.xlsx` formulation workbooks, print-ready PDF 1.4 (`full` and `batch_only`, 3 selectable document templates with field moisture disclaimer), portable `.feed.json`, custom nutrients, and bilingual (`ID / EN`) support.

---

## Mathematical Scope & Guardrails

- **Strict Feasibility Reporting:** If active hard constraints cannot be satisfied, the solver strictly reports `infeasible` rather than fabricating unverified ratios.
- **Asymmetric Crude Fiber (`cf`) Hard Ceiling (`+15%` Above Max):** Even under `Toleransi Target`, exceeding `max` crude fiber is hard-capped at `<= max * 1.15`.
- **Strict `0` vs `N/A` (`null`) Distinction:** Missing lab values (`null`) are never silently treated as `0`.

---

## Platforms & Downloads

- **Windows Desktop (`.exe`):** `OpenFormu-Windows-x64-setup.exe` via [GitHub Releases](https://github.com/Widyatama-Pro/OpenFormu/releases) (Tauri v2)
- **Android (`.apk`):** `OpenFormu-Android.apk` via [GitHub Releases](https://github.com/Widyatama-Pro/OpenFormu/releases) (Capacitor 8)
- **Portable Offline ZIP:** `openformu-offline-portable.zip`

---

## Architecture

```mermaid
flowchart LR
  Input["Ingredients + Targets + Basis"] --> Norm["Basis Normalizer (As-Fed / DM)"]
  Norm --> Precheck["Precheck (IIS / Conflicts)"]
  Precheck --> Model["Pure TS LP Builder (toLpString)"]
  Model --> Worker["Web Worker (HiGHS WASM)"]
  Worker --> Verify["Post-Solve Verify (1e-6 + CF <= 1.15x max)"]
  Verify --> Store[("IndexedDB (Offline Storage)")]
```

---

## Quick Start (Development)

```bash
git clone https://github.com/Widyatama-Pro/OpenFormu.git
cd OpenFormu
npm install
npm run dev
```

Verification gates before committing:

```bash
npm run typecheck
npm run lint
npm test -- --run
npm run build
```

Updating the static feed catalog locally after editing `catalog-source/additions.csv`:

```bash
node scripts/build-catalog.mjs
```

---

## Documentation & License

- [Complete Guidebook v1.0.0 (PDF)](docs/OpenFormu-Booklet-Panduan-Lengkap.pdf)
- [System Architecture](docs/architecture.md)
- [Formulation Mathematics](docs/formulation-math.md)
- [Data Schema](docs/data-schema.md)
- [Roadmap](docs/ROADMAP.md)
- [Contributing Guide](CONTRIBUTING.md) | [Security Policy](SECURITY.md)

Licensed under the [MIT License](LICENSE).
