# OpenFormu - Offline-First Precision Feed Formulation Engine

<p align="center">
  <img src="assets/banner.jpg" alt="OpenFormu - Precision Feed Optimization" width="100%">
</p>

<p align="center">
  <a href="https://github.com/Widyatama-Pro/OpenFormu/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Widyatama-Pro/OpenFormu/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status"></a>
  <a href="https://github.com/Widyatama-Pro/OpenFormu/releases"><img src="https://img.shields.io/github/v/release/Widyatama-Pro/OpenFormu?include_prereleases&style=flat-square" alt="Releases"></a>
  <img src="https://img.shields.io/badge/version-1.1.0-0F766E?style=flat-square" alt="Version 1.1.0">
  <img src="https://img.shields.io/badge/solver-HiGHS%20WASM-10B981?style=flat-square" alt="HiGHS WASM">
  <img src="https://img.shields.io/badge/offline-PWA%20%2B%20IndexedDB-0F766E?style=flat-square" alt="Offline-First">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3B82F6?style=flat-square" alt="MIT License"></a>
</p>

**OpenFormu** is a client-side least-cost ration formulation engine powered by Linear Programming (**HiGHS WebAssembly**). It runs as an installable Progressive Web App (PWA) in modern browsers, a native Windows desktop application via **Tauri v2**, and an offline Android application via **Capacitor 8**. Under the hood, a pure TypeScript model builder compiles nutrient, ratio, stochastic, enzyme, and soft-balancing constraints into CPLEX LP problems and solves them off the main thread in a Web Worker.

**100% local & offline-first.** Every ingredient catalog, custom ingredient, price override, nutrient standard, and saved ration remains on your device in IndexedDB (`idb`) paired with a precached `.wasm` Service Worker for zero-connectivity farm and mill work. No backend server, no cloud account, and zero telemetry leave your machine.

---

## What's New in `v1.1.0`

See the full history in [CHANGELOG.md](CHANGELOG.md). Highlights of **v1.1.0** (`Adding Rubber Band & Improving Overall Mathematics`):

- **Rubber Band Soft-Target LP System ([`src/solver/rubberBand.ts`](src/solver/rubberBand.ts)):**
  - Introduces domain-aware **2-stage convex piecewise-linear soft bounds** (`Off` / `Gentle` / `Balanced`, default `Balanced`) across Modes 1–4 Range mode to prevent extreme nutrient over-formulation (such as runaway excess crude protein) and extreme fiber collapse without tightening hard constraints or causing false infeasibility.
  - **Physiological & Currency-Invariant Calibration:** Uses a capacity-weighted **median feed price anchor** (`priceAnchor`) resistant to unused premix price outliers and invariant across IDR/USD scales; applies tighter macro-mineral buffers (`Ca +8%`, `P/AvP +10%`), tight energy buffers (`+4%`), species-specific fiber floors (`75%` ruminants, `55%` laying poultry, disabled for broiler/meat poultry so corn–SBM starter diets stay clean), skips negative signed bounds (`dcad` close-up dairy), protects `idealTarget` / `goalTarget` even on open-ended `min`-only bounds, and damps Modes 2–4 (`0.35×`) to avoid double penalty stacking.
  - **Transparent Cost & Sensitivity Separation:** Real ration costs (`costPerKg`, `costPerKgAsFed`, `batchTotalCost`) always reflect pure $\sum x_i c_i$; `rubberBandPenalty` is normalized to equivalent `Rp/kg` model basis, Mode 1 + Rubber Band extracts basis-coherent `priceRange` directly from $x_{\text{RB}}^*$, [`ResultsPanel.tsx`](src/components/analytics/ResultsPanel.tsx) surfaces the pure-cost comparison (`pureCostPerKg`), and [`PrecisionEngineDialog.tsx`](src/components/formulation/PrecisionEngineDialog.tsx) displays clear `Auto-Paused` status in Mode 5, Single-Target, and Fractional LP modes.
- **Overall Mathematical, Nutritional & Diagnostic Hardening:**
  - **Basis & Dimensional Consistency:** Exact As-Fed physical batch costing (`costPerKgAsFed`, `batchTotalCost = costPerKgAsFed × batchSizeKg`) when formulating on Dry Matter (DM/BK), automatic target basis conversion (`convertRequirementToBasis` + `BASIS_MISMATCH`), DM-consistent `boundDuals`, and aligned PDF/XLSX batch subtotals.
  - **Economic Sensitivity & Stochastic Stationarity:** Pure Least-Cost `shadowPrice` and directional duals under basis degeneracy, parametric Buy/No-Buy stepping ([`criticalStepping.ts`](src/solver/criticalStepping.ts)), stationary `rubberBandAnchorX` across Munford SLP (`PR-04`) and Chinneck Deletion Filter IIS ([`iis.ts`](src/solver/iis.ts)), and a Rubber-Band-aware local feed advisor ([`ingredientAdvisor.ts`](src/solver/ingredientAdvisor.ts)) matching DM-basis prices, SLP margins, and negative DCAD side-effect guards.
  - **Sub-Additive Enzymes & Rumen Evaluator:** Pool-constrained phytase/xylanase/protease uplift (`pool === null → 0`) with thermal retention and sub-additive caps $\psi$ ([`enzymes.ts`](src/solver/enzymes.ts)), plus DM-normalized Seo (2006) / CNCPS v6.5 / NASEM 2021 ruminal kinetics ([`rumenEvaluator.ts`](src/solver/rumenEvaluator.ts)).

---

## Core System Specifications

- **Client-Side LP, Goal Programming & Rubber Band Balancing (`HiGHS` WASM):**
  - Compiles decision variables $x_i \in [0, 1]$ ($\sum x_i = 1$) in pure `As-Fed` or `Dry Matter (BK)` basis, executes off the main thread in a Web Worker with monotonic ticket cancellation, and verifies all active bounds post-solve to `1e-6`.
  - Supports **Modes 1–5** (pure Least-Cost through Chebyshev $\epsilon$-lexicographic minimax), **Range (Min–Max)** and **Single-Target** constraints, and **Rubber Band** soft balancing.
- **Built-In Nutrition Libraries & Dynamic Cattle Calculators:**
  - **344** calibrated feeds across **8 international feed classes (IFN)** combining Hartadi et al. (1980), Kearl (1982), and NRC (1994) with `SID Lys`, `AvP`, `Na`, `K`, `Cl`, `S`, `NDF`, `ADF`, and proximate `BETN`.
  - **160+** livestock nutrient standards: SNI poultry & ruminant standards, NRC (1994) poultry, Kearl (1982) cattle/sheep/goat/buffalo, and NRC (1988) dairy, supplemented with cited physiological `EE` (crude fat) and `CF` (crude fiber) ranges (`NASEM 2021`, `NASEM 2016`, `NRC 2007`, `SNI`, `Leeson & Summers`).
  - Dynamic **Beef Cattle (Kearl 1982)** and **Dairy Cattle (Kearl 1982 / NRC 1988)** piecewise bilinear calculators (`src/utils/cattle-requirements.ts`).
- **Optimization, Sensitivity & Precision Modules:**
  - **Minimal IIS & Priority Tiers (`PR-01`):** Chinneck Deletion Filter isolates conflicting nutrient, ratio (`Ca:P` with denominator floor $\ge 10^{-5}$), ingredient-group, and inclusion constraints across `tier0`–`tier3` (including elastic and stochastic SLP modes), with `Toleransi Target` ($\ell_1$ relaxation) guarded by an asymmetric **Crude Fiber (`cf`) hard ceiling (`<= max * 1.15`)**.
  - **Economic Sensitivity & Price Ladder (`PR-02`):** Pure Least-Cost `shadowPrice` (including directional duals), `opportunityCosts`, `boundDuals`, basis-coherent `priceRange`, and parametric Buy/No-Buy price stepping.
  - **Fractional Objective & `dEB/DCAD` (`PR-03`):** Dinkelbach parametric iteration minimizing `Cost / Nutrient` alongside dietary electrolyte balance calculation.
  - **Stochastic SLP (`PR-04`):** Munford iterative linearization accounting for ingredient & requirement variance ($\sigma$) using Gaussian quantiles or Cantelli bounds.
  - **Sub-Additive Multi-Enzymes & Algebraic Rumen Evaluator (`PR-05`):** Substrate-bounded enzyme uplifts plus CNCPS v6.5 / NASEM 2021 ruminal passage (`kp`), `peuNDF240`, `DMI`, `MCP`, `eCH4`, and acidosis risk estimation.
- **Zero-Backend GitHub Catalog Sync & Custom Feeds:**
  - Custom feeds stay protected inside their assigned IFN feed class (`isCustom: true`) across catalog merges.
  - Optional one-click **Update Database** fetches `public/catalog/manifest.json` and `public/catalog/feeds-catalog.json` from GitHub Pages/Raw without deleting custom feeds or local price overrides.
  - Maintainers can add official feeds directly in `catalog-source/additions.csv` (`.github/workflows/sync-catalog.yml` validates and publishes automatically).
- **Multi-Theme Adaptive UI & Reporting:**
  - 5 curated palettes × Light / Dark / AMOLED Dark across **3 UI Modes** (`Biasa`, `Enhanced` default, and WCAG AA `Anti-Slop`), plus bilingual **`ID / EN`** support.
  - Multi-cell TSV paste, CSV partial-merge, 4-sheet OOXML `.xlsx` formulation workbooks + 2-sheet database export, print-ready PDF 1.4 (`Executive Slate`, `Swiss Minimalist`, `Botanical Atelier` templates with field moisture disclaimer), portable `.feed.json`, and custom nutrients.

---

## Mathematical Scope & Guardrails

- **Strict Feasibility Reporting:** If active hard constraints cannot be satisfied, the solver strictly reports `infeasible` rather than fabricating unverified mixes.
- **Asymmetric Crude Fiber (`cf`) Hard Ceiling (`+15%` Above Max):** Even under `Toleransi Target`, exceeding `max` crude fiber is hard-capped at `<= max * 1.15`.
- **Strict `0` vs `N/A` (`null`) Distinction:** Missing lab values (`null`) are never silently treated as `0`.
- **Unmodified Cost Basis:** Virtual penalties (`rubberBandPenalty`, `relaxationPenalty`) never pollute reported `costPerKg`, `costPerKgAsFed`, or `batchTotalCost`.

---

## Architecture

```mermaid
flowchart LR
  Input["Ingredients + Targets + Basis"] --> Norm["Basis & Enzyme Normalizer (As-Fed / DM)"]
  Norm --> Precheck["Precheck (Fast Infeasibility & Basis Check)"]
  Precheck --> Model["LP Builder + Rubber Band Soft Zones (buildModel)"]
  Model --> Worker["Web Worker (HiGHS WASM Simplex / SLP)"]
  Worker --> Econ["Pure-Cost Economic Pass (Shadow Prices & Price Ladder)"]
  Worker --> Verify["Post-Solve Verify (1e-6 + CF <= 1.15x max)"]
  Econ --> Verify
  Verify --> Output["ResultsPanel + IngredientAdvisor + IndexedDB"]
  Worker -. "if infeasible" .-> IIS["Chinneck Deletion Filter (Minimal IIS)"]
```

---

## Platforms & Downloads

- **Windows Desktop (`.exe`):** `OpenFormu-Windows-x64-setup.exe` via [GitHub Releases](https://github.com/Widyatama-Pro/OpenFormu/releases) (Tauri v2)
- **Android (`.apk`):** `OpenFormu-Android.apk` via [GitHub Releases](https://github.com/Widyatama-Pro/OpenFormu/releases) (Capacitor 8)
- **Portable Offline Bundle (`.zip`):** `openformu-offline-portable.zip` via [GitHub Releases](https://github.com/Widyatama-Pro/OpenFormu/releases)

---

## Quick Start (Development)

```bash
git clone https://github.com/Widyatama-Pro/OpenFormu.git
cd OpenFormu
npm install
npm run dev
```

Verification gates before committing or releasing:

```bash
npm run format:check
npm run typecheck
npm run lint
npm test -- --run
npm run build
```

Building the native offline bundle (`.exe` / `.apk`) or regenerating the static feed catalog after editing `catalog-source/additions.csv`:

```bash
npm run build:native
node scripts/build-catalog.mjs
```

---

## Documentation

- [Release Changelog (v1.1.0)](CHANGELOG.md)
- [System Architecture](docs/architecture.md)
- [Formulation Mathematics](docs/formulation-math.md)
- [Data Schema](docs/data-schema.md)
- [Roadmap](docs/ROADMAP.md)
- [Anti-Slop Design Direction](docs/anti-slop-design-direction.md)
- [Complete Guidebook v1.0.0 (PDF)](docs/OpenFormu-Booklet-Panduan-Lengkap.pdf)
- [Contributing Guide](CONTRIBUTING.md) | [Security Policy](SECURITY.md)

---

## Copyright & License

Copyright (c) 2026 **Reza Widya Utama**

Licensed under the [MIT License](LICENSE).
