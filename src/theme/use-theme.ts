import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  MotionEngineMode,
  RenderingEngineMode,
  ResolvedThemeMode,
  ThemeModeSetting,
  ThemePaletteId,
  UiMode,
} from "../types";
import { syncAndroidSystemBars } from "./android-theme-bridge";
import { initLiquidSpringCurves } from "./liquid-motion";
import { isThemePaletteId, normalizePaletteId } from "./palettes";
import { syncPwaThemeMeta } from "./pwa-theme-sync";

export const THEME_STORAGE_KEYS = {
  id: "openformu-theme-id",
  mode: "openformu-theme-mode",
  uiMode: "openformu-ui-mode",
  uiEnhancer: "openformu-theme-enhancer",
  renderingEngine: "openformu-engine-mode",
  motionEngine: "openformu-motion-engine",
  glassBlurPx: "openformu-glass-blur-px",
  glowIntensityPct: "openformu-glow-intensity-pct",
} as const;

const LEGACY_STORAGE_KEYS: Readonly<Record<keyof typeof THEME_STORAGE_KEYS, readonly string[]>> = {
  id: ["app-theme-id"],
  mode: ["app-theme-mode"],
  uiMode: [],
  uiEnhancer: [],
  renderingEngine: [],
  motionEngine: [],
  glassBlurPx: [],
  glowIntensityPct: [],
};

export function isUiMode(value: string | null | undefined): value is UiMode {
  return value === "biasa" || value === "enhanced" || value === "profesional";
}

export function normalizeUiMode(
  value: string | null | undefined,
  fallback: UiMode = "enhanced",
): UiMode {
  if (isUiMode(value)) return value;
  if (value === "anti-slop") return "profesional";
  return fallback;
}

export interface PlatformThemeDefaults {
  readonly palette: ThemePaletteId;
  readonly mode: ThemeModeSetting;
  readonly uiMode: UiMode;
  readonly renderingEngine: RenderingEngineMode;
  readonly motionEngine: MotionEngineMode;
  readonly glassBlurPx: number;
  readonly glowIntensityPct: number;
}

export function isAndroidPlatform(): boolean {
  if (typeof window === "undefined") return false;
  const win = window as Window & {
    readonly Capacitor?: {
      readonly getPlatform?: () => string;
      readonly isNativePlatform?: () => boolean;
    };
    readonly OpenFormuSystemBars?: unknown;
  };
  const capPlatform = win.Capacitor?.getPlatform?.();
  if (capPlatform === "android") return true;
  if (capPlatform === "ios") return false;
  if (win.Capacitor?.isNativePlatform?.() || Boolean(win.OpenFormuSystemBars)) {
    return true;
  }
  const nav = win.navigator ?? (typeof navigator !== "undefined" ? navigator : undefined);
  if (nav && /\bAndroid\b/i.test(nav.userAgent)) {
    return true;
  }
  return false;
}

export function resolvePlatformThemeDefaults(
  isAndroid: boolean = isAndroidPlatform(),
): PlatformThemeDefaults {
  if (isAndroid) {
    return {
      palette: "template-04",
      mode: "light",
      uiMode: "enhanced",
      renderingEngine: "ultra",
      motionEngine: "gpu_flip",
      glassBlurPx: 12,
      glowIntensityPct: 100,
    };
  }
  return {
    palette: "template-04",
    mode: "dark",
    uiMode: "enhanced",
    renderingEngine: "ultra",
    motionEngine: "gpu_flip",
    glassBlurPx: 12,
    glowIntensityPct: 100,
  };
}

export interface UsePortableThemeOptions {
  readonly storageKeyId?: string;
  readonly storageKeyMode?: string;
  readonly defaultPalette?: ThemePaletteId;
  readonly defaultMode?: ThemeModeSetting;
  readonly defaultUiMode?: UiMode;
  readonly defaultUiEnhancer?: boolean;
  readonly defaultRenderingEngine?: RenderingEngineMode;
  readonly defaultMotionEngine?: MotionEngineMode;
  readonly defaultGlassBlurPx?: number;
  readonly defaultGlowIntensityPct?: number;
  readonly syncPwa?: boolean;
  readonly syncAndroid?: boolean;
}

export interface PortableThemeState {
  readonly paletteId: ThemePaletteId;
  readonly modeSetting: ThemeModeSetting;
  readonly resolvedMode: ResolvedThemeMode;
  readonly uiMode: UiMode;
  readonly uiEnhancer: boolean;
  readonly renderingEngine: RenderingEngineMode;
  readonly motionEngine: MotionEngineMode;
  readonly glassBlurPx: number;
  readonly glowIntensityPct: number;
  readonly setPaletteId: (id: ThemePaletteId) => void;
  readonly setModeSetting: (mode: ThemeModeSetting) => void;
  readonly setUiMode: (mode: UiMode) => void;
  readonly setUiEnhancer: (enabled: boolean) => void;
  readonly setRenderingEngine: (mode: RenderingEngineMode) => void;
  readonly setMotionEngine: (mode: MotionEngineMode) => void;
  readonly setGlassBlurPx: (px: number) => void;
  readonly setGlowIntensityPct: (pct: number) => void;
  readonly toggleLightDark: () => void;
  readonly resetThemeToDefaults: () => void;
}

export type ThemeContextValue = PortableThemeState;

function readStoredValue(primaryKey: string, legacyKeys?: readonly string[]): string | null {
  if (typeof window === "undefined") return null;
  try {
    const val = window.localStorage.getItem(primaryKey);
    if (val !== null) return val;
    if (legacyKeys) {
      for (const lk of legacyKeys) {
        const legacyVal = window.localStorage.getItem(lk);
        if (legacyVal !== null) return legacyVal;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredValue(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-mode access errors
  }
}

function getSystemDarkPreference(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

function applyThemeToDocument(
  paletteId: ThemePaletteId,
  resolvedMode: ResolvedThemeMode,
  uiMode: UiMode,
  renderingEngine: RenderingEngineMode,
  motionEngine: MotionEngineMode,
  glassBlurPx: number,
  glowIntensityPct: number,
): void {
  if (typeof document === "undefined") return;
  initLiquidSpringCurves();
  const root = document.documentElement;
  const isEnhanced = uiMode === "enhanced";
  root.setAttribute("data-theme", paletteId);
  root.setAttribute("data-mode", resolvedMode);
  root.setAttribute("data-ui-mode", uiMode);
  root.setAttribute("data-ui-enhancer", isEnhanced ? "true" : "false");
  root.setAttribute("data-engine-mode", renderingEngine);
  root.setAttribute("data-motion-engine", motionEngine);
  root.classList.toggle("dark", resolvedMode === "dark");
  root.classList.toggle("ui-mode-profesional", uiMode === "profesional");
  root.removeAttribute("data-amoled");

  const effectiveBlur = !isEnhanced || renderingEngine === "crisp" ? 0 : Math.min(glassBlurPx, 12);
  const effectiveGlowScale = !isEnhanced
    ? 0
    : renderingEngine === "crisp"
      ? Math.min(glowIntensityPct, 35) / 100
      : renderingEngine === "balanced"
        ? (glowIntensityPct * 0.72) / 100
        : glowIntensityPct / 100;

  root.style.setProperty("--ui-blur-px", `${effectiveBlur}px`);
  root.style.setProperty("--ui-glow-scale", effectiveGlowScale.toFixed(2));
}

export function usePortableTheme(options: UsePortableThemeOptions = {}): PortableThemeState {
  const platformDefaults = resolvePlatformThemeDefaults();
  const {
    storageKeyId = THEME_STORAGE_KEYS.id,
    storageKeyMode = THEME_STORAGE_KEYS.mode,
    defaultPalette = platformDefaults.palette,
    defaultMode = platformDefaults.mode,
    defaultUiMode,
    defaultUiEnhancer = true,
    defaultRenderingEngine = platformDefaults.renderingEngine,
    defaultMotionEngine = platformDefaults.motionEngine,
    defaultGlassBlurPx = platformDefaults.glassBlurPx,
    defaultGlowIntensityPct = platformDefaults.glowIntensityPct,
    syncPwa = true,
    syncAndroid = true,
  } = options;

  const [paletteId, setPaletteIdState] = useState<ThemePaletteId>(() => {
    const saved = readStoredValue(storageKeyId, LEGACY_STORAGE_KEYS.id);
    if (saved === null) return defaultPalette;
    const normalized = normalizePaletteId(saved, defaultPalette);
    if (!isThemePaletteId(saved)) {
      writeStoredValue(storageKeyId, normalized);
    }
    return normalized;
  });

  const [modeSetting, setModeSettingState] = useState<ThemeModeSetting>(() => {
    const saved = readStoredValue(storageKeyMode, LEGACY_STORAGE_KEYS.mode);
    if (saved === "light" || saved === "dark" || saved === "system") return saved;
    return defaultMode;
  });

  const resolvedDefaultUiMode: UiMode =
    defaultUiMode ?? (defaultUiEnhancer === false ? "biasa" : platformDefaults.uiMode);

  const [uiMode, setUiModeState] = useState<UiMode>(() => {
    const savedUiMode = readStoredValue(THEME_STORAGE_KEYS.uiMode, LEGACY_STORAGE_KEYS.uiMode);
    if (isUiMode(savedUiMode)) return savedUiMode;
    if (savedUiMode === "anti-slop") {
      writeStoredValue(THEME_STORAGE_KEYS.uiMode, "profesional");
      return "profesional";
    }
    const legacyEnhancer = readStoredValue(
      THEME_STORAGE_KEYS.uiEnhancer,
      LEGACY_STORAGE_KEYS.uiEnhancer,
    );
    if (legacyEnhancer === "false") return "biasa";
    if (legacyEnhancer === "true") return "enhanced";
    return resolvedDefaultUiMode;
  });

  const uiEnhancer = uiMode === "enhanced";

  const [renderingEngine, setRenderingEngineState] = useState<RenderingEngineMode>(() => {
    const saved = readStoredValue(
      THEME_STORAGE_KEYS.renderingEngine,
      LEGACY_STORAGE_KEYS.renderingEngine,
    );
    if (saved === "ultra" || saved === "balanced" || saved === "crisp") return saved;
    return defaultRenderingEngine;
  });

  const [motionEngine, setMotionEngineState] = useState<MotionEngineMode>(() => {
    const saved = readStoredValue(
      THEME_STORAGE_KEYS.motionEngine,
      LEGACY_STORAGE_KEYS.motionEngine,
    );
    if (saved === "gpu_flip" || saved === "css_native") return saved;
    return defaultMotionEngine;
  });

  const [glassBlurPx, setGlassBlurPxState] = useState<number>(() => {
    const saved = readStoredValue(THEME_STORAGE_KEYS.glassBlurPx, LEGACY_STORAGE_KEYS.glassBlurPx);
    const parsed = saved !== null ? Number(saved) : Number.NaN;
    return Number.isFinite(parsed) && parsed >= 0 && parsed <= 32
      ? Math.round(parsed)
      : defaultGlassBlurPx;
  });

  const [glowIntensityPct, setGlowIntensityPctState] = useState<number>(() => {
    const saved = readStoredValue(
      THEME_STORAGE_KEYS.glowIntensityPct,
      LEGACY_STORAGE_KEYS.glowIntensityPct,
    );
    const parsed = saved !== null ? Number(saved) : Number.NaN;
    return Number.isFinite(parsed) && parsed >= 0 && parsed <= 150
      ? Math.round(parsed)
      : defaultGlowIntensityPct;
  });

  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(getSystemDarkPreference);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    }
    return undefined;
  }, []);

  const resolvedMode: ResolvedThemeMode = useMemo(() => {
    if (modeSetting === "system") return systemPrefersDark ? "dark" : "light";
    return modeSetting;
  }, [modeSetting, systemPrefersDark]);

  const prevUiModeRef = useRef<UiMode>(uiMode);
  const currentUiModeRef = useRef<UiMode>(uiMode);
  const raf1Ref = useRef<number | null>(null);
  const raf2Ref = useRef<number | null>(null);
  const lastSyncedPwaKeyRef = useRef<string | null>(null);
  const lastSyncedBarKeyRef = useRef<string | null>(null);

  const cancelTransitionRafs = useCallback(() => {
    if (typeof window === "undefined" || typeof window.cancelAnimationFrame !== "function") {
      raf1Ref.current = null;
      raf2Ref.current = null;
      return;
    }
    if (raf1Ref.current !== null) {
      window.cancelAnimationFrame(raf1Ref.current);
      raf1Ref.current = null;
    }
    if (raf2Ref.current !== null) {
      window.cancelAnimationFrame(raf2Ref.current);
      raf2Ref.current = null;
    }
  }, []);

  const scheduleUiModeTransitionRestore = useCallback(() => {
    cancelTransitionRafs();
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
      if (typeof document !== "undefined") {
        document.documentElement.classList.remove("ui-mode-switching");
        document.documentElement.classList.add("theme-transition-ready");
      }
      return;
    }
    raf1Ref.current = window.requestAnimationFrame(() => {
      raf1Ref.current = null;
      raf2Ref.current = window.requestAnimationFrame(() => {
        raf2Ref.current = null;
        if (typeof document !== "undefined") {
          document.documentElement.classList.remove("ui-mode-switching");
          document.documentElement.classList.add("theme-transition-ready");
        }
      });
    });
  }, [cancelTransitionRafs]);

  useEffect(() => {
    return () => {
      cancelTransitionRafs();
      if (typeof document !== "undefined") {
        const root = document.documentElement;
        if (root.classList.contains("ui-mode-switching")) {
          root.classList.remove("ui-mode-switching");
          root.classList.add("theme-transition-ready");
        }
      }
    };
  }, [cancelTransitionRafs]);

  useEffect(() => {
    currentUiModeRef.current = uiMode;
    const hasDocument = typeof document !== "undefined";
    const root = hasDocument ? document.documentElement : null;
    const didUiModeChange = uiMode !== prevUiModeRef.current;

    if (didUiModeChange) {
      cancelTransitionRafs();
      if (root) {
        root.classList.remove("theme-transition-ready");
        root.classList.add("ui-mode-switching");
      }
      prevUiModeRef.current = uiMode;
    }

    applyThemeToDocument(
      paletteId,
      resolvedMode,
      uiMode,
      renderingEngine,
      motionEngine,
      glassBlurPx,
      glowIntensityPct,
    );

    const isSwitchingUiMode =
      didUiModeChange || Boolean(root?.classList.contains("ui-mode-switching"));

    if (isSwitchingUiMode) {
      scheduleUiModeTransitionRestore();
    } else if (
      root &&
      !root.classList.contains("theme-transition-ready") &&
      typeof window !== "undefined" &&
      typeof window.requestAnimationFrame === "function"
    ) {
      cancelTransitionRafs();
      raf1Ref.current = window.requestAnimationFrame(() => {
        raf1Ref.current = null;
        if (typeof document !== "undefined") {
          document.documentElement.classList.add("theme-transition-ready");
        }
      });
    }

    const pwaKey = `${paletteId}|${resolvedMode}`;
    let syncedCanvasHex: string | undefined;
    if (syncPwa && lastSyncedPwaKeyRef.current !== pwaKey) {
      const synced = syncPwaThemeMeta({ paletteId, mode: resolvedMode });
      syncedCanvasHex = synced.canvasHex;
      lastSyncedPwaKeyRef.current = pwaKey;
    } else if (!syncPwa) {
      lastSyncedPwaKeyRef.current = null;
    }

    const barKey = `${paletteId}|${resolvedMode}|${uiMode === "biasa" && resolvedMode === "light" ? "biasa-light" : "canvas"}`;
    if (syncAndroid && lastSyncedBarKeyRef.current !== barKey) {
      lastSyncedBarKeyRef.current = barKey;
      void syncAndroidSystemBars({
        paletteId,
        mode: resolvedMode,
        uiMode,
        uiEnhancer,
        ...(syncedCanvasHex !== undefined ? { resolvedCanvasHex: syncedCanvasHex } : {}),
      });
    } else if (!syncAndroid) {
      lastSyncedBarKeyRef.current = null;
    }

    return () => {
      cancelTransitionRafs();
    };
  }, [
    paletteId,
    resolvedMode,
    uiMode,
    uiEnhancer,
    renderingEngine,
    motionEngine,
    glassBlurPx,
    glowIntensityPct,
    syncPwa,
    syncAndroid,
    cancelTransitionRafs,
    scheduleUiModeTransitionRestore,
  ]);

  const setPaletteId = useCallback(
    (id: ThemePaletteId) => {
      setPaletteIdState(id);
      writeStoredValue(storageKeyId, id);
    },
    [storageKeyId],
  );

  const setModeSetting = useCallback(
    (mode: ThemeModeSetting) => {
      setModeSettingState(mode);
      writeStoredValue(storageKeyMode, mode);
    },
    [storageKeyMode],
  );

  const setUiMode = useCallback(
    (mode: UiMode) => {
      if (mode !== currentUiModeRef.current) {
        currentUiModeRef.current = mode;
        if (typeof document !== "undefined") {
          const root = document.documentElement;
          root.classList.remove("theme-transition-ready");
          root.classList.add("ui-mode-switching");
        }
        scheduleUiModeTransitionRestore();
      }
      setUiModeState(mode);
      writeStoredValue(THEME_STORAGE_KEYS.uiMode, mode);
      writeStoredValue(THEME_STORAGE_KEYS.uiEnhancer, mode === "enhanced" ? "true" : "false");
    },
    [scheduleUiModeTransitionRestore],
  );

  const setUiEnhancer = useCallback(
    (enabled: boolean) => {
      setUiMode(enabled ? "enhanced" : "biasa");
    },
    [setUiMode],
  );

  const setRenderingEngine = useCallback((mode: RenderingEngineMode) => {
    setRenderingEngineState(mode);
    writeStoredValue(THEME_STORAGE_KEYS.renderingEngine, mode);
    if (mode === "ultra") {
      setGlassBlurPxState(12);
      writeStoredValue(THEME_STORAGE_KEYS.glassBlurPx, "12");
    } else if (mode === "balanced") {
      setGlassBlurPxState(10);
      writeStoredValue(THEME_STORAGE_KEYS.glassBlurPx, "10");
    }
  }, []);

  const setMotionEngine = useCallback((mode: MotionEngineMode) => {
    setMotionEngineState(mode);
    writeStoredValue(THEME_STORAGE_KEYS.motionEngine, mode);
  }, []);

  const setGlassBlurPx = useCallback((px: number) => {
    const clamped = Math.max(0, Math.min(32, Math.round(px)));
    setGlassBlurPxState(clamped);
    writeStoredValue(THEME_STORAGE_KEYS.glassBlurPx, String(clamped));
  }, []);

  const setGlowIntensityPct = useCallback((pct: number) => {
    const clamped = Math.max(0, Math.min(150, Math.round(pct)));
    setGlowIntensityPctState(clamped);
    writeStoredValue(THEME_STORAGE_KEYS.glowIntensityPct, String(clamped));
  }, []);

  const toggleLightDark = useCallback(() => {
    const next: ResolvedThemeMode = resolvedMode === "light" ? "dark" : "light";
    setModeSetting(next);
  }, [resolvedMode, setModeSetting]);

  const resetThemeToDefaults = useCallback(() => {
    if (typeof window !== "undefined") {
      try {
        for (const key of Object.values(THEME_STORAGE_KEYS)) {
          window.localStorage.removeItem(key);
        }
        window.localStorage.removeItem(storageKeyId);
        window.localStorage.removeItem(storageKeyMode);
        for (const legacyList of Object.values(LEGACY_STORAGE_KEYS)) {
          for (const lk of legacyList) {
            window.localStorage.removeItem(lk);
          }
        }
      } catch {
        // Ignore private-mode storage errors
      }
    }
    const defaults = resolvePlatformThemeDefaults();
    currentUiModeRef.current = defaults.uiMode;
    setPaletteIdState(defaults.palette);
    setModeSettingState(defaults.mode);
    setUiModeState(defaults.uiMode);
    setRenderingEngineState(defaults.renderingEngine);
    setMotionEngineState(defaults.motionEngine);
    setGlassBlurPxState(defaults.glassBlurPx);
    setGlowIntensityPctState(defaults.glowIntensityPct);
    const nextResolved: ResolvedThemeMode =
      defaults.mode === "system" ? (getSystemDarkPreference() ? "dark" : "light") : defaults.mode;
    applyThemeToDocument(
      defaults.palette,
      nextResolved,
      defaults.uiMode,
      defaults.renderingEngine,
      defaults.motionEngine,
      defaults.glassBlurPx,
      defaults.glowIntensityPct,
    );
  }, [storageKeyId, storageKeyMode]);

  return useMemo<PortableThemeState>(
    () => ({
      paletteId,
      modeSetting,
      resolvedMode,
      uiMode,
      uiEnhancer,
      renderingEngine,
      motionEngine,
      glassBlurPx,
      glowIntensityPct,
      setPaletteId,
      setModeSetting,
      setUiMode,
      setUiEnhancer,
      setRenderingEngine,
      setMotionEngine,
      setGlassBlurPx,
      setGlowIntensityPct,
      toggleLightDark,
      resetThemeToDefaults,
    }),
    [
      paletteId,
      modeSetting,
      resolvedMode,
      uiMode,
      uiEnhancer,
      renderingEngine,
      motionEngine,
      glassBlurPx,
      glowIntensityPct,
      setPaletteId,
      setModeSetting,
      setUiMode,
      setUiEnhancer,
      setRenderingEngine,
      setMotionEngine,
      setGlassBlurPx,
      setGlowIntensityPct,
      toggleLightDark,
      resetThemeToDefaults,
    ],
  );
}

export const ThemeContext = createContext<PortableThemeState | null>(null);

const FALLBACK_THEME_STATE: PortableThemeState = {
  paletteId: "template-04",
  modeSetting: "dark",
  resolvedMode: "dark",
  uiMode: "enhanced",
  uiEnhancer: true,
  renderingEngine: "ultra",
  motionEngine: "gpu_flip",
  glassBlurPx: 12,
  glowIntensityPct: 100,
  setPaletteId: () => {},
  setModeSetting: () => {},
  setUiMode: () => {},
  setUiEnhancer: () => {},
  setRenderingEngine: () => {},
  setMotionEngine: () => {},
  setGlassBlurPx: () => {},
  setGlowIntensityPct: () => {},
  toggleLightDark: () => {},
  resetThemeToDefaults: () => {},
};

/**
 * Mengakses state tema aktif di mana pun dalam komponen.
 * Mengembalikan fallback aman apabila dipanggil di luar <ThemeProvider> (mis. pada unit test terisolasi).
 */
export function useTheme(): PortableThemeState {
  return useContext(ThemeContext) ?? FALLBACK_THEME_STATE;
}

export function useOptionalThemeContext(): PortableThemeState | null {
  return useContext(ThemeContext);
}
