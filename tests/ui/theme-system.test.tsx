import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FormulationCharts } from "../../src/components/analytics/FormulationCharts";
import { AppShell } from "../../src/components/layout/AppShell";
import { SettingsPage } from "../../src/components/settings/SettingsPage";
import { ThemeSwitcherMenu } from "../../src/components/settings/ThemeSwitcherMenu";
import {
  DEFAULT_CONFIG,
  DEFAULT_PREFERENCES,
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
  evaluateMockFormulation,
} from "../../src/data/mock-state";
import { generateFormulationPdf } from "../../src/storage";
import {
  OPENFORMU_PALETTE_CATALOG,
  PALETTE_FALLBACK_HEX,
  THEME_STORAGE_KEYS,
  ThemeProvider,
  computeRelativeLuminance,
  resolveSystemBarAppearance,
  syncAndroidSystemBars,
  syncPwaThemeMeta,
  useTheme,
} from "../../src/theme";
import type { FormulationResult, ResolvedThemeMode } from "../../src/types";
import { resetAndroidBridgeCacheForTests } from "../../src/theme/android-theme-bridge";
import { validateUserPreferences } from "../../src/utils/validators";

interface MockCapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      StatusBar?: {
        setBackgroundColor?: (opts: { color: string }) => Promise<void>;
        setStyle?: (opts: { style: string }) => Promise<void>;
        setOverlaysWebView?: (opts: { overlay: boolean }) => Promise<void>;
      };
      NavigationBar?: {
        setNavigationBarColor?: (opts: { color: string; darkButtons?: boolean }) => Promise<void>;
      };
    };
  };
}

function makeOptimalFormulationResult(): FormulationResult {
  const base = evaluateMockFormulation(MOCK_INGREDIENTS, MOCK_REQUIREMENTS[0]!, DEFAULT_CONFIG);
  return {
    ...base,
    status: "optimal",
    costPerKg: 6450,
    batchTotalCost: 645000,
    batchSizeKg: 100,
    composition: [
      {
        ingredientId: "corn-ground",
        fraction: 0.58,
        asFedFraction: 0.58,
        weightKg: 58,
        costContribution: 319000,
      },
      {
        ingredientId: "sbm-44",
        fraction: 0.32,
        asFedFraction: 0.32,
        weightKg: 32,
        costContribution: 262400,
      },
      {
        ingredientId: "rice-bran",
        fraction: 0.1,
        asFedFraction: 0.1,
        weightKg: 10,
        costContribution: 30000,
      },
    ],
  };
}

function ThemeChartProbe() {
  const { setPaletteId, setModeSetting } = useTheme();
  const result = makeOptimalFormulationResult();
  return (
    <div>
      <button type="button" onClick={() => setPaletteId("terrakota-lempung")}>
        Switch Terrakota
      </button>
      <button type="button" onClick={() => setModeSetting("light")}>
        Switch Light
      </button>
      <button type="button" onClick={() => setModeSetting("dark")}>
        Switch Dark
      </button>
      <FormulationCharts
        composition={result.composition}
        nutrients={result.nutrients}
        allNutrients={MOCK_NUTRIENTS}
        ingredients={MOCK_INGREDIENTS}
        batchTotalCost={result.batchTotalCost ?? null}
      />
    </div>
  );
}

describe("OpenFormu Multi-Theme Design System (10 Variants, PWA, Android & PDF)", () => {
  const originalMatchMediaDesc = Object.getOwnPropertyDescriptor(window, "matchMedia");

  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.removeAttribute("data-mode");
    document.documentElement.removeAttribute("data-amoled");
    document.documentElement.removeAttribute("data-ui-mode");
    document.documentElement.removeAttribute("data-ui-enhancer");
    document.documentElement.classList.remove(
      "dark",
      "theme-transition-ready",
      "ui-mode-switching",
    );
    resetAndroidBridgeCacheForTests();
    document.head
      .querySelectorAll(
        'meta[name="theme-color"], meta[name="apple-mobile-web-app-status-bar-style"], meta[name="msapplication-navbutton-color"]',
      )
      .forEach((el) => el.remove());
  });

  afterEach(() => {
    if (originalMatchMediaDesc) {
      Object.defineProperty(window, "matchMedia", originalMatchMediaDesc);
    } else {
      Reflect.deleteProperty(window, "matchMedia");
    }
    delete (window as MockCapacitorWindow).Capacitor;
    delete (window as Window & { OpenFormuSystemBars?: unknown }).OpenFormuSystemBars;
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("berpindah instan ke seluruh 12 kombinasi (6 palet × Terang/Gelap), sinkron class .dark & localStorage", async () => {
    const user = userEvent.setup();
    const onThemeChange = vi.fn();

    render(
      <ThemeProvider>
        <ThemeSwitcherMenu language="id" onThemeChange={onThemeChange} />
      </ThemeProvider>,
    );

    const modes: readonly ResolvedThemeMode[] = ["light", "dark"];
    for (const mode of modes) {
      const modeBtn = document.querySelector<HTMLButtonElement>(
        `[data-theme-control="mode"][data-mode-value="${mode}"]`,
      );
      expect(modeBtn).not.toBeNull();
      await user.click(modeBtn!);

      const nextPaletteBtn = document.querySelector<HTMLButtonElement>(
        '[data-theme-control="palette-next"]',
      );
      expect(nextPaletteBtn).not.toBeNull();
      const visitedInMode = new Set<string>();

      for (let i = 0; i < OPENFORMU_PALETTE_CATALOG.length; i++) {
        await user.click(nextPaletteBtn!);
        const expectedPalette =
          OPENFORMU_PALETTE_CATALOG[(i + 1) % OPENFORMU_PALETTE_CATALOG.length]!;
        visitedInMode.add(expectedPalette.id);

        const currentEl = document.querySelector<HTMLElement>(
          '[data-theme-control="palette-current"]',
        );
        expect(currentEl?.getAttribute("data-palette-id")).toBe(expectedPalette.id);
        expect(
          document.querySelector('[data-theme-control="palette-name"]')?.textContent?.trim(),
        ).toBeTruthy();

        expect(document.documentElement.getAttribute("data-theme")).toBe(expectedPalette.id);
        expect(document.documentElement.getAttribute("data-mode")).toBe(mode);
        expect(document.documentElement.classList.contains("dark")).toBe(mode === "dark");
        expect(window.localStorage.getItem(THEME_STORAGE_KEYS.id)).toBe(expectedPalette.id);
        expect(window.localStorage.getItem(THEME_STORAGE_KEYS.mode)).toBe(mode);

        const metaTheme = document.head.querySelector<HTMLMetaElement>(
          'meta[name="theme-color"]:not([media])',
        );
        expect(metaTheme?.content).toBe(PALETTE_FALLBACK_HEX[expectedPalette.id][mode].canvas);
      }

      expect(visitedInMode.size).toBe(OPENFORMU_PALETTE_CATALOG.length);
    }

    expect(onThemeChange).toHaveBeenCalledTimes(14);
  });

  it("memulihkan palet dan mode dari localStorage saat ThemeProvider dipasang ulang serta membersihkan sisa data-amoled lama", () => {
    window.localStorage.setItem(THEME_STORAGE_KEYS.id, "template-04");
    window.localStorage.setItem(THEME_STORAGE_KEYS.mode, "dark");
    window.localStorage.setItem("openformu-theme-amoled", "true");
    document.documentElement.setAttribute("data-amoled", "true");

    render(
      <ThemeProvider>
        <ThemeSwitcherMenu language="id" />
      </ThemeProvider>,
    );

    expect(document.documentElement.getAttribute("data-theme")).toBe("template-04");
    expect(document.documentElement.getAttribute("data-mode")).toBe("dark");
    expect(document.documentElement.hasAttribute("data-amoled")).toBe(false);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.querySelector('[data-theme-control="amoled"]')).toBeNull();
    expect(screen.queryByText(/Palet × Terang \/ Gelap/i)).toBeNull();

    const activePaletteCard = document.querySelector<HTMLElement>(
      '[data-theme-control="palette-current"][data-palette-id="template-04"]',
    );
    expect(activePaletteCard).not.toBeNull();
    expect(
      document.querySelector('[data-theme-control="palette-name"]')?.textContent?.trim(),
    ).toBeTruthy();
  });

  it("mendukung mode Sistem via matchMedia dan merespons perubahan preferensi OS", async () => {
    const user = userEvent.setup();
    let prefersDark = false;
    let changeHandler: ((event: MediaQueryListEvent) => void) | null = null;

    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes("dark") ? prefersDark : false,
        media: query,
        onchange: null,
        addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
          changeHandler = listener;
        },
        removeEventListener: () => {
          changeHandler = null;
        },
        dispatchEvent: () => true,
      })),
    });

    render(
      <ThemeProvider>
        <ThemeSwitcherMenu language="id" />
      </ThemeProvider>,
    );

    const systemBtn = document.querySelector<HTMLButtonElement>(
      '[data-theme-control="mode"][data-mode-value="system"]',
    );
    await user.click(systemBtn!);
    expect(document.documentElement.getAttribute("data-mode")).toBe("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEYS.mode)).toBe("system");

    prefersDark = true;
    act(() => {
      changeHandler?.({
        matches: true,
        media: "(prefers-color-scheme: dark)",
      } as MediaQueryListEvent);
    });

    expect(document.documentElement.getAttribute("data-mode")).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("memperbarui meta PWA untuk Mode Terang dan Gelap tanpa kontrol AMOLED", async () => {
    const user = userEvent.setup();

    render(
      <ThemeProvider defaultPalette="kobalt-pesisir" defaultMode="light">
        <ThemeSwitcherMenu language="id" />
      </ThemeProvider>,
    );

    expect(document.querySelector('[data-theme-control="amoled"]')).toBeNull();
    expect(document.documentElement.getAttribute("data-mode")).toBe("light");
    expect(document.documentElement.hasAttribute("data-amoled")).toBe(false);
    expect(
      document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])')
        ?.content,
    ).toBe(PALETTE_FALLBACK_HEX["kobalt-pesisir"].light.canvas);

    const darkBtn = document.querySelector<HTMLButtonElement>(
      '[data-theme-control="mode"][data-mode-value="dark"]',
    );
    await user.click(darkBtn!);

    expect(document.documentElement.getAttribute("data-mode")).toBe("dark");
    expect(document.documentElement.hasAttribute("data-amoled")).toBe(false);
    expect(
      document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])')
        ?.content,
    ).toBe(PALETTE_FALLBACK_HEX["kobalt-pesisir"].dark.canvas);

    const appleMeta = document.head.querySelector<HTMLMetaElement>(
      'meta[name="apple-mobile-web-app-status-bar-style"]',
    );
    expect(appleMeta?.content).toBe("black-translucent");

    const lightSync = syncPwaThemeMeta({ paletteId: "original-default", mode: "light" });
    expect(lightSync.canvasHex).toBe("#E5EBE2");
    expect(
      document.head.querySelector<HTMLMetaElement>(
        'meta[name="apple-mobile-web-app-status-bar-style"]',
      )?.content,
    ).toBe("default");
  });

  it("menghitung luminansi Android & menyinkronkan Capacitor StatusBar + NavigationBar", async () => {
    expect(computeRelativeLuminance("#FFFFFF")).toBeCloseTo(1, 3);
    expect(computeRelativeLuminance("#000000")).toBe(0);

    expect(resolveSystemBarAppearance("#F5F4EF")).toMatchObject({
      iconStyle: "LIGHT",
      isDarkBackground: false,
    });
    expect(resolveSystemBarAppearance("#0E0F0B")).toMatchObject({
      iconStyle: "DARK",
      isDarkBackground: true,
    });

    const setBackgroundColor = vi.fn(() => Promise.resolve());
    const setStyle = vi.fn(() => Promise.resolve());
    const setNavigationBarColor = vi.fn(() => Promise.resolve());

    (window as MockCapacitorWindow).Capacitor = {
      isNativePlatform: () => true,
      Plugins: {
        StatusBar: { setBackgroundColor, setStyle },
        NavigationBar: { setNavigationBarColor },
      },
    };

    const res = await syncAndroidSystemBars({
      paletteId: "bordeaux-arsip",
      mode: "dark",
    });

    const expectedDarkCanvas = PALETTE_FALLBACK_HEX["bordeaux-arsip"].dark.canvas;
    expect(res).toMatchObject({
      backgroundColor: expectedDarkCanvas,
      iconStyle: "DARK",
      isDarkBackground: true,
      appliedToCapacitor: true,
    });
    expect(setBackgroundColor).toHaveBeenCalledWith({ color: expectedDarkCanvas });
    expect(setStyle).toHaveBeenCalledWith({ style: "DARK" });
    expect(setNavigationBarColor).toHaveBeenCalledWith({
      color: expectedDarkCanvas,
      darkButtons: false,
    });
  });

  it("menempatkan pemilih 6 palet di SettingsPage (bukan di header AppShell)", () => {
    const onUpdate = vi.fn();
    render(
      <ThemeProvider>
        <AppShell
          route="formulation"
          onNavigate={vi.fn()}
          language="id"
          theme="light"
          onToggleTheme={vi.fn()}
          onToggleLanguage={vi.fn()}
        >
          <SettingsPage preferences={DEFAULT_PREFERENCES} onUpdate={onUpdate} />
        </AppShell>
      </ThemeProvider>,
    );

    const headerEl = document.querySelector("header");
    expect(headerEl?.querySelectorAll('[data-theme-control="palette"]').length ?? 0).toBe(0);

    const settingsPalettes = document.querySelectorAll('[data-theme-control="palette"]');
    expect(settingsPalettes.length).toBe(0);
    expect(document.querySelector('[data-theme-control="palette-prev"]')).not.toBeNull();
    expect(document.querySelector('[data-theme-control="palette-next"]')).not.toBeNull();
    expect(document.querySelector('[data-theme-control="palette-current"]')).not.toBeNull();
    expect(document.querySelector('[data-theme-control="palette-name"]')).not.toBeNull();
    expect(document.querySelectorAll('[data-theme-control="mode"]').length).toBe(3);
    expect(headerEl?.querySelectorAll('[data-theme-control="ui-mode"]').length ?? 0).toBe(0);
    expect(document.querySelectorAll('[data-theme-control="ui-mode"]').length).toBe(3);
  });

  it("mereaktifkan penanda tema pada FormulationCharts saat palet atau mode berubah & fallback aman palet lama", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("openformu-theme-id", "prd-custom");
    render(
      <ThemeProvider>
        <ThemeChartProbe />
      </ThemeProvider>,
    );

    const getSignature = () =>
      document.querySelector("[data-theme-chart]")?.getAttribute("data-theme-chart");

    // Palet lama yg sudah dihapus ("prd-custom") jatuh aman ke default PC ("template-04" & "dark")
    expect(getSignature()).toBe("template-04-dark");
    await user.click(screen.getByRole("button", { name: "Switch Terrakota" }));
    expect(getSignature()).toBe("terrakota-lempung-dark");
    await user.click(screen.getByRole("button", { name: "Switch Light" }));
    expect(getSignature()).toBe("terrakota-lempung-light");
    await user.click(screen.getByRole("button", { name: "Switch Dark" }));
    expect(getSignature()).toBe("terrakota-lempung-dark");
  });

  it("memigrasikan palet lama yang dihapus (template-03 -> terrakota-lempung, template-05 -> original-default) di ThemeProvider dan index.html", () => {
    window.localStorage.setItem(THEME_STORAGE_KEYS.id, "template-03");
    const r1 = render(
      <ThemeProvider>
        <ThemeSwitcherMenu language="id" />
      </ThemeProvider>,
    );
    expect(document.documentElement.getAttribute("data-theme")).toBe("terrakota-lempung");
    expect(window.localStorage.getItem(THEME_STORAGE_KEYS.id)).toBe("terrakota-lempung");
    r1.unmount();

    window.localStorage.setItem(THEME_STORAGE_KEYS.id, "template-05");
    const r2 = render(
      <ThemeProvider>
        <ThemeSwitcherMenu language="id" />
      </ThemeProvider>,
    );
    expect(document.documentElement.getAttribute("data-theme")).toBe("original-default");
    expect(window.localStorage.getItem(THEME_STORAGE_KEYS.id)).toBe("original-default");
    r2.unmount();

    const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
    const scriptMatch = html.match(/<script>\s*(\(function \(\) \{[\s\S]*?\}\)\(\);)\s*<\/script>/);
    expect(scriptMatch?.[1]).toBeDefined();

    window.localStorage.clear();
    window.localStorage.setItem("openformu-theme-id", "template-03");
    runInNewContext(scriptMatch![1]!, { localStorage: window.localStorage, document, window });
    expect(document.documentElement.getAttribute("data-theme")).toBe("terrakota-lempung");

    window.localStorage.setItem("openformu-theme-id", "template-05");
    runInNewContext(scriptMatch![1]!, { localStorage: window.localStorage, document, window });
    expect(document.documentElement.getAttribute("data-theme")).toBe("original-default");
  });

  it("memvalidasi field tema UserPreferences di validateUserPreferences tanpa menerima input berbahaya", () => {
    const valid = validateUserPreferences({
      language: "id",
      theme: "dark",
      themePalette: "kobalt-pesisir",
      themeModeSetting: "system",
      amoledPureBlack: true,
      uiMode: "profesional",
      defaultBasis: "as_fed",
      defaultBatchKg: 250,
      zeroInclusionDefaultPct: 2,
    });

    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.data.themePalette).toBe("kobalt-pesisir");
      expect(valid.data.themeModeSetting).toBe("system");
      expect("amoledPureBlack" in valid.data).toBe(false);
      expect(valid.data.uiMode).toBe("profesional");
    }

    // Legacy palette & uiMode migration in validateUserPreferences
    const migrated = validateUserPreferences({
      language: "id",
      theme: "dark",
      themePalette: "template-03",
      uiMode: "anti-slop",
    });
    expect(migrated.ok).toBe(true);
    if (migrated.ok) {
      expect(migrated.data.themePalette).toBe("terrakota-lempung");
      expect(migrated.data.uiMode).toBe("profesional");
    }

    const sanitized = validateUserPreferences({
      language: "en",
      theme: "light",
      themePalette: "__proto__",
      themeModeSetting: "invalid-mode",
      amoledPureBlack: "yes",
      uiMode: "__proto__",
    });

    expect(sanitized.ok).toBe(true);
    if (sanitized.ok) {
      expect(sanitized.data.themePalette).toBeUndefined();
      expect(sanitized.data.themeModeSetting).toBeUndefined();
      expect("amoledPureBlack" in sanitized.data).toBe(false);
      expect(sanitized.data.uiMode).toBeUndefined();
    }
  });

  it("menjaga dokumen PDF tetap memakai palet kertas terang walau UI dalam Mode Gelap", () => {
    document.documentElement.setAttribute("data-theme", "template-01");
    document.documentElement.setAttribute("data-mode", "dark");
    document.documentElement.classList.add("dark");

    const result = makeOptimalFormulationResult();
    const fullBytes = generateFormulationPdf({
      recipeName: "Broiler Starter Uji Gelap",
      mode: "full",
      ingredients: MOCK_INGREDIENTS,
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: MOCK_REQUIREMENTS[0]!,
      result,
    });
    const batchBytes = generateFormulationPdf({
      recipeName: "Broiler Starter Uji Gelap",
      mode: "batch_only",
      ingredients: MOCK_INGREDIENTS,
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: MOCK_REQUIREMENTS[0]!,
      result,
    });

    const fullText = new TextDecoder("latin1").decode(fullBytes);
    const batchText = new TextDecoder("latin1").decode(batchBytes);

    expect(fullText.startsWith("%PDF-1.4")).toBe(true);
    expect(batchText.startsWith("%PDF-1.4")).toBe(true);
    // Crisp white-paper body ink (dark slate) & light table header RGB remain intact
    expect(fullText).toContain("0.941 0.953 0.969 rg");
    expect(fullText).toContain("0.059 0.090 0.165 rg");
    expect(batchText).toContain("0.941 0.953 0.969 rg");
  });

  it("memulihkan uiMode dari localStorage, memigrasi openformu-theme-enhancer & anti-slop lama, dan menerapkan hidrasi pre-paint index.html", () => {
    window.localStorage.setItem(THEME_STORAGE_KEYS.uiMode, "profesional");

    const firstRender = render(
      <ThemeProvider>
        <ThemeSwitcherMenu language="id" />
      </ThemeProvider>,
    );

    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("profesional");
    expect(document.documentElement.getAttribute("data-ui-enhancer")).toBe("false");
    expect(screen.getByRole("radio", { name: /^Profesional/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    firstRender.unmount();

    // Legacy migration: openformu-ui-mode = "anti-slop" -> "profesional"
    window.localStorage.clear();
    window.localStorage.setItem(THEME_STORAGE_KEYS.uiMode, "anti-slop");
    const migratedUiRender = render(
      <ThemeProvider>
        <ThemeSwitcherMenu language="id" />
      </ThemeProvider>,
    );
    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("profesional");
    expect(window.localStorage.getItem(THEME_STORAGE_KEYS.uiMode)).toBe("profesional");
    migratedUiRender.unmount();

    // Legacy migration: openformu-theme-enhancer = "false" -> "biasa" when openformu-ui-mode is absent
    window.localStorage.clear();
    window.localStorage.setItem(THEME_STORAGE_KEYS.uiEnhancer, "false");
    const legacyRender = render(
      <ThemeProvider>
        <ThemeSwitcherMenu language="id" />
      </ThemeProvider>,
    );
    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("biasa");
    expect(document.documentElement.getAttribute("data-ui-enhancer")).toBe("false");
    expect(screen.getByRole("radio", { name: /^Standar/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    legacyRender.unmount();

    // openformu-ui-mode takes precedence over legacy openformu-theme-enhancer
    window.localStorage.setItem(THEME_STORAGE_KEYS.uiMode, "profesional");
    window.localStorage.setItem(THEME_STORAGE_KEYS.uiEnhancer, "true");
    const precedenceRender = render(
      <ThemeProvider>
        <ThemeSwitcherMenu language="id" />
      </ThemeProvider>,
    );
    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("profesional");
    expect(document.documentElement.getAttribute("data-ui-enhancer")).toBe("false");
    precedenceRender.unmount();

    // Pre-paint script in index.html sets data-ui-mode and migrates legacy anti-slop -> profesional
    const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
    const scriptMatch = html.match(/<script>\s*(\(function \(\) \{[\s\S]*?\}\)\(\);)\s*<\/script>/);
    expect(scriptMatch?.[1]).toBeDefined();

    window.localStorage.clear();
    window.localStorage.setItem("openformu-ui-mode", "anti-slop");
    document.documentElement.removeAttribute("data-ui-mode");
    document.documentElement.removeAttribute("data-ui-enhancer");
    runInNewContext(scriptMatch![1]!, {
      localStorage: window.localStorage,
      document,
      window,
    });
    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("profesional");
    expect(document.documentElement.getAttribute("data-ui-enhancer")).toBe("false");

    window.localStorage.clear();
    window.localStorage.setItem("openformu-theme-enhancer", "false");
    runInNewContext(scriptMatch![1]!, {
      localStorage: window.localStorage,
      document,
      window,
    });
    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("biasa");
    expect(document.documentElement.getAttribute("data-ui-enhancer")).toBe("false");
  });

  it("menggunakan canvasHex pada syncAndroidSystemBars untuk mode profesional terang dan primaryHex untuk mode biasa terang", async () => {
    const profLight = await syncAndroidSystemBars({
      paletteId: "original-default",
      mode: "light",
      uiMode: "profesional",
      uiEnhancer: false,
    });
    expect(profLight.backgroundColor).toBe("#E5EBE2");
    expect(profLight.isDarkBackground).toBe(false);

    const biasaLight = await syncAndroidSystemBars({
      paletteId: "original-default",
      mode: "light",
      uiMode: "biasa",
      uiEnhancer: false,
    });
    expect(biasaLight.backgroundColor).toBe("#132A25");
    expect(biasaLight.isDarkBackground).toBe(true);
  });

  it("R1: peralihan uiMode (enhanced <-> anti-slop) menekan theme-transition-ready selama 2 rAF tanpa getComputedStyle atau panggilan bridge Android berulang", () => {
    const rafQueue = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id: number) => {
      rafQueue.delete(id);
    });

    const flushNextRafFrame = () => {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) {
        cb(performance.now());
      }
    };

    const getComputedStyleSpy = vi.spyOn(window, "getComputedStyle");
    const setSystemBars = vi.fn();
    (
      window as Window & {
        OpenFormuSystemBars?: {
          setSystemBars: (statusHex: string, navHex: string, isDark: boolean) => void;
          getSystemInsetsCss: () => string;
        };
      }
    ).OpenFormuSystemBars = {
      setSystemBars,
      getSystemInsetsCss: () => "{}",
    };

    function UiModeProbe() {
      const { uiMode, setUiMode } = useTheme();
      return (
        <div>
          <span data-testid="active-ui-mode">{uiMode}</span>
          <button type="button" onClick={() => setUiMode("profesional")}>
            To Profesional
          </button>
          <button type="button" onClick={() => setUiMode("enhanced")}>
            To Enhanced
          </button>
          <button type="button" onClick={() => setUiMode("biasa")}>
            To Biasa
          </button>
        </div>
      );
    }

    render(
      <ThemeProvider defaultPalette="template-04" defaultMode="light" defaultUiMode="enhanced">
        <UiModeProbe />
      </ThemeProvider>,
    );

    const toAntiSlopBtn = screen.getByRole("button", { name: "To Profesional" });
    const toEnhancedBtn = screen.getByRole("button", { name: "To Enhanced" });
    const toBiasaBtn = screen.getByRole("button", { name: "To Biasa" });

    act(() => {
      flushNextRafFrame();
    });
    expect(document.documentElement.classList.contains("theme-transition-ready")).toBe(true);
    expect(document.documentElement.classList.contains("ui-mode-switching")).toBe(false);
    expect(setSystemBars).toHaveBeenCalledTimes(1);

    setSystemBars.mockClear();
    getComputedStyleSpy.mockClear();

    act(() => {
      toAntiSlopBtn.click();
    });

    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("profesional");
    expect(document.documentElement.classList.contains("theme-transition-ready")).toBe(false);
    expect(document.documentElement.classList.contains("ui-mode-switching")).toBe(true);
    expect(getComputedStyleSpy).not.toHaveBeenCalled();
    expect(setSystemBars).not.toHaveBeenCalled();

    act(() => {
      flushNextRafFrame();
    });
    expect(document.documentElement.classList.contains("ui-mode-switching")).toBe(true);
    expect(document.documentElement.classList.contains("theme-transition-ready")).toBe(false);

    act(() => {
      flushNextRafFrame();
    });
    expect(document.documentElement.classList.contains("ui-mode-switching")).toBe(false);
    expect(document.documentElement.classList.contains("theme-transition-ready")).toBe(true);

    act(() => {
      toEnhancedBtn.click();
    });
    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("enhanced");
    expect(document.documentElement.classList.contains("ui-mode-switching")).toBe(true);
    expect(getComputedStyleSpy).not.toHaveBeenCalled();
    expect(setSystemBars).not.toHaveBeenCalled();

    act(() => {
      flushNextRafFrame();
      flushNextRafFrame();
    });

    act(() => {
      toBiasaBtn.click();
    });
    expect(setSystemBars).toHaveBeenCalledTimes(1);
    expect(getComputedStyleSpy).not.toHaveBeenCalled();
  });

  it("R1 regression: rapid 1-frame double-toggle setUiMode & unmount saat rAF tertunda membersihkan ui-mode-switching dan memulihkan theme-transition-ready", () => {
    const rafQueue = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id: number) => {
      rafQueue.delete(id);
    });

    const flushNextRafFrame = () => {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) {
        cb(performance.now());
      }
    };

    function RapidToggleProbe() {
      const { setUiMode } = useTheme();
      return (
        <div>
          <button
            type="button"
            onClick={() => {
              setUiMode("profesional");
              setUiMode("enhanced");
            }}
          >
            Double Toggle
          </button>
          <button type="button" onClick={() => setUiMode("profesional")}>
            To Profesional
          </button>
        </div>
      );
    }

    const { unmount } = render(
      <ThemeProvider defaultPalette="template-04" defaultMode="light" defaultUiMode="enhanced">
        <RapidToggleProbe />
      </ThemeProvider>,
    );

    act(() => {
      flushNextRafFrame();
    });
    expect(document.documentElement.classList.contains("theme-transition-ready")).toBe(true);
    expect(document.documentElement.classList.contains("ui-mode-switching")).toBe(false);

    // Rapid double-toggle in a single React batch (enhanced -> profesional -> enhanced)
    act(() => {
      screen.getByRole("button", { name: "Double Toggle" }).click();
    });
    expect(document.documentElement.classList.contains("ui-mode-switching")).toBe(true);
    expect(document.documentElement.classList.contains("theme-transition-ready")).toBe(false);

    act(() => {
      flushNextRafFrame();
      flushNextRafFrame();
    });
    expect(document.documentElement.getAttribute("data-ui-mode")).toBe("enhanced");
    expect(document.documentElement.classList.contains("ui-mode-switching")).toBe(false);
    expect(document.documentElement.classList.contains("theme-transition-ready")).toBe(true);

    // Unmount while raf1/raf2 are still pending
    act(() => {
      screen.getByRole("button", { name: "To Profesional" }).click();
    });
    expect(document.documentElement.classList.contains("ui-mode-switching")).toBe(true);
    expect(rafQueue.size).toBeGreaterThan(0);

    unmount();
    expect(rafQueue.size).toBe(0);
    expect(document.documentElement.classList.contains("ui-mode-switching")).toBe(false);
    expect(document.documentElement.classList.contains("theme-transition-ready")).toBe(true);
  });
});
