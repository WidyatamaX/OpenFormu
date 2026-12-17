# OpenFormu

<p align="center">
  <img src="assets/banner.jpg" alt="OpenFormu - Livestock Feed Ration Formulation" width="100%">
</p>

<p align="center">
  <a href="https://github.com/WidyatamaX/OpenFormu/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/WidyatamaX/OpenFormu/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status"></a>
  <a href="https://github.com/WidyatamaX/OpenFormu/releases"><img src="https://img.shields.io/github/v/release/WidyatamaX/OpenFormu?include_prereleases&style=flat-square&label=Release" alt="Releases"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3B82F6?style=flat-square" alt="MIT License"></a>
</p>

OpenFormu is an offline-first, least-cost livestock feed formulation app built around the **HiGHS WebAssembly** linear programming solver. It runs as an installable web PWA, as a Windows and Linux desktop app via Tauri v2, and as an Android app via Capacitor 8.

All calculations run locally in a Web Worker on your device. Feed catalogs, local prices, custom ingredients, livestock nutrient requirements, and saved recipes stay in IndexedDB (`openformu-db`), while the Service Worker caches static assets and the `.wasm` solver binary. There is no backend server, no account signup, and no network traffic required when formulating at a barn or feed mill.

A step-by-step walkthrough with screenshots is also available as an [OpenFormu User Guide (Indonesian PDF)](docs/OpenFormu-Booklet-Panduan-Lengkap.pdf).

## Screenshots

### Windows Desktop

<table>
  <tr>
    <td align="center" width="50%">
      <img src="assets/screenshots/windows-1-formulation.png" alt="OpenFormu Windows - Ration Formulation Workbench" width="100%" /><br />
      <sub><b>Ration Formulation Workbench</b> — Least-cost HiGHS solver &amp; live nutrient targets</sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/screenshots/windows-2-analytics.png" alt="OpenFormu Windows - Nutrient Radar and Cost Share Charts" width="100%" /><br />
      <sub><b>Nutrient &amp; Cost Analytics</b> — Target vs. actual radar and weight vs. cost share</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="assets/screenshots/windows-3-database.png" alt="OpenFormu Windows - 355-Ingredient Feed Database" width="100%" /><br />
      <sub><b>Ingredient Database</b> — 355 calibrated feeds across 8 IFN classes</sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/screenshots/windows-4-advanced.png" alt="OpenFormu Windows - Advanced Precision Modules" width="100%" /><br />
      <sub><b>Advanced Precision Modules</b> — Cost-per-nutrient, SLP, enzymes &amp; rumen model</sub>
    </td>
  </tr>
</table>

### Android

<table>
  <tr>
    <td align="center" width="25%">
      <img src="assets/screenshots/android-1-formulation.png" alt="OpenFormu Android - Ration Formulation" width="100%" /><br />
      <sub><b>Ration Formulation</b></sub>
    </td>
    <td align="center" width="25%">
      <img src="assets/screenshots/android-2-results.png" alt="OpenFormu Android - Optimal Ration and Daily Intake" width="100%" /><br />
      <sub><b>Optimal Mix &amp; Batch</b></sub>
    </td>
    <td align="center" width="25%">
      <img src="assets/screenshots/android-3-database.png" alt="OpenFormu Android - Ingredient Database" width="100%" /><br />
      <sub><b>Ingredient Database</b></sub>
    </td>
    <td align="center" width="25%">
      <img src="assets/screenshots/android-4-recipes.png" alt="OpenFormu Android - Saved Recipes and Export" width="100%" /><br />
      <sub><b>Recipes &amp; Export</b></sub>
    </td>
  </tr>
</table>

## What it does

### Offline LP solver (HiGHS WASM)

The LP model is assembled in pure TypeScript for ingredient fractions $x_i \in [0, 1]$ ($\sum x_i = 1$) on either an **As-Fed** or **Dry Matter (DM)** basis. HiGHS solves the model off the main thread, and a post-solve check verifies every constraint to `1e-6` precision. Five optimization modes cover pure least-cost formulation (Mode 1) through Chebyshev minimax target centering (Mode 5).

Nutrient targets work in either Min-Max range mode or Single-Target mode, including poultry and ruminant crude fiber bands. On top of the hard bounds, a two-piece linear **Rubber Band** penalty keeps least-cost mixes from overshooting protein or energy or dropping crude fiber too low. Every constraint accepts a 5-level priority (`P1` to `P5`). When a set of bounds cannot be satisfied, a Chinneck Deletion Filter (Minimal IIS) isolates the conflicting rows.

### Feed catalog and livestock standards

OpenFormu ships with **355 calibrated feed ingredients** grouped into the 8 International Feed Nomenclature (IFN) classes, compiled from Hartadi et al. (1980), Kearl (1982), and NRC (1994). Proximate values, `NFE` (`BETN`), total and standardized ileal digestible amino acids (`SID Lys`), available phosphorus (`AvP`), fiber fractions (`NDF`, `ADF`), and electrolytes (`Na`, `K`, `Cl`, `S`) keep missing lab entries (`null`) strictly separate from true `0` values.

For animal requirements, the app includes **166 built-in standards** covering Indonesian National Standards (SNI) for poultry and ruminants, NRC (1994) poultry, Kearl (1982) cattle, sheep, goats, and buffalo, and NRC (1988) dairy cattle, with literature-backed ether extract (`EE`) and crude fiber (`CF`) bounds. Beef and dairy cattle also have dynamic calculators driven by body weight, average daily gain, milk yield, and milk fat percentage (Kearl 1982 and NRC 1988).

### Economics, precision modules, and feed mill tools

Along with the ration percentages, the results view reports shadow prices, safe ingredient price ranges, Buy/No-Buy critical stepping ladders, and manual inclusion locks (**What-If** simulation). Optional precision modules add:

- Cost-per-nutrient fractional optimization (Dinkelbach iteration) with `dEB` and `DCAD` electrolyte bounds.
- Stochastic chance-constrained formulation (SLP with Gaussian quantiles or Cantelli bounds) to buffer ingredient nutrient variance.
- Sub-additive multi-enzyme uplift matrices (phytase, xylanase, protease) constrained by substrate pools and thermal retention.
- Algebraic rumen evaluation (CNCPS/NASEM-based `peuNDF240`, estimated DMI, passage rates, microbial protein, methane prediction, and acidosis risk).

When targets are missed, the 3-stage Ingredient Advisor screens inactive feeds via shadow prices, verifies single or complementary 2-feed additions directly against HiGHS, and prints bottleneck diagnostics if inclusion caps block all candidates. For mixing and reporting, OpenFormu includes a batch weight calculator (with daily DM and as-fed intake estimates), `.feed.json` recipe import/export, CSV import and TSV paste, CSV export, 4-sheet Excel (`.xlsx`) workbooks, and printable PDF reports in three layouts (_Executive Slate_, _Swiss Minimalist_, and _Botanical Atelier_).

Clicking **Update Database** fetches the static catalog JSON from GitHub without overwriting user-created ingredients (`isCustom`) or local price edits. The interface supports 8 languages (`id`, `en`, `es`, `fr`, `de`, `zh-CN`, `ja`, `ko`), 6 WCAG 2.1 Light/Dark color palettes, and 3 display modes.

## Calculation limits and nutrition safeguards

The solver enforces several hard rules so the output stays usable in practice:

- If hard constraints conflict, the solver reports `infeasible` instead of fabricating a mix.
- Missing lab values (`null`) are never coerced to `0`.
- Antinutrient, toxin, and physical upper bounds (`tannin`, `liquid_fat`, `ash`, `moisture`, `aflatoxin`, `mycotoxin`, `mimosin`, `hcn`) and strict `P1` limits stay locked at `0%` over-allowance even when Target Tolerance is turned on.
- Outside those `0%` ceilings, Target Tolerance caps global upper-bound relaxation at `+2.5%`, while crude fiber (`cf`) overage has a hard ceiling of `<= 1.15 x max`.
- Reported cost per kg and batch cost always use actual ingredient prices ($\sum x_i c_i$), separate from virtual Rubber Band or relaxation penalties.
- Pure ruminant concentrate profiles (SNI 3148 and SNI 8819) cap suggested concentrate intake near `40%` of dry matter intake and warn that companion forage is required. Ruminant formulations also warn automatically if any animal-origin protein ingredient is enabled.

## Solver pipeline

```mermaid
flowchart LR
  Input["Ingredients + Targets + Basis"] --> Norm["Basis & Enzyme Normalization (As-Fed / DM)"]
  Norm --> Precheck["Precheck (Feasibility & Basis Match)"]
  Precheck --> Model["LP Builder + Rubber Band (buildModel)"]
  Model --> Worker["Web Worker (HiGHS WASM Simplex / SLP)"]
  Worker --> Econ["Pure-Cost Economic Pass (Shadow Prices & Ladders)"]
  Worker --> Verify["Post-Solve Verification (1e-6 + Hard Ceilings)"]
  Econ --> Verify
  Verify --> Output["Results Panel + Advisor + IndexedDB"]
  Worker -. "if infeasible" .-> IIS["Chinneck Deletion Filter (Minimal IIS)"]
```

## Downloads and platforms

Official builds are published on [GitHub Releases](https://github.com/WidyatamaX/OpenFormu/releases) with `SHA256SUMS.txt` checksums and GitHub build provenance attestations.

| Platform         | Release artifacts                                                         | Notes                                                                                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web (PWA)        | [widyatamax.github.io/OpenFormu](https://widyatamax.github.io/OpenFormu/) | Install directly from Chrome, Edge, or Safari                                                                                                                                                      |
| Windows Desktop  | `OpenFormu-Windows-x64-setup.exe`, `x86-32bit`, `arm64`                   | Tauri v2 NSIS installers. Free code signing by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/) ([CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md)) |
| Linux Desktop    | `OpenFormu-Linux-x64.deb`, `.rpm`, `.AppImage`                            | Tauri v2 packages; Flatpak/Flathub packaging notes in [docs/flathub-submission.md](docs/flathub-submission.md)                                                                                     |
| Android          | `OpenFormu-Android.apk`                                                   | Capacitor 8; F-Droid packaging guide in [docs/fdroid-submission.md](docs/fdroid-submission.md)                                                                                                     |
| Offline Portable | `openformu-offline-portable.zip`                                          | Static web build with local Node launcher scripts                                                                                                                                                  |

## Running locally

Requires Node.js 22+ and npm.

```bash
git clone https://github.com/WidyatamaX/OpenFormu.git
cd OpenFormu
npm install
npm run dev
```

Run the full check suite before opening a pull request:

```bash
npm run format:check
npm run typecheck
npm run lint
npm test
npm run build
```

To build native assets for Tauri/Capacitor or rebuild the static catalog JSON after editing `catalog-source/additions.csv`:

```bash
npm run build:native
node scripts/build-catalog.mjs
```

## Planned work

Future work keeps everything 100% offline on the user's device:

1. Bag-multiple and scale-resolution rounding for single-mix batches (MILP extension).
2. Post-pelleting moisture shrink correction and separate mixer vs. post-pellet coater fat limits.
3. Incompatible additive/medication warnings and cross-ingredient mycotoxin accumulation limits.
4. Extracting the solver and nutrition engine into a standalone `@openformu/core` package for scripts and automated testing without the web UI.

## Documentation

- [OpenFormu User Guide (Indonesian PDF)](docs/OpenFormu-Booklet-Panduan-Lengkap.pdf)
- [Changelog](CHANGELOG.md)
- [Formulation Math and Nutrition Equations](docs/formulation-math.md)
- [System Architecture](docs/architecture.md)
- [Data Schema](docs/data-schema.md)
- [Contributing Guide](CONTRIBUTING.md)
- [Security Policy](SECURITY.md) and [Code Signing Policy](CODE_SIGNING_POLICY.md)
- Distribution guides: [Windows Code Signing](docs/windows-signing.md), [Linux and Flathub](docs/flathub-submission.md), and [Android and F-Droid](docs/fdroid-submission.md)

## License

Copyright (c) 2026 **Reza Widya Utama**. Released under the [MIT License](LICENSE).
