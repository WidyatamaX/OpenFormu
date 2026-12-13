import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ResultSpotlightTarget, ResultSubTab } from "./components/analytics/ResultsPanel";
import { AddEditIngredientModal } from "./components/database/AddEditIngredientModal";
import { IngredientLibraryPage } from "./components/database/IngredientLibraryPage";
import { RequirementLibraryPage } from "./components/database/RequirementLibraryPage";
import {
  AdvancedModulesPreview,
  type AdvancedShortcutTarget,
} from "./components/formulation/AdvancedModulesPreview";
import {
  FormulationWorkbench,
  type MobileStep,
} from "./components/formulation/FormulationWorkbench";
import {
  PrecisionEngineDialog,
  type PrecisionFocusSection,
} from "./components/formulation/PrecisionEngineDialog";
import { AppShell } from "./components/layout/AppShell";
import { ExportDialog } from "./components/recipes/ExportDialog";
import { SaveRecipeDialog } from "./components/recipes/SaveRecipeDialog";
import { SavedRecipesPage } from "./components/recipes/SavedRecipesPage";
import { SettingsPage } from "./components/settings/SettingsPage";
import { useMobileCarouselSwipe, type MobileCarouselSyncBus } from "./hooks/use-nav-pill-drag";
import { usePrototypeStore, type AppRoute } from "./hooks/use-prototype-store";
import { usePwaStatus } from "./hooks/use-pwa-status";
import { getNextLanguage } from "./i18n";
import { FEED_JSON_MIME } from "./storage/recipeTransfer";
import { ThemeProvider, useTheme } from "./theme";
import type { Ingredient } from "./types";
import { downloadTextFile } from "./utils/download";
import { isRuminantSpecies } from "./utils/species";

const PRIMARY_MOBILE_ROUTES: readonly AppRoute[] = ["formulation", "ingredients", "recipes"];
const KEEP_ALIVE_ROUTES: ReadonlySet<AppRoute> = new Set([
  "formulation",
  "ingredients",
  "requirements",
  "recipes",
  "advanced",
  "settings",
]);
const SCROLL_RESTORE_ROUTES: ReadonlySet<AppRoute> = new Set([
  "formulation",
  "ingredients",
  "requirements",
  "recipes",
]);
const SCROLLABLE_CONTAINER_SELECTOR = ".custom-scrollbar, .workspace-main-scrollbar";
const MOBILE_CAROUSEL_MAX_WIDTH = 768;

const ACTIVE_CLONE_CACHE = new WeakMap<
  Ingredient,
  { activeTrue?: Ingredient; activeFalse?: Ingredient }
>();

function getIngredientWithActiveFlag(
  dbIng: Ingredient,
  activeFlag: boolean | undefined,
): Ingredient {
  if (activeFlag === undefined || activeFlag === dbIng.isActive) {
    return dbIng;
  }
  let entry = ACTIVE_CLONE_CACHE.get(dbIng);
  if (!entry) {
    entry = {};
    ACTIVE_CLONE_CACHE.set(dbIng, entry);
  }
  if (activeFlag) {
    if (!entry.activeTrue) {
      entry.activeTrue = { ...dbIng, isActive: true };
    }
    return entry.activeTrue;
  }
  if (!entry.activeFalse) {
    entry.activeFalse = { ...dbIng, isActive: false };
  }
  return entry.activeFalse;
}

/**
 * Keyed by the `databaseIngredients` array: keeps the previous library array
 * identity when a formulation edit leaves every row's `isActive` flag unchanged,
 * so IngredientLibraryPage's WeakMap index/format caches stay warm.
 */
const LIBRARY_ARRAY_CACHE = new WeakMap<readonly Ingredient[], readonly Ingredient[]>();

function stabilizeLibraryArray(
  key: readonly Ingredient[],
  next: readonly Ingredient[],
): readonly Ingredient[] {
  const prev = LIBRARY_ARRAY_CACHE.get(key);
  if (prev && prev.length === next.length) {
    let identical = true;
    for (let i = 0; i < next.length; i++) {
      if (prev[i] !== next[i]) {
        identical = false;
        break;
      }
    }
    if (identical) return prev;
  }
  LIBRARY_ARRAY_CACHE.set(key, next);
  return next;
}

function readIsMobileCarouselViewport(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.innerWidth === "number" && window.innerWidth > 0) {
    return window.innerWidth < MOBILE_CAROUSEL_MAX_WIDTH;
  }
  return false;
}

/**
 * Prevents hidden keep-alive route subtrees from re-rendering in the background
 * while another tab is active, then immediately syncs them upon reactivation.
 */
const KeepAliveRouteFreeze = memo(
  function KeepAliveRouteFreeze({
    children,
  }: {
    readonly active: boolean;
    readonly children: ReactNode;
  }) {
    return <>{children}</>;
  },
  (_prev, next) => !next.active,
);

interface SavedScrollPosition {
  readonly top: number;
  readonly left: number;
}

function AppContent() {
  const store = usePrototypeStore();
  const pwa = usePwaStatus();
  const themeCtx = useTheme();
  const [saveOpen, setSaveOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [addIngredientOpen, setAddIngredientOpen] = useState(false);
  const [editingDbIngredient, setEditingDbIngredient] = useState<Ingredient | null>(null);
  const [precisionOpen, setPrecisionOpen] = useState(false);
  const [precisionFocusSection, setPrecisionFocusSection] = useState<PrecisionFocusSection | null>(
    null,
  );
  const [resultSubTab, setResultSubTab] = useState<ResultSubTab>("batch");
  const [resultSpotlight, setResultSpotlight] = useState<ResultSpotlightTarget>(null);
  const [mobileStep, setMobileStep] = useState<MobileStep>("ingredients");
  const [isMobileCarouselViewport, setIsMobileCarouselViewport] = useState<boolean>(
    readIsMobileCarouselViewport,
  );
  const [visitedKeepAliveRoutes, setVisitedKeepAliveRoutes] = useState<readonly AppRoute[]>(() =>
    readIsMobileCarouselViewport() ? ["formulation", "ingredients", "recipes"] : ["formulation"],
  );
  const savedRouteScrollsRef = useRef<Map<AppRoute, Map<HTMLElement, SavedScrollPosition>>>(
    new Map(),
  );
  const savedMainScrollRef = useRef<Map<AppRoute, number>>(new Map());
  const currentRouteRef = useRef<AppRoute>(store.route);
  const carouselViewportRef = useRef<HTMLDivElement | null>(null);
  const carouselTrackRef = useRef<HTMLDivElement | null>(null);
  const carouselSyncRef = useRef<MobileCarouselSyncBus>({
    onPillMotionFrame: null,
    onCarouselMotionFrame: null,
    onCarouselReleaseSpring: null,
    onCarouselSettle: null,
    ensurePrimaryTabsMounted: null,
  });
  const themeSignature = `${themeCtx.uiMode}:${themeCtx.paletteId}:${themeCtx.resolvedMode}`;
  const paneThemeSigRef = useRef<Map<AppRoute, string>>(new Map());

  const ensurePrimaryTabsMounted = useCallback(() => {
    setVisitedKeepAliveRoutes((prev) => {
      const next = [...prev];
      let changed = false;
      for (const tab of PRIMARY_MOBILE_ROUTES) {
        if (!next.includes(tab)) {
          next.push(tab);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  useEffect(() => {
    const bus = carouselSyncRef.current;
    bus.ensurePrimaryTabsMounted = ensurePrimaryTabsMounted;
    return () => {
      bus.ensurePrimaryTabsMounted = null;
    };
  }, [ensurePrimaryTabsMounted]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const syncViewport = () => {
      const mobile = readIsMobileCarouselViewport();
      setIsMobileCarouselViewport(mobile);
      if (mobile) {
        ensurePrimaryTabsMounted();
      }
    };
    syncViewport();
    window.addEventListener("resize", syncViewport, { passive: true });
    let mql: MediaQueryList | null = null;
    if (typeof window.matchMedia === "function") {
      try {
        mql = window.matchMedia(`(min-width: ${MOBILE_CAROUSEL_MAX_WIDTH}px)`);
        if (typeof mql.addEventListener === "function") {
          mql.addEventListener("change", syncViewport);
        }
      } catch {
        mql = null;
      }
    }
    return () => {
      window.removeEventListener("resize", syncViewport);
      if (mql && typeof mql.removeEventListener === "function") {
        mql.removeEventListener("change", syncViewport);
      }
    };
  }, [ensurePrimaryTabsMounted]);

  // When unhiding a keep-alive pane after a theme/mode/palette change, snap colors in 0ms
  // so content-visibility:hidden never interpolates from stale cached styles.
  useLayoutEffect(() => {
    if (typeof document === "undefined") return undefined;
    const prevSig = paneThemeSigRef.current.get(store.route);
    paneThemeSigRef.current.set(store.route, themeSignature);
    if (!prevSig || prevSig === themeSignature) return undefined;
    const pane = document.querySelector<HTMLElement>(`[data-route-pane="${store.route}"]`);
    if (!pane) return undefined;
    pane.dataset.themeSnap = "true";
    pane.classList.add("theme-snap-active");
    // Force style flush so final theme colors apply with transition-duration: 0s before next frame
    void pane.offsetHeight;
    let rafId = 0;
    if (typeof requestAnimationFrame === "function") {
      rafId = requestAnimationFrame(() => {
        delete pane.dataset.themeSnap;
        pane.classList.remove("theme-snap-active");
      });
    } else {
      delete pane.dataset.themeSnap;
      pane.classList.remove("theme-snap-active");
    }
    return () => {
      if (rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
      delete pane.dataset.themeSnap;
      pane.classList.remove("theme-snap-active");
    };
  }, [store.route, themeSignature]);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = store.preferences.language;
    }
  }, [store.preferences.language]);

  // Pre-warm the 3 primary tabs (formulation, ingredients, recipes) on idle shortly after mount
  // so even the very first live drag across tabs switches in <10ms on Android ARM.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    if (typeof import.meta !== "undefined" && import.meta.env?.MODE === "test") {
      return undefined;
    }
    const warmPrimaryTabs = () => {
      startTransition(() => {
        setVisitedKeepAliveRoutes((prev) => {
          const next = [...prev];
          let changed = false;
          for (const tab of ["formulation", "ingredients", "recipes"] as const) {
            if (!next.includes(tab)) {
              next.push(tab);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      });
    };
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      const idleId = win.requestIdleCallback(warmPrimaryTabs, { timeout: 250 });
      return () => {
        win.cancelIdleCallback?.(idleId);
      };
    }
    const timerId = window.setTimeout(warmPrimaryTabs, 150);
    return () => {
      window.clearTimeout(timerId);
    };
  }, []);

  const primaryRouteIndex = PRIMARY_MOBILE_ROUTES.indexOf(store.route);
  const isPrimaryRoute = primaryRouteIndex !== -1;
  const activePrimaryIndex = isPrimaryRoute ? primaryRouteIndex : 0;
  const mobileCarouselActive = isMobileCarouselViewport && isPrimaryRoute;
  const isVisualEffectsOff =
    themeCtx.motionEngine === "css_native" || themeCtx.renderingEngine === "crisp";
  const isProfesionalMode = themeCtx.uiMode === "profesional";

  const captureRouteScroll = useCallback(
    (routeToCapture: AppRoute) => {
      if (typeof document === "undefined" || !SCROLL_RESTORE_ROUTES.has(routeToCapture)) return;
      if (isMobileCarouselViewport && PRIMARY_MOBILE_ROUTES.includes(routeToCapture)) {
        // Each primary mobile carousel pane stays mounted with its own persistent scroll container.
        return;
      }
      if (routeToCapture !== "formulation") {
        const mainEl = document.getElementById("main-content");
        if (mainEl) {
          savedMainScrollRef.current.set(routeToCapture, mainEl.scrollTop);
        }
      }
      const pane = document.querySelector<HTMLElement>(`[data-route-pane="${routeToCapture}"]`);
      if (!pane || pane.dataset.routeActive === "false") return;
      const map = new Map<HTMLElement, SavedScrollPosition>();
      const candidates: HTMLElement[] = [
        pane,
        ...Array.from(pane.querySelectorAll<HTMLElement>(SCROLLABLE_CONTAINER_SELECTOR)),
      ];
      for (const el of candidates) {
        if (el.scrollTop > 0 || el.scrollLeft > 0) {
          map.set(el, { top: el.scrollTop, left: el.scrollLeft });
        }
      }
      savedRouteScrollsRef.current.set(routeToCapture, map);
    },
    [isMobileCarouselViewport],
  );

  useLayoutEffect(() => {
    currentRouteRef.current = store.route;
    if (typeof document === "undefined") return undefined;
    if (mobileCarouselActive) return undefined;

    const mainEl = document.getElementById("main-content");
    const targetMainTop =
      store.route !== "formulation" && SCROLL_RESTORE_ROUTES.has(store.route)
        ? (savedMainScrollRef.current.get(store.route) ?? 0)
        : 0;
    const savedInner = SCROLL_RESTORE_ROUTES.has(store.route)
      ? savedRouteScrollsRef.current.get(store.route)
      : undefined;

    if (mainEl && targetMainTop === 0 && mainEl.scrollTop !== 0) {
      mainEl.scrollTop = 0;
    }

    if (targetMainTop === 0 && (!savedInner || savedInner.size === 0)) {
      return undefined;
    }

    let cancelled = false;
    let rafId = 0;

    const restore = (attemptsLeft: number) => {
      if (cancelled) return;
      let needsRetry = false;
      if (mainEl && targetMainTop > 0 && mainEl.isConnected) {
        mainEl.scrollTop = targetMainTop;
        if (Math.abs(mainEl.scrollTop - targetMainTop) > 4 && attemptsLeft > 0) {
          needsRetry = true;
        }
      }
      if (savedInner) {
        for (const [el, pos] of savedInner.entries()) {
          if (!el.isConnected) {
            savedInner.delete(el);
            continue;
          }
          if (pos.top > 0) {
            el.scrollTop = pos.top;
            if (Math.abs(el.scrollTop - pos.top) > 4 && attemptsLeft > 0) {
              needsRetry = true;
            }
          }
          if (pos.left > 0) {
            el.scrollLeft = pos.left;
          }
        }
      }
      if (needsRetry && typeof requestAnimationFrame === "function") {
        rafId = requestAnimationFrame(() => restore(attemptsLeft - 1));
      }
    };

    restore(4);
    return () => {
      cancelled = true;
      if (rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
    };
  }, [mobileCarouselActive, store.route]);

  const storeSetRoute = store.setRoute;

  const handleNavigate = useCallback(
    (nextRoute: AppRoute) => {
      if (nextRoute === currentRouteRef.current) return;
      captureRouteScroll(currentRouteRef.current);
      startTransition(() => {
        if (KEEP_ALIVE_ROUTES.has(nextRoute)) {
          setVisitedKeepAliveRoutes((prev) =>
            prev.includes(nextRoute) ? prev : [...prev, nextRoute],
          );
        }
        storeSetRoute(nextRoute);
      });
    },
    [captureRouteScroll, storeSetRoute],
  );

  const handleCarouselCommitIndex = useCallback(
    (index: number) => {
      const targetRoute = PRIMARY_MOBILE_ROUTES[index];
      if (targetRoute) {
        handleNavigate(targetRoute);
      }
    },
    [handleNavigate],
  );

  const { shouldSuppressClick: shouldSuppressCarouselClick } = useMobileCarouselSwipe({
    viewportRef: carouselViewportRef,
    trackRef: carouselTrackRef,
    enabled: mobileCarouselActive,
    activeIndex: activePrimaryIndex,
    paneCount: PRIMARY_MOBILE_ROUTES.length,
    animate: !isVisualEffectsOff,
    liquidPhysics: !isProfesionalMode && !isVisualEffectsOff,
    syncBusRef: carouselSyncRef,
    onCommitIndex: handleCarouselCommitIndex,
  });

  const isKeepAliveMounted = (r: AppRoute) =>
    store.route === r || visitedKeepAliveRoutes.includes(r);

  const handleOpenSaveDialog = useCallback(() => setSaveOpen(true), []);
  const handleOpenExportDialog = useCallback(() => setExportOpen(true), []);
  const handleClearSpotlight = useCallback(() => setResultSpotlight(null), []);
  const handleOpenAddIngredient = useCallback(() => {
    setEditingDbIngredient(null);
    setAddIngredientOpen(true);
  }, []);
  const handleEditDbIngredient = useCallback(
    (ing: Ingredient) => {
      const dbIng = store.databaseIngredients.find((item) => item.id === ing.id) ?? ing;
      setEditingDbIngredient(dbIng);
      setAddIngredientOpen(true);
    },
    [store.databaseIngredients],
  );
  const {
    loadRecipe: storeLoadRecipe,
    selectPreset: storeSelectPreset,
    addRequirement: storeAddRequirement,
    setLanguage: storeSetLanguage,
    exportAllBackupJson: storeExportAllBackupJson,
    updatePreferences: storeUpdatePreferences,
    saveDatabaseIngredientEdit: storeSaveDatabaseIngredientEdit,
    addIngredient: storeAddIngredient,
    clearAllUserData: storeClearAllUserData,
  } = store;
  const pwaInstallApp = pwa.installApp;

  const handleLoadRecipe = useCallback(
    (recipeId: string) => {
      captureRouteScroll(currentRouteRef.current);
      storeLoadRecipe(recipeId);
    },
    [captureRouteScroll, storeLoadRecipe],
  );

  const decimalPlaces = store.preferences.decimalPlaces ?? 0;
  const hasRumenEvaluation = isRuminantSpecies(store.activeRequirement.species);

  const libraryIngredients = useMemo<readonly Ingredient[]>(() => {
    const activeById = new Map<string, boolean | undefined>();
    for (let i = 0; i < store.ingredients.length; i++) {
      const item = store.ingredients[i]!;
      activeById.set(item.id, item.isActive);
    }
    const next = store.databaseIngredients.map((dbIng) =>
      getIngredientWithActiveFlag(dbIng, activeById.get(dbIng.id)),
    );
    return stabilizeLibraryArray(store.databaseIngredients, next);
  }, [store.databaseIngredients, store.ingredients]);

  const handleExportAllBackup = useCallback(() => {
    const json = storeExportAllBackupJson();
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(json, `openformu-backup-${dateStamp}.json`, FEED_JSON_MIME);
  }, [storeExportAllBackupJson]);

  const handleAdvancedShortcut = useCallback(
    (target: AdvancedShortcutTarget) => {
      if (target === "shadow_price") {
        setResultSubTab("dual");
        setResultSpotlight("dual");
        setMobileStep("results");
        handleNavigate("formulation");
      } else if (target === "what_if") {
        setResultSubTab("whatif");
        setResultSpotlight("whatif");
        setMobileStep("results");
        handleNavigate("formulation");
      } else if (target === "fractional_objective") {
        setPrecisionFocusSection("fractional");
        setPrecisionOpen(true);
        handleNavigate("formulation");
      } else if (target === "stochastic_slp") {
        setPrecisionFocusSection("stochastic");
        setPrecisionOpen(true);
        handleNavigate("formulation");
      } else if (target === "enzyme_rumen") {
        setPrecisionFocusSection("enzyme");
        setPrecisionOpen(true);
        handleNavigate("formulation");
      }
    },
    [handleNavigate],
  );

  const handleJumpToRumenEvaluator = useCallback(() => {
    setPrecisionOpen(false);
    setPrecisionFocusSection(null);
    setResultSubTab("batch");
    setResultSpotlight("rumen");
    setMobileStep("results");
    handleNavigate("formulation");
  }, [handleNavigate]);

  const handleToggleLightDark = useCallback(() => {
    const nextResolved = themeCtx.resolvedMode === "light" ? "dark" : "light";
    themeCtx.toggleLightDark();
    storeUpdatePreferences({
      theme: nextResolved,
      themePalette: themeCtx.paletteId,
      themeModeSetting: nextResolved,
      uiMode: themeCtx.uiMode,
      uiEnhancer: themeCtx.uiEnhancer,
      renderingEngine: themeCtx.renderingEngine,
      motionEngine: themeCtx.motionEngine,
      glassBlurPx: themeCtx.glassBlurPx,
      glowIntensityPct: themeCtx.glowIntensityPct,
    });
  }, [storeUpdatePreferences, themeCtx]);

  const handleToggleLanguage = useCallback(() => {
    storeSetLanguage(getNextLanguage(store.preferences.language));
  }, [store.preferences.language, storeSetLanguage]);

  const handleInstallApp = useCallback(() => {
    void pwaInstallApp();
  }, [pwaInstallApp]);

  const handleSelectAndUseRequirement = useCallback(
    (id: string) => {
      storeSelectPreset(id);
      handleNavigate("formulation");
    },
    [handleNavigate, storeSelectPreset],
  );

  const handleCreateRequirement = useCallback(
    (req: Parameters<typeof storeAddRequirement>[0]) => {
      storeAddRequirement(req);
      handleNavigate("formulation");
    },
    [handleNavigate, storeAddRequirement],
  );

  const handleClearAllUserData = useCallback(async () => {
    await storeClearAllUserData();
    themeCtx.resetThemeToDefaults();
  }, [storeClearAllUserData, themeCtx]);

  const handleOpenWorkbench = useCallback(() => {
    handleNavigate("formulation");
  }, [handleNavigate]);

  const handleOpenPrecisionDialog = useCallback(() => {
    setPrecisionFocusSection(null);
    setPrecisionOpen(true);
  }, []);

  const handleCloseSaveDialog = useCallback(() => setSaveOpen(false), []);
  const handleCloseExportDialog = useCallback(() => setExportOpen(false), []);
  const handleCloseAddIngredient = useCallback(() => {
    setAddIngredientOpen(false);
    setEditingDbIngredient(null);
  }, []);
  const handleSaveIngredient = useCallback(
    (savedIngredient: Ingredient) => {
      if (editingDbIngredient) {
        storeSaveDatabaseIngredientEdit(savedIngredient, editingDbIngredient);
      } else {
        storeAddIngredient(savedIngredient);
      }
    },
    [editingDbIngredient, storeAddIngredient, storeSaveDatabaseIngredientEdit],
  );
  const handleClosePrecisionDialog = useCallback(() => {
    setPrecisionOpen(false);
    setPrecisionFocusSection(null);
  }, []);
  const handleClearPrecisionFocus = useCallback(() => setPrecisionFocusSection(null), []);

  const formulationContent = (
    <FormulationWorkbench
      store={store}
      resultSubTab={resultSubTab}
      onResultSubTabChange={setResultSubTab}
      mobileStep={mobileStep}
      onMobileStepChange={setMobileStep}
      spotlightTarget={resultSpotlight}
      onClearSpotlight={handleClearSpotlight}
      onOpenSaveDialog={handleOpenSaveDialog}
      onOpenExportDialog={handleOpenExportDialog}
      onOpenAddIngredient={handleOpenAddIngredient}
    />
  );

  const ingredientsContent = (
    <IngredientLibraryPage
      ingredients={libraryIngredients}
      allNutrients={store.allNutrients}
      customNutrients={store.config.customNutrients ?? []}
      language={store.preferences.language}
      decimalPlaces={decimalPlaces}
      simpleMode={store.preferences.simpleMode ?? !store.config.enableAdvanceNutrients}
      tableViewTier={
        store.preferences.tableViewTier ??
        (store.config.enableAdvanceNutrients ? "advanced" : "basic")
      }
      onChangeTableViewTier={store.setTableViewTier}
      showNdf={store.config.showNdf === true}
      showBetn={store.config.showBetn === true}
      onToggleActive={store.toggleIngredientActive}
      onOpenAdd={handleOpenAddIngredient}
      onEditIngredient={handleEditDbIngredient}
      onDeleteIngredient={store.deleteIngredient}
      onImportIngredients={store.importIngredients}
    />
  );

  const recipesContent = (
    <SavedRecipesPage
      recipes={store.recipes}
      nutrientsCatalog={store.allNutrients}
      language={store.preferences.language}
      decimalPlaces={decimalPlaces}
      onLoadRecipe={handleLoadRecipe}
      onOpenSaveCurrent={handleOpenSaveDialog}
      onOpenExport={handleOpenExportDialog}
      onImportFeedJson={store.importFeedJson}
      onDeleteRecipe={store.deleteRecipe}
    />
  );

  return (
    <AppShell
      route={store.route}
      onNavigate={handleNavigate}
      language={store.preferences.language}
      theme={themeCtx.resolvedMode}
      onToggleTheme={handleToggleLightDark}
      onToggleLanguage={handleToggleLanguage}
      onSelectLanguage={store.setLanguage}
      isOnline={pwa.isOnline}
      offlineReady={pwa.offlineReady}
      needRefresh={pwa.needRefresh}
      canInstall={pwa.canInstall}
      isInstalled={pwa.isInstalled}
      onApplyUpdate={pwa.applyUpdate}
      onInstallApp={handleInstallApp}
      carouselSyncRef={carouselSyncRef}
      mobileCarouselActive={mobileCarouselActive}
    >
      {/* Mobile (<768px): 3-panel keep-alive horizontal sliding carousel synced 1:1 with MobileBottomNav pill.
          Desktop (>=768px): single active route pane with keep-alive content-visibility caching. */}
      {isMobileCarouselViewport ? (
        <div
          ref={carouselViewportRef}
          data-mobile-carousel="true"
          data-carousel-active={mobileCarouselActive ? "true" : "false"}
          onClickCapture={(event) => {
            if (!shouldSuppressCarouselClick()) return;
            event.preventDefault();
            event.stopPropagation();
          }}
          aria-hidden={!mobileCarouselActive || undefined}
          inert={!mobileCarouselActive}
          className={mobileCarouselActive ? "mobile-carousel-viewport" : "keep-alive-pane-hidden"}
        >
          <div
            ref={carouselTrackRef}
            data-mobile-carousel-track="true"
            className="mobile-carousel-track"
          >
            <div
              data-route-pane="formulation"
              data-carousel-pane="0"
              data-route-active={store.route === "formulation" ? "true" : "false"}
              aria-hidden={store.route !== "formulation" || undefined}
              inert={store.route !== "formulation"}
              className="mobile-carousel-pane flex flex-col overflow-hidden"
            >
              {isKeepAliveMounted("formulation") && (
                <KeepAliveRouteFreeze active={store.route === "formulation"}>
                  {formulationContent}
                </KeepAliveRouteFreeze>
              )}
            </div>

            <div
              data-route-pane="ingredients"
              data-carousel-pane="1"
              data-route-active={store.route === "ingredients" ? "true" : "false"}
              aria-hidden={store.route !== "ingredients" || undefined}
              inert={store.route !== "ingredients"}
              className="mobile-carousel-pane workspace-main-scrollbar mobile-scroll-y overflow-y-auto overscroll-y-contain pb-[calc(5.5rem+var(--safe-area-bottom))]"
            >
              {isKeepAliveMounted("ingredients") && (
                <KeepAliveRouteFreeze active={store.route === "ingredients"}>
                  {ingredientsContent}
                </KeepAliveRouteFreeze>
              )}
            </div>

            <div
              data-route-pane="recipes"
              data-carousel-pane="2"
              data-route-active={store.route === "recipes" ? "true" : "false"}
              aria-hidden={store.route !== "recipes" || undefined}
              inert={store.route !== "recipes"}
              className="mobile-carousel-pane workspace-main-scrollbar mobile-scroll-y overflow-y-auto overscroll-y-contain pb-[calc(5.5rem+var(--safe-area-bottom))]"
            >
              {isKeepAliveMounted("recipes") && (
                <KeepAliveRouteFreeze active={store.route === "recipes"}>
                  {recipesContent}
                </KeepAliveRouteFreeze>
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Keep-alive tabs: preserve cached layout/style via content-visibility:hidden (zero display:none stalls, zero focus/height leak) */}
          {isKeepAliveMounted("formulation") && (
            <div
              data-route-pane="formulation"
              data-route-active={store.route === "formulation" ? "true" : "false"}
              aria-hidden={store.route !== "formulation" || undefined}
              inert={store.route !== "formulation"}
              className={
                store.route === "formulation"
                  ? "route-pane-enter flex h-full min-h-0 flex-col"
                  : "keep-alive-pane-hidden"
              }
            >
              <KeepAliveRouteFreeze active={store.route === "formulation"}>
                {formulationContent}
              </KeepAliveRouteFreeze>
            </div>
          )}

          {isKeepAliveMounted("ingredients") && (
            <div
              data-route-pane="ingredients"
              data-route-active={store.route === "ingredients" ? "true" : "false"}
              aria-hidden={store.route !== "ingredients" || undefined}
              inert={store.route !== "ingredients"}
              className={
                store.route === "ingredients" ? "route-pane-enter" : "keep-alive-pane-hidden"
              }
            >
              <KeepAliveRouteFreeze active={store.route === "ingredients"}>
                {ingredientsContent}
              </KeepAliveRouteFreeze>
            </div>
          )}

          {isKeepAliveMounted("recipes") && (
            <div
              data-route-pane="recipes"
              data-route-active={store.route === "recipes" ? "true" : "false"}
              aria-hidden={store.route !== "recipes" || undefined}
              inert={store.route !== "recipes"}
              className={store.route === "recipes" ? "route-pane-enter" : "keep-alive-pane-hidden"}
            >
              <KeepAliveRouteFreeze active={store.route === "recipes"}>
                {recipesContent}
              </KeepAliveRouteFreeze>
            </div>
          )}
        </>
      )}

      {isKeepAliveMounted("requirements") && (
        <div
          data-route-pane="requirements"
          data-route-active={store.route === "requirements" ? "true" : "false"}
          aria-hidden={store.route !== "requirements" || undefined}
          inert={store.route !== "requirements"}
          className={store.route === "requirements" ? "route-pane-enter" : "keep-alive-pane-hidden"}
        >
          <KeepAliveRouteFreeze active={store.route === "requirements"}>
            <RequirementLibraryPage
              requirements={store.requirements}
              activeRequirementId={store.activeRequirement.id}
              language={store.preferences.language}
              decimalPlaces={decimalPlaces}
              simpleMode={store.preferences.simpleMode ?? !store.config.enableAdvanceNutrients}
              onSelectAndUse={handleSelectAndUseRequirement}
              onCreateProfile={handleCreateRequirement}
            />
          </KeepAliveRouteFreeze>
        </div>
      )}

      {isKeepAliveMounted("advanced") && (
        <div
          data-route-pane="advanced"
          data-route-active={store.route === "advanced" ? "true" : "false"}
          aria-hidden={store.route !== "advanced" || undefined}
          inert={store.route !== "advanced"}
          className={store.route === "advanced" ? "route-pane-enter" : "keep-alive-pane-hidden"}
        >
          <KeepAliveRouteFreeze active={store.route === "advanced"}>
            <AdvancedModulesPreview
              language={store.preferences.language}
              onOpenWorkbench={handleOpenWorkbench}
              onOpenShortcut={handleAdvancedShortcut}
            />
          </KeepAliveRouteFreeze>
        </div>
      )}

      {isKeepAliveMounted("settings") && (
        <div
          data-route-pane="settings"
          data-route-active={store.route === "settings" ? "true" : "false"}
          aria-hidden={store.route !== "settings" || undefined}
          inert={store.route !== "settings"}
          className={store.route === "settings" ? "route-pane-enter" : "keep-alive-pane-hidden"}
        >
          <KeepAliveRouteFreeze active={store.route === "settings"}>
            <SettingsPage
              preferences={store.preferences}
              onUpdate={store.updatePreferences}
              config={store.config}
              onToggleAdvance={store.toggleAdvanceNutrients}
              onToggleShowNdf={store.toggleShowNdf}
              onToggleShowBetn={store.toggleShowBetn}
              onSetDecimalPlaces={store.setDecimalPlaces}
              onSetTableViewTier={store.setTableViewTier}
              onSetGlobalZeroInclusion={store.setGlobalZeroInclusion}
              onOpenPrecisionDialog={handleOpenPrecisionDialog}
              storageStats={store.storageStats}
              storageWarnings={store.storageWarnings}
              pwaStatus={pwa}
              onExportAllBackup={handleExportAllBackup}
              onResetSampleData={store.resetAllSampleData}
              onClearAllUserData={handleClearAllUserData}
            />
          </KeepAliveRouteFreeze>
        </div>
      )}

      {saveOpen && (
        <SaveRecipeDialog
          open={saveOpen}
          defaultName={
            store.preferences.language === "id"
              ? store.activeRequirement.name
              : (store.activeRequirement.nameEn ?? store.activeRequirement.name)
          }
          existingRecipes={store.recipes}
          language={store.preferences.language}
          onClose={handleCloseSaveDialog}
          onSave={store.saveCurrentRecipe}
        />
      )}

      {exportOpen && (
        <ExportDialog
          open={exportOpen}
          onClose={handleCloseExportDialog}
          ingredients={store.ingredients}
          requirement={store.activeRequirement}
          config={store.config}
          result={store.result}
          nutrientsCatalog={store.allNutrients}
          decimalPlaces={decimalPlaces}
          language={store.preferences.language}
        />
      )}

      {addIngredientOpen && (
        <AddEditIngredientModal
          open={addIngredientOpen}
          language={store.preferences.language}
          editingIngredient={editingDbIngredient}
          existingIngredients={store.databaseIngredients}
          onClose={handleCloseAddIngredient}
          onSave={handleSaveIngredient}
        />
      )}

      {precisionOpen && (
        <PrecisionEngineDialog
          open={precisionOpen}
          onClose={handleClosePrecisionDialog}
          config={store.config}
          allNutrients={store.allNutrients}
          stochasticIterations={store.result.stochasticIterations}
          language={store.preferences.language}
          focusSection={precisionFocusSection}
          onClearFocus={handleClearPrecisionFocus}
          hasRumenEvaluation={hasRumenEvaluation}
          onJumpToRumenEvaluator={handleJumpToRumenEvaluator}
          onUpdatePrecision={store.updatePrecisionConfig}
        />
      )}
    </AppShell>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}

export default App;
