#!/usr/bin/env node
/**
 * OpenFormu UI/UX & Performance Profiler (Playwright CLI)
 * Measures BEFORE / AFTER metrics at Mobile (390x844), Tablet (768x1024), and Desktop (1440x900).
 *
 * Usage:
 *   node scripts/profile-ui.mjs --label=before [--skip-build] [--port=4182]
 *   node scripts/profile-ui.mjs --label=after  [--skip-build] [--port=4182]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closeAllActiveSessions, createBrowserSession } from "../e2e/lib/browser.mjs";
import { ensureBuild, startPreviewServer } from "../e2e/lib/server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function parseArgs(argv) {
  let label = "before";
  let skipBuild = false;
  let port = 4182;
  for (const arg of argv) {
    if (arg.startsWith("--label=")) label = arg.slice("--label=".length).trim() || "before";
    else if (arg === "--skip-build") skipBuild = true;
    else if (arg.startsWith("--port=")) {
      const p = Number.parseInt(arg.slice("--port=".length), 10);
      if (Number.isInteger(p) && p > 0) port = p;
    }
  }
  return { label, skipBuild, port };
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  const outDir = path.join(rootDir, "out", "phase1-audit");
  fs.mkdirSync(outDir, { recursive: true });

  console.log(`[profile-ui] label=${opts.label} skipBuild=${opts.skipBuild} port=${opts.port}`);
  await ensureBuild({ rootDir, skipBuild: opts.skipBuild, quiet: false });

  const server = await startPreviewServer({ rootDir, port: opts.port });
  let session = null;

  try {
    session = await createBrowserSession({
      baseUrl: server.url,
      sessionPrefix: `openformu-prof-${opts.label}`,
    });

    const report = {
      label: opts.label,
      timestamp: new Date().toISOString(),
      viewports: {},
    };

    // =========================================================================
    // 1. MOBILE PORTRAIT (390x844) — Enhanced, Biasa, and Profesional/Anti-Slop
    // =========================================================================
    await session.resetToFreshApp({
      viewport: { width: 390, height: 844 },
      colorScheme: "light",
    });

    const mobileMetrics = await session.runScript(
      async (page, arg, H) => {
        const result = {
          viewport: { width: 390, height: 844 },
          routes: {},
          mobileFormulationScroll: null,
          mobileDbScroll: null,
          tabSwitchLatencyMs: {},
          inputLatencyMs: null,
          touchTargetsByMode: {},
        };

        // Helper to measure scroll performance & CLS inside a scroll container
        async function profileScrollContainer(
          selectorFnStr,
          steps = 28,
          deltaPerStep = 95,
          bounceThreshold = false,
        ) {
          return await page.evaluate(
            async ({ fnStr, stepsCount, stepPx, doBounce }) => {
              const findContainer = new Function("return (" + fnStr + ")()")();
              const target = findContainer || document.scrollingElement || document.documentElement;
              const isDoc = target === document.documentElement || target === document.body;

              const getTop = () => (isDoc ? window.scrollY : target.scrollTop);
              const setTop = (y) => {
                if (isDoc) window.scrollTo(0, y);
                else target.scrollTop = y;
              };

              let cls = 0;
              let shiftCount = 0;
              let observer = null;
              try {
                observer = new PerformanceObserver((list) => {
                  for (const entry of list.getEntries()) {
                    if (!entry.hadRecentInput) {
                      cls += entry.value;
                      shiftCount += 1;
                    }
                  }
                });
                observer.observe({ type: "layout-shift", buffered: false });
              } catch {
                // LayoutShift API may be unavailable
              }

              // Track sticky top bar height mutations during scroll
              const stickyEl =
                document.querySelector("main .sticky.top-0") ||
                document.querySelector(".sticky.top-0");
              const stickyHeights = [];
              const recordSticky = () => {
                if (stickyEl) {
                  stickyHeights.push(Math.round(stickyEl.getBoundingClientRect().height * 10) / 10);
                }
              };

              setTop(0);
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              recordSticky();

              const frameDeltas = [];
              let prevTs = performance.now();

              const scrollTargets = [];
              if (doBounce) {
                // Dynamically measure toolbar height so bounce genuinely stresses the compact bar threshold
                const firstChild = target.firstElementChild;
                const thresholdY = firstChild
                  ? Math.round(firstChild.getBoundingClientRect().height)
                  : 320;
                for (let i = 1; i <= 14; i++) scrollTargets.push(i * 42);
                for (let k = 0; k < 4; k++) {
                  scrollTargets.push(
                    Math.max(0, thresholdY - 30),
                    thresholdY + 45,
                    Math.max(0, thresholdY - 10),
                    thresholdY + 60,
                  );
                }
                for (let i = 10; i >= 0; i--) scrollTargets.push(i * 45);
              } else {
                for (let i = 1; i <= stepsCount; i++) scrollTargets.push(i * stepPx);
                for (let i = stepsCount - 1; i >= 0; i -= 2) scrollTargets.push(i * stepPx);
              }

              for (const y of scrollTargets) {
                setTop(y);
                await new Promise((r) =>
                  requestAnimationFrame((ts) => {
                    frameDeltas.push(Math.max(0, ts - prevTs));
                    prevTs = ts;
                    recordSticky();
                    r();
                  }),
                );
              }

              await new Promise((r) => setTimeout(r, 120));
              if (observer) observer.disconnect();

              const sorted = [...frameDeltas].sort((a, b) => a - b);
              const pct = (p) =>
                sorted.length === 0
                  ? 0
                  : Math.round(
                      sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] * 100,
                    ) / 100;
              const sum = frameDeltas.reduce((a, b) => a + b, 0);
              const avgMs = frameDeltas.length ? sum / frameDeltas.length : 16.67;

              let stickyMutations = 0;
              for (let i = 1; i < stickyHeights.length; i++) {
                if (Math.abs(stickyHeights[i] - stickyHeights[i - 1]) > 1.5) {
                  stickyMutations += 1;
                }
              }

              return {
                framesMeasured: frameDeltas.length,
                p50FrameMs: pct(0.5),
                p95FrameMs: pct(0.95),
                maxFrameMs: sorted.length ? Math.round(sorted[sorted.length - 1] * 100) / 100 : 0,
                avgFrameMs: Math.round(avgMs * 100) / 100,
                estFps: Math.min(120, Math.round((1000 / Math.max(8.33, avgMs)) * 10) / 10),
                droppedFramesOver24ms: frameDeltas.filter((d) => d > 24).length,
                cls: Math.round(cls * 10000) / 10000,
                layoutShiftCount: shiftCount,
                finalScrollTop: Math.round(getTop()),
                stickyHeightMin: stickyHeights.length ? Math.min(...stickyHeights) : null,
                stickyHeightMax: stickyHeights.length ? Math.max(...stickyHeights) : null,
                stickyHeightMutations: stickyMutations,
              };
            },
            {
              fnStr: selectorFnStr,
              stepsCount: steps,
              stepPx: deltaPerStep,
              doBounce: bounceThreshold,
            },
          );
        }

        async function collectDomSnapshot() {
          return await page.evaluate(() => {
            const all = document.querySelectorAll("*");
            let backdropBlurCount = 0;
            let infiniteAnimCount = 0;
            for (const el of all) {
              const cs = getComputedStyle(el);
              if (cs.display === "none" || cs.visibility === "hidden") continue;
              const bf = cs.backdropFilter || cs.webkitBackdropFilter || "none";
              if (bf !== "none" && bf !== "") backdropBlurCount += 1;
              if (cs.animationIterationCount === "infinite" && cs.animationName !== "none") {
                infiniteAnimCount += 1;
              }
            }
            const visibleText = document.body ? document.body.innerText : "";
            const emDashCount = (visibleText.match(/\u2014/g) || []).length;
            return {
              domNodes: all.length,
              backdropBlurElements: backdropBlurCount,
              infiniteAnimElements: infiniteAnimCount,
              emDashCount,
              uiMode: document.documentElement.dataset.uiMode || null,
              theme: document.documentElement.dataset.theme || null,
              mode: document.documentElement.dataset.mode || null,
            };
          });
        }

        // Capture initial Formulation mobile (Enhanced default)
        result.routes.formulation = {
          ...(await collectDomSnapshot()),
          layout: await H.probeLayoutAndOverflow(page),
        };
        result.touchTargetsByMode.enhanced_formulation = await H.probeMobileTouchTargets(page, 44);
        await page.screenshot({ path: arg.shots.mobileFormulation });

        // Profile mobile Formulation scroll (tests sticky bar blink/CLS)
        const mobFormScrollFn = `() => {
          const candidates = Array.from(document.querySelectorAll("main, main > div, main [class*='overflow-y-auto']"));
          for (const el of candidates) {
            if (el.scrollHeight > el.clientHeight + 40) return el;
          }
          return document.scrollingElement;
        }`;
        result.mobileFormulationScroll = await profileScrollContainer(
          mobFormScrollFn,
          24,
          65,
          true,
        );

        // Scroll past toolbar so compact overlay is visibly active in scrolled screenshot
        await page.evaluate(() => {
          const candidates = Array.from(
            document.querySelectorAll("main, main > div, main [class*='overflow-y-auto']"),
          );
          for (const el of candidates) {
            if (el.scrollHeight > el.clientHeight + 40) {
              const firstH = el.firstElementChild
                ? el.firstElementChild.getBoundingClientRect().height
                : 360;
              el.scrollTop = Math.round(firstH + 120);
              return;
            }
          }
          window.scrollTo(0, 480);
        });
        await page.waitForTimeout(200);
        await page.screenshot({ path: arg.shots.mobileFormulationScrolled });

        // Reset scroll to top before input test
        await page.evaluate(() => {
          const candidates = Array.from(
            document.querySelectorAll("main, main > div, main [class*='overflow-y-auto']"),
          );
          for (const el of candidates) {
            if (el.scrollHeight > el.clientHeight + 40) el.scrollTop = 0;
          }
          window.scrollTo(0, 0);
        });

        // Measure numeric input latency on mobile card (use :visible so hidden desktop table inputs aren't picked)
        const numInput = page
          .locator("main input[inputmode='decimal']:visible, main input[type='number']:visible")
          .first();
        if ((await numInput.count()) > 0) {
          const t0 = await page.evaluate(() => performance.now());
          await numInput.click({ timeout: 5000 });
          await numInput.fill("5200");
          const t1 = await page.evaluate(
            () => new Promise((r) => requestAnimationFrame(() => r(performance.now()))),
          );
          result.inputLatencyMs = Math.round((t1 - t0) * 100) / 100;
        }

        // Measure tab switch latency: Formulation -> Ingredient DB
        const tDbStart = await page.evaluate(() => performance.now());
        await H.navigateTo(page, "ingredients");
        const tDbEnd = await page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => r(performance.now()))),
        );
        result.tabSwitchLatencyMs.formulationToIngredients =
          Math.round((tDbEnd - tDbStart) * 100) / 100;

        result.routes.ingredients = {
          ...(await collectDomSnapshot()),
          layout: await H.probeLayoutAndOverflow(page),
          tableRows: await page.locator("tbody tr").count(),
        };
        result.touchTargetsByMode.enhanced_ingredients = await H.probeMobileTouchTargets(page, 44);
        await page.screenshot({ path: arg.shots.mobileDb });

        // Profile Ingredient DB scroll (~350 items!)
        const mobDbScrollFn = `() => {
          const candidates = Array.from(document.querySelectorAll("main [class*='overflow-y-auto'], main"));
          let best = null;
          let maxDelta = 0;
          for (const el of candidates) {
            const d = el.scrollHeight - el.clientHeight;
            if (d > maxDelta) { maxDelta = d; best = el; }
          }
          return best || document.scrollingElement;
        }`;
        result.mobileDbScroll = await profileScrollContainer(mobDbScrollFn, 28, 120, false);

        // Measure tab switch back: Ingredient DB -> Formulation
        const tBackStart = await page.evaluate(() => performance.now());
        await H.navigateTo(page, "formulation");
        const tBackEnd = await page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => r(performance.now()))),
        );
        result.tabSwitchLatencyMs.ingredientsToFormulation =
          Math.round((tBackEnd - tBackStart) * 100) / 100;

        // Check Recipes & Settings mobile layout + touch targets in Biasa and Profesional/Anti-Slop
        await H.navigateTo(page, "recipes");
        result.routes.recipes = {
          ...(await collectDomSnapshot()),
          layout: await H.probeLayoutAndOverflow(page),
        };

        await H.navigateTo(page, "settings");
        result.routes.settings = {
          ...(await collectDomSnapshot()),
          layout: await H.probeLayoutAndOverflow(page),
        };
        result.touchTargetsByMode.enhanced_settings = await H.probeMobileTouchTargets(page, 44);

        // Switch to Biasa mode and check mobile touch targets on Formulation
        try {
          await H.selectUiMode(page, "Biasa");
          await H.navigateTo(page, "formulation");
          result.touchTargetsByMode.biasa_formulation = await H.probeMobileTouchTargets(page, 44);
        } catch (err) {
          result.touchTargetsByMode.biasa_error = String(err);
        }

        // Switch to Profesional (or Anti-Slop on baseline) and check mobile touch targets
        try {
          await H.navigateTo(page, "settings");
          await H.ensureSettingsBasicTab(page);
          const profRadio = page.getByRole("radio", {
            name: /^(Profesional|Professional|Anti-Slop)/i,
          });
          if ((await profRadio.count()) > 0) {
            await profRadio.first().click();
            await page.waitForTimeout(180);
          }
          await H.navigateTo(page, "formulation");
          result.touchTargetsByMode.thirdMode_formulation = await H.probeMobileTouchTargets(
            page,
            44,
          );
        } catch (err) {
          result.touchTargetsByMode.thirdMode_error = String(err);
        }

        return result;
      },
      {
        shots: {
          mobileFormulation: path.join(outDir, `${opts.label}-mobile-formulation-enhanced.png`),
          mobileFormulationScrolled: path.join(
            outDir,
            `${opts.label}-mobile-formulation-scrolled.png`,
          ),
          mobileDb: path.join(outDir, `${opts.label}-mobile-db.png`),
        },
      },
      { timeoutMs: 90000 },
    );

    report.viewports.mobile_390x844 = mobileMetrics;
    report.viewports.mobile_390x844.consoleErrors = await session.getConsoleErrors();

    // =========================================================================
    // 2. TABLET PORTRAIT (768x1024) — Layout & Overflow Check
    // =========================================================================
    await session.resetToFreshApp({
      viewport: { width: 768, height: 1024 },
      colorScheme: "light",
    });

    const tabletMetrics = await session.runScript(
      async (page, arg, H) => {
        const routes = {};
        for (const r of ["formulation", "ingredients", "requirements", "recipes", "settings"]) {
          await H.navigateTo(page, r);
          routes[r] = {
            layout: await H.probeLayoutAndOverflow(page),
            domNodes: await page.evaluate(() => document.querySelectorAll("*").length),
          };
        }
        return { viewport: { width: 768, height: 1024 }, routes };
      },
      {},
      { timeoutMs: 60000 },
    );
    report.viewports.tablet_768x1024 = tabletMetrics;
    report.viewports.tablet_768x1024.consoleErrors = await session.getConsoleErrors();

    // =========================================================================
    // 3. DESKTOP (1440x900) — DOM, Scroll, Tab Latency, Screenshots
    // =========================================================================
    await session.resetToFreshApp({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
    });

    const desktopMetrics = await session.runScript(
      async (page, arg, H) => {
        const result = {
          viewport: { width: 1440, height: 900 },
          routes: {},
          desktopDbScroll: null,
          tabSwitchLatencyMs: {},
        };

        async function collectSnapshot() {
          return await page.evaluate(() => {
            const all = document.querySelectorAll("*");
            let backdropBlurCount = 0;
            for (const el of all) {
              const cs = getComputedStyle(el);
              if (cs.display === "none" || cs.visibility === "hidden") continue;
              const bf = cs.backdropFilter || cs.webkitBackdropFilter || "none";
              if (bf !== "none" && bf !== "") backdropBlurCount += 1;
            }
            return {
              domNodes: all.length,
              backdropBlurElements: backdropBlurCount,
              emDashCount: ((document.body ? document.body.innerText : "").match(/\u2014/g) || [])
                .length,
            };
          });
        }

        result.routes.formulation = {
          ...(await collectSnapshot()),
          layout: await H.probeLayoutAndOverflow(page),
        };
        await page.screenshot({ path: arg.shots.desktopFormulation });

        // Switch Formulation -> Ingredient DB
        const t0 = await page.evaluate(() => performance.now());
        await H.navigateTo(page, "ingredients");
        const t1 = await page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => r(performance.now()))),
        );
        result.tabSwitchLatencyMs.formulationToIngredients = Math.round((t1 - t0) * 100) / 100;

        result.routes.ingredients = {
          ...(await collectSnapshot()),
          layout: await H.probeLayoutAndOverflow(page),
          tableRows: await page.locator("tbody tr").count(),
        };
        await page.screenshot({ path: arg.shots.desktopDb });

        // Scroll Ingredient DB on Desktop
        result.desktopDbScroll = await page.evaluate(async () => {
          const candidates = Array.from(
            document.querySelectorAll("main [class*='overflow-y-auto'], main"),
          );
          let target = document.scrollingElement;
          let maxDelta = 0;
          for (const el of candidates) {
            const d = el.scrollHeight - el.clientHeight;
            if (d > maxDelta) {
              maxDelta = d;
              target = el;
            }
          }
          const isDoc = target === document.documentElement || target === document.body;
          const setTop = (y) => {
            if (isDoc) window.scrollTo(0, y);
            else target.scrollTop = y;
          };

          let cls = 0;
          let shiftCount = 0;
          let observer = null;
          try {
            observer = new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) {
                if (!entry.hadRecentInput) {
                  cls += entry.value;
                  shiftCount += 1;
                }
              }
            });
            observer.observe({ type: "layout-shift", buffered: false });
          } catch {
            // ignore
          }

          setTop(0);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const deltas = [];
          let prev = performance.now();
          for (let i = 1; i <= 30; i++) {
            setTop(i * 140);
            await new Promise((r) =>
              requestAnimationFrame((ts) => {
                deltas.push(Math.max(0, ts - prev));
                prev = ts;
                r();
              }),
            );
          }
          for (let i = 28; i >= 0; i -= 2) {
            setTop(i * 140);
            await new Promise((r) =>
              requestAnimationFrame((ts) => {
                deltas.push(Math.max(0, ts - prev));
                prev = ts;
                r();
              }),
            );
          }
          if (observer) observer.disconnect();
          const sorted = [...deltas].sort((a, b) => a - b);
          const pct = (p) =>
            sorted.length
              ? Math.round(
                  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] * 100,
                ) / 100
              : 0;
          const avg = deltas.length ? deltas.reduce((a, b) => a + b, 0) / deltas.length : 16.67;
          return {
            framesMeasured: deltas.length,
            p50FrameMs: pct(0.5),
            p95FrameMs: pct(0.95),
            maxFrameMs: sorted.length ? Math.round(sorted[sorted.length - 1] * 100) / 100 : 0,
            avgFrameMs: Math.round(avg * 100) / 100,
            estFps: Math.min(120, Math.round((1000 / Math.max(8.33, avg)) * 10) / 10),
            droppedFramesOver24ms: deltas.filter((d) => d > 24).length,
            cls: Math.round(cls * 10000) / 10000,
            layoutShiftCount: shiftCount,
          };
        });

        // Switch back Ingredient DB -> Formulation
        const t2 = await page.evaluate(() => performance.now());
        await H.navigateTo(page, "formulation");
        const t3 = await page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => r(performance.now()))),
        );
        result.tabSwitchLatencyMs.ingredientsToFormulation = Math.round((t3 - t2) * 100) / 100;

        // Visit Settings & screenshot
        await H.navigateTo(page, "settings");
        result.routes.settings = {
          ...(await collectSnapshot()),
          layout: await H.probeLayoutAndOverflow(page),
        };
        await page.screenshot({ path: arg.shots.desktopSettings });

        return result;
      },
      {
        shots: {
          desktopFormulation: path.join(outDir, `${opts.label}-desktop-formulation-enhanced.png`),
          desktopDb: path.join(outDir, `${opts.label}-desktop-db.png`),
          desktopSettings: path.join(outDir, `${opts.label}-desktop-settings.png`),
        },
      },
      { timeoutMs: 90000 },
    );

    report.viewports.desktop_1440x900 = desktopMetrics;
    report.viewports.desktop_1440x900.consoleErrors = await session.getConsoleErrors();

    const jsonPath = path.join(outDir, `profile-${opts.label}.json`);
    fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), "utf8");
    console.log(`\n[profile-ui] Report written to: ${jsonPath}`);
    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (session) await session.close();
    await closeAllActiveSessions();
    if (server && typeof server.stop === "function") await server.stop();
  }
}

run().catch((err) => {
  console.error("[profile-ui] FAILED:", err);
  process.exit(1);
});
