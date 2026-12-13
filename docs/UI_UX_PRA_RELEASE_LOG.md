# OpenFormu UI/UX & Performance Overhaul — Pre-Release Log

**Branch:** `UI/UX` (isolated from `main`; local pre-release builds only, never published or deployed)
**Base Version:** `1.3.1`
**Local Build Artifacts Folder:** `.local-builds/` (gitignored)

---

## Fase 1 — Video Research, Code Audit, Toolchain Check & Baseline Profiling (BEFORE)

### 1.1 Dissection of 3 Capacitor Reference Videos (60-120 FPS Patterns)

Contact sheets extracted to gitignored `out/phase1-audit/contact_v1..v3.png`:

1. **Video 1 (`media_1796657149990_40444ecd.mp4`, 588x1274, 30fps, 13.1s):**
   - **Keep-Alive Horizontal Tab Viewport:** Adjacent tabs stay simultaneously mounted and translate horizontally via GPU `translate3d(x, 0, 0)` with 1:1 gesture tracking and zero white flash or scroll reset.
   - **Expandable Stacked Cards & Foreground Sheet:** Layered cards fan out vertically via staggered `translate3d` + `scale` while the lower foreground sheet glides down smoothly on the compositor thread.
   - **Stationary Floating Bottom Capsule Nav:** Rounded dark pill capsule fixed above bottom safe area with a crisp sliding high-contrast pill behind the active icon and generous >= 44x44px hit areas.
2. **Video 2 (`media_1796657149990_d4ce5792.mp4`, 586x1274, 30fps, 16.1s):**
   - **Interactive Bottom Nav Capsule Scrubbing & Sliding Pill:** Pressing/dragging across bottom nav icons moves a translucent pill lens smoothly along X with a floating label pill above the active icon and subtle scale feedback.
   - **Instant Sub-Tab & Segmented Pill Switching (`Laporan`):** Segmented controls glide with pure `transform` and zero skeleton flash or layout shift.
3. **Video 3 (`media_1796657149994_8f4e9735.mp4`, 588x1274, 30fps, 39.1s):**
   - **Full-Height Sheet (`Jelajah`) & Bottom Sheet (`Kamis, 10 Des`):** Rounded opaque sheets with hairline borders, clean dim scrim, GPU `translateY` drawer easing (`cubic-bezier(0.32, 0.72, 0, 1)`), and zero scroll-container `backdrop-filter`.
   - **Focused Center-Scale Horizontal Carousel (`Rutin & Cicilan`):** Horizontal snap carousel scaling center card (`scale(1)`) vs neighbor cards (`scale(0.92)`) with tabular-aligned detail strips updating instantly.

### 1.2 OpenFormu Codebase Bottleneck & Bug Map

| #   | File & Lines                                                                                                                        | Bottleneck / Bug Found                                                                                                                                                                                                                                                                   | Severity     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| B1  | `src/components/formulation/FormulationWorkbench.tsx:93-123, 359-405` + `src/theme/mobile-adaptive.css:131-158`                     | `onScroll` reads `scrollTop`/`offsetHeight` synchronously and sets React state `mobileScrolledCompact`, dynamically mounting a +50px bar inside `sticky top-0` (`67px -> 117px`), directly causing mid-scroll blink and `CLS = 0.0726`.                                                  | **Critical** |
| B2  | `src/components/database/IngredientLibraryPage.tsx:1050-1445`                                                                       | All 8 feed groups expanded with 355 ingredients rendered directly via `.map()` with zero virtualization -> **11,559 active DOM nodes** and **858 ms** mobile tab-switch stall.                                                                                                           | **Critical** |
| B3  | `src/components/formulation/IngredientDesktopTable.tsx:164, 187`, `AllIngredientsCatalogTable.tsx:136-266`, `src/index.css:424-451` | `backdrop-filter: blur(...)` applied on every sticky `<th>`/`<td>` and scrollable cards -> **108 active backdrop-blur elements** on Formulation screen!                                                                                                                                  | **Critical** |
| B4  | `src/theme/themes.css:9-18`                                                                                                         | Global wildcard `:where(.theme-transition-ready, .theme-transition-ready *, ...)` keeps 250ms transitions armed on every DOM node permanently.                                                                                                                                           | **High**     |
| B5  | `src/App.tsx:137-246` & `FormulationWorkbench.tsx:655-750`                                                                          | Conditional route & mobile step mounting destroys & reconstructs full subtrees on every tab switch (`310-858 ms`). Additionally, FormulationWorkbench mounts both Desktop Table (`hidden md:block`) and Mobile Cards (`md:hidden`) simultaneously on 390px mobile (**2,297 DOM nodes**). | **High**     |
| B6  | `src/components/formulation/AllIngredientsCatalogTable.tsx:65-78`                                                                   | Per-pixel `onScroll` calling `setScrollTop(...)` triggers React re-renders every scroll frame.                                                                                                                                                                                           | **High**     |
| B7  | `src/components/layout/AppShell.tsx:205,251,279`, `ThemeSwitcherMenu.tsx:350,401`, `IngredientLibraryPage.tsx:521,1150`             | Mobile touch targets `< 44x44px` in `Enhanced` and `Biasa` modes (28x28px header buttons, 32px brand button, 41x20px table toggle).                                                                                                                                                      | **High**     |
| B8  | `src/index.css:271-279, 618-625, 665, 775-787`                                                                                      | Non-GPU `width`/`padding` transitions (`.elastic-size-box`), infinite `box-shadow` glow keyframe, inline SVG `feTurbulence` noise overlays, ungated hover transforms on touch devices.                                                                                                   | **Medium**   |
| B9  | `src/components/formulation/WorkbenchToolbar.tsx:229-318, 625` & `ThemeSwitcherMenu.tsx:477`                                        | AI-slop tells in `Enhanced` mode: colored vertical gradient heading stripe, ambient SVG orbs, decorative `Sparkles` icons, duplicate dead ternaries.                                                                                                                                     | **Medium**   |

### 1.3 Host Toolchain Readiness Audit

- **Node.js:** `v24.20.0` (Ready)
- **npm:** `11.19.0` (Ready)
- **Playwright CLI:** `@playwright/cli` + Chrome/Edge (Ready)
- **FFmpeg / FFprobe:** `9.1-full_build` (Ready)
- **Python:** `3.15` (Ready)
- **JDK (`java`/`javac`) & Android SDK:** **NOT INSTALLED** on host machine (Android `.apk` compilation unavailable locally; native Capacitor web assets `dist-native` are built and packaged locally).
- **Rust (`rustc`/`cargo`):** **NOT INSTALLED** on host machine (Tauri `.exe` compilation unavailable locally; Tauri frontend `dist-native` is built and packaged locally).

### 1.4 Baseline Measurements (BEFORE — Commit `49918f7`)

Measured via `node scripts/profile-ui.mjs --label=before` (report: `out/phase1-audit/profile-before.json`):

| Metric                                              | Mobile (`390x844`) BEFORE                                       | Desktop (`1440x900`) BEFORE                            |
| --------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------ |
| Baseline Unit Tests (`vitest`)                      | 50/50 files, 373/373 tests PASS (Typecheck 0 errors)            | Same                                                   |
| Formulation Active DOM Nodes                        | **2,297**                                                       | **2,297**                                              |
| Formulation Active `backdrop-filter` Elements       | **108**                                                         | **108**                                                |
| Ingredient DB Active DOM Nodes (`355` rows)         | **11,559**                                                      | **11,559**                                             |
| Mobile Formulation Scroll CLS / Sticky Height Jump  | **CLS = 0.0726** (`2` shifts, `67px -> 117px` jump!)            | N/A                                                    |
| Ingredient DB Scroll p50 / p95 / Max Frame (ms)     | `16.7 / 16.9 / 16.9` (`60.1 fps`)                               | `16.7 / 33.2 / 33.4` (`56.3 fps`, **3 dropped >24ms**) |
| Tab Switch Latency (Formulation -> DB / DB -> Form) | **858.4 ms / 310.4 ms**                                         | **590.1 ms / 354.7 ms**                                |
| Mobile Numeric Input Latency                        | **271.9 ms**                                                    | N/A                                                    |
| Mobile Touch Target Violations (`< 44x44px`)        | Enhanced: **3-4/screen**, Biasa: **3/screen**, Anti-Slop: **0** | N/A                                                    |
| Horizontal Overflow (`390 / 768 / 1440`)            | `0`                                                             | `0`                                                    |
| Console / Page Errors                               | `0`                                                             | `0`                                                    |

---

## Milestone Build Log

### `v1.3.1-pra-ui-ux.1` — Fase 2: 6 Color Palettes & Automated WCAG AA/AAA Verification

- **Status:** Built & Verified (`2026-12-07T16:18Z`, branch `UI/UX`)
- **Local Build Output:**
  - Web PWA: `.local-builds/v1.3.1-pra-ui-ux.1/dist-web` (32 files, 6,250.3 KB)
  - Native WebView (Capacitor/Tauri assets): `.local-builds/v1.3.1-pra-ui-ux.1/dist-native` (29 files, 6,233.1 KB)
  - Manifest: `.local-builds/v1.3.1-pra-ui-ux.1/build-manifest.json`
  - Android `.apk` / Tauri `.exe`: Skipped on host (JDK/Android SDK & Rust not installed).
- **Changes:**
  - Refined 3 core palettes (`template-04` Indigo Glasial, `original-default` Botani Emas, `template-01` Karbon Sitrus) without losing core character.
  - Replaced legacy `template-03` & `template-05` with 3 new distinct palettes: `terrakota-lempung` (**Terrakota Lempung**), `kobalt-pesisir` (**Kobalt Pesisir**), and `bordeaux-arsip` (**Bordeaux Arsip**).
  - Added seamless localStorage & validator migration (`template-03 -> terrakota-lempung`, `template-05 -> original-default`, invalid/removed -> `template-04`) across `palettes.ts`, `use-theme.ts`, `pwa-theme-sync.ts`, `validators.ts`, and `index.html` pre-paint hydration.
  - Scoped `.theme-transition-ready` out of global wildcard `*` onto shell containers only.
  - Upgraded `ThemeSwitcherMenu.tsx` with direct 6-palette swatch grid + >= 44px mobile touch target stepper controls.
- **Verification:**
  - `npm run typecheck`: PASS (0 errors)
  - `npm run lint`: PASS (0 errors)
  - `node scripts/verify-palettes-contrast.mjs`: **420/420** WCAG 2.1 AA/AAA color contrast pairs PASS across all 6 palettes × Light/Dark/AMOLED.
  - `vitest run` (theme-system, ui-enhancer-and-trakteer, anti-slop-shell-and-primitives): **32/32** PASS (including 18-variant unrounded WCAG AA check).

### `v1.3.1-pra-ui-ux.2` — Fase 3: 3 Display Modes (`Biasa`, `Enhance`, `Profesional`) + Solid Glass & Anti-Slop Baseline

- **Status:** Built & Verified (`2026-12-07T16:37Z`, branch `UI/UX`)
- **Local Build Output:**
  - Web PWA: `.local-builds/v1.3.1-pra-ui-ux.2/dist-web` (32 files, 6,240.7 KB; CSS reduced to 182.18 KB)
  - Native WebView (Capacitor/Tauri assets): `.local-builds/v1.3.1-pra-ui-ux.2/dist-native` (29 files, 6,223.4 KB)
  - Manifest: `.local-builds/v1.3.1-pra-ui-ux.2/build-manifest.json`
  - Android `.apk` / Tauri `.exe`: Skipped on host (JDK/Android SDK & Rust not installed).
- **Changes:**
  - Enforced universal anti-slop quality floor across **ALL 3 modes**: removed SVG `feTurbulence` noise overlays, removed infinite pulsing glow keyframe (`openformu-spotlight-pulse`), removed vertical glowing heading stripe & SVG blob backdrop (`WorkbenchToolbar.tsx`), replaced `Sparkles` icons (`ThemeSwitcherMenu`, `IngredientLibraryPage`, `NutrientTargetsPanel`), removed `backdrop-blur-md` from all scrollable cards & sticky table cells (`IngredientDesktopTable`, `AllIngredientsCatalogTable`, `AppShell`, `WorkbenchToolbar`), gated all `:hover` transforms in `@media (hover: hover) and (pointer: fine)`, enforced universal >= 44px mobile touch targets across ALL 3 modes.
  - **Mode 1 `Biasa`:** Refined clean matte solid surfaces, crisp 1px borders, soft neutral elevation (`0 1px 2px`), consistent radii & 150ms feedback.
  - **Mode 2 `Enhance`:** Built GPU-light Solid Glass (`data-glass="opaque"`) surfaces with top-edge light rim + crisp hairline + layered contact shadow (zero scroll `backdrop-filter`), added Emil Kowalski / `transitions.dev` motion tokens (`--ease-out`, `--ease-smooth`, `--ease-drawer`), and built a floating Solid Glass pill capsule mobile bottom navigation with composite-only `translate3d` sliding active indicator inspired by the 3 reference Capacitor videos.
  - **Mode 3 `Profesional` (replaces `Anti-Slop`):** Renamed canonical mode to `"profesional"` (`src/theme/profesional.css`) with automatic backwards migration (`"anti-slop" -> "profesional"`) in `use-theme.ts`, `validators.ts`, and `index.html` pre-paint hydration. Flat scientific/SPSS-modern analytical workbench with hairline borders, technical radii, disciplined grid lines, and mandatory `font-variant-numeric: tabular-nums`.
- **Verification:**
  - `npm run typecheck`: PASS (0 errors)
  - `npm run lint`: PASS (0 errors)
  - `node scripts/verify-palettes-contrast.mjs`: **420/420** WCAG 2.1 AA/AAA pairs PASS across 6 palettes × Light/Dark/AMOLED.
  - `vitest run` (`tests/validators.test.ts` + entire `tests/ui/`): **128/128** tests PASS across 20 test files.

### `v1.3.1-pra-ui-ux.3` — Fase 4 & 5: Extreme Performance Architecture, Mobile WebView/Haptics Polish, AFTER vs BEFORE Verification

- **Status:** Built, Audited & Hardened (`2026-12-08T01:13Z`, branch `UI/UX`)
- **Local Build Output:**
  - Web PWA: `.local-builds/v1.3.1-pra-ui-ux.3/dist-web` (33 files, 6,292.2 KB; CSS `187.15 KB`)
  - Native WebView (Capacitor/Tauri assets): `.local-builds/v1.3.1-pra-ui-ux.3/dist-native` (30 files, 6,274.9 KB)
  - Manifest: `.local-builds/v1.3.1-pra-ui-ux.3/build-manifest.json`
  - Android Capacitor Sync: `npx cap sync android` registered `@capacitor/haptics@8.0.2` into `android/capacitor.settings.gradle` & `android/app/capacitor.build.gradle`.
  - **Android Debug APK (`OpenFormu-v1.3.1-pra-ui-ux.3-android-debug.apk`):** Built from `f97ecbe` via `.\gradlew.bat assembleDebug --no-daemon` (`BUILD SUCCESSFUL`, 184 tasks, exit `0`, no `android/local.properties` created).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.3-android-debug.apk`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.3/OpenFormu-v1.3.1-pra-ui-ux.3-android-debug.apk` (`C:\Users\NXA1S\.gemini\antigravity\worktrees\OpenFormu\untitled-worktree\.local-builds\v1.3.1-pra-ui-ux.3\OpenFormu-v1.3.1-pra-ui-ux.3-android-debug.apk`)
    - Size: `7,732,476` bytes (`~7.37 MiB`)
    - SHA-256 (verified identical in both folders): `F7CB1EC2530CCF50776C6A3F77BA6ECE07440D50796DF9A8E7DCAE730E175C50`
    - Verification: `apksigner verify --verbose --print-certs` (build-tools `36.0.0`) -> `Verifies` (exit `0`, APK Signature Scheme v2 = `true`, v1 = `false` for `minSdk 24`, Signer #1 `C=US, O=Android, CN=Android Debug`, RSA-2048, cert SHA-256 `2d2dfe4c7e22ed54cdda4dd828cd0b2b31b9b43d5d1a90105d0641ebd30c72c1`); `aapt2 dump badging` -> `io.github.widyatamax.openformu`, `versionCode=16`, `versionName=1.3.1`, `minSdkVersion=24`, `targetSdkVersion=36`, `compileSdkVersion=36`, `application-label='OpenFormu'`, permissions include `INTERNET` & `VIBRATE`; 477 ZIP entries including `dist-native` assets (`index.html`, JS/CSS, `highs-*.wasm`, zero `sw.js`) and Capacitor plugins (`:capacitor-haptics`, `:capacitor-filesystem`, `:capacitor-share`).
  - **Windows x64 Portable EXE (`OpenFormu-v1.3.1-pra-ui-ux.3-windows-portable.exe`):** Built from `f97ecbe` reusing `dist-native` via `tauri build --target x86_64-pc-windows-msvc --bundles nsis` (exit `0`).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.3-windows-portable.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.3/OpenFormu-v1.3.1-pra-ui-ux.3-windows-portable.exe` (`C:\Users\NXA1S\.gemini\antigravity\worktrees\OpenFormu\untitled-worktree\.local-builds\v1.3.1-pra-ui-ux.3\OpenFormu-v1.3.1-pra-ui-ux.3-windows-portable.exe`)
    - Size: `13,497,856` bytes (`~12.87 MiB`)
    - SHA-256 (verified identical in both folders): `B78E28E8706C4FBDBABA83C2EC421774A83FB6495455C32776E7B82F87CC0439`
    - Verification: PE header `MZ`/`PE` @ `0x78` (`Machine=0x8664` x64), embedded `ProductName=OpenFormu`, `FileVersion=1.3.1`, `ProductVersion=1.3.1`; `llvm-readobj --coff-resources` confirms `ICON`, `GROUP_ICON` (`ID 32512`), `VERSIONINFO`, `MANIFEST`; `llvm-readobj --coff-imports` confirms 100% OS-builtin Windows DLLs only (24 imports: `user32.dll`, `kernel32.dll`, `shell32.dll`, `ntdll.dll`, `ole32.dll`, `gdi32.dll`, `dwmapi.dll`, `ADVAPI32.dll`, `api-ms-win-crt-*`, etc. — `WebView2LoaderStatic.lib` and CRT statically linked, zero external DLL dependencies); runtime smoke test on local Windows host (WebView2 `158.0.4370.61`) stayed alive cleanly after 3s (`HasExited=False`, `47.8 MiB` working set), then stopped cleanly.
  - **Windows x64 NSIS Setup EXE (`OpenFormu-v1.3.1-pra-ui-ux.3-windows-setup.exe`):** Built alongside the portable binary via `tauri build --target x86_64-pc-windows-msvc --bundles nsis` (portable NSIS `3.13`).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.3-windows-setup.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.3/OpenFormu-v1.3.1-pra-ui-ux.3-windows-setup.exe` (`C:\Users\NXA1S\.gemini\antigravity\worktrees\OpenFormu\untitled-worktree\.local-builds\v1.3.1-pra-ui-ux.3\OpenFormu-v1.3.1-pra-ui-ux.3-windows-setup.exe`)
    - Size: `4,411,934` bytes (`~4.21 MiB`)
    - SHA-256 (verified identical in both folders): `AE6F0A299338CABC91225EEADFE339279DF2B39ABAF6E4EEC1B50C3C8E41C80F`
    - Verification: PE header `MZ`/`PE` @ `0xD8` (`Machine=0x014C` NSIS installer stub embedding x64 payload), embedded `ProductName=OpenFormu`, `FileVersion=1.3.1`, `ProductVersion=1.3.1`.
  - **Reproducible Local Native Toolchain (Zero-UAC, user-space under `R:\Tools\`):**
    - Android (Capacitor/Gradle): `JAVA_HOME=R:\Tools\android-toolchain\jdk-21\jdk-21.0.13.1+2` (Temurin OpenJDK `21.0.13.1+2-LTS` + `javac 21.0.13.1`), `ANDROID_HOME=R:\Tools\android-toolchain\android-sdk` (`cmdline-tools/latest` `24.0`, `platform-tools` `r37.0.3`, `platforms/android-36`, `build-tools/36.0.0`, `build-tools/35.0.0`), `GRADLE_USER_HOME=R:\Tools\android-toolchain\gradle-home` (Gradle `8.14.3`).
    - Windows Desktop (Tauri v2 / `x86_64-pc-windows-msvc`): `CARGO_HOME=R:\Tools\rust\cargo`, `RUSTUP_HOME=R:\Tools\rust\rustup` (`rustc 1.100.1` / `cargo 1.100.1`, Tauri CLI `2.12.4`), Windows 11 SDK `10.0.26100` + MSVC `14.44` CRT in `R:\Tools\xwin` (`xwin 0.10.0`), `R:\Tools\llvm-mingw\bin` (`lld-link` LLD `23.1.7`, `clang-cl` `23.1.7`, `llvm-rc`, `llvm-lib`), portable NSIS `3.13`.
- **Changes (Steps 5, 6 & 7 + Adversarial Review Hardening):**
  - **Zero-CLS Mobile Scroll Compact Bar (`FormulationWorkbench.tsx`):** Replaced `onScroll` React state with **Two-Observer Hysteresis** (`rootMargin: "24px 0px 0px 0px"` show observer + `0px` hide observer on the 1px sentinel) so the compact bar triggers reliably on BOTH 1px/frame slow finger drag and fast flicks with a 24px anti-blink deadband, `0` sticky height mutations (`67px -> 67px`), `CLS = 0`, `aria-hidden`/`inert`/`tabIndex` keyboard-focus gating when hidden, and zero `backdrop-filter` blur over scrollable content.
  - **Virtualization (`@tanstack/react-virtual`):**
    - Created `src/components/database/VirtualizedFeedClassTable.tsx` (`overscan: 3`, fixed `h-[360px]` when virtualized so keep-alive `display: none -> block` switches never collapse the table viewport, direct `max-h-[360px]` render when `<= 16` items) and wired it with `useDeferredValue(query)` + `content-visibility: auto` into `IngredientLibraryPage.tsx`.
    - Replaced per-pixel `onScroll` `setScrollTop` in `AllIngredientsCatalogTable.tsx` with `useVirtualizer`, fixed `h-[240px]` when virtualized (preventing keep-alive `ResizeObserver` collapse), responsive desktop/touch row height estimates (`38px` / `52px`), and `min-h-11 min-w-11` mobile touch controls.
  - **Keep-Alive Primary Tabs + Outer `<main>` Scroll Restoration + Background Freeze (`src/App.tsx`, `src/components/layout/AppShell.tsx`, `src/index.css`, `FormulationWorkbench.tsx`):**
    - Keep-alive scoped to the 3 primary routes (`formulation`, `ingredients`, `recipes`) with `KeepAliveRouteFreeze` (`React.memo` skipping background re-renders while hidden) and multi-frame scroll position save/restore covering BOTH outer `<main id="main-content">` scroll (resetting sibling/secondary routes cleanly to `0` while restoring saved `ingredients`/`recipes` scroll) and inner virtualized table scroll, while secondary routes (`requirements`, `advanced`, `settings`) unmount cleanly (cutting tablet post-tour DOM from `4,087` to `1,726`).
    - Changed `.route-pane-enter` / `.sheet-panel-enter` / `.gpu-text-crossfade` animation fill mode from `both` to `backwards` so completed route transitions release `transform: none` (preventing permanent `position: fixed` containing-block hijacks and oversized compositor textures), paired with `will-change-scroll` on scrollable `<main>` to preserve 60 FPS GPU-composited scrolling.
    - Added live `prefers-reduced-motion: reduce` `MediaQueryList` listener in `AppShell.tsx` so `<MotionConfig>` reacts dynamically to OS/browser accessibility toggles.
    - Created `src/hooks/use-media-query.ts` (`useIsDesktopLayout()`) so `FormulationWorkbench.tsx` only mounts desktop tables at `>= 1024px` and mobile cards/stepper at `< 1024px` (cutting mobile Formulation DOM nodes by **63.1%**).
    - Keep-alive mobile steps (`ingredients` / `targets` / `results`) with `KeepAliveStepFreeze`, `useDeferredValue(catalogSearch)`, and `cv-auto-card` (`content-visibility: auto`) on `IngredientMobileCards.tsx`.
    - Removed non-GPU `transition-[width]` from `DesktopSidebar.tsx` and CPU `transition-[left]` from `NutrientTargetsPanel.tsx`.
  - **Mobile Capsule Alignment, Landscape Polish, Touch Targets & Contrast Hardening:**
    - Fixed `MobileBottomNav` Enhance sliding pill width (`w-[calc(25%-0.125rem)]`, eliminating `-2px..-8px` right-slot misalignment to `0.00px` on all 4 tabs), equalized `12px` horizontal mobile edges between floating `MobileStickyActionBar` and floating `MobileBottomNav` capsule, fixed Enhance landscape sticky-bar specificity override (`mobile-adaptive.css`, `bottom: 4rem` / `6px` gap above 58px landscape capsule), and wired `--duration-sheet` / `--ease-drawer` GPU entrance onto `SheetDialog.tsx`.
    - Fixed remaining `< 44x44px` mobile touch targets: `"0,00"` button in `NutrientTargetsPanel.tsx` (`min-w-11`), `"Perlebar tampilan nama bahan"` button in `IngredientDesktopTable.tsx` (`min-h-11 min-w-11 md:h-5 md:w-5` for mobile compact table mode), and `"Tutup notifikasi"` button in `IngredientLibraryPage.tsx` (`min-h-11 min-w-11 md:h-6 md:w-6`).
    - Fixed 6 WCAG AA contrast gaps in `src/theme/themes.css` (`--shell-chrome-accent` on Biasa Light for the 3 new palettes: `5.84:1`–`6.87:1`; Dark mode `--status-*-soft` base mixed against `--bg-sunken` for `>= 4.5:1` badges) and upgraded `TrakteerSupportButton.tsx` CTA (`from-amber-700 to-rose-700`, `>= 5.0:1`, `min-h-11`, pointer-gated hover); expanded `scripts/verify-palettes-contrast.mjs` to **720 WCAG pairs**.
  - **Capacitor Android Haptics (`src/utils/haptics.ts` + `tests/haptics.test.ts`):**
    - Fixed `hapticSelection()` to call `selectionStart() -> selectionChanged() -> selectionEnd()` sequentially (required by Android `Haptics.java:53` and iOS Taptic Engine cleanup), enabled haptics across all 3 modes in `MobileBottomNav` and `SheetDialog`, synced `:capacitor-haptics` into `android/`, and added unit tests (`tests/haptics.test.ts`).
    - Added global WCAG 2.3.3 `@media (prefers-reduced-motion: reduce)` rule in `src/index.css`.
  - **E2E Suite Updated (`e2e/`):** Updated `e2e/lib/browser.mjs` and `e2e/tiers/tier1..tier4.mjs` for 6 curated palettes, 3 modes (`Biasa`, `Enhance`, `Profesional`), legacy localStorage migration (`T1-F1-06`), and keep-alive + virtualizer + outer `<main>` scroll round-trip + transform release (`T1-F8-06`).

#### AFTER vs BEFORE Measured Comparison (Playwright Chromium — `profile-before.json` vs `profile-after.json`)

Measured via `node scripts/profile-ui.mjs --label=after --skip-build --port=4197` (`out/phase1-audit/profile-after.json`, screenshots at `out/phase1-audit/after-*.png`):

| Metric                                                                          | BEFORE (`49918f7`)                                | AFTER (`pra-ui-ux.3`)                                         | Delta / Status                                            |
| ------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------- |
| **Mobile (`390x844`) Formulation Active DOM Nodes**                             | `2,297`                                           | **`847`**                                                     | **-63.1%**                                                |
| **Desktop (`1440x900`) Formulation Active DOM Nodes**                           | `2,297`                                           | **`1,625`**                                                   | **-29.3%**                                                |
| **Mobile (`390x844`) Ingredient DB Active DOM Nodes (`355` feeds)**             | `11,559` (`355` `tr`)                             | **`2,888`** (`57` `tr`)                                       | **-75.0% DOM / -83.9% rows**                              |
| **Desktop (`1440x900`) Ingredient DB Active DOM Nodes (`355` feeds)**           | `11,559` (`355` `tr`)                             | **`3,415`** (`81` `tr`)                                       | **-70.5% DOM / -77.2% rows**                              |
| **Tablet (`768x1024`) Settings DOM Nodes (post 5-route tour)**                  | `2,331` (un-cached)                               | **`1,726`**                                                   | **Secondary routes unmount cleanly**                      |
| **Active `backdrop-filter` Elements (Formulation Mobile / Desktop)**            | `108` / `108`                                     | **`1`** / **`1`**                                             | **-99.1% / -99.1%**                                       |
| **Mobile Formulation Scroll CLS / Layout Shifts**                               | `0.0726` (`2` shifts)                             | **`0`** (`0` shifts)                                          | **100% eliminated**                                       |
| **Mobile Sticky Stepper Height Stability**                                      | `67px -> 117px` (`2` mutations)                   | **`67px -> 67px`** (`0` mutations)                            | **0 blink / 0 jump (slow drag + bounce)**                 |
| **Mobile Formulation Scroll p50 / p95 / Max Frame**                             | `16.7 / 16.9 / 17.0 ms` (`60.0 fps`)              | **`16.7 / 16.8 / 33.4 ms`** (`58.6 fps`, `CLS = 0`)           | **p95 16.8 ms, `0` sticky mutations**                     |
| **Mobile Ingredient DB Scroll p50 / p95 / Max Frame**                           | `16.7 / 16.9 / 16.9 ms` (`60.1 fps`)              | **`16.7 / 16.8 / 17.0 ms`** (`60.0 fps`, `0` dropped)         | **Locked 60 FPS, `CLS = 0`, 0 dropped**                   |
| **Desktop Ingredient DB Scroll p50 / p95 / Max Frame**                          | `16.7 / 33.2 / 33.4 ms` (`56.3 fps`, `3` dropped) | **`16.7 / 16.9 / 17.0 ms`** (`60.0 fps`, `0` dropped)         | **-49.1% p95, 0 dropped**                                 |
| **Mobile Numeric Input Latency**                                                | `271.9 ms`                                        | **`200.2 ms`**                                                | **-26.4%**                                                |
| **Tab Switch: Formulation -> Ingredient DB (Mobile / Desktop)**                 | `858.4 ms` / `590.1 ms`                           | **`412.3 ms`** / **`320.2 ms`**                               | **-52.0% / -45.7%** (includes 180ms `H.navigateTo` sleep) |
| **Tab Switch: Ingredient DB -> Formulation (Mobile / Desktop)**                 | `310.4 ms` / `354.7 ms`                           | **`252.1 ms`** / **`299.3 ms`**                               | **Keep-alive instant restore + outer/inner scroll saved** |
| **Mobile Touch Target Violations (`< 44x44px`, Enhance / Biasa / Profesional)** | `3-4` / `3` / `0`                                 | **`0` / `0` / `0`** (all routes, compact table, modals, tabs) | **0 violations across all 3 modes**                       |
| **Horizontal Overflow (`390` / `768` / `1440`)**                                | `0` / `0` / `0`                                   | **`0` / `0` / `0`**                                           | **0 overflow**                                            |
| **Console / Page Errors**                                                       | `0`                                               | **`0`**                                                       | **Clean**                                                 |

#### Final Verification Summary

- `npm run typecheck` (`tsc --noEmit`): **PASS (0 errors)**
- `npm run lint` (`eslint .`): **PASS (0 errors, 0 warnings)**
- `npm run format:check` (`prettier --check .`): **PASS (All matched files use Prettier code style)**
- `node scripts/verify-palettes-contrast.mjs`: **720/720 WCAG 2.1 AA/AAA pairs PASS** (`354/354` `themes.css` + `366/366` `profesional.css` across all 6 palettes × Light/Dark/AMOLED, including shell chrome accents, soft status badges, sunken surfaces, and Solid Glass elevated tops)
- `npm test` (Vitest full suite — HiGHS solver, nutrition equations, cattle/poultry requirements, export generators, validators, haptics, UI): **51/51 files, 377/377 tests PASS**
- `node e2e/run-e2e.mjs --skip-build --port=4198` (Playwright opaque-box E2E across 100 cases):
  - **Tier 1:** `42/42` PASS (including legacy migration `T1-F1-06` and strengthened keep-alive outer-scroll + virtualizer + transform-release `T1-F8-06`)
  - **Tier 2:** `39/40` PASS (`T2-F3-05` reduced-motion PASS; ONLY `T2-F7-04` fails due to pre-existing base-commit `bb7c0ec`/`49918f7` drift where `BatchMixerCalculator.tsx:559` intentionally formats batch share % to 2 decimals while `tier2.mjs:979` expects 0 decimals — deliberately left unweakened)
  - **Tier 3 (Pairwise 6 palettes × 3 modes × Light/Dark/AMOLED × ID/EN × 375/768/1440px):** `12/12` PASS
  - **Tier 4 (6 full real-world farmer/nutritionist journeys):** `6/6` PASS
- Native Pre-Deploy Binaries (independent SHA-256, `apksigner`, `aapt2`, PE/DLL import & runtime smoke verification): **3/3 PASS** (`android-debug.apk`, `windows-portable.exe`, `windows-setup.exe` match byte-for-byte across `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\` and `.local-builds/v1.3.1-pra-ui-ux.3/`; zero stray temp files; zero binaries tracked or untracked in git on `main` or `UI/UX`)

---

### `v1.3.1-pra-ui-ux.4` — Mode Enhanced Liquid Glass & Continuous Micro-Interactions, Tonal Light Mode, Single Visual Toggle, Extreme DOM/GPU Optimization, 8-Language i18n & Section 7 Stress Audit

- **Status:** Built, Audited & Verified (`2026-12-09`, branch `UI/UX`, commit `b6cfd23`)
- **Local Build Output:**
  - Web PWA: `.local-builds/v1.3.1-pra-ui-ux.4/dist-web` (33 files, `6,727.4 KB`; CSS `193.25 KB` / gzip `34.17 KB`)
  - Native WebView (Capacitor/Tauri assets): `.local-builds/v1.3.1-pra-ui-ux.4/dist-native` (30 files, `6,710.1 KB`; zero `sw.js`)
  - Manifest: `.local-builds/v1.3.1-pra-ui-ux.4/build-manifest.json`
  - Android Capacitor Sync: `npx cap sync android` synced `dist-native` cleanly into `android/app/src/main/assets/public`.
  - **Android Debug APK (`OpenFormu-v1.3.1-pra-ui-ux.4-android-debug.apk`):** Built from `b6cfd23` via `.\gradlew.bat assembleDebug --no-daemon` (`BUILD SUCCESSFUL`, 184 tasks, exit `0`, zero `android/local.properties` left behind).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.4-android-debug.apk`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.4/OpenFormu-v1.3.1-pra-ui-ux.4-android-debug.apk`
    - Size: `8,406,707` bytes (`~8.02 MiB`)
    - SHA-256 (verified identical in both folders): `222BAF420E17ABFA20EC30C01FA7E256C8A34079FBB4AAE9E5289158A4B1585E`
    - Verification: `apksigner verify --verbose --print-certs` (build-tools `36.0.0`) -> `Verifies` (exit `0`, APK Signature Scheme v2 = `true`, Signer #1 `C=US, O=Android, CN=Android Debug`, RSA-2048); `aapt2 dump badging` -> `io.github.widyatamax.openformu`, `versionCode=16`, `versionName=1.3.1`, `minSdkVersion=24`, `targetSdkVersion=36`, `compileSdkVersion=36`, `application-label='OpenFormu'`; `477` ZIP entries (`HAS_SW=0`, `HAS_WASM=1`).
  - **Windows x64 Portable EXE (`OpenFormu-v1.3.1-pra-ui-ux.4-windows-portable.exe`):** Built from `b6cfd23` reusing `dist-native` via offline `tauri build --target x86_64-pc-windows-msvc --bundles nsis` (exit `0`).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.4-windows-portable.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.4/OpenFormu-v1.3.1-pra-ui-ux.4-windows-portable.exe`
    - Size: `13,598,720` bytes (`~12.97 MiB`)
    - SHA-256 (verified identical in both folders): `19188FCD5B030B4FD04F58EDEBB0E282762A72B22F6E54D1F4664ABA15E9AF1B`
    - Verification: PE header `MZ`/`PE` @ `0x78` (`Machine=0x8664` x64), `ProductName=OpenFormu`, `FileVersion=1.3.1`, `ProductVersion=1.3.1`; `llvm-readobj --coff-resources` confirms `ICON`, `GROUP_ICON`, `VERSIONINFO`, `MANIFEST`; `llvm-readobj --coff-imports` confirms `24` OS-builtin Windows DLL imports only (zero external DLL dependencies); 3-second local Windows host runtime smoke test passed (`AliveAfter3s=True`, `WorkingSetMiB=51.9`, exited cleanly on stop).
  - **Windows x64 NSIS Setup EXE (`OpenFormu-v1.3.1-pra-ui-ux.4-windows-setup.exe`):** Built alongside the portable binary via `tauri build --target x86_64-pc-windows-msvc --bundles nsis` (portable NSIS `3.13`).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.4-windows-setup.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.4/OpenFormu-v1.3.1-pra-ui-ux.4-windows-setup.exe`
    - Size: `4,511,525` bytes (`~4.30 MiB`)
    - SHA-256 (verified identical in both folders): `63F3C02A37F1FF69615BEE3B111DFB57E37E1FA16D14A6A47EC7F72883769081`
    - Verification: PE header `MZ`/`PE` @ `0xD8` (`Machine=0x014C` NSIS installer stub embedding x64 payload), `ProductName=OpenFormu`, `FileVersion=1.3.1`, `ProductVersion=1.3.1`.
  - **Pre-Deploy Hygiene:** Replaced stale `v1.3.1-pra-ui-ux.3` binaries in `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\` with `v1.3.1-pra-ui-ux.4` while keeping `.local-builds/v1.3.1-pra-ui-ux.3/` archive intact.
- **Changes:**
  - **Mode Enhanced — Liquid Glass + Continuous Micro-Interactions (`src/hooks/use-liquid-scroll.ts`, `src/theme/liquid-motion.ts`, `src/index.css`, `MobileBottomNav.tsx`, `MobileStickyActionBar.tsx`, `SegmentedTabs.tsx`, `SheetDialog.tsx`, `Switch.tsx`):**
    - Integrated Atheros `20-micro-interactions` real damped-spring `linear()` curves (`--ease-spring`, `--ease-spring-soft`, `--ease-spring-snappy`), continuous passive rAF Liquid Scroll physics bus (`useLiquidScrollSource` + `useLiquidScrollTarget`, zero per-frame React state, ResizeObserver-cached `maxScroll`, crisp spring settle `k=260 / c=24`), continuous pointer scrubbing with velocity-proportional stretch + elastic edge rubber-banding on `MobileBottomNav`, travelling specular Liquid Glass lenses (`.liquid-nav-lens`, `.liquid-tab-lens`), interruptible touch drag on `SheetDialog`, and GPU-safe Solid Glass opaque cards paired with selective `isolation: isolate` + `backdrop-filter` strictly on stationary floating chrome (1–2 layers max instead of WebGL2 per-component overhead).
  - **Light Mode Tonal Surface Overhaul (`src/theme/themes.css`, `src/theme/profesional.css`, `src/theme/palettes.ts`, `src/theme/pwa-theme-sync.ts`, `index.html`, `src/index.css`, `scripts/verify-palettes-contrast.mjs`):**
    - Eliminated pure `#FFFFFF` from all 6 Light Mode canvases and primary surfaces; established palette-tinted low-glare neutral tonal ladders (`sunken < surface < canvas < elevated`) across Indigo Glasial, Botani Emas, Karbon Sitrus, Terrakota Lempung, Kobalt Pesisir, and Bordeaux Arsip; fixed dark-sidebar `aside .trakteer-glass-card` translucent glass contrast in Light Mode (>10:1 AAA); expanded automated contrast + tonal-hierarchy gate to **810/810 WCAG pairs**.
  - **Simplified Visual Effects Toggle (`src/components/settings/SettingsPage.tsx`, `src/theme/use-theme.ts`, `src/index.css`):**
    - Replaced multi-control animation/blur settings with a single **Efek Visual & Animasi** (`Visual Effects & Animations`) On/Off switch with zero description paragraphs; ON activates full Enhanced Liquid Glass + continuous spring micro-interactions (`ultra` / `gpu_flip` / `14px`), OFF switches instantaneously to crisp zero-blur performance mode (`crisp` / `css_native` / `0px`, 0 active `backdrop-filter` nodes).
  - **Extreme DOM/Rendering/GPU Anti-Lag Hardening (`FormulationWorkbench.tsx`, `ResultsPanel.tsx`, `use-liquid-scroll.ts`, `NumericCellInput.tsx`, `NutrientTargetsPanel.tsx`, `DesktopSidebar.tsx`, `ThemeSwitcherMenu.tsx`, `Button.tsx`, `TrakteerSupportButton.tsx`):**
    - Removed `box-shadow` from all CSS `transition-*` declarations (compositor-only `transform`/`opacity`), added `will-change-scroll` to both mobile and desktop Formulation scroll containers, replaced 5 Framer Motion desktop panel wrappers with CSS `.route-pane-enter` (`backwards` fill, releasing compositor layers cleanly), applied `.contain-panel` / `.contain-card` / `.cv-auto-section` (`content-visibility: auto`) to heavy Formulation result subsections, and released dynamic `will-change: transform` back to `0` resting elements on spring settle.
  - **8-Language Internationalization & Adaptive Button/Nav Layouts (`src/i18n/index.ts`, `src/i18n/dynamic-patterns.ts`, `src/i18n/locales/{es,fr,de,zh-CN,ja,ko}.json`, layout & component files, `tests/i18n-and-liquid.test.ts`):**
    - Added full natural translations for **Español (`es`)**, **Français (`fr`)**, **Deutsch (`de`)**, **简体中文 (`zh-CN`)**, **日本語 (`ja`)**, and **한국어 (`ko`)** alongside `id` and `en` (8 languages total), complete with header language popover and Settings selector; audited and hardened buttons, tabs, headers, and sidebar items against overflow/clipping across long German/French strings and dense CJK labels.
- **Section 7 Stress-Test Audit Summary (Playwright Chromium `out/stress-audit-v4.mjs` + `profile-after-v4.json`):**
  - **Bottlenecks Found & Fixed During Audit:**
    1. Formulation scroll panes lacked `will-change-scroll` and desktop workbench panels were wrapped in 5 Framer Motion `<motion.div>` layers (initial stress run dropped 13 frames on desktop at `51.5 FPS` / `p95: 33.5ms` and 4 frames on mobile at `57.2 FPS`). Adding `will-change-scroll`, removing Framer Motion panel wrappers in favor of `.route-pane-enter`, removing `transition-shadow` in `ResultsPanel.tsx`, and applying `contain-card` + `cv-auto-section` brought Mobile Formulation to **`60.0–60.1 FPS` (`p95: 17.0–17.1ms`, `CLS: 0`)** and Desktop Formulation to **`p50: 16.7ms / p95: 17.1ms` (`89/90` frames locked at 60 FPS, `CLS: 0`)**.
    2. Initial scroll-spring damping (`k=190, c=14.5`) took `~820ms` to settle, leaving `2–3` elements with active `will-change: transform` after 700ms idle. Tuning to `k=260, c=24` (`tau=55ms` velocity decay) keeps organic scroll responsiveness while releasing **`0` resting `will-change: transform` elements** on both Mobile and Desktop.
    3. `DesktopSidebar` Trakteer card inherited light-mode `--glass-panel-elevated` under light text (`~1.1:1` contrast); fixed via `aside .trakteer-glass-card` dark warm glass fill across all 6 Light palettes (`sidebarTrakteerHasDarkGlassFill: true`).
  - **Final Stress Audit Metrics (`out/stress-audit-v4.json`):**
    - Mobile (`390x844`) Ingredient DB Rapid Scroll (`355` feeds, 96 frames): **`p50: 16.7ms`, `p95: 17.1ms`, `max: 19.0ms`, `60.0 FPS`, `0` dropped frames, `CLS: 0`, `0` resting `will-change`, `0` Long Tasks**.
    - Desktop (`1440x900`) Ingredient DB Rapid Scroll (`355` feeds, 90 frames): **`p50: 16.7ms`, `p95: 17.4ms`, `max: 18.1ms`, `60.0 FPS`, `0` dropped frames, `CLS: 0`, `0` resting `will-change`, `0` Long Tasks**.
    - Rapid DB Expand/Collapse (`4` feed classes): clean `2,873 -> 1,461 -> 2,873` DOM nodes (`57 -> 13 -> 57` rows), `0` Long Tasks.
    - Rapid Tab Switching DOM Leak Check: Mobile `[1990, 1990, 1990, 1990]` (`delta: 0`); Desktop `[2209, 2209, 2209]` (`delta: 0`).
    - All 6 Light Mode Palettes: **0 `#FFFFFF` canvas/card violations**, distinct palette-tinted canvases, `sidebarTrakteerHasDarkGlassFill: true` on all 6.
    - All 8 Languages (`id`, `en`, `es`, `fr`, `de`, `zh-CN`, `ja`, `ko`) × 4 Routes × Mobile & Desktop: **0/64 horizontal overflows**, **0 clipped buttons**, **0 sidebar overflows**, **0 mobile touch-target violations (<44px)**, **0 console errors**.
- **Final Verification Summary (`v1.3.1-pra-ui-ux.4`):**
  - `npm run format:check`: **PASS**
  - `npm run typecheck`: **PASS (0 errors)**
  - `npm run lint`: **PASS (0 errors, 0 warnings)**
  - `node scripts/verify-palettes-contrast.mjs`: **810/810 WCAG 2.1 AA/AAA + tonal-hierarchy pairs PASS** (`414/414` `themes.css` + `396/396` `profesional.css`)
  - `npm test` (Vitest full suite): **52/52 files, 386/386 tests PASS** (core HiGHS solver, nutrition equations, cattle/poultry requirements, export generators, validators, haptics, 8-language i18n, Liquid Glass motion, UI)
  - `node e2e/run-e2e.mjs --skip-build --port=4206`: **100/100 E2E cases PASS (0 failed)** — Tier 1 `42/42`, Tier 2 `40/40`, Tier 3 `12/12`, Tier 4 `6/6`
  - Native Pre-Deploy Binaries: **3/3 PASS** (`android-debug.apk`, `windows-portable.exe`, `windows-setup.exe` verified byte-for-byte identical across `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\` and `.local-builds/v1.3.1-pra-ui-ux.4/`)

---

### `v1.3.1-pra-ui-ux.5` — Step-2 Polish: 8-Language Dynamic Pattern Hardening, Liquid Scroll/Sheet/Select Refinement & Full Re-Verification

- **Status:** Built, Stress-Audited & Verified (`2026-12-09`, branch `UI/UX`, commit `f56040d`)
- **Local Build Output:**
  - Web PWA: `.local-builds/v1.3.1-pra-ui-ux.5/dist-web` (33 files, `6,740.9 KB`; CSS `193.33 KB` / gzip `34.20 KB`)
  - Native WebView (Capacitor/Tauri assets): `.local-builds/v1.3.1-pra-ui-ux.5/dist-native` (30 files, `6,723.6 KB`; zero `sw.js`)
  - Manifest: `.local-builds/v1.3.1-pra-ui-ux.5/build-manifest.json`
  - Android Capacitor Sync: `npx cap sync android` synced `dist-native` into `android/app/src/main/assets/public` (`@capacitor/filesystem@8.1.5`, `@capacitor/haptics@8.0.2`, `@capacitor/share@8.0.3`).
  - **Android Debug APK (`OpenFormu-v1.3.1-pra-ui-ux.5-android-debug.apk`):** Built from `f56040d` via `.\gradlew.bat assembleDebug --no-daemon` (`BUILD SUCCESSFUL`, 184 tasks, exit `0`).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.5-android-debug.apk`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.5/OpenFormu-v1.3.1-pra-ui-ux.5-android-debug.apk`
    - Size: `8,411,429` bytes (`~8.02 MiB`)
    - SHA-256 (verified identical in both folders): `BC87AAE73E4404A99ECAE00907F8F4E43BD3EB63401EB0DC6FD4EBFF98315C50`
    - Verification: `apksigner verify --verbose --print-certs` -> `Verifies` (APK Signature Scheme v2 = `true`, Signer #1 `CN=Android Debug`, RSA-2048); `aapt2 dump badging` -> `io.github.widyatamax.openformu` v`1.3.1` (`versionCode=16`, `minSdk=24`, `targetSdk=36`, `VIBRATE` + `INTERNET`).
  - **Windows x64 Portable EXE (`OpenFormu-v1.3.1-pra-ui-ux.5-windows-portable.exe`):** Built from `f56040d` via offline `tauri build --target x86_64-pc-windows-msvc --bundles nsis` (exit `0`).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.5-windows-portable.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.5/OpenFormu-v1.3.1-pra-ui-ux.5-windows-portable.exe`
    - Size: `13,607,936` bytes (`~12.98 MiB`)
    - SHA-256 (verified identical in both folders): `13AE04E4512C46A24AE9DB8C840609976AB2A46A7F7DE3D22FC769A3CC2C963E`
    - Verification: 3-second local Windows WebView2 runtime smoke test passed (`AliveAfter3s=True`, `WorkingSetMiB=47.7`, exited cleanly on stop).
  - **Windows x64 NSIS Setup EXE (`OpenFormu-v1.3.1-pra-ui-ux.5-windows-setup.exe`):**
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.5-windows-setup.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.5/OpenFormu-v1.3.1-pra-ui-ux.5-windows-setup.exe`
    - Size: `4,525,968` bytes (`~4.32 MiB`)
    - SHA-256 (verified identical in both folders): `936650A21EA14C5A8EF7D86AC3408670C6E95C7EEED7338813ECB05D0BDBA35A`
  - **Pre-Deploy Hygiene:** Replaced `v1.3.1-pra-ui-ux.4` binaries in `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\` with verified `v1.3.1-pra-ui-ux.5` binaries while preserving `.local-builds/v1.3.1-pra-ui-ux.4/` archive.
- **Changes (`f56040d`, 36 files):**
  - Expanded dynamic multi-language translation patterns (`src/i18n/dynamic-patterns.ts`, `+152` lines) and added missing locale dictionary entries across all 6 new languages (`de`, `es`, `fr`, `ja`, `ko`, `zh-CN`).
  - Refined Liquid Glass continuous scroll physics & motion utilities (`use-liquid-scroll.ts`, `liquid-motion.ts`, `MobileBottomNav.tsx`, `SheetDialog.tsx`, `SegmentedTabs.tsx`, `ThemedSelect.tsx`, `Switch.tsx`, `ExportDialog.tsx`, `App.tsx`, `AppShell.tsx`) plus added regression assertions (`tests/ui/ui-enhancer-and-trakteer.test.tsx`, `tests/i18n-and-liquid.test.ts`).
- **Final Verification Summary (`v1.3.1-pra-ui-ux.5`):**
  - `npm run format:check`, `npm run typecheck`, `npm run lint`: **PASS** (`0` errors, `0` warnings)
  - `node scripts/verify-palettes-contrast.mjs`: **810/810 WCAG 2.1 AA/AAA + tonal-hierarchy pairs PASS** (`414/414` `themes.css` + `396/396` `profesional.css`)
  - `npm test` (Vitest): **52/52 files, 388/388 tests PASS**
  - `node out/stress-audit-v4.mjs`: **PASS** — Mobile Formulation (`60.0 FPS`, `p95: 16.9ms`, `max: 17.1ms`, `0` dropped, `CLS: 0`, `0` resting `will-change`), Mobile DB (`60.0 FPS`, `p95: 16.9ms`, `max: 16.9ms`, `0` dropped, `CLS: 0`), Desktop Formulation (`60.0 FPS`, `p95: 17.0ms`, `max: 17.1ms`, `0` dropped, `CLS: 0`), Desktop DB (`60.1 FPS`, `p95: 16.9ms`, `max: 17.0ms`, `0` dropped, `CLS: 0`), Rapid Tab DOM delta `0`, `0` pure `#FFFFFF` violations across all 6 Light palettes, `0/64` overflows & `0` clipped buttons across all 8 languages, `0` console errors
  - `node e2e/run-e2e.mjs --tier=1..4 --skip-build`: **100/100 E2E cases PASS (0 failed)** — Tier 1 `42/42`, Tier 2 `40/40`, Tier 3 `12/12`, Tier 4 `6/6`
  - Native Pre-Deploy Binaries: **3/3 PASS** (`android-debug.apk`, `windows-portable.exe`, `windows-setup.exe` verified identical SHA-256 across `Pre-Deploy (Testing)` and `.local-builds/v1.3.1-pra-ui-ux.5/`)

---

### `v1.3.1-pra-ui-ux.6` — Real Liquid Glass Bottom Nav (Nimbus Waterline WebGL + GPU Drag/Spring), Liquid Glass Buttons, Copy Simplification & Global Rendering Pipeline Optimization

- **Status:** Built, Stress-Audited & Verified (`2026-12-09`, branch `UI/UX`, feature commits `624fdcb`, `f41b5e0`, `068029d`)
- **Local Build Output:**
  - Web PWA: `.local-builds/v1.3.1-pra-ui-ux.6/dist-web` (33 files, `6,782.7 KB`; CSS `210.20 KB` / gzip `35.55 KB`)
  - Native WebView (Capacitor/Tauri assets): `.local-builds/v1.3.1-pra-ui-ux.6/dist-native` (30 files, `6,765.4 KB`; zero `sw.js`)
  - Manifest: `.local-builds/v1.3.1-pra-ui-ux.6/build-manifest.json`
  - Android Capacitor Sync: `npx cap sync android` synced `dist-native` into `android/app/src/main/assets/public` (`@capacitor/filesystem@8.1.5`, `@capacitor/haptics@8.0.2`, `@capacitor/share@8.0.3`).
  - **Android Debug APK (`OpenFormu-v1.3.1-pra-ui-ux.6-android-debug.apk`):** Built from `068029d` via `.\gradlew.bat assembleDebug --no-daemon` (`BUILD SUCCESSFUL`, 184 tasks, exit `0`).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.6-android-debug.apk`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.6/OpenFormu-v1.3.1-pra-ui-ux.6-android-debug.apk`
    - Size: `8,421,893` bytes (`~8.03 MiB`)
    - SHA-256 (verified identical in both folders): `1679D0BA07DBBD356A8988DA8AD434F02CC1B03ACD7A82584B5B52CBC7B74B5C`
    - Verification: `apksigner verify --verbose --print-certs` -> `Verifies` (APK Signature Scheme v2 = `true`, Signer #1 `C=US, O=Android, CN=Android Debug`); `aapt2 dump badging` -> `io.github.widyatamax.openformu` v`1.3.1` (`versionCode=16`, `targetSdk=36`, `INTERNET` + `VIBRATE`).
  - **Windows x64 Portable EXE (`OpenFormu-v1.3.1-pra-ui-ux.6-windows-portable.exe`):** Built from `068029d` via offline `tauri build --target x86_64-pc-windows-msvc --bundles nsis` with `lld-link` / `clang-cl` / `llvm-rc` / `xwin` (exit `0`).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.6-windows-portable.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.6/OpenFormu-v1.3.1-pra-ui-ux.6-windows-portable.exe`
    - Size: `13,610,496` bytes (`~12.98 MiB`)
    - SHA-256 (verified identical in both folders): `D1C3CACEA330A5A930C6AE167FB36C4B9ABACE05AF5A025C7D3DA01D7FF2949D`
    - Verification: `llvm-readobj --coff-imports` confirms 100% OS-builtin Windows DLLs only (24 imports); 3-second local Windows WebView2 runtime smoke test (isolated user data folder) passed (`AliveAfter3s=True`, `WorkingSetMiB=38.2`, exited cleanly on stop).
  - **Windows x64 NSIS Setup EXE (`OpenFormu-v1.3.1-pra-ui-ux.6-windows-setup.exe`):**
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.6-windows-setup.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.6/OpenFormu-v1.3.1-pra-ui-ux.6-windows-setup.exe`
    - Size: `4,526,341` bytes (`~4.32 MiB`)
    - SHA-256 (verified identical in both folders): `1B009D736C496E8800D71E8AF175DE754FB4EBCC75EAED169E827F95E98EF1A7`
  - **Pre-Deploy Hygiene:** Replaced `v1.3.1-pra-ui-ux.5` APK and NSIS setup EXE in `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\` with verified `v1.3.1-pra-ui-ux.6` binaries while preserving `.local-builds/v1.3.1-pra-ui-ux.5/` archive (`OpenFormu-v1.3.1-pra-ui-ux.5-windows-portable.exe` remained locked by an active user session and was left untouched).
- **Changes (`624fdcb`, `f41b5e0`, `068029d` — 0 solver/data changes):**
  - **Real Liquid Glass Mobile Bottom Nav & GPU Drag/Spring Sync (`624fdcb`, `068029d`):**
    - Added `src/hooks/use-nav-pill-drag.ts` (ResizeObserver-cached geometry, 0 `getBoundingClientRect` on pointermove, pointer capture, multi-touch guard, interruptible mid-flight catch, elastic edge rubber-banding, directional velocity stretch/squash `scaleX`/`scaleY`, velocity-seeded damped spring release, pure `resolveNavPillReleaseTarget` >50% pill-center threshold, zero `setState` per frame, dynamic `will-change: transform` removed at rest) + unit tests (`tests/nav-pill-drag.test.ts`).
    - Decoupled visual pill tracking from route commit via React `startTransition` once on release + pending-commit reconciliation (`MobileBottomNav.tsx`, `App.tsx`, `AppShell.tsx`), eliminating drag-to-switch snap-back/flicker.
    - Integrated reusable self-stopping Nimbus Waterline WebGL SDF metaball droplet shader (`src/components/ui/LiquidGlassWaterline.tsx`, `dpr <= 1.75`, `IntersectionObserver` pause, `webglcontextlost` recovery, `--color-primary` RGB cached on theme change only, `raf = 0` / `uAmb = 0` 0% idle GPU at rest) inside `MobileBottomNav` (Enhanced + Visual Effects ON only) with automatic CSS `.liquid-nav-lens` (`<= 10px` single-surface blur) fallback; `profesional` strictly flat & Visual Effects OFF instant.
    - Upgraded Enhanced `primary` (`.neu-cta-btn`) & `secondary` (`.neu-pill-btn`) buttons (`src/components/ui/Button.tsx`, `src/index.css`) with Nimbus `.lc-pay` translucent liquid glass materiality, `inset 0 1px 1px` specular top rim, primary bottom refraction tint, `scale3d(0.97, 0.97, 1)` tactile press, and composite-only `::after` specular sheen (0 WebGL on buttons, 0 `backdrop-filter` on buttons, 0 layout transitions).
  - **Copy Simplification (`f41b5e0`):**
    - Removed `"ID / EN / ES / FR / DE / 中文 / 日本語 / 한국어"` subtitle under `"Bahasa Antarmuka"` in `SettingsPage.tsx`.
    - Removed visible `"Mode Pendekatan 1 Angka: solver mendekati..."` explanatory paragraph in `NutrientTargetsPanel.tsx` and pruned dead translation keys across all 6 locale JSONs (`de`, `es`, `fr`, `ja`, `ko`, `zh-CN`).
- **Global Rendering Pipeline Bottleneck Audit & Fixes (`f41b5e0`):**
  - **DOM:** Lowered `VirtualizedFeedClassTable` threshold `16 -> 10` & overscan `3 -> 2`, extracted `memo(FeedClassRow)` & `memo(CatalogTableRow)`, wrapped mobile step 1 in `KeepAliveStepFreeze` (`FormulationWorkbench.tsx`).
  - **Main Thread:** Added `WeakMap` structural sharing in `applySessionOverrideCached` (`use-prototype-store.ts`), ref-stabilized `handleCellPaste` + rAF-throttled column resize (`IngredientDesktopTable.tsx`), pre-indexed catalog/library search (`FormulationWorkbench.tsx`, `IngredientLibraryPage.tsx`), `useDeferredValue` (`RequirementLibraryPage.tsx`), O(1) `constraintMap` + `memo(NutrientTargetRow)` (`NutrientTargetsPanel.tsx`), `memo` on `IngredientMobileCard` / `NumericCellInput` / `IngredientDetailSheet`, `useMemo` on `ThemeContext` value (`use-theme.ts`).
  - **Layout:** Replaced `grid-template-rows` layout transition on `.mi-accordion-body` with composite-only `opacity`/`transform` reveal (`src/theme/perf-optimizations.css`); added `contain-card`/`contain-panel`/`cv-auto-row`/`cv-auto-class-card` across Settings, Saved Recipes, Nutrient Targets, What-If.
  - **Paint/GPU:** Capped `--ui-blur-px` & `backdrop-filter` radius `<= 12px` (`use-theme.ts`, `SettingsPage.tsx`, `perf-optimizations.css`); replaced `solid-glass-chrome` blur on `MobileStickyActionBar.tsx` with `.opaque-glass-chrome` (eliminating stacked blur above `MobileBottomNav`, reducing active mobile blur layers `2 -> 1`).
  - **Compositor:** Removed permanent `will-change-scroll` layers in `FormulationWorkbench.tsx`; dynamic `will-change: transform` strictly cleared at rest (`0` resting `will-change` elements).
- **Before vs After Metrics & Verification Summary (`v1.3.1-pra-ui-ux.6`):**
  - **React Profiler (Vitest harness, BEFORE -> AFTER):** Desktop table price edit `289.2ms -> 169.3ms` (`-41%`); Mobile cards price edit `348.4ms -> 130.5ms` (`-63%`); NutrientTargets expand+edit `1225.9ms -> 277.5ms` (`-77%`); Ingredient DB 5-char search `4329.7ms -> 1080.7ms` (`-75%`).
  - **Playwright Stress Audit (`out/stress-audit-v4.mjs`, 390x844 & 1440x900):** Mobile Formulation (`p50: 16.7ms`, `p95: 16.8ms`, `CLS: 0`, `0` resting `will-change`, `activeBackdropBlur: 1` down from `2`), Mobile DB (`p50: 16.7ms`, `p95: 16.9ms`, `CLS: 0`, `0` resting `will-change`, `activeBackdropBlur: 1`), Mobile Rapid Tab DOM `[2216, 2216, 2216, 2216]` (delta `0`), Desktop DB (`60.1 FPS`, `p50: 16.7ms`, `p95: 16.9ms`, `max: 17.0ms`, `0` dropped, `CLS: 0`), Desktop Rapid Route Tour DOM `[4979, 4979, 4979]` (delta `0`), `0` pure `#FFFFFF` violations across all 6 Light palettes, `0` overflows across all 8 languages, `0` console errors.
  - **Playwright 20x Drag-to-Switch Sync (390x844):** Formulation -> Recipes drag + 1s settle = `recipes` (`0px` pill center diff, `willChange=""`), mid-drag stretch `scale3d(1.042, 0.9748, 1)` (`willChange="transform"`), `waterlineActive="true"`, **20/20** rapid interleaved drags + taps PASS (`0` snap-backs, `0` console errors), copy removals confirmed (`targetParagraphPresent=false`, `langSubtitlePresent=false`).
  - `npm run format:check`, `npm run typecheck`, `npm run lint`: **PASS** (`0` errors, `0` warnings).
  - `node scripts/verify-palettes-contrast.mjs`: **810/810 WCAG 2.1 AA/AAA + tonal-hierarchy pairs PASS** (`414/414` `themes.css` + `396/396` `profesional.css`).
  - `npm test` (Vitest): **53/53 files, 395/395 tests PASS**.
  - `node e2e/run-e2e.mjs --tier=1..4 --skip-build`: **100/100 E2E cases PASS (0 failed)** — Tier 1 `42/42`, Tier 2 `40/40`, Tier 3 `12/12`, Tier 4 `6/6`.
  - Native Pre-Deploy Binaries: **3/3 PASS** (`android-debug.apk`, `windows-portable.exe`, `windows-setup.exe` verified identical SHA-256 across `Pre-Deploy (Testing)` and `.local-builds/v1.3.1-pra-ui-ux.6/`).

---

### `v1.3.1-pra-ui-ux.7` — Settings & AMOLED Cleanup, Desktop Sidebar Liquid Glass Waterline, Live-Dynamic Drag-to-Switch & Android 60-120 FPS Perf

- **Status:** Built, Stress-Audited & Verified (`2026-12-09`, branch `UI/UX`, commits `5a599f4`, `72dc0dc`, `631ff27`, `74d1238`, `868bb82`)
- **Local Build Output:**
  - Web PWA: `.local-builds/v1.3.1-pra-ui-ux.7/dist-web` (33 files, `6,784.3 KB`; CSS `209.62 KB`)
  - Native WebView (Capacitor/Tauri assets): `.local-builds/v1.3.1-pra-ui-ux.7/dist-native` (30 files, `6,766.9 KB`; zero `sw.js`)
  - Manifest: `.local-builds/v1.3.1-pra-ui-ux.7/build-manifest.json`
  - Android Capacitor Sync: `npx cap sync android` synced `dist-native` into `android/app/src/main/assets/public` (`@capacitor/filesystem@8.1.5`, `@capacitor/haptics@8.0.2`, `@capacitor/share@8.0.3`).
  - **Android Debug APK (`OpenFormu-v1.3.1-pra-ui-ux.7-android-debug.apk`):** Built from `868bb82` via `.\gradlew.bat assembleDebug --no-daemon` (`BUILD SUCCESSFUL`, exit `0`, zero `android/local.properties` left behind).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.7-android-debug.apk`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.7/OpenFormu-v1.3.1-pra-ui-ux.7-android-debug.apk`
    - Size: `8,420,506` bytes (`~8.03 MiB`)
    - SHA-256 (verified identical in both folders): `EE94C3E4CD7519AFB1206950C05D885A7C7AABA5B661F09305F6A39758837FA5`
    - Verification: `apksigner verify` + `aapt2 dump badging` PASS (`io.github.widyatamax.openformu` v`1.3.1`, `versionCode=16`, `targetSdk=36`, `INTERNET` + `VIBRATE`).
  - **Windows x64 Portable EXE (`OpenFormu-v1.3.1-pra-ui-ux.7-windows-portable.exe`):** Built from `868bb82` via offline `tauri build --target x86_64-pc-windows-msvc --bundles nsis` with `lld-link` / `clang-cl` / `llvm-rc` / `xwin` (exit `0`).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.7-windows-portable.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.7/OpenFormu-v1.3.1-pra-ui-ux.7-windows-portable.exe`
    - Size: `13,611,008` bytes (`~12.98 MiB`)
    - SHA-256 (verified identical in both folders): `04907A6A76E45E47159CE7F994A36D3C2AFE31D5D66C596EF42F0120C4CF32B5`
    - Verification: 3-second local Windows WebView2 runtime smoke test (isolated user data folder) passed (`AliveAfter3s=True`, `WorkingSetMiB=48.3`, exited cleanly on stop).
  - **Windows x64 NSIS Setup EXE (`OpenFormu-v1.3.1-pra-ui-ux.7-windows-setup.exe`):**
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.7-windows-setup.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.7/OpenFormu-v1.3.1-pra-ui-ux.7-windows-setup.exe`
    - Size: `4,529,491` bytes (`~4.32 MiB`)
    - SHA-256 (verified identical in both folders): `351CEF9A6EB0EF23BE5A4D97A69B45B8566AD1ED39DF4EEB5D439D1EE9FF7E3A`
  - **Pre-Deploy Hygiene:** Replaced all stale `v1.3.1-pra-ui-ux.5` and `v1.3.1-pra-ui-ux.6` binaries in `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\` with verified `v1.3.1-pra-ui-ux.7` binaries (0 locked files remained) while preserving `.local-builds/v1.3.1-pra-ui-ux.6/` archive.
- **Changes (`5a599f4`, `72dc0dc`, `631ff27`, `74d1238`, `868bb82` — 0 solver/data changes):**
  - **Settings & AMOLED Cleanup (`5a599f4`):**
    - Removed `6 Palet × Terang / Gelap · <Palette> (<Mode>)` subtitle in `ThemeSwitcherMenu.tsx` and pruned dead dynamic pattern + `localizeModeWord` in `src/i18n/dynamic-patterns.ts`.
    - Completely removed `Android OLED Hitam Pekat (#000000)` / AMOLED mode (`amoledPureBlack`, `setAmoledPureBlack`, `data-amoled`) across `SettingsPage.tsx`, `ThemeSwitcherMenu.tsx`, `use-theme.ts`, `pwa-theme-sync.ts`, `android-theme-bridge.ts`, `themes.css`, `profesional.css`, `neumorphism-shadows.css`, `mobile-adaptive.css`, `FormulationCharts.tsx`, `src/types/index.ts`, `src/utils/validators.ts`, `index.html` (legacy `amoledPureBlack` safely ignored on load; stale `data-amoled` stripped on boot), all 6 locale JSONs (`de`, `es`, `fr`, `ja`, `ko`, `zh-CN`), and contrast/Vitest/E2E suites.
    - Shortened `"Singkatan Nama Nutrien (PK, EM, LK, SK)"` -> `"Singkatan Nama Nutrien"` / `"Nutrient Name Abbreviations"` across UI, aria-labels, and all 6 locale JSONs (badge `Disingkat (Default)` & switch behavior intact).
  - **Desktop Sidebar Liquid Glass, Live-Dynamic Drag-to-Switch & Android 60-120 FPS Perf (`72dc0dc`, `631ff27`):**
    - Added vertical `LiquidGlassWaterline` (`orientation="vertical"`, `forceDarkSurface`) + `.liquid-sidebar-lens` on `DesktopSidebar.tsx` with `--color-primary` translucent tint, top specular rim, velocity-reactive Y stretch/squash, vertical satellite droplets, arrival ripples, and vertical click + press-hold-drag live panel switching (Mode `biasa` matte sliding indicator; Mode `profesional` flat crisp indicator; Visual Effects OFF / reduced-motion settles instantly).
    - Upgraded `use-nav-pill-drag.ts` with `orientation` (`horizontal`/`vertical`), 4.5px deadzone from anywhere on track, and `onHoverSlotChange(slotIndex)` firing immediately on >50% slot crossing: dragging across Formulasi/Bahan/Resep switches panels LIVE while pointer is still down (0 snap-back) + `hapticSelection()`; slot 3 (`Menu`) highlights on hover and opens drawer on release.
    - Android 60-120 FPS perf hardening (0 visual quality reduction): disabled moving `backdrop-filter` on `[data-waterline-active="true"] .liquid-nav-lens` (kept stationary subtle blur on `.liquid-nav-capsule` + CSS blur fallback when WebGL is off), removed per-scroll capsule/sticky-bar `translate3d` mutations, optimized `LiquidGlassWaterline` shader (`dp > 3.0` early-out, packed `uSatCount`/`uRipCount` bounds, coarse-pointer DPR cap `1.25` / desktop `1.5`, strictly self-stopping rAF), gated WebGL canvas mounts via `matchMedia` (`<768px` mobile vs `>=1024px` desktop, strictly 1 WebGL context per viewport), upgraded inactive keep-alive panes to `.keep-alive-pane-hidden` (`content-visibility: hidden; contain: strict; height: 0; visibility: hidden` + `inert` + `aria-hidden`) with idle pre-warming of primary tabs, added `touch-pan-y` on `<main>` & mobile workbench scroller, early-returned `use-liquid-scroll.ts` when `listeners.size === 0`, and streamlined 2-layer shadows on `.cv-auto-card` for coarse pointers.
  - **Keep-Alive Theme Snap & E2E Console Parser (`74d1238`, `868bb82`):**
    - Fixed `T1-F3-03` stale keep-alive theme color transitions (`src/theme/perf-optimizations.css`, `src/App.tsx`): tracked per-pane theme signature (`uiMode:paletteId:resolvedMode`) and set `data-theme-snap="true"` with synchronous style flush on unhide so `content-visibility: hidden` never interpolates from stale cached colors.
    - Updated `parseConsoleErrorOutput` in `e2e/lib/browser.mjs` to handle Playwright CLI's `Returning N messages for level "error"` header.
- **6x-CPU Playwright Metrics & Verification Summary (`v1.3.1-pra-ui-ux.7`):**
  - **6x-CPU Throttled Playwright Live-Drag & Desktop Sidebar (`390x844` mobile & `1440x900` desktop):**
    - **BEFORE:** Mobile `liveDuringBahan=false`, `liveDuringResep=false`, `scrollAvg=24.8ms` (`p95=50ms`); Desktop `hasSidebarTrack=false` (hidden mobile WebGL canvas mounted on desktop).
    - **AFTER:** Mobile `canvasCount=1`, `liveDuringBahan=true`, `liveDuringResep=true`, `afterReleaseRoute="recipes"`, `dragP95=49.9ms` (`avg=25.8ms` while live-switching 2 full routes), `scrollAvg=25.0ms`; Desktop `canvasCount=1`, `hasSidebarTrack=true`, `sidebarWaterlineActive="true"`, `sidebarLiveBahan=true`.
  - `npm run format:check`, `npm run typecheck`, `npm run lint`: **PASS** (`0` errors, `0` warnings).
  - `node scripts/verify-palettes-contrast.mjs`: **726/726 WCAG 2.1 AA/AAA + tonal-hierarchy pairs PASS** (`372/372` `themes.css` + `354/354` `profesional.css` across all 6 palettes × Light/Dark).
  - `npm test` (Vitest): **53/53 files, 397/397 tests PASS**.
  - `node out/stress-audit-v4.mjs`: **PASS**.
  - `node e2e/run-e2e.mjs --tier=1..4 --skip-build`: **100/100 E2E cases PASS (0 failed)** — Tier 1 `42/42`, Tier 2 `40/40`, Tier 3 `12/12`, Tier 4 `6/6`.
  - Native Pre-Deploy Binaries: **3/3 PASS** (`android-debug.apk`, `windows-portable.exe`, `windows-setup.exe` verified identical SHA-256 across `Pre-Deploy (Testing)` and `.local-builds/v1.3.1-pra-ui-ux.7/`).

---

### `v1.3.1-pra-ui-ux.8` — Internal Single-Target SK Band Solver, Android 1:1 Synced Carousel, Desktop 64px Header & Liquid Morph, Trakteer Cleanup & Zero-Compromise Database Perf

- **Status:** Built, Stress-Audited & Verified (`2026-12-13`, branch `UI/UX`, commits `c5cd5b5`, `545ae20`, `73b569d`, `73b5033`)
- **Local Build Output:**
  - Web PWA: `.local-builds/v1.3.1-pra-ui-ux.8/dist-web` (42 files, `6,823.5 KB`; entry JS `689.90 KB` / gzip `188.32 KB`, CSS `215.13 KB`)
  - Native WebView (Capacitor/Tauri assets): `.local-builds/v1.3.1-pra-ui-ux.8/dist-native` (39 files, `6,805.7 KB`; zero `sw.js`)
  - Manifest: `.local-builds/v1.3.1-pra-ui-ux.8/build-manifest.json`
  - Android Capacitor Sync: `npx cap sync android` synced `dist-native` into `android/app/src/main/assets/public` (`@capacitor/filesystem@8.1.5`, `@capacitor/haptics@8.0.2`, `@capacitor/share@8.0.3`).
  - **Android Debug APK (`OpenFormu-v1.3.1-pra-ui-ux.8-android-debug.apk`):** Built from `73b5033` via `.\gradlew.bat assembleDebug --no-daemon` (`BUILD SUCCESSFUL`, 184 tasks, exit `0`, zero `android/local.properties` created).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.8-android-debug.apk`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.8/OpenFormu-v1.3.1-pra-ui-ux.8-android-debug.apk`
    - Size: `8,092,264` bytes (`~7.72 MiB`)
    - SHA-256 (verified identical in both folders): `B5946BD1B6BCE1BE71D6EB277461BC01B111FCC2D0AB9F76FE4ADE516E18786D`
    - Verification: `apksigner verify --verbose --print-certs` (build-tools `36.0.0`) -> `Verifies` (APK Signature Scheme v2 = `true`, Signer #1 Android Debug); `aapt2 dump badging` -> `io.github.widyatamax.openformu` v`1.3.1` (`versionCode=16`, `minSdkVersion=24`, `targetSdkVersion=36`, `INTERNET` + `VIBRATE`).
  - **Windows x64 Portable EXE (`OpenFormu-v1.3.1-pra-ui-ux.8-windows-portable.exe`):** Built from `73b5033` via offline `tauri build --target x86_64-pc-windows-msvc --bundles nsis` with `lld-link` / `clang-cl` / `llvm-rc` / `xwin` (exit `0`; `src-tauri/Cargo.toml` restored & `src-tauri/Cargo.lock` deleted).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.8-windows-portable.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.8/OpenFormu-v1.3.1-pra-ui-ux.8-windows-portable.exe`
    - Size: `13,637,632` bytes (`~13.01 MiB`)
    - SHA-256 (verified identical in both folders): `3397FF5A1F95BD95D8349562512AA11C4DCFABA6E377E3CF8B554ED40442AE9B`
    - Verification: `llvm-readobj --coff-imports` confirms 24 OS-builtin Windows DLLs only (zero external DLL dependencies); 3-second isolated WebView2 runtime smoke test passed (`AliveAfter3s=True`, `WorkingSetMiB=38.0`, clean stop).
  - **Windows x64 NSIS Setup EXE (`OpenFormu-v1.3.1-pra-ui-ux.8-windows-setup.exe`):**
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.8-windows-setup.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.8/OpenFormu-v1.3.1-pra-ui-ux.8-windows-setup.exe`
    - Size: `4,554,849` bytes (`~4.34 MiB`)
    - SHA-256 (verified identical in both folders): `CF6B81B54821198C62047744E28703850464578476FE6E3B7650649C21F614FD`
  - **Pre-Deploy Hygiene:** Replaced all 3 stale `v1.3.1-pra-ui-ux.7` binaries in `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\` with verified `v1.3.1-pra-ui-ux.8` binaries (0 locked files remained) while preserving `.local-builds/v1.3.1-pra-ui-ux.7/` archive.
- **Changes (`c5cd5b5`, `545ae20`, `73b569d`, `73b5033`):**
  - **Internal Single-Target Crude Fiber (SK / `cf`) Optimization (`c5cd5b5` — strictly hidden in solver, zero UI/CSS/i18n strings):**
    - Added `src/solver/singleTargetFiberBand.ts` defining piecewise-linear convex LP soft bands strictly guarded to `singleTargetMode && nutrientId === "cf" && isUpperOnly && target > 0`: **Unggas (Poultry)** `83%–93%` primary (`0` penalty), `>93%–97%` upper medium tolerance (lighter penalty), `<83%` or `>97%` high penalty; **Ruminansia (Ruminants)** `88%–98%` primary (`0` penalty), `<88%` or `>98%` high penalty; graceful `null` fallback for other species (swine/fish/rabbit).
    - Wired soft LP slack/surplus rows in `src/solver/buildModel.ts` across all strategies (Modes 1–5) while preserving hard upper cap (`<= T` or `<= 1.025*T` elastic), excluding soft band rows from IIS (`src/solver/iis.ts`), evaluating 1-stage & 2-stage band rows in `src/solver/ingredientAdvisor.ts`, and recognizing ruminant `>= 88%` SK as `"met"` in `src/solver/modelHelpers.ts`. Min–Max (Range) mode and all non-SK nutrients remain mathematically identical.
    - Added 14 new unit + live HiGHS integration tests in `tests/solver-single-target-sk.test.ts` (and updated `tests/solver-single-target-advisor.test.ts`).
  - **Zero-Compromise Database Performance Engineering & Zero-CLS GPU Virtualizer (`545ae20`, `73b5033`):**
    - Unified 7 simultaneously mounted Feed-Class tables + 7 nested 360px scrollboxes into a single `UnifiedFeedDatabaseTable` (`src/components/database/VirtualizedFeedClassTable.tsx`) using `@tanstack/react-virtual` over flattened `[header | empty | ingredient]` rows with exact fixed heights (`56px`/`72px`/`64px`/`68px`), GPU `position: absolute; transform: translate3d(0, y, 0)` positioning (eliminating `topPad`/`bottomPad` table spacer layout shifts to `CLS = 0.0000`), 32-slot DOM recycling, `startTransition` concurrent scroll commits, velocity-adaptive fling coalescing, and full ARIA table semantics.
    - Decomposed `IngredientLibraryPage.tsx` (1,199 -> ~360 lines) into memoized `DatabaseClassTabsBar.tsx`, `DatabaseColumnControls.tsx` (with `min-w-11 md:min-w-0` fixing 42px CJK mobile touch targets), `ingredientIndexCache.ts` (`WeakMap` pre-index & O(1) empty-query groups), and `formatCache.ts` (cached `Intl.NumberFormat` + `WeakMap` formatted-cell cache); virtualized `RequirementLibraryPage.tsx` (>24 items) & `SavedRecipesPage.tsx` (>20 items); upgraded `AllIngredientsCatalogTable.tsx` & memoized `AddEditIngredientModal.tsx`.
    - Added Vite `manualChunks` code-splitting (`vite.config.ts`) cutting initial entry JS from `1,916.03 KB` to `689.90 KB` (`-64.0%`).
  - **Android 1:1 Synced Horizontal Carousel, Desktop Dynamic Liquid Height Morph, Flush 64px Header Alignment & Trakteer Cleanup (`73b569d`):**
    - Removed `"Traktir cendol kreator"` / `"Treat creator to cendol"` subtitle from `TrakteerSupportButton.tsx`, neutralized tooltip copy, cleaned dead locale keys across all 6 JSONs (`de`, `es`, `fr`, `ja`, `ko`, `zh-CN`), and updated `TRAKTEER_FALLBACK_URL` / `DEFAULT_SUPPORT_REDIRECT_URL` / `public/support.html` / `public/catalog/manifest.json` to **`https://trakteer.id/reza_widyatamax`** (with stale localStorage migration guard in `src/storage/catalogSync.ts`).
    - Refactored `< 768px` primary tabs (`formulation`, `ingredients`, `recipes`) into a keep-alive horizontal sliding carousel (`src/App.tsx`, `src/components/layout/AppShell.tsx`, `src/components/layout/MobileBottomNav.tsx`, `src/hooks/use-nav-pill-drag.ts`, `src/index.css`) with zero-setState bidirectional 1:1 sync (`MobileCarouselSyncBus` + `useMobileCarouselSwipe`, `touch-action: pan-y`, skips inputs/selects/textareas/`[data-swipe-ignore]`/horizontally-scrollable tables, `>30%` threshold or fast flick velocity, synchronized damped spring on both carousel track & Liquid Glass pill + Waterline droplet, `startTransition` commit, independent scroll per pane, Menu drawer & overflow routes intact).
    - Added continuous `interpolateNavPillSize` + GPU `scaleY` / `sizeSpringRef` height morphing in `use-nav-pill-drag.ts` & `LiquidGlassWaterline.tsx` so Desktop sidebar Liquid Glass pill morphs smoothly between `Formulasi Ransum` (`60px`) and `Database Bahan` (`40px`) with zero button resizing and zero abrupt jump.
    - Aligned Desktop main `<header data-app-header="true">` (`lg:h-[64px] lg:min-h-[64px]`) flush with `DesktopSidebar` `h-[64px]` (`0.00px` diff across `Enhance`, `Standar`, and `Profesional`) without shrinking the `36x36` logo or `19px` `OpenFormu` text.
- **6x-CPU Playwright Metrics & Verification Summary (`v1.3.1-pra-ui-ux.8` on `73b5033`):**
  - **BEFORE vs AFTER Database & Bundle:** Initial entry JS `1,916.03 KB -> 689.90 KB` (`-64.0%`); Mobile Database `paneNodes` `1,874 -> 783` (`-58.2%`), total App DOM `2,843 -> 1,764` (`-38.0%`), mounted tables `7 -> 1` (`-85.7%`), nested vertical scrollers `7 -> 0` (`-100%`), mounted rows `52 -> 20` (`-61.5%`), mounted cells `653 -> 229` (`-64.9%`), 6x-CPU DB open max Long Task `141 ms -> 66 ms` (`-53.2%`), 5x tab-switch JS Heap delta `+3.05 MB -> +0.38 MB`, Mobile/Desktop DB scroll CLS `0.0000` (`shiftCount: 0`).
  - **6x-CPU Mobile Carousel & Desktop Alignment (`390x844` & `1440x900`):** Content 40% left swipe moved BOTH carousel (`trackTx: -148px`) & bottom pill (`pillTx: 37.95px`, `willChange: "transform"`) 1:1 -> released -> settled on `ingredients` (`-390px` / `93px`, `willChange: ""`, 0 blink); bottom-bar drag `ingredients -> recipes` moved BOTH (`-590.48px` / `138.83px`) -> settled on `recipes` (`-780px` / `182px`); Menu sheet opened cleanly with `href="https://trakteer.id/reza_widyatamax"` & zero `"cendol"`; Desktop header/sidebar divider `diffPx === 0` (`64px === 64px`) across `Enhance`, `Standar`, and `Profesional` with `36x36` logo; sidebar pill height morphed smoothly `60 -> 59.77 -> 57.10 -> 51.83 -> 49.55 -> ... -> 40` and back `40 -> 44.52 -> 50.02 -> 54.46 -> ... -> 60`; 0 console errors.
  - `npm run format:check`, `npm run typecheck`, `npm run lint`: **PASS** (`0` errors, `0` warnings).
  - `node scripts/verify-palettes-contrast.mjs`: **726/726 WCAG 2.1 AA/AAA + tonal-hierarchy pairs PASS** (`372/372` `themes.css` + `354/354` `profesional.css`).
  - `npm test` (Vitest): **54/54 files, 415/415 tests PASS** (including 14 new Single-Target SK tests & updated carousel/Trakteer tests).
  - `node out/stress-audit-v4.mjs`: **PASS** (`CLS: 0` Mobile+Desktop DB, `0` CJK touch target violations across all 8 languages, `0` pure-white violations, `0` console errors, DOM delta `0` across rapid tab cycles).
  - `node e2e/run-e2e.mjs --tier=1..4 --skip-build`: **100/100 E2E cases PASS (0 failed)** — Tier 1 `42/42`, Tier 2 `40/40`, Tier 3 `12/12`, Tier 4 `6/6`.
  - Native Pre-Deploy Binaries: **3/3 PASS** (`android-debug.apk`, `windows-portable.exe`, `windows-setup.exe` verified identical SHA-256 across `Pre-Deploy (Testing)` and `.local-builds/v1.3.1-pra-ui-ux.8/`).

---

### `v1.3.1-pra-ui-ux.9` — Single-Target SK Band Activation for Enriched Ruminant Presets & Modes 1–5 Penalty Calibration

- **Status:** Built, Audited & Verified (`2026-12-13`, branch `UI/UX`, commits `511342d`, `19219cf`)
- **Local Build Output:**
  - Web PWA: `.local-builds/v1.3.1-pra-ui-ux.9/dist-web` (42 files, `6,824.9 KB`; entry JS `691.25 KB` / gzip `188.63 KB`, CSS `215.13 KB`)
  - Native WebView (Capacitor/Tauri assets): `.local-builds/v1.3.1-pra-ui-ux.9/dist-native` (39 files, `6,807.1 KB`; zero `sw.js`)
  - Manifest: `.local-builds/v1.3.1-pra-ui-ux.9/build-manifest.json`
  - Android Capacitor Sync: `npx cap sync android` synced `dist-native` into `android/app/src/main/assets/public` (`@capacitor/filesystem@8.1.5`, `@capacitor/haptics@8.0.2`, `@capacitor/share@8.0.3`).
  - **Android Debug APK (`OpenFormu-v1.3.1-pra-ui-ux.9-android-debug.apk`):** Built from `19219cf` via `.\gradlew.bat assembleDebug --no-daemon` (`BUILD SUCCESSFUL`, 184 tasks, exit `0`, zero `android/local.properties` created).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.9-android-debug.apk`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.9/OpenFormu-v1.3.1-pra-ui-ux.9-android-debug.apk`
    - Size: `8,128,224` bytes (`~7.75 MiB`)
    - SHA-256 (verified identical in both folders): `6B607FD913CDAC5A0F29A8B16806147B609A334AAC66E6A011D9EE62BB893A40`
    - Verification: `apksigner verify --verbose --print-certs` (build-tools `36.0.0`) -> `Verifies` (APK Signature Scheme v2 = `true`, Signer #1 Android Debug); `aapt2 dump badging` -> `io.github.widyatamax.openformu` v`1.3.1` (`versionCode=16`, `minSdkVersion=24`, `targetSdkVersion=36`, `INTERNET` + `VIBRATE`).
  - **Windows x64 Portable EXE (`OpenFormu-v1.3.1-pra-ui-ux.9-windows-portable.exe`):** Built from `19219cf` via offline `tauri build --target x86_64-pc-windows-msvc --bundles nsis` with `lld-link` / `clang-cl` / `llvm-rc` / `xwin` (exit `0`; `src-tauri/Cargo.toml` restored & `src-tauri/Cargo.lock` deleted).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.9-windows-portable.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.9/OpenFormu-v1.3.1-pra-ui-ux.9-windows-portable.exe`
    - Size: `13,638,144` bytes (`~13.01 MiB`)
    - SHA-256 (verified identical in both folders): `9EAA8F8E623CE5C3D32ADB15A0AC32F9D347E50C87CD1BF246D0D3CFF6C0D94E`
    - Verification: `llvm-readobj --coff-imports` confirms 24 OS-builtin Windows DLLs only (zero external DLL dependencies); 3-second isolated WebView2 runtime smoke test passed (`AliveAfter3s=True`, `WorkingSetMiB=38.8`, clean stop).
  - **Windows x64 NSIS Setup EXE (`OpenFormu-v1.3.1-pra-ui-ux.9-windows-setup.exe`):**
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.9-windows-setup.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.9/OpenFormu-v1.3.1-pra-ui-ux.9-windows-setup.exe`
    - Size: `4,553,166` bytes (`~4.34 MiB`)
    - SHA-256 (verified identical in both folders): `45A83AEA6A5AC04A1EF5BACE80AC9927A6B2F0EC067AB7C46124A7ECC677D8E5`
  - **Pre-Deploy Hygiene:** Replaced all 3 stale `v1.3.1-pra-ui-ux.8` binaries in `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\` with verified `v1.3.1-pra-ui-ux.9` binaries (0 locked files remained) while preserving `.local-builds/v1.3.1-pra-ui-ux.8/` archive.
- **Changes (`511342d`, `19219cf` — 100% hidden in `src/solver/**` + solver tests; 0 UI/CSS/i18n/data changes):**
  - **Enriched Ruminant Single-Target SK (`cf`) Band Activation (`511342d`):**
    - Updated `computeSingleTargetFiberBand` (`src/solver/singleTargetFiberBand.ts`) so ruminant species always activate the `88%–98%` SK soft band in Single-Target Mode even when `constraint.min` is defined on enriched TMR presets (`beef-fattening`, `kearl-beef-300-100`, `kearl-goat-20-075`, `kearl-sheep-25-100`).
    - Extended `resolveEffectiveConstraintBounds(constraint, singleTargetMode, species?)` across `buildModel`, `parseResult`, `precheck`, `solveFormulation`, `criticalStepping`, `iis`, and `ingredientAdvisor` so ruminant Single-Target `cf` never locks a hard `min >= 100% T` floor while preserving the upper safety cap (`<= max ?? T`).
    - Kept `buildModel` Chebyshev (`Mode 5`) one-sided for `P3–P5` whenever `chebFiberBand` is active, aligned `evaluateNutrientTargetStatus` (`[0.88*T, T]` + tolerance = `met`) and `ingredientAdvisor` soft gap/guard logic with the active fiber band, and kept Min–Max mode & all non-SK nutrients strictly untouched.
  - **Modes 1–5 Penalty Calibration & Ca/P Mineral Preservation (`511342d`, `19219cf`):**
    - Removed `posCoeff` double-counting in `src/solver/buildModel.ts` whenever `fiberBand !== null`.
    - Calibrated poultry weights (`25.0x` high / `2.5x` medium for Modes 1–4; `15.0` / `1.5` for Mode 5 Chebyshev — exact 10× separation) and ruminant weights (`underHigh = 15.0x`, `overHigh = 2.5x` for Modes 1–4; `5.0` for Mode 5 Chebyshev) so SK reliably enters the target band across Modes 1–5 while staying orders of magnitude below Big-M elastic penalties (`>= 50,000`) and preserving `Ca`/`P` = `met` on tight mineral-balance presets (verified via `tests/cattle-calc-audit-fixes.test.ts` Kearl 400kg 10L & 450kg 2L dairy).

#### Real-Preset Before vs After SK Comparison (Single-Target Mode, Modes 1–5, all `status: optimal`, `cf.status: met`)

| Preset / Pool (Target `T`)                                              | Species          | BEFORE (`pra-ui-ux.8`)                   | AFTER (`pra-ui-ux.9`)                                                |
| ----------------------------------------------------------------------- | ---------------- | ---------------------------------------- | -------------------------------------------------------------------- |
| `sni-8173-3-2015` Broiler Finisher default (`T = 6%`)                   | Poultry          | M1–M4 `4.00%`, M5 `3.06%`                | M1–M5 **`4.35%`** (`72.6%`, hard-feasible ceiling w/ EM=3100, CP=19) |
| `sni-8173-3-2015` + BIS (`T = 6%`)                                      | Poultry          | M1–M2 `4.56%`, M3–M4 `4.59%`, M5 `3.08%` | M1–M5 **`4.59%`** (`4.98%` = `83.0%` w/ CPO max 8%; Starter `83.0%`) |
| `layer-peak` default (`T = 6%`)                                         | Poultry          | M1/M4 `4.40%`, M2–M3 `3.65%`, M5 `3.26%` | M1–M5 **`4.66%`** (EM=2780, CP=18.0 hard-feasible)                   |
| `layer-peak` + BIS (`T = 6%`)                                           | Poultry          | M1–M4 `4.80%`, M5 `3.32%`                | M1–M5 **`4.98%`** (`83.0%` exact w/ BIS max 18%)                     |
| `sni-3148-2` / `sni-3148-1` / `sni-8819` (`T = 14%`)                    | Beef/Dairy/Goat  | M1–M4 `13.72%`, M5 `14.00%` (`100%`)     | M1–M5 **`13.72%`** (`98.0%`)                                         |
| `beef-fattening` & `kearl-beef-300-100` (`T = 18%`, ranged `[min,max]`) | `cattle_beef`    | `hasBand=false`; M1–M5 `18.00%–18.22%`   | `hasBand=true`; M1–M5 **`17.64%`** (`98.0%`)                         |
| `kearl-goat-20-075` & `kearl-sheep-25-100` (`T = 20%`, ranged)          | `goat` / `sheep` | `hasBand=false`; M1–M5 `20.00%`          | `hasBand=true`; M1–M5 **`19.60%`** (`98.0%`)                         |

- **Verification Summary (`v1.3.1-pra-ui-ux.9` on `19219cf`):**
  - `npm run format:check`, `npm run typecheck`, `npm run lint`, `npm run build`: **PASS** (`0` errors, `0` warnings).
  - `npm test` (Vitest full suite): **54/54 files, 418/418 tests PASS** (`tests/solver-single-target-sk.test.ts` `17/17`, `tests/cattle-calc-audit-fixes.test.ts` `14/14`, `tests/session-persistence-recalc.test.ts` `6/6` standalone).
  - `node e2e/run-e2e.mjs --tier=1..4 --skip-build`: **100/100 E2E cases PASS (0 failed)** — Tier 1 `42/42`, Tier 2 `40/40`, Tier 3 `12/12`, Tier 4 `6/6`.
  - Native Pre-Deploy Binaries: **3/3 PASS** (`android-debug.apk`, `windows-portable.exe`, `windows-setup.exe` verified byte-for-byte identical SHA-256 across `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\` and `.local-builds/v1.3.1-pra-ui-ux.9/`).

---

### `v1.3.1-pra-ui-ux.10` — Android WebView Hold-and-Slide Bottom Nav & Carousel Touch Fix (Zero Cancellation / Zero Snap-Back)

- **Status:** Built, Audited & Verified (`2026-12-13`, branch `UI/UX`, commit `f64abc3`)
- **Local Build Output:**
  - Web PWA: `.local-builds/v1.3.1-pra-ui-ux.10/dist-web` (42 files, `6,825.8 KB`; entry JS `691.69 KB` / gzip `188.74 KB`, CSS `215.60 KB`)
  - Native WebView (Capacitor/Tauri assets): `.local-builds/v1.3.1-pra-ui-ux.10/dist-native` (39 files, `6,808.0 KB`; zero `sw.js`)
  - Manifest: `.local-builds/v1.3.1-pra-ui-ux.10/build-manifest.json`
  - Android Capacitor Sync: `npx cap sync android` synced `dist-native` into `android/app/src/main/assets/public` (`@capacitor/filesystem@8.1.5`, `@capacitor/haptics@8.0.2`, `@capacitor/share@8.0.3`).
  - **Android Debug APK (`OpenFormu-v1.3.1-pra-ui-ux.10-android-debug.apk`):** Built from `f64abc3` via `.\gradlew.bat assembleDebug --no-daemon` (`BUILD SUCCESSFUL` in 30s, 184 tasks, exit `0`, zero `android/local.properties` created).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.10-android-debug.apk`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.10/OpenFormu-v1.3.1-pra-ui-ux.10-android-debug.apk`
    - Size: `8,128,224` bytes (`~7.75 MiB`)
    - SHA-256 (verified identical in both folders): `E79098FD12CF2F12C362FA417F20F0045A272069D8E2713400A826E0F0E8F952`
    - Verification: `apksigner verify --verbose` (build-tools `36.0.0`) -> `Verifies` (APK Signature Scheme v2 = `true`, 1 signer); `aapt2 dump badging` -> `io.github.widyatamax.openformu` v`1.3.1` (`versionCode=16`, `minSdkVersion=24`, `targetSdkVersion=36`).
  - **Windows x64 Portable EXE (`OpenFormu-v1.3.1-pra-ui-ux.10-windows-portable.exe`):** Built from `f64abc3` via offline `tauri build --target x86_64-pc-windows-msvc --bundles nsis` with `lld-link` / `clang-cl` / `llvm-rc` / `xwin` (exit `0`; `src-tauri/Cargo.toml` restored & untracked `src-tauri/Cargo.lock` deleted).
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.10-windows-portable.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.10/OpenFormu-v1.3.1-pra-ui-ux.10-windows-portable.exe`
    - Size: `13,638,144` bytes (`~13.01 MiB`)
    - SHA-256 (verified identical in both folders): `647EFD4DD28407BDADF3EB8318A932077190B8C667E394690628BEC056987955`
    - Verification: 3-second isolated WebView2 runtime smoke test passed (`PORTABLE_SMOKE_ALIVE_3S=True`, clean stop).
  - **Windows x64 NSIS Setup EXE (`OpenFormu-v1.3.1-pra-ui-ux.10-windows-setup.exe`):**
    - Pre-Deploy path: `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\OpenFormu-v1.3.1-pra-ui-ux.10-windows-setup.exe`
    - Local build path: `.local-builds/v1.3.1-pra-ui-ux.10/OpenFormu-v1.3.1-pra-ui-ux.10-windows-setup.exe`
    - Size: `4,554,295` bytes (`~4.34 MiB`)
    - SHA-256 (verified identical in both folders): `9361836AF330CA1B5C80330DE752B23083F8AEDBD3559F40B6F7313ADB2BCFA9`
  - **Pre-Deploy Hygiene:** Replaced all 3 stale `v1.3.1-pra-ui-ux.9` binaries in `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\` with verified `v1.3.1-pra-ui-ux.10` binaries (0 locked files remained) while preserving `.local-builds/v1.3.1-pra-ui-ux.9/` archive.
- **Root Cause & Changes (`f64abc3` — 100% Liquid Glass / Nimbus Waterline visual quality preserved; 0 solver/nutrition changes):**
  - **Eliminated Android WebView Bubbling `lostpointercapture` Cancellation (`src/hooks/use-nav-pill-drag.ts`):**
    - On real Android Chromium WebView touch, `pointerdown` on a child `<button>` grants implicit pointer capture to `<button>`; calling `track.setPointerCapture()` on drag engage fired `lostpointercapture` on `<button>`, which bubbled to `track` and invoked `finishPointer(..., true)` on frame 1 (snapping the pill harshly back).
    - Removed `lostpointercapture` cancel handlers in BOTH `useNavPillDrag` and `useMobileCarouselSwipe`, skipped `setPointerCapture` for `pointerType === "touch"`, and moved active `pointermove` / `pointerup` / `pointercancel` tracking to dynamic `window` listeners attached on `pointerdown` and torn down on finish/unmount so thumb drift outside the 48px capsule never drops events.
  - **Long-Press Touch Shielding & Ghost Click Suppression (`src/hooks/use-nav-pill-drag.ts`, `src/index.css`):**
    - Added non-passive `touchmove` (`preventDefault()` while session active), `contextmenu`, and `dragstart` guards on the nav track plus CSS `touch-action: none; user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent;` on `[data-nav-track="true"]` and its child buttons so holding 400–2000ms before sliding never triggers Android long-press menus or `pointercancel`.
    - Upgraded ghost-click suppression from `80ms` to `500ms` monotonic timestamp (`suppressClickUntilRef`) so delayed Android synthetic `click` events after drag release can never snap the active tab back.
    - On `pointercancel`, resolved the destination slot from actual visual pill/carousel position (`velocity = 0`) instead of harshly reverting to `activeSlotIndex`; fixed `pendingCommitRef` cleanup in `useEffect([activeSlotIndex])` & `settleExternalSlot`.
  - **Zero Mid-Drag React Stalls & Live DOM Tab Highlighting (`src/components/layout/MobileBottomNav.tsx`, `src/index.css`):**
    - Replaced mid-drag `commitRouteOnce` calls with zero-rerender DOM `data-drag-hover="true"` highlighting across `slotBtnRefs` (`0..3`) while the 3-panel carousel glides 1:1 via GPU `translate3d`, committing the route once cleanly via `startTransition` on release.
    - Disabled child button `active:scale` jitter during `[data-dragging="true"]` and added `touch-none select-none draggable={false}` on all 4 bottom nav buttons.
  - **Expanded Unit & Real-Touch Android CDP Tests (`tests/ui/ui-enhancer-and-trakteer.test.tsx`):**
    - Added unit assertions for child `<button>` bubbling `lostpointercapture`, thumb drift above capsule (`clientY: 10`), trailing delayed synthetic ghost `click`, and `pointercancel` recovery past 50%.
- **Verification Summary (`v1.3.1-pra-ui-ux.10` on `f64abc3`):**
  - **Real Chromium Touch CDP Suite (`hasTouch: true`, Pixel 7 Android UA, `Input.dispatchTouchEvent`):** **11/11 PASS (`consoleErrors: 0`)**:
    - `T1` Hold 500ms + slide Formulasi -> Bahan (`midDragging: true`, `midCarouselTx: -237`, `finalRoute: "ingredients"`).
    - `T2` Slide with thumb drifting outside 48px capsule -> Resep (`midDragging: true`, `finalRoute: "recipes"`).
    - `T3` Hold + slide to Menu slot -> opens drawer & preserves `recipes` route.
    - `T4` Full sweep Resep -> Formulasi.
    - `T5` Main content area real-touch swipe (`midCarouselTx: -136`, `ingredients <-> formulation`).
    - `T6` Real-touch tap navigation (`3/3 PASS`).
    - `T7` 15x rapid interleaved hold+slide & tap stress (`15/15 PASS`).
    - `T8` Change-of-mind slide (drag right then back left).
    - `T9` Diagonal vertical scroll on Database (zero swipe hijack).
    - `T10` Slide from overflow `Settings` route directly to `Bahan`.
    - `T11` Hold+slide across all 3 UI modes (`biasa`, `profesional`, `enhanced` — `3/3 PASS`).
  - `npm run format:check`, `npm run typecheck`, `npm run lint`, `npm run build`: **PASS** (`0` errors, `0` warnings).
  - `node scripts/verify-palettes-contrast.mjs`: **726/726 WCAG 2.1 AA/AAA pairs PASS** (`372/372` `themes.css` + `354/354` `profesional.css`).
  - `npm test` (Vitest full suite): **54/54 files, 418/418 tests PASS** (0 failures).
  - `node e2e/run-e2e.mjs --tier=1..4 --skip-build`: **100/100 E2E cases PASS (0 failed)** — Tier 1 `42/42`, Tier 2 `40/40`, Tier 3 `12/12`, Tier 4 `6/6`.
  - `node out/stress-audit-v4.mjs`: **PASS** (`CLS: 0` Mobile+Desktop, `bottomNavScrub: ok`, DOM delta `0` across rapid tab cycles, `0` overflow across 8 languages, `0` console errors).
  - Native Pre-Deploy Binaries: **3/3 PASS** (`android-debug.apk`, `windows-portable.exe`, `windows-setup.exe` verified byte-for-byte identical SHA-256 across `R:\PROJECT\Softwate\OpenFormu\releases\Pre-Deploy (Testing)\` and `.local-builds/v1.3.1-pra-ui-ux.10/`).
