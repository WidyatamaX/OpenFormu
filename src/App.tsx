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
import { usePrototypeStore, type AppRoute } from "./hooks/use-prototype-store";
import { usePwaStatus } from "./hooks/use-pwa-status";
import { getNextLanguage } from "./i18n";
import { FEED_JSON_MIME } from "./storage";
import { ThemeProvider, useTheme } from "./theme";
import type { Ingredient } from "./types";
import { downloadTextFile } from "./utils/download";
import { isRuminantSpecies } from "./utils/species";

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
  const [visitedKeepAliveRoutes, setVisitedKeepAliveRoutes] = useState<readonly AppRoute[]>([
    "formulation",
  ]);
  const savedRouteScrollsRef = useRef<Map<AppRoute, Map<HTMLElement, SavedScrollPosition>>>(
    new Map(),
  );
  const savedMainScrollRef = useRef<Map<AppRoute, number>>(new Map());
  const currentRouteRef = useRef<AppRoute>(store.route);
  const themeSignature = `${themeCtx.uiMode}:${themeCtx.paletteId}:${themeCtx.resolvedMode}`;
  const paneThemeSigRef = useRef<Map<AppRoute, string>>(new Map());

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
    // Force style flush so final theme colors apply with transition-duration: 0s before next frame
    void pane.offsetHeight;
    let rafId = 0;
    if (typeof requestAnimationFrame === "function") {
      rafId = requestAnimationFrame(() => {
        delete pane.dataset.themeSnap;
      });
    } else {
      delete pane.dataset.themeSnap;
    }
    return () => {
      if (rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
      delete pane.dataset.themeSnap;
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

  const captureRouteScroll = useCallback((routeToCapture: AppRoute) => {
    if (typeof document === "undefined" || !SCROLL_RESTORE_ROUTES.has(routeToCapture)) return;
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
  }, []);

  useLayoutEffect(() => {
    currentRouteRef.current = store.route;
    if (typeof document === "undefined") return undefined;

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
          if (!el.isConnected) continue;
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
  }, [store.route]);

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
  const handleLoadRecipe = useCallback(
    (recipeId: string) => {
      captureRouteScroll(currentRouteRef.current);
      store.loadRecipe(recipeId);
    },
    [captureRouteScroll, store],
  );

  const decimalPlaces = store.preferences.decimalPlaces ?? 0;
  const hasRumenEvaluation = isRuminantSpecies(store.activeRequirement.species);

  const libraryIngredients = useMemo<readonly Ingredient[]>(() => {
    const activeById = new Map(store.ingredients.map((item) => [item.id, item.isActive] as const));
    return store.databaseIngredients.map((dbIng) => {
      const activeFlag = activeById.get(dbIng.id);
      if (activeFlag === undefined || activeFlag === dbIng.isActive) {
        return dbIng;
      }
      return { ...dbIng, isActive: activeFlag };
    });
  }, [store.databaseIngredients, store.ingredients]);

  const handleExportAllBackup = () => {
    const json = store.exportAllBackupJson();
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(json, `openformu-backup-${dateStamp}.json`, FEED_JSON_MIME);
  };

  const handleAdvancedShortcut = (target: AdvancedShortcutTarget) => {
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
  };

  const handleJumpToRumenEvaluator = () => {
    setPrecisionOpen(false);
    setPrecisionFocusSection(null);
    setResultSubTab("batch");
    setResultSpotlight("rumen");
    setMobileStep("results");
    handleNavigate("formulation");
  };

  const handleToggleLightDark = () => {
    const nextResolved = themeCtx.resolvedMode === "light" ? "dark" : "light";
    themeCtx.toggleLightDark();
    store.updatePreferences({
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
  };

  return (
    <AppShell
      route={store.route}
      onNavigate={handleNavigate}
      language={store.preferences.language}
      theme={themeCtx.resolvedMode}
      onToggleTheme={handleToggleLightDark}
      onToggleLanguage={() => store.setLanguage(getNextLanguage(store.preferences.language))}
      onSelectLanguage={store.setLanguage}
      isOnline={pwa.isOnline}
      offlineReady={pwa.offlineReady}
      needRefresh={pwa.needRefresh}
      canInstall={pwa.canInstall}
      isInstalled={pwa.isInstalled}
      onApplyUpdate={pwa.applyUpdate}
      onInstallApp={() => {
        void pwa.installApp();
      }}
    >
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
          </KeepAliveRouteFreeze>
        </div>
      )}

      {isKeepAliveMounted("ingredients") && (
        <div
          data-route-pane="ingredients"
          data-route-active={store.route === "ingredients" ? "true" : "false"}
          aria-hidden={store.route !== "ingredients" || undefined}
          inert={store.route !== "ingredients"}
          className={store.route === "ingredients" ? "route-pane-enter" : "keep-alive-pane-hidden"}
        >
          <KeepAliveRouteFreeze active={store.route === "ingredients"}>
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
              onImportIngredients={store.importIngredients}
            />
          </KeepAliveRouteFreeze>
        </div>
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
              onSelectAndUse={(id) => {
                store.selectPreset(id);
                handleNavigate("formulation");
              }}
              onCreateProfile={(req) => {
                store.addRequirement(req);
                handleNavigate("formulation");
              }}
            />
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
              onOpenWorkbench={() => handleNavigate("formulation")}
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
              onOpenPrecisionDialog={() => {
                setPrecisionFocusSection(null);
                setPrecisionOpen(true);
              }}
              storageStats={store.storageStats}
              storageWarnings={store.storageWarnings}
              pwaStatus={pwa}
              onExportAllBackup={handleExportAllBackup}
              onResetSampleData={store.resetAllSampleData}
              onClearAllUserData={store.clearAllUserData}
            />
          </KeepAliveRouteFreeze>
        </div>
      )}

      <SaveRecipeDialog
        open={saveOpen}
        defaultName={
          store.preferences.language === "id"
            ? store.activeRequirement.name
            : (store.activeRequirement.nameEn ?? store.activeRequirement.name)
        }
        language={store.preferences.language}
        onClose={() => setSaveOpen(false)}
        onSave={store.saveCurrentRecipe}
      />

      <ExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        ingredients={store.ingredients}
        requirement={store.activeRequirement}
        config={store.config}
        result={store.result}
        nutrientsCatalog={store.allNutrients}
        decimalPlaces={decimalPlaces}
        language={store.preferences.language}
      />

      <AddEditIngredientModal
        open={addIngredientOpen}
        language={store.preferences.language}
        editingIngredient={editingDbIngredient}
        existingIngredients={store.databaseIngredients}
        onClose={() => {
          setAddIngredientOpen(false);
          setEditingDbIngredient(null);
        }}
        onSave={(savedIngredient) => {
          if (editingDbIngredient) {
            store.saveDatabaseIngredientEdit(savedIngredient, editingDbIngredient);
          } else {
            store.addIngredient(savedIngredient);
          }
        }}
      />

      <PrecisionEngineDialog
        open={precisionOpen}
        onClose={() => {
          setPrecisionOpen(false);
          setPrecisionFocusSection(null);
        }}
        config={store.config}
        allNutrients={store.allNutrients}
        stochasticIterations={store.result.stochasticIterations}
        language={store.preferences.language}
        focusSection={precisionFocusSection}
        onClearFocus={() => setPrecisionFocusSection(null)}
        hasRumenEvaluation={hasRumenEvaluation}
        onJumpToRumenEvaluator={handleJumpToRumenEvaluator}
        onUpdatePrecision={store.updatePrecisionConfig}
      />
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
