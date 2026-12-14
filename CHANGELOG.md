# Changelog

Notable changes to **OpenFormu** are documented here, ordered from most recent to initial release.

## [1.4.2] - 2026-12-14

Patch release fixing blank voids during fast scrolling in the mobile Feed Database, GPU card checkerboarding, sticky `Ingredient Name` dropouts, horizontal header desync, and mobile column and bottom-bar polish.

### Feed Database scroll stability and performance

- Unified `<thead>` (`sticky top-0`) and `<tbody>` inside a single `<table role="table">` and a single 2D scroll container (`overflow-auto`) for native `0 ms` horizontal header-body sync without JS lag.
- Increased virtualizer overscan from `5` to `16` rows and replaced `96ms` throttling, `QUANTIZE_STEP_PX = 224`, and `startTransition` with immediate `requestAnimationFrame` updates so fast mobile flings no longer leave 2-second blank voids.
- Removed `contain: size layout style`, per-row `transform: translate3d`, and `slotKey` recycling (switching to `top` positioning with stable keys), and relaxed `contain` on `.mobile-carousel-pane`, eliminating table card checkerboarding and sticky `Ingredient Name` dropouts on recycled rows.

### Mobile interface polish

- Hid inactive desktop column resize handles on mobile (`hidden md:flex`), widened the compact mobile `Ingredient Name` column from `132px` to `152px` while tightening `Edit`/`Basis`/`Price`, and compacted the `Full` toggle button.
- Added a subtle gradient scrim behind the bottom navigation pill so scrolling rows do not bleed underneath, added a right-edge fade mask to the 8-class feed tabs, and shortened the search placeholder to prevent clipping on narrow screens.

## [1.4.1] - 2026-12-14

Patch release aligning the Single-Target LP solver with UI status checks, activating `P1`-`P5` priority weights across all modes, redesigning the 3-stage Ingredient Advisor so rations reach green targets in 1-2 clicks without dead ends, and fixing Feed Database and mobile UI bugs.

### Single-Target LP solver, P1-P5 priorities, and Ingredient Advisor

- Aligned the `±2.5%` green-box bounds between the LP model (`resolveSingleModeGreenBounds`) and UI evaluator (`parseResult.ts`), removed deficit-vs-surplus penalty asymmetry, and ensured `optimal` is never reported while any nutrient remains red (`near_feasible` reported accurately).
- Made `P1`-`P5` priority tiers active across all modes (`16 / 4 / 1 / 0.25 / 0.0625`), added a Chebyshev tie-breaker to Mode 5, paused Rubber Band automatically in Single Mode, and prevented one-click `P1` infeasibility spikes by applying high-priority elastic relaxation (`500x M`) when Target Tolerance is on (while keeping ANF/toxins and Strict Mode at `0%`).
- Rebuilt the Ingredient Advisor as a 3-stage shadow-price/dual screener with live HiGHS verification: supports diluting excess nutrients, finds complementary 2-feed pairs (**Add 2 Feeds**) when one feed is not enough, and shows specific **Bottleneck Diagnostics** when inclusion limits or physical conflicts block the entire catalog.

### Feed Database and mobile UI

- Removed the top blank gap on the mobile Feed Database carousel using a full `MutationObserver` height tracker, kept nutrient column headers `sticky top-0` synced 1:1 horizontally during scroll, and pinned a compact `Ingredient Name` column on phones.
- Fixed bottom-sheet `SheetDialog` flicker using an opaque slide-up transition, cleaned up the _Saved Recipes_ view into compact mobile cards (`< 768px`) and an `820px` desktop table without overlapping export buttons, and clipped bottom navigation capsule glow (`overflow-hidden`).

## [1.4.0] - 2026-12-13

Minor release with cross-platform UI updates, 60-120 FPS performance work, solver and nutrient audit fixes, and updated user documentation.

### Interface, themes, and localization

- Expanded themes to 6 WCAG 2.1 contrast-tested Light and Dark color palettes (_Glacial Indigo_, _Botanical Gold_, _Citrus Carbon_, _Clay Terracotta_, _Coastal Cobalt_, _Archive Bordeaux_) with automatic migration from legacy palettes.
- Updated the three display modes to `Standard` (`biasa`), `Enhance` (default, Solid Glass surfaces without heavy blur over scroll regions), and `Professional` (replacing `anti-slop` with a compact instrument-style layout).
- Expanded UI localization to 8 languages (`id`, `en`, `es`, `fr`, `de`, `zh-CN`, `ja`, `ko`).
- Added direct _Import Recipe_ controls on the Saved Recipes page, confirmation before resetting a formulation, and delete buttons scoped to user-created (`isCustom`) ingredients.
- Improved Android WebView touch interactions (bottom pill drag gestures, 1:1 tab carousel, full-screen dialog portals, and horizontal overscroll containment on tables).

### Performance and architecture

- Unified 8-class feed table virtualization using `@tanstack/react-virtual` with cached cell formatting and `Intl` formatters, keeping scrolling across 355 ingredients smooth with near-zero CLS.
- Lazy-loaded PDF and XLSX export bundles to cut initial load size and tuned HiGHS solver probing.

### Solver and nutrition accuracy

- Added internal Crude Fiber (`cf`) band optimization for poultry and ruminant Single-Target mode, balancing weights so `Ca`/`P` targets hold and `near_feasible`/`infeasible` statuses stay accurate.
- Fixed Indonesian dot thousand-separator parsing (for example, `"3.100"` in ME no longer parses as `3.1`) and added negative value support for custom nutrients.
- Preserved Dry Matter vs. As-Fed basis conversion consistency when editing ingredients (preventing mixed-basis corruption) and applied `defaultBasis` for custom nutrients from input through HiGHS.
- Synced strict `0%` `P1` bound status validation in the results panel, removed the misleading _"Auto-paused"_ Rubber Band label in Single-Target mode, and synced active language and batch size in PDF/XLSX exports.
- Added double-click guards, duplicate name checks, `[0, 100]` inclusion clamping, price ladder race-condition cancellation, and cleanup of invalid numeric drafts on Reset.

## [1.3.1] - 2026-12-06

Patch release for formulation session persistence, mobile recalculate execution, and livestock nutrition safeguards.

### Session persistence and recalculate fixes

- Persisted `sessionIngredientOverrides`, `sessionExtraIngredients`, and `DM <-> As-Fed` conversion anchors in the IndexedDB `active_session` store (with automatic recovery for legacy `v1.2.1`/`v1.3.0` sessions), preventing ruminant sessions or added ingredients from reverting to default poultry feeds on reload.
- Wired the mobile _"Recalculate"_ action bar button directly to `recalculate()` with stale-ticket cancellation.
- Synced dynamic Beef and Dairy cattle toolbar inputs on reload and updated total batch cost immediately when batch weight changes.

### Nutrition safeguards and exports

- Capped suggested daily feeding for pure ruminant concentrate profiles (`sni-3148*`, `sni-8819*`) at `40%` of total dry matter intake, with mandatory companion forage warnings (`55-65%` DM) in the batch calculator and PDF/CSV/XLSX exports.
- Locked antinutrient and toxin ceilings (`tannin`, `liquid_fat`, `ash`, `moisture`, `aflatoxin`, `mycotoxin`, `mimosin`, `hcn`) and `P1` upper bounds at `0%` allowance even when Target Tolerance is enabled.
- Converted advanced nutrients, `stdDev`, and `phytateP` on basis switch in the ingredient edit modal, reported elastic `Ca:P` ratio violations in `result.conflicts`, bound xylanase (`ndf`) and protease (`cp`) presets to substrates and active basis, and raised default limestone max inclusion from `3%` to `12%` so Layer Production profiles solve optimally out of the box.
- Removed fixed `(+/- 0.5%)` field disclaimer margins and added antinutrient and ruminant animal-protein prohibition warnings (auto-detecting 29 animal-origin feeds) across the UI, PDF, CSV, and XLSX outputs.

## [1.3.0] - 2026-12-06

Major update unifying tolerance ceilings, live HiGHS verification in the Ingredient Advisor, 355-feed catalog calibration, and non-destructive storage migration.

### Solver, tolerances, and target status

- Unified the global `+2.5%` upper-bound relaxation cap when Target Tolerance is enabled (strict `0%` in No-Tolerance mode) and aligned `"Met"` (`±2.5%`) evaluation in `evaluateNutrientTargetStatus` across solver, UI, and exports.
- Fixed stochastic SLP to respect per-nutrient allowances on deterministic constraints, separated upper- and lower-bound checks, preserved `P1` parity, and ensured currency invariance (USD/EUR).
- Added forage-free starter pools for 9 SNI ruminant concentrate presets so all 166 built-in presets solve without `infeasible` when Target Tolerance is active, and stabilized `dry_matter <-> as_fed` switches for beef cattle.

### Ingredient Advisor, cattle equations, rumen, and sensitivity

- Upgraded the Ingredient Advisor to two-stage live HiGHS verification (confirming natural inclusion `> 0%`, Anti-Zero safety, non-regression on status and cost, `AbortSignal` cancellation, and deduplication of Indonesian feed families).
- Calibrated NRC (1988) dry pregnant dairy cattle intake, aligned `Ca:P >= 1.2` across the dynamic calculator and 98 Kearl presets, and stabilized out-of-table extrapolation.
- Fixed rumen microbial protein calculation when `tdn` is `null`, excluded poultry/monogastrics from rumen evaluation, added `NFE`/`NFC` starch proxies for SARA detection, and cleaned up price range display for `0%` or unbounded ingredients.

### Catalog data, parsers, and storage migration

- Fixed more than 30 OCR typos, swapped rows, mass-balance errors (`> 110%` DM), `ADF < CF` anomalies, and phytate phosphorus entries in the Hartadi Table 12 catalog, and rebuilt `public/catalog/feeds-catalog.json`.
- Hardened locale number parsing, CSV header unit conversions (`MJ/kg`, `%`, `g/kg`, `mg/kg`), RFC-4180 multiline CSV cells, and Indonesian XLSX headers.
- Added a _"Reset All What-If Locks"_ quick recovery button on deadlock, matched progress bar colors to status badges, and added non-destructive IndexedDB migration to preserve returning users' custom prices and feeds.

## [1.2.1] - 2026-12-05

- Fixed first-time UI mode switch stutter/hang on Android WebView by deferring bulk transitions for 2 `requestAnimationFrame` frames and reducing repeated native bridge calls.
- Replaced `tier0`-`tier3` priorities with a 5-level scale (`P1`-`P5`, default `P3`) wired into Goal Programming, Rubber Band, Mode 5 Chebyshev, elastic/IIS relaxation, and Ingredient Advisor.
- Switched nutrient target bars to `0-100` proximity scoring with continuous HSL color interpolation, enabled 2-decimal precision by default in Standard and Advanced views, and isolated temporary formulation session edits from permanent Database entries.
- Added plain-language in-app guides for all four precision modules (_Rubber Band_, _Fractional Objective_, _Stochastic SLP_, _Multi-Enzyme_).

## [1.2.0] - 2026-12-04

- Unified branding and canonical package ID `io.github.widyatamax.openformu` across Tauri, Capacitor, IndexedDB (`openformu-db`), and documentation. Users upgrading from `v1.0.x`-`v1.1.x` on the same origin should export a `.feed.json` backup before moving to the new store.
- Expanded official releases to multi-architecture Windows installers (`x64`, `x86-32bit`, `arm64`) with SignPath Foundation signing ([CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md)), Linux packages (`.deb`, `.rpm`, `.AppImage`, Flathub manifest), and F-Droid Android readiness (removed GMS hook, disabled `dependenciesInfo`, added `en-US` and `id` Fastlane metadata).
- Added `SHA256SUMS.txt` checksums and GitHub build provenance attestations to release assets, and cleaned up UTF-8 mojibake in the UI.

## [1.1.0] - 2026-12-02

- Added the two-piece linear **Rubber Band** soft-target balancer in `src/solver/rubberBand.ts` to curb extreme nutrient overshoots and excessive crude fiber drops without tightening hard bounds.
- Added inclusion-capacity-weighted median price anchoring, separate biological profiles per nutrient group, pull strength options (`Balanced` / `Gentle` / `Off`), and `pureCostPerKg` reference reporting in the results panel.
- Aligned economic sensitivity (`shadowPrice`, `priceRange`, critical stepping ladders), As-Fed batch cost consistency when formulating on DM basis, SLP/IIS stationarity, enzyme substrate caps, and rumen equations.

## [1.0.0] - 2026-12-01

- First stable release of **OpenFormu** for Web PWA, Windows desktop (Tauri v2 `.exe`), and Android (Capacitor 8 `.apk`).
- Added one-click static feed catalog sync from GitHub (_Update Database_) without touching custom feeds (`isCustom`), literature `EE` and `CF` bounds across 160+ livestock standards, 3 PDF report templates (_Executive Slate_, _Swiss Minimalist_, _Botanical Atelier_), 4-sheet `.xlsx` export, and the PDF User Guide.

## [0.9.0] - [0.9.2] - 2026-11-23 to 2026-11-24

- Cleaned up dynamic cattle calculator input layouts and mobile toolbar titles.
- Standardized 2-decimal batch summary formatting (daily DM and as-fed intake), added `Inclusion %` hover explanations, set separate default theme profiles for desktop and Android, and tuned light performance mode.

## [0.8.0] - 2026-11-23

- Added empty-safe numeric inputs (`NumericCellInput`) and `0.00x` precision display for micro-ingredients `< 1%`.
- Expanded the deduplicated catalog to 344 feeds (Hartadi 1980, Kearl 1982, NRC 1994), 98 Kearl 1982 ruminant presets, and 17 NRC 1994 poultry presets.
- Added 4-sheet `.xlsx` export, PDF letterheads, and the initial 3 UI display modes.

## [0.7.0] - 2026-11-21

- Standardized the app name to **OpenFormu** with a squircle icon, `+15%` asymmetric crude fiber ceiling, maximized Tauri desktop launch with OS browser link opener, and 5 core color palettes.

## [0.6.0] - 2026-11-21

- Added Android edge-to-edge display support, landscape safe-area handling, updated mobile ingredient cards, and automatic `EE` and `CF` bounds in the Beef and Dairy cattle calculators.

## [0.4.0] - [0.5.0] - 2026-11-20

- Introduced Single-Target mode, Indonesian-priority Ingredient Advisor, nutrient proximity indicators, `ThemedSelect` standard picker, abbreviated nutrient labels, and mobile layout overhaul.

## [0.2.0] - [0.3.0] - 2026-11-18 to 2026-11-19

- Completed 5 precision modules inside the HiGHS WASM Web Worker: Minimal IIS, RHS validity ranges and price stepping ladders, cost-per-nutrient fractional optimization plus `dEB`/`DCAD`, stochastic SLP (Gaussian and Cantelli), and multi-enzyme matrices plus rumen evaluator.
- Added SNI livestock standards, 8-class IFN feed classification, multi-theme support, and initial ID/EN bilingual UI.

## [0.1.0] - [0.1.1] - 2026-11-15 to 2026-11-16

- First working client-side LP engine (Vite, React, strict TypeScript, HiGHS WASM in a Web Worker), IndexedDB offline storage, PWA, `As-Fed <-> DM` basis conversion, custom nutrients, batch calculator, and `.feed.json`/CSV/PDF import/export.
- Added native Windows (Tauri v2) and Android (Capacitor 8) wrappers along with GitHub Pages and Releases workflows.

## [0.0.1] - 2026-11-12

- Repository initialization, base architecture design, data schema, and initial LP math model.
