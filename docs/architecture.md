# OpenFormu Architecture

OpenFormu is built around three architectural constraints:

1. **Client-side only.** There is no backend server or formulation API. All LP solves, nutrition equations, and file exports run locally in the browser or native WebView.
2. **Offline-first after first load.** App bundles, `@fontsource-variable/*` fonts, and `highs-*.wasm` are precached by the Service Worker, while working data lives in IndexedDB (`openformu-db`).
3. **Pure domain code isolated from UI.** Modules under `src/solver/` and `src/utils/` do not import React, so formulas and LP models can be audited and tested directly in Node and Vitest.

## Formulation data flow

```mermaid
flowchart TD
  A["UI: Feed Ingredient Table (components)"] --> C["State: usePrototypeStore"]
  B["UI: Nutrient Targets & Precision Settings"] --> C
  C --> D["As-Fed/DM Basis & Enzyme Normalization (utils)"]
  D --> E["precheck: feasibility & BASIS_MISMATCH check"]
  E -->|pass| F["buildModel + rubberBand: LP matrix & soft zones"]
  E -->|fail| K["FormulationResult + IIS / Ingredient Advisor"]
  F --> G["toLpString: CPLEX LP format"]
  G --> H["Web Worker: HiGHS WASM solve()"]
  H --> I["solveFormulation: main pass + pure-cost economic pass"]
  I --> J["parseResult + 1e-6 verification + hard ceilings"]
  J --> K
  K --> L["UI: ResultsPanel, ShadowPriceTab, PDF/XLSX Export"]
  C <--> M[("IndexedDB (openformu-db)")]
```

## Solver execution sequence

```mermaid
sequenceDiagram
  participant UI
  participant Hook as usePrototypeStore
  participant Client as solverClient
  participant W as highs.worker
  UI->>Hook: ingredient, price, target, or option changed
  Hook->>Hook: debounce 120 ms (monotonic ticket)
  Hook->>Client: solveFormulation(ingredients, req, config)
  Client->>W: postMessage(lpString, id) [Main Pass / SLP + Rubber Band]
  W->>W: HiGHS simplex (presolve off) + ranging
  opt Rubber Band or Mode 2-5 active
    Client->>W: postMessage(lpEconString, id) [Pure-Cost Economic Pass]
    W-->>Client: pure-cost duals & price ladders
  end
  W-->>Client: LpSolveOutput(id)
  Client-->>Hook: FormulationResult (1e-6 verified, real cost separated)
  Hook->>Hook: discard result if ticket is stale
  Hook-->>UI: update results, charts, and ingredient advisor
```

## Module layout

| Directory        | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/types`      | Canonical domain type contracts (`Ingredient`, `Nutrient`, `Requirement`, `FormulationConfig`, `FormulationResult`, `Recipe`, `UserPreferences`, `ConstraintTier`, `UiMode`, `AppLanguage`).                                                                                                                                                                                                                                                                            |
| `src/data`       | Catalog of **355 feed ingredients** (11 starter feeds plus 344 calibrated entries from Hartadi 1980, Kearl 1982, and NRC 1994 in `hartadi-feeds.ts`), 8-class IFN feed taxonomy (`feed-classes.ts`), and **166 livestock nutrient standards** (`sni-requirements.ts`, `kearl-requirements.ts`, `mock-state.ts`, plus literature `EE`/`CF` bounds in `standard-nutrient-ranges.ts`).                                                                                     |
| `src/solver`     | Pure LP/SLP engine: `precheck`, `buildModel`, `modelHelpers`, `rubberBand`, `toLpString`, `parseResult`, `solveFormulation`, `highs.worker`, `solverClient`, `iis`, `criticalStepping`, `enzymes`, `stochastic`, `rumenEvaluator`, and `ingredientAdvisor`.                                                                                                                                                                                                             |
| `src/storage`    | IndexedDB persistence (`openformu-db` via `idb` in `db.ts`, including non-destructive migrations and in-memory fallback), static GitHub catalog sync (`catalogSync.ts`), `.feed.json` recipe transfer (`recipeTransfer.ts`), and lazy-loaded CSV/XLSX (`exportCsvXlsx.ts`) and 3-template PDF 1.4 (`exportPdf.ts`) exporters.                                                                                                                                           |
| `src/i18n`       | Synchronous **8-language** localization (`id`, `en`, `es`, `fr`, `de`, `zh-CN`, `ja`, `ko`) via `pickLang`, static locale dictionaries in `src/i18n/locales/`, and dynamic pattern translation in `dynamic-patterns.ts`.                                                                                                                                                                                                                                                |
| `src/utils`      | Pure helpers: basis conversion (`basis.ts`), energy and electrolyte equations (`equations.ts`), dynamic Kearl/NRC cattle calculators (`cattle-requirements.ts`), `P1`-`P5` priorities (`priorityTier.ts`), locale number parsing (`locale-number.ts`), CSV/TSV import (`ingredientCsvImport.ts`, `tsvPaste.ts`), validation (`validators.ts`), cross-platform downloads (`download.ts`), external URL opening (`external-link.ts`), and Android haptics (`haptics.ts`). |
| `src/hooks`      | Core app state (`usePrototypeStore` for IndexedDB sync, formulation session state, and solve queuing), PWA install state (`usePwaStatus`), and mobile navigation/touch hooks (`use-nav-pill-drag.ts`, `use-liquid-scroll.ts`).                                                                                                                                                                                                                                          |
| `src/theme`      | Theme system with **6 color palettes x Light/Dark** (`palettes.ts`, `themes.css`, `ThemeProvider.tsx`, `use-theme.ts`) and **3 display modes**: `biasa` (Standard), `enhanced` (Enhance, Solid Glass surfaces), and `profesional` ([profesional.css](../src/theme/profesional.css)). Includes PWA `theme-color` sync (`pwa-theme-sync.ts`) and Android status bar bridging (`android-theme-bridge.ts`).                                                                 |
| `src/components` | React 19 + Tailwind CSS v4 interface: desktop shell and mobile pill navigation (`layout/`), formulation workbench (`formulation/`), results/charts/shadow-price/batch panels (`analytics/`), `@tanstack/react-virtual` feed database and requirement library (`database/`), saved recipes and import/export (`recipes/`), settings (`settings/`), and accessible UI primitives (`ui/`).                                                                                 |

## Performance, offline caching, and platform targets

Main routes in `App.tsx` are lazy-loaded on first visit and kept mounted (_keep-alive_) so switching tabs avoids full re-renders. Both the Feed Database and catalog tables virtualize all 355 rows through `@tanstack/react-virtual` with cached `Intl` formatters so scrolling stays smooth on mobile and desktop.

For offline use, `vite-plugin-pwa` (`generateSW`, `autoUpdate`) precaches static assets and `highs-*.wasm` up to a `6 MB` limit. Base paths follow `VITE_BASE_PATH` (`/OpenFormu/` for GitHub Pages and `./` for native or portable builds). Working state is stored in IndexedDB `"openformu-db"` across 5 object stores: `ingredients`, `requirements`, `recipes`, `active_session`, and `preferences`. If the browser blocks IndexedDB, the app falls back to temporary in-memory storage and displays a notice in Settings.

Native builds wrap the same web bundle: Windows and Linux desktop builds under `src-tauri/` (Tauri v2) launch maximized and use the opener, dialog, and filesystem plugins for external links and native save dialogs. On Android, the Capacitor 8 project under `android/` runs edge-to-edge (`WindowCompat`), forwards `WindowInsets` to `--android-inset-*` CSS variables, uses `@capacitor/haptics` for touch feedback, and exports files via `@capacitor/filesystem` and `@capacitor/share`. Cross-platform download routing is centralized in [download.ts](../src/utils/download.ts).
