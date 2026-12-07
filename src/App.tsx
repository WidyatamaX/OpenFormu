import { useCallback, useMemo, useState } from "react";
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
import { FEED_JSON_MIME } from "./storage";
import { ThemeProvider, useTheme } from "./theme";
import type { Ingredient } from "./types";
import { downloadTextFile } from "./utils/download";
import { isRuminantSpecies } from "./utils/species";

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
  const [visitedRoutes, setVisitedRoutes] = useState<readonly AppRoute[]>(["formulation"]);

  const handleNavigate = useCallback(
    (nextRoute: AppRoute) => {
      setVisitedRoutes((prev) => (prev.includes(nextRoute) ? prev : [...prev, nextRoute]));
      store.setRoute(nextRoute);
    },
    [store],
  );

  const isRouteMounted = (r: AppRoute) => store.route === r || visitedRoutes.includes(r);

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
      store.setRoute("formulation");
    } else if (target === "what_if") {
      setResultSubTab("whatif");
      setResultSpotlight("whatif");
      setMobileStep("results");
      store.setRoute("formulation");
    } else if (target === "fractional_objective") {
      setPrecisionFocusSection("fractional");
      setPrecisionOpen(true);
      store.setRoute("formulation");
    } else if (target === "stochastic_slp") {
      setPrecisionFocusSection("stochastic");
      setPrecisionOpen(true);
      store.setRoute("formulation");
    } else if (target === "enzyme_rumen") {
      setPrecisionFocusSection("enzyme");
      setPrecisionOpen(true);
      store.setRoute("formulation");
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
      amoledPureBlack: themeCtx.amoledPureBlack,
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
      onToggleLanguage={() => store.setLanguage(store.preferences.language === "id" ? "en" : "id")}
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
      {/* Keep-alive primary routes: lazy-mount on first visit, preserve DOM & scroll state across tab switches */}
      {isRouteMounted("formulation") && (
        <div
          data-route-pane="formulation"
          hidden={store.route !== "formulation"}
          aria-hidden={store.route !== "formulation" || undefined}
          className={
            store.route === "formulation" ? "route-pane-enter flex h-full min-h-0 flex-col" : "hidden"
          }
        >
          <FormulationWorkbench
            store={store}
            resultSubTab={resultSubTab}
            onResultSubTabChange={setResultSubTab}
            mobileStep={mobileStep}
            onMobileStepChange={setMobileStep}
            spotlightTarget={resultSpotlight}
            onClearSpotlight={() => setResultSpotlight(null)}
            onOpenSaveDialog={() => setSaveOpen(true)}
            onOpenExportDialog={() => setExportOpen(true)}
            onOpenAddIngredient={() => {
              setEditingDbIngredient(null);
              setAddIngredientOpen(true);
            }}
          />
        </div>
      )}

      {isRouteMounted("ingredients") && (
        <div
          data-route-pane="ingredients"
          hidden={store.route !== "ingredients"}
          aria-hidden={store.route !== "ingredients" || undefined}
          className={store.route === "ingredients" ? "route-pane-enter" : "hidden"}
        >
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
            onOpenAdd={() => {
              setEditingDbIngredient(null);
              setAddIngredientOpen(true);
            }}
            onEditIngredient={(ing) => {
              const dbIng = store.databaseIngredients.find((item) => item.id === ing.id) ?? ing;
              setEditingDbIngredient(dbIng);
              setAddIngredientOpen(true);
            }}
            onImportIngredients={store.importIngredients}
          />
        </div>
      )}

      {isRouteMounted("requirements") && (
        <div
          data-route-pane="requirements"
          hidden={store.route !== "requirements"}
          aria-hidden={store.route !== "requirements" || undefined}
          className={store.route === "requirements" ? "route-pane-enter" : "hidden"}
        >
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
        </div>
      )}

      {isRouteMounted("recipes") && (
        <div
          data-route-pane="recipes"
          hidden={store.route !== "recipes"}
          aria-hidden={store.route !== "recipes" || undefined}
          className={store.route === "recipes" ? "route-pane-enter" : "hidden"}
        >
          <SavedRecipesPage
            recipes={store.recipes}
            nutrientsCatalog={store.allNutrients}
            language={store.preferences.language}
            decimalPlaces={decimalPlaces}
            onLoadRecipe={store.loadRecipe}
            onOpenSaveCurrent={() => setSaveOpen(true)}
            onOpenExport={() => setExportOpen(true)}
            onImportFeedJson={store.importFeedJson}
            onDeleteRecipe={store.deleteRecipe}
          />
        </div>
      )}

      {isRouteMounted("advanced") && (
        <div
          data-route-pane="advanced"
          hidden={store.route !== "advanced"}
          aria-hidden={store.route !== "advanced" || undefined}
          className={store.route === "advanced" ? "route-pane-enter" : "hidden"}
        >
          <AdvancedModulesPreview
            language={store.preferences.language}
            onOpenWorkbench={() => handleNavigate("formulation")}
            onOpenShortcut={handleAdvancedShortcut}
          />
        </div>
      )}

      {isRouteMounted("settings") && (
        <div
          data-route-pane="settings"
          hidden={store.route !== "settings"}
          aria-hidden={store.route !== "settings" || undefined}
          className={store.route === "settings" ? "route-pane-enter" : "hidden"}
        >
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
