# OpenFormu Design System & Performance Architecture Contract (`DESIGN.md`)

**Version Target:** `v1.3.1-pra-ui-ux` (Branch: `UI/UX`)
**Scope:** Web PWA, Android WebView (Capacitor), Desktop WebView (Tauri)
**Core Rule:** Ration formulation math, nutrition equations, HiGHS LP/MIP solver, and Hartadi/SNI/NRC feed datasets remain 100% invariant.

---

## 1. Universal Quality Floor (Applies to ALL 3 Display Modes)

Every display mode (`Biasa`, `Enhance`, `Profesional`) inherits a strict non-negotiable anti-slop baseline:

1. **Contrast & Legibility (WCAG 2.1):**
   - Primary text on canvas/surface/elevated: **>= 7.0:1 (AAA)**.
   - Secondary & muted text on surfaces: **>= 4.5:1 (AA)**.
   - Semantic status text (`success`, `warning`, `danger`, `info`) on surfaces: **>= 4.5:1 (AA)**.
   - Primary CTA foreground (`--text-on-primary` on `--color-primary`): **>= 4.5:1 (AA)**.
   - Strong interactive borders & focus rings: **>= 3.0:1 (UI AA)**.
   - Every palette is verified programmatically via `scripts/verify-palettes-contrast.mjs` across Light, Dark, and AMOLED (`#000000` canvas / `#0B0B0B` surface).
2. **Typography & Tabular Discipline:**
   - UI sans: `Plus Jakarta Sans Variable` (`--font-sans`).
   - Numeric / code monospace: `JetBrains Mono Variable` (`--font-mono`).
   - All quantitative values (feed weights, prices, inclusion %, nutrient targets, shadow prices, ratios, batch kg) use `font-variant-numeric: tabular-nums`.
   - Zero em dashes (`\u2014`) in UI copy; use `-`, `:`, or natural phrasing.
3. **Touch, Pointer & Accessibility Hygiene:**
   - Every interactive control on mobile viewports (`< 768px`) meets **>= 44x44px** minimum hit area across ALL 3 modes.
   - `cursor: pointer` on enabled buttons/controls; `cursor: not-allowed` on disabled controls.
   - Visible `:focus-visible` outline (`2px solid var(--focus-ring)` with `2px` offset) on every focusable element.
   - Hover lifts/highlights strictly gated inside `@media (hover: hover) and (pointer: fine)` to eliminate sticky hover states on touchscreens.
   - Mobile inputs (`@media (pointer: coarse)`) enforce `font-size >= 16px` where editable in form fields to prevent mobile WebView zoom jumps.
   - Zero decorative AI-slop clichés: no vertical rainbow accent stripes next to headings, no `Sparkles` icons on utility controls, no infinite pulsing glow keyframes (`animation-iteration-count: infinite`), no heavy `backdrop-filter: blur(...)` inside scroll containers or table cells.

---

## 2. Six Curated Color Palettes (Light + Dark + AMOLED)

Each palette occupies a distinct region of the color wheel with calm neutral surfaces, separated semantic roles (`bg-canvas`, `bg-surface`, `bg-surface-elevated`, `bg-sunken`, `border-subtle`, `border-strong`, `color-primary`, `color-secondary`, `color-accent`, `status-success/warning/danger/info`), and distinct personality:

| #   | Palette ID          | Name (ID / EN)                           | Hue Spectrum & Character                                                                           | Light Primary / Canvas | Dark Primary / Canvas  |
| --- | ------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------- | ---------------------- |
| 1   | `template-04`       | **Indigo Glasial** / Glacial Indigo      | Cool glacial cyan-slate + maritime navy + electric indigo + acid lime analytics _(Kept & Refined)_ | `#1D2C42` on `#EEF7F8` | `#C8FF3C` on `#111824` |
| 2   | `original-default`  | **Botani Emas** / Botanical Gold         | Deep agronomic emerald + warm linen parchment + antique gold _(Kept & Refined)_                    | `#142B27` on `#F5F4EF` | `#52CE96` on `#0E1816` |
| 3   | `template-01`       | **Karbon Sitrus** / Carbon Citrus        | High-contrast editorial carbon ink + newsprint + coral & citrus highlights _(Kept & Refined)_      | `#111111` on `#F6F6F3` | `#F5F378` on `#111111` |
| 4   | `terrakota-lempung` | **Terrakota Lempung** / Ochre Terracotta | Warm kiln-fired terracotta + sandstone parchment + olive-sage status _(New)_                       | `#8F3B20` on `#F9F4EE` | `#F0936E` on `#171210` |
| 5   | `kobalt-pesisir`    | **Kobalt Pesisir** / Coastal Cobalt      | Architectural mineral cobalt + crisp alabaster + weathered brass _(New)_                           | `#1C4B8F` on `#F5F7FA` | `#6EA8FE` on `#0E141E` |
| 6   | `bordeaux-arsip`    | **Bordeaux Arsip** / Archival Bordeaux   | Deep archival oxblood/burgundy + bone ivory + cool slate-teal accents _(New)_                      | `#6F1D36` on `#FAF6F6` | `#F08AA8` on `#171014` |

### Legacy LocalStorage Migration Contract

- `template-03` (removed Sajia Jeruk) -> migrates seamlessly to `terrakota-lempung`
- `template-05` (removed Zamrud Pistachio) -> migrates seamlessly to `original-default`
- `prd-custom` or unknown/corrupt IDs -> fallback safely to `template-04` (Indigo Glasial)
- Legacy UI mode `anti-slop` -> migrates seamlessly to `profesional`

---

## 3. Three Distinct Display Modes (`Biasa`, `Enhance`, `Profesional`)

### Mode 1: `Biasa` (`data-ui-mode="biasa"`)

- **Purpose:** Clean, familiar, approachable daily ration workhorse.
- **Surfaces:** Solid opaque matte surfaces (`--bg-surface`, `--bg-surface-elevated`), crisp 1px borders (`--border-subtle`), gentle neutral elevation shadows (`0 1px 2px`), comfortable rounded corners (`10px-14px`).
- **Motion:** Fast, crisp transitions (`150ms cubic-bezier(0.23, 1, 0.32, 1)`), subtle `:active` press feedback (`scale(0.98)`), zero decorative ambiance.
- **Performance:** Zero `backdrop-filter`, zero SVG noise filters, ultra-low GPU overhead.

### Mode 2: `Enhance` (`data-ui-mode="enhanced"`, Default)

- **Purpose:** Modern, refined, tactile interface inspired by native Capacitor apps (60-120 FPS fluid feel) and Solid Glass materiality without GPU lag.
- **Surfaces (Solid Glass `data-glass="opaque"` Architecture):**
  - Scrollable cards, panels, tables, and list items NEVER use `backdrop-filter: blur(...)`. Instead, they render crisp **Solid Glass opaque elevation**: subtle vertical tonal gradient, `1px` crisp hairline border (`--glass-edge`), `inset 0 1px 0 var(--glass-rim)` top light rim, and tight layered contact shadow (`0 1px 2px, 0 8px 20px -10px`).
  - Static tonal atmosphere (`grainient-supply` inspired subtle radial canvas wash) rendered once on the static background without animating or using `feTurbulence` SVG blend overlays.
  - Optional translucent frosted glass (`backdrop-filter: blur(12px)`) strictly capped to <= 2 stationary chrome surfaces (e.g. mobile floating bottom navigation capsule & modal backdrop) and automatically disabled in Light/Ringan engine (`crisp`).
- **Motion Tokens (Emil Kowalski & transitions.dev):**
  - `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` (primary crisp deceleration)
  - `--ease-smooth: cubic-bezier(0.22, 1, 0.36, 1)` (tabs, segmented pills, card focus)
  - `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)` (bottom sheets & dialogs)
  - `--duration-instant: 120ms`, `--duration-quick: 160ms`, `--duration-fast: 220ms`, `--duration-sheet: 280ms`
  - Tactile `:active { transform: scale(0.97); }` on interactive buttons & pills.
  - Sliding active indicator pill on bottom capsule navigation & segmented tabs (`transform: translate3d(...)`, composite-only).
  - Origin-aware popovers & sheets (`transform` + `opacity` only).

### Mode 3: `Profesional` (`data-ui-mode="profesional"`, replaces `anti-slop`)

- **Purpose:** Flat, utilitarian, information-dense scientific/statistical laboratory workbench (inspired by modern SPSS, statistical software, and technical precision instruments) while retaining OpenFormu's identity.
- **Surfaces:** 100% flat opaque surfaces with disciplined `1px` high-contrast hairline borders (`--border-subtle` / `--border-strong`), tight technical radii (`4px-6px` controls, `8px` panels), zero decorative shadows (only subtle shadow on floating dialogs/popovers), zero `backdrop-filter`.
- **Information Density & Typography:**
  - Mandatory `font-variant-numeric: tabular-nums` and right-aligned numeric columns across every table, KPI readout, nutrient target row, and result badge.
  - Uppercase tracked micro-labels (`10.5px-11px`, `letter-spacing: 0.05em`) paired with crisp high-contrast numeric readouts.
  - Disciplined grid lines (`1px solid var(--border-subtle)`) and subtle zebra/hover tinting for fast horizontal scanning of dense matrices.
- **Motion:** Instantaneous/utilitarian feedback (`100ms-140ms` opacity/color only, zero spring bounce).

---

## 4. 60-120 FPS Mobile WebView & Performance Engineering Contract

Derived directly from frame-by-frame dissection of the 3 Capacitor reference videos and Phase 1 Playwright baseline audit:

1. **Zero Scroll Blink & Zero Layout Shift (`CLS = 0`):**
   - Replace per-scroll React state (`onScroll` + `setMobileScrolledCompact`) and flow-expanding sticky headers (`67px -> 117px` mid-scroll jump) with a zero-height sentinel element observed by `IntersectionObserver` (with hysteresis rootMargin).
   - Compact mobile header/price strip renders inside a fixed-height or position-overlaid GPU layer animated strictly via `transform: translate3d(0, ..., 0)` and `opacity`, producing **0 sticky height mutations** and **0 React re-renders during scroll**.
2. **Virtualized & Deferred Large Lists (~355 Feeds):**
   - Virtualize `IngredientLibraryPage` and `AllIngredientsCatalogTable` via `@tanstack/react-virtual` (plus `content-visibility: auto` on grouped sections/cards), cutting active Ingredient DB DOM nodes from **11,559** (`355` `tr`) to **2,888** (`57` `tr`, mobile) / **3,415** (`81` `tr`, desktop) across 7 expanded feed classes while keeping scroll locked at **60 FPS** (`0` dropped frames) and removing per-pixel React `setScrollTop` re-renders.
   - Use `useDeferredValue` on ingredient search/filter queries so typing stays instant without blocking the main thread.
3. **Keep-Alive Routes & Mobile Formulation Steps:**
   - Primary routes in `App.tsx` and mobile steps in `FormulationWorkbench.tsx` mount lazily on first visit and stay mounted (`hidden` / `inert` when inactive), preserving scroll state and cutting tab-switch latency dramatically.
   - Inactive panes hide cleanly with `display: none` or `hidden` attribute so accessibility landmarks (`visibleH1Count === 1`) and E2E locators stay deterministic, with GPU `opacity` + `translate3d` entry choreography on activation.
   - Avoid mounting hidden desktop tables on mobile (`useMediaQuery` conditional rendering for Desktop Table vs Mobile Cards in FormulationWorkbench), cutting mobile Formulation DOM nodes nearly in half.
4. **Zero Global Wildcard Transitions & Zero Scroll `backdrop-filter`:**
   - Remove the permanent global `:where(.theme-transition-ready *)` transition rule from `themes.css`; apply transitions explicitly only on interactive components (and briefly during intentional theme swaps via a short-lived `.theme-swapping` class if needed).
   - Remove `backdrop-blur-md` from all sticky table headers/cells (`108` active blur layers -> `<= 2`).
   - Replace `width`/`padding` transitions (`.elastic-size-box`, sidebar) with GPU transforms/instant layout sizing.
5. **Native Mobile WebView Physics & Android Haptics:**
   - `overscroll-behavior: none` on root `html, body`; `overscroll-behavior: contain` on internal scroll containers.
   - `touch-action: manipulation` on interactive controls; `pan-y` / `pan-x` on directional scroll containers.
   - `-webkit-tap-highlight-color: transparent` globally.
   - Lightweight Android haptics (`@capacitor/haptics` wrapper in `src/utils/haptics.ts`) triggered on tab switches, segmented controls, switches, solve completion, and modal/sheet open (graceful silent no-op on Web/Desktop/jsdom).
