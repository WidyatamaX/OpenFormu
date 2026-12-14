import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Layers, Plus, Search, SlidersHorizontal, Table } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { FEED_CLASSES, getFeedClassLabel } from "../../data/feed-classes";
import { getFeedClassCached } from "../database/ingredientIndexCache";
import { useLiquidScrollSource } from "../../hooks/use-liquid-scroll";
import { useIsDesktopLayout } from "../../hooks/use-media-query";
import type { PrototypeStore } from "../../hooks/use-prototype-store";
import { getFormulationStatusLabel, pickLang } from "../../i18n";
import { useOptionalThemeContext } from "../../theme";
import type { ConflictDiagnostic, FeedClassCode, Ingredient, TableViewTier } from "../../types";
import { cn } from "../../utils/cn";
import { formatCurrencyIdr } from "../../utils/locale-number";
import {
  ResultsPanel,
  type ResultSpotlightTarget,
  type ResultSubTab,
} from "../analytics/ResultsPanel";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Input } from "../ui/Input";
import { SegmentedTabs } from "../ui/SegmentedTabs";
import { ThemedSelect, type ThemedSelectOption } from "../ui/ThemedSelect";
import { AllIngredientsCatalogTable } from "./AllIngredientsCatalogTable";
import { IngredientDesktopTable } from "./IngredientDesktopTable";
import { IngredientDetailSheet } from "./IngredientDetailSheet";
import { IngredientMobileCards } from "./IngredientMobileCards";
import { MobileStickyActionBar } from "./MobileStickyActionBar";
import { NutrientTargetsPanel } from "./NutrientTargetsPanel";
import { WorkbenchToolbar } from "./WorkbenchToolbar";

export type MobileStep = "ingredients" | "targets" | "results";

export interface FormulationWorkbenchProps {
  readonly store: PrototypeStore;
  readonly resultSubTab?: ResultSubTab | undefined;
  readonly onResultSubTabChange?: ((tab: ResultSubTab) => void) | undefined;
  readonly mobileStep?: MobileStep | undefined;
  readonly onMobileStepChange?: ((step: MobileStep) => void) | undefined;
  readonly spotlightTarget?: ResultSpotlightTarget;
  readonly onClearSpotlight?: (() => void) | undefined;
  readonly onOpenSaveDialog: () => void;
  readonly onOpenExportDialog: () => void;
  readonly onOpenAddIngredient: () => void;
}

const EMPTY_CONFLICTS: readonly ConflictDiagnostic[] = [];
const catalogHaystackCache = new WeakMap<
  Ingredient,
  Map<string, { readonly feedClass: FeedClassCode; readonly haystack: string }>
>();

function getCatalogSearchEntry(
  ing: Ingredient,
  language: string,
  classLabelByCode: ReadonlyMap<FeedClassCode, string>,
): { readonly feedClass: FeedClassCode; readonly haystack: string } {
  let byLang = catalogHaystackCache.get(ing);
  if (!byLang) {
    byLang = new Map();
    catalogHaystackCache.set(ing, byLang);
  }
  const existing = byLang.get(language);
  if (existing) return existing;
  const feedClass = getFeedClassCached(ing);
  const entry = {
    feedClass,
    haystack:
      `${ing.name} ${ing.nameEn ?? ""} ${ing.source} ${classLabelByCode.get(feedClass) ?? ""}`.toLowerCase(),
  };
  byLang.set(language, entry);
  return entry;
}

/** Freezes hidden keep-alive mobile step subtrees so background tabs skip React re-renders. */
const KeepAliveStepFreeze = memo(
  function KeepAliveStepFreeze({
    children,
  }: {
    readonly active: boolean;
    readonly children: ReactNode;
  }) {
    return <>{children}</>;
  },
  (_prev, next) => !next.active,
);

export const FormulationWorkbench = memo(function FormulationWorkbench({
  store,
  resultSubTab,
  onResultSubTabChange,
  mobileStep: controlledMobileStep,
  onMobileStepChange,
  spotlightTarget = null,
  onClearSpotlight,
  onOpenSaveDialog,
  onOpenExportDialog,
  onOpenAddIngredient,
}: FormulationWorkbenchProps) {
  const [localMobileStep, setLocalMobileStep] = useState<MobileStep>("ingredients");
  const activeMobileStep = controlledMobileStep ?? localMobileStep;
  const [visitedMobileSteps, setVisitedMobileSteps] = useState<readonly MobileStep[]>([
    activeMobileStep,
  ]);
  if (!visitedMobileSteps.includes(activeMobileStep)) {
    setVisitedMobileSteps([...visitedMobileSteps, activeMobileStep]);
  }
  const [catalogSearch, setCatalogSearch] = useState("");
  const deferredCatalogSearch = useDeferredValue(catalogSearch);
  const [catalogClassFilter, setCatalogClassFilter] = useState<"all" | FeedClassCode>("all");
  const [catalogExpanded, setCatalogExpanded] = useState(true);
  const [mobileTableMode, setMobileTableMode] = useState(false);
  const [editingIngredientId, setEditingIngredientId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [mobileControlsCollapsed, setMobileControlsCollapsed] = useState(false);
  const isDesktopLayout = useIsDesktopLayout();

  const mobileScrollRef = useRef<HTMLDivElement | null>(null);
  const desktopMainScrollRef = useRef<HTMLDivElement | null>(null);
  const toolbarWrapRef = useRef<HTMLDivElement | null>(null);
  const toolbarSentinelRef = useRef<HTMLDivElement | null>(null);
  const compactOverlayRef = useRef<HTMLDivElement | null>(null);
  const compactControlsBtnRef = useRef<HTMLButtonElement | null>(null);

  // Zero-CLS, Zero-React-Re-Render compact summary overlay via Two-Observer Hysteresis (24px deadband).
  // Works reliably for both 1px/frame slow finger drag and fast flicks without scroll listeners.
  useEffect(() => {
    if (isDesktopLayout) return undefined;
    const scroller = mobileScrollRef.current;
    const sentinel = toolbarSentinelRef.current;
    const overlay = compactOverlayRef.current;
    if (!scroller || !sentinel || !overlay) return undefined;

    let isVisible = false;
    const applyCompactState = (visible: boolean) => {
      isVisible = visible;
      overlay.dataset.compactVisible = visible ? "true" : "false";
      overlay.setAttribute("aria-hidden", visible ? "false" : "true");
      (overlay as HTMLDivElement & { inert?: boolean }).inert = !visible;
      if (compactControlsBtnRef.current) {
        compactControlsBtnRef.current.tabIndex = visible ? 0 : -1;
      }
    };

    applyCompactState(false);

    if (typeof IntersectionObserver !== "function") {
      return undefined;
    }

    // Show once sentinel has scrolled >= 24px past scroller top (rootMargin +24px expands top edge upward)
    const showObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry || isVisible) return;
        const rootTop = entry.rootBounds?.top ?? 0;
        if (!entry.isIntersecting && entry.boundingClientRect.top <= rootTop + 1) {
          applyCompactState(true);
        }
      },
      {
        root: scroller,
        rootMargin: "24px 0px 0px 0px",
        threshold: 0,
      },
    );

    // Hide once sentinel returns into view at scroller top (24px hysteresis prevents oscillation/blink)
    const hideObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry || !isVisible) return;
        const rootTop = entry.rootBounds?.top ?? 0;
        if (entry.isIntersecting || entry.boundingClientRect.top > rootTop) {
          applyCompactState(false);
        }
      },
      {
        root: scroller,
        rootMargin: "0px 0px 0px 0px",
        threshold: 0,
      },
    );

    showObserver.observe(sentinel);
    hideObserver.observe(sentinel);
    return () => {
      showObserver.disconnect();
      hideObserver.disconnect();
    };
  }, [isDesktopLayout]);

  const handleMobileStepChange = useCallback(
    (nextStep: MobileStep) => {
      setVisitedMobileSteps((prev) => (prev.includes(nextStep) ? prev : [...prev, nextStep]));
      if (onMobileStepChange) {
        onMobileStepChange(nextStep);
      } else {
        setLocalMobileStep(nextStep);
      }
      const scroller = mobileScrollRef.current;
      if (scroller) {
        const toolbarHeight = toolbarWrapRef.current?.offsetHeight ?? 0;
        if (scroller.scrollTop > toolbarHeight) {
          scroller.scrollTop = toolbarHeight;
        }
      }
    },
    [onMobileStepChange],
  );

  const isMobileStepMounted = (step: MobileStep) =>
    activeMobileStep === step || visitedMobileSteps.includes(step);

  const handleOpenMobileControls = useCallback(() => {
    setMobileControlsCollapsed(false);
    mobileScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const handleOpenDetail = useCallback((ing: Ingredient) => {
    setEditingIngredientId(ing.id);
  }, []);

  const handleToggleInspector = useCallback(() => {
    setInspectorOpen((prev) => !prev);
  }, []);

  const handleCollapseInspector = useCallback(() => {
    setInspectorOpen(false);
  }, []);

  const { updateIngredient } = store;

  const handleToggleCatalogActive = useCallback(
    (id: string, active: boolean) => {
      updateIngredient(id, { isActive: active });
    },
    [updateIngredient],
  );

  const handleActivateSuggestedIngredient = useCallback(
    (id: string, options?: { readonly relaxAntiZero?: boolean }) => {
      updateIngredient(id, {
        isActive: true,
        ...(options?.relaxAntiZero
          ? { zeroInclusionRule: { enforceNonZero: false, minIfSelected: 0 } }
          : {}),
      });
    },
    [updateIngredient],
  );

  const handleActivateSuggestedPair = useCallback(
    (ids: readonly string[], options?: { readonly relaxAntiZero?: boolean }) => {
      for (const id of ids) {
        updateIngredient(id, {
          isActive: true,
          ...(options?.relaxAntiZero
            ? { zeroInclusionRule: { enforceNonZero: false, minIfSelected: 0 } }
            : {}),
        });
      }
    },
    [updateIngredient],
  );

  const handleResetCatalogFilter = useCallback(() => {
    setCatalogSearch("");
    setCatalogClassFilter("all");
  }, []);

  const handleToggleMobileCollapsed = useCallback(() => {
    setMobileControlsCollapsed((prev) => !prev);
  }, []);

  const handleShowResultsStep = useCallback(() => {
    handleMobileStepChange("results");
  }, [handleMobileStepChange]);

  const handleCloseDetail = useCallback(() => {
    setEditingIngredientId(null);
  }, []);

  const handleCatalogClassChange = useCallback((val: string) => {
    setCatalogClassFilter(val === "all" ? "all" : (Number(val) as FeedClassCode));
  }, []);

  const handleToggleCatalogExpanded = useCallback(() => {
    setCatalogExpanded((prev) => !prev);
  }, []);

  const handleToggleMobileTableMode = useCallback(() => {
    setMobileTableMode((v) => !v);
  }, []);

  const language = store.preferences.language;
  const themeCtx = useOptionalThemeContext();
  const uiMode = themeCtx?.uiMode ?? "enhanced";
  const isAntiSlop = uiMode === "profesional";
  const isEnhanced = uiMode === "enhanced";
  const isInstantMode = themeCtx?.motionEngine === "css_native";

  useLiquidScrollSource(
    mobileScrollRef,
    isEnhanced && !isInstantMode && !isDesktopLayout,
    activeMobileStep,
  );
  useLiquidScrollSource(
    desktopMainScrollRef,
    isEnhanced && !isInstantMode && isDesktopLayout,
    catalogExpanded ? 1 : 0,
  );
  const simpleMode = store.preferences.simpleMode ?? !store.config.enableAdvanceNutrients;
  const showNdf = store.config.showNdf === true;
  const showBetn = store.config.showBetn === true;
  const decimalPlaces: 0 | 1 | 2 = store.preferences.decimalPlaces ?? 0;
  const tableViewTier: TableViewTier =
    store.preferences.tableViewTier ?? (store.config.enableAdvanceNutrients ? "advanced" : "basic");
  const activeSpecies = store.activeRequirement.species;

  const catalogClassOptions = useMemo<readonly ThemedSelectOption[]>(
    () => [
      {
        value: "all",
        label: pickLang(language, "Semua 8 Kelas Pakan", "All 8 Feed Classes"),
      },
      ...FEED_CLASSES.map((fc) => ({
        value: String(fc.code),
        label: getFeedClassLabel(language, fc.code),
        group: pickLang(language, "Klasifikasi Standar (IFN / NRC)", "Standard Feed Classes"),
      })),
    ],
    [language],
  );

  // Tabel 1: Khusus pakan yang digunakan (aktif)
  const usedIngredients = useMemo(
    () => store.ingredients.filter((i) => i.isActive !== false),
    [store.ingredients],
  );

  const catalogClassLabelMap = useMemo(() => {
    const map = new Map<FeedClassCode, string>();
    for (const fc of FEED_CLASSES) {
      map.set(fc.code, getFeedClassLabel(language, fc.code));
    }
    return map;
  }, [language]);

  // Tabel 2: Daftar semua bahan (hanya dihitung pada Desktop ketika katalog aktif/terlihat)
  const allCatalogFiltered = useMemo(() => {
    if (!isDesktopLayout) return store.ingredients;
    const q = deferredCatalogSearch.trim().toLowerCase();
    if (!q && catalogClassFilter === "all") return store.ingredients;
    const matched: Ingredient[] = [];
    for (let i = 0; i < store.ingredients.length; i++) {
      const ing = store.ingredients[i]!;
      const entry = getCatalogSearchEntry(ing, language, catalogClassLabelMap);
      if (catalogClassFilter !== "all" && entry.feedClass !== catalogClassFilter) continue;
      if (q && !entry.haystack.includes(q)) continue;
      matched.push(ing);
    }
    return matched;
  }, [
    isDesktopLayout,
    store.ingredients,
    deferredCatalogSearch,
    catalogClassFilter,
    language,
    catalogClassLabelMap,
  ]);

  const mobileStepOptions = useMemo(
    () => [
      {
        value: "ingredients" as const,
        label: pickLang(language, "1. Bahan", "1. Feeds"),
        badge: usedIngredients.length,
      },
      { value: "targets" as const, label: pickLang(language, "2. Target", "2. Targets") },
      { value: "results" as const, label: pickLang(language, "3. Hasil", "3. Results") },
    ],
    [language, usedIngredients.length],
  );

  const editingIngredient: Ingredient | null = useMemo(
    () => store.ingredients.find((i) => i.id === editingIngredientId) ?? null,
    [store.ingredients, editingIngredientId],
  );

  const targetPanel = (
    <NutrientTargetsPanel
      requirement={store.activeRequirement}
      allNutrients={store.allNutrients}
      allIngredients={store.ingredients}
      config={store.config}
      result={store.result}
      verifiedSuggestions={store.verifiedSuggestions ?? null}
      activeBasis={store.config.activeBasis}
      targetInputMode={store.config.targetInputMode ?? "range"}
      onChangeTargetInputMode={store.setTargetInputMode}
      onActivateSuggestedIngredient={handleActivateSuggestedIngredient}
      onActivateSuggestedPair={handleActivateSuggestedPair}
      enableAdvance={store.config.enableAdvanceNutrients}
      tableViewTier={tableViewTier}
      showNdf={showNdf}
      showBetn={showBetn}
      decimalPlaces={decimalPlaces}
      simpleMode={simpleMode}
      enableDigestible={store.config.enableDigestibleBasis}
      enableStochastic={store.config.enableStochasticSlp === true}
      onToggleDigestible={store.toggleDigestibleBasis}
      nutrientResults={store.result.nutrients}
      conflicts={store.result.conflicts ?? EMPTY_CONFLICTS}
      language={language}
      onUpdateConstraint={store.updateConstraint}
      onAddCustomNutrient={store.addCustomNutrient}
      onRemoveCustomNutrient={store.removeCustomNutrient}
      onUpdateCustomNutrientBasis={store.updateCustomNutrientBasis}
      onCollapse={handleCollapseInspector}
    />
  );

  const resultsPanel = (
    <ResultsPanel
      result={store.result}
      ingredients={store.ingredients}
      allNutrients={store.allNutrients}
      requirement={store.activeRequirement}
      config={store.config}
      decimalPlaces={decimalPlaces}
      simpleMode={simpleMode}
      language={language}
      hideKpiStrip
      {...(resultSubTab !== undefined ? { activeSubTab: resultSubTab } : {})}
      {...(spotlightTarget !== undefined ? { spotlightTarget } : {})}
      {...(onClearSpotlight !== undefined ? { onClearSpotlight } : {})}
      {...(onResultSubTabChange !== undefined ? { onSubTabChange: onResultSubTabChange } : {})}
      onSetBatchSize={store.setBatchSizeKg}
      onToggleElastic={store.toggleElasticFallback}
      onSetManualLock={store.setManualLock}
      onClearManualLocks={store.clearManualLocks}
    />
  );

  return (
    <div
      ref={mobileScrollRef}
      className="custom-scrollbar mobile-scroll-y flex h-full touch-pan-y flex-col overflow-y-auto overscroll-contain lg:overflow-hidden"
    >
      <div ref={toolbarWrapRef} className="shrink-0">
        <WorkbenchToolbar
          requirements={store.requirements}
          activeRequirement={store.activeRequirement}
          config={store.config}
          result={store.result}
          language={language}
          inspectorOpen={inspectorOpen}
          mobileCollapsed={mobileControlsCollapsed}
          onToggleMobileCollapsed={handleToggleMobileCollapsed}
          onToggleInspector={handleToggleInspector}
          onSelectPreset={store.selectPreset}
          onApplyDynamicRequirement={store.applyDynamicRequirement}
          onSetBasis={store.setActiveBasis}
          onSetMode={store.setOptimizationMode}
          onToggleElastic={store.toggleElasticFallback}
          onOpenSaveDialog={onOpenSaveDialog}
          onOpenExportDialog={onOpenExportDialog}
          onResetMock={store.resetAllMock}
        />
      </div>
      {!isDesktopLayout && (
        <div
          ref={toolbarSentinelRef}
          aria-hidden="true"
          className="pointer-events-none h-px w-full shrink-0 lg:hidden"
        />
      )}

      {(() => {
        const solvingToast = (
          <AnimatePresence>
            {store.isSolving &&
              (isAntiSlop ? (
                <div
                  role="status"
                  aria-live="polite"
                  data-solving-toast="top-right"
                  className="pointer-events-none fixed top-14 right-4 z-[60] flex items-center gap-2 rounded-lg border border-[var(--status-success-border)] bg-[var(--bg-surface-elevated)] px-3.5 py-2 shadow-[var(--shadow-neu-elevated)]"
                >
                  <span
                    aria-hidden="true"
                    className="inline-block h-2 w-2 shrink-0 rounded-full bg-[var(--status-success)]"
                  />
                  <span className="text-[11px] font-bold whitespace-nowrap text-[var(--status-success)]">
                    {pickLang(language, "Menghitung formula optimal…", "Computing optimal ration…")}
                  </span>
                </div>
              ) : (
                <motion.div
                  key="solving-toast"
                  role="status"
                  aria-live="polite"
                  data-solving-toast="top-right"
                  initial={{ opacity: 0, y: -10, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.96 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="acrylic-panel pointer-events-none fixed top-14 right-4 z-[60] flex items-center gap-2.5 rounded-2xl border border-[var(--status-success-border)] px-3.5 py-2 shadow-[0_10px_28px_-8px_rgba(0,0,0,0.28)]"
                >
                  <span
                    aria-hidden="true"
                    className="inline-block h-2 w-2 shrink-0 rounded-full bg-[var(--status-success)] shadow-[0_0_8px_var(--status-success)]"
                  />
                  <span className="text-[11px] font-bold whitespace-nowrap text-[var(--status-success)]">
                    {pickLang(language, "Menghitung formula optimal…", "Computing optimal ration…")}
                  </span>
                  <div className="skeleton-shimmer h-1.5 w-14 shrink-0 rounded-full" />
                </motion.div>
              ))}
          </AnimatePresence>
        );
        return !isDesktopLayout && typeof document !== "undefined"
          ? createPortal(solvingToast, document.body)
          : solvingToast;
      })()}

      {/* Mobile & Tablet Sticky Stepper (< lg): CONSTANT height (0 CLS) + GPU overlay compact bar */}
      {!isDesktopLayout && (
        <div
          className={cn(
            "sticky top-0 z-20 shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 lg:hidden",
            !isAntiSlop && "shadow-[0_2px_10px_rgba(0,0,0,0.06)]",
          )}
        >
          <SegmentedTabs
            ariaLabel={pickLang(language, "Tahapan formulasi mobile", "Mobile formulation steps")}
            value={activeMobileStep}
            onChange={handleMobileStepChange}
            options={mobileStepOptions}
          />

          {/* Out-of-flow GPU-only opaque Solid Glass status & controls pill (0 CLS, 0 scroll blur, 0 re-renders) */}
          <div
            ref={compactOverlayRef}
            data-compact-visible="false"
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute top-full right-3 left-3 z-20 flex items-center justify-between gap-2 border px-3 py-1 text-[11px] opacity-0 -translate-y-2 transition-[transform,opacity] duration-180 ease-[cubic-bezier(0.23,1,0.32,1)] data-[compact-visible=true]:pointer-events-auto data-[compact-visible=true]:translate-y-1.5 data-[compact-visible=true]:opacity-100 motion-reduce:transition-none",
              isAntiSlop
                ? "rounded-md border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] shadow-[0_6px_16px_-6px_rgba(0,0,0,0.22)]"
                : "acrylic-control-capsule rounded-full shadow-[0_8px_20px_-8px_rgba(0,0,0,0.26)]",
            )}
          >
            <div className="flex min-w-0 items-center gap-1.5 truncate">
              <span className="font-bold tabular-nums text-[var(--status-warning)]">
                {store.result.costPerKg !== null
                  ? `${formatCurrencyIdr(store.result.costPerKg)}/kg`
                  : "-"}
              </span>
              <Badge
                tone={
                  store.result.status === "optimal"
                    ? "emerald"
                    : store.result.status === "near_feasible"
                      ? "amber"
                      : "rose"
                }
              >
                {getFormulationStatusLabel(language, store.result.status)}
              </Badge>
            </div>
            <button
              ref={compactControlsBtnRef}
              type="button"
              tabIndex={-1}
              onClick={handleOpenMobileControls}
              className={cn(
                "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 px-2.5 py-1 text-[10px] font-bold text-[var(--text-primary)] md:min-h-7",
                isAntiSlop
                  ? "rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:border-[var(--color-primary)]"
                  : "neu-pill-btn rounded-full",
              )}
            >
              <SlidersHorizontal
                className="h-3 w-3 text-[var(--color-primary)]"
                aria-hidden="true"
              />
              <span>{pickLang(language, "Kontrol", "Controls")}</span>
            </button>
          </div>
        </div>
      )}

      {/* Desktop Workspace (>= 1024px ONLY — avoids mounting hidden desktop tables on mobile) */}
      {isDesktopLayout && (
        <div
          className={cn(
            "grid min-h-0 flex-1 gap-3.5 p-3 lg:px-4",
            !isAntiSlop && "route-pane-enter",
            inspectorOpen ? "lg:grid-cols-[minmax(0,2.7fr)_352px]" : "lg:grid-cols-[minmax(0,1fr)]",
          )}
        >
          {/* Area Kerja Utama dengan scrollbar lebar khusus (.workspace-main-scrollbar) agar jelas dibedakan dari tabel */}
          <div
            ref={desktopMainScrollRef}
            className="workspace-main-scrollbar flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto overscroll-contain pr-2"
          >
            <div className="shrink-0">
              <Card
                interactive={false}
                aria-label={pickLang(language, "Panel Bahan Pakan", "Feed Ingredients Panel")}
                className={cn(
                  "contain-panel selectable-panel flex flex-col overflow-hidden p-3.5",
                  !isAntiSlop && "acrylic-panel",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "inline-flex h-7 w-7 shrink-0 items-center justify-center border border-[var(--status-success-border)] bg-[var(--status-success-soft)] text-[var(--status-success)]",
                        isAntiSlop
                          ? "rounded-lg"
                          : "rounded-xl shadow-[0_0_12px_var(--glow-success-pill,transparent)]",
                      )}
                    >
                      <Layers className="h-4 w-4" />
                    </span>
                    <h2 className="text-sm font-bold tracking-tight text-[var(--text-primary)]">
                      {pickLang(language, "Pakan yang Digunakan", "Used Feed Ingredients")}
                    </h2>
                    <Badge tone="emerald">
                      {usedIngredients.length} {pickLang(language, "bahan", "feeds")}
                    </Badge>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={onOpenAddIngredient}
                    className={cn(!isAntiSlop && "acrylic-control-capsule rounded-xl")}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{pickLang(language, "Tambah Bahan Baru", "Add New Feed")}</span>
                  </Button>
                </div>

                {usedIngredients.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2.5 rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-4 py-8 text-center text-xs text-[var(--text-secondary)]">
                    <p>
                      {pickLang(
                        language,
                        'Belum ada bahan aktif. Centang bahan pada tabel "Daftar Semua Bahan" di bawah atau tambahkan bahan baru.',
                        'No active ingredients yet. Check feeds in the "All Ingredients" table below or add a new feed.',
                      )}
                    </p>
                    <Button variant="primary" size="sm" onClick={onOpenAddIngredient}>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{pickLang(language, "Tambah Bahan Baru", "Add New Feed")}</span>
                    </Button>
                  </div>
                ) : (
                  <IngredientDesktopTable
                    ingredients={usedIngredients}
                    allIngredients={store.ingredients}
                    allNutrients={store.allNutrients}
                    composition={store.result.composition}
                    activeSpecies={activeSpecies}
                    activeBasis={store.config.activeBasis}
                    showAdvanceColumns={store.config.enableAdvanceNutrients}
                    showNdf={showNdf}
                    showBetn={showBetn}
                    tableViewTier={tableViewTier}
                    onChangeTableViewTier={store.setTableViewTier}
                    decimalPlaces={decimalPlaces}
                    simpleMode={simpleMode}
                    scrollMaxHeightClass="max-h-[296px]"
                    language={language}
                    sessionModifiedIngredientIds={store.sessionModifiedIngredientIds}
                    onUpdateIngredient={store.updateIngredient}
                    onResetPriceOverride={store.resetPriceOverride}
                    onResetIngredientSessionEdit={store.resetIngredientSessionEdit}
                    onOpenDetail={handleOpenDetail}
                    onBatchIngredientsUpdate={store.batchUpdateSessionIngredients}
                  />
                )}
              </Card>
            </div>

            <div className="shrink-0">
              <Card
                interactive={false}
                aria-label={pickLang(
                  language,
                  "Tabel Semua Bahan Pakan",
                  "All Feed Ingredients Table",
                )}
                className={cn(
                  "contain-panel selectable-panel flex flex-col overflow-hidden p-3.5",
                  !isAntiSlop && "acrylic-panel",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-bold tracking-tight text-[var(--text-primary)]">
                      {pickLang(language, "Daftar Semua Bahan", "All Ingredients Catalog")}
                    </h2>
                    <Badge tone="neutral">
                      {allCatalogFiltered.length} {pickLang(language, "bahan", "feeds")}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-48">
                      <Search
                        className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                        aria-hidden="true"
                      />
                      <Input
                        type="search"
                        value={catalogSearch}
                        onChange={(e) => setCatalogSearch(e.target.value)}
                        placeholder={pickLang(language, "Cari semua bahan…", "Search all feeds…")}
                        aria-label={pickLang(
                          language,
                          "Cari semua bahan pakan",
                          "Search all feed ingredients",
                        )}
                        className="min-h-11 pl-8 text-xs md:h-8 md:min-h-8"
                      />
                    </div>
                    <div className="w-52">
                      <ThemedSelect
                        ariaLabel={pickLang(
                          language,
                          "Filter kelas bahan pakan",
                          "Filter feed classification",
                        )}
                        modalTitle={pickLang(
                          language,
                          "Filter Kelas Bahan Pakan",
                          "Filter Feed Class",
                        )}
                        value={String(catalogClassFilter)}
                        options={catalogClassOptions}
                        language={language}
                        popoverMinWidthPx={250}
                        onChange={handleCatalogClassChange}
                        className="min-h-11 py-0 text-[11px] md:h-8 md:min-h-8"
                      />
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleToggleCatalogExpanded}
                      aria-expanded={catalogExpanded}
                      className="min-h-11 px-2.5 text-xs md:min-h-8 md:px-2"
                    >
                      <ChevronDown
                        data-open={catalogExpanded ? "true" : "false"}
                        className="mi-accordion-chevron h-3.5 w-3.5"
                        aria-hidden="true"
                      />
                      <span>
                        {catalogExpanded
                          ? pickLang(language, "Tutup", "Hide")
                          : pickLang(language, "Buka", "Show")}
                      </span>
                    </Button>
                  </div>
                </div>

                {catalogExpanded && (
                  <AllIngredientsCatalogTable
                    items={allCatalogFiltered}
                    allNutrients={store.allNutrients}
                    language={language}
                    activeSpecies={activeSpecies}
                    tableViewTier={tableViewTier}
                    showNdf={showNdf}
                    showBetn={showBetn}
                    decimalPlaces={decimalPlaces}
                    simpleMode={simpleMode}
                    searchQuery={deferredCatalogSearch}
                    onToggleActive={handleToggleCatalogActive}
                    onOpenDetail={handleOpenDetail}
                    onResetFilter={handleResetCatalogFilter}
                  />
                )}
              </Card>
            </div>

            <section
              aria-label={pickLang(language, "Panel Hasil Formulasi", "Formulation Results Panel")}
              className="min-h-[260px] shrink-0"
            >
              {resultsPanel}
            </section>
          </div>

          {inspectorOpen && (
            <section
              aria-label={pickLang(language, "Panel Target Nutrien", "Nutrient Targets Panel")}
              className="min-h-0 w-[352px]"
            >
              {targetPanel}
            </section>
          )}
        </div>
      )}

      {/* Mobile & Tablet Stepper Content (< 1024px ONLY — keep-alive steps for instant GPU switches) */}
      {!isDesktopLayout && (
        <div className="mobile-workbench-scroll landscape-workbench-scroll p-3 md:p-4 lg:hidden">
          {isMobileStepMounted("ingredients") && (
            <div
              data-mobile-step-pane="ingredients"
              hidden={activeMobileStep !== "ingredients"}
              aria-hidden={activeMobileStep !== "ingredients" || undefined}
              className={
                activeMobileStep === "ingredients"
                  ? "route-pane-enter selectable-panel space-y-3"
                  : "hidden"
              }
            >
              <KeepAliveStepFreeze active={activeMobileStep === "ingredients"}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-bold text-[var(--text-primary)]">
                      {pickLang(language, "Pakan yang Digunakan", "Used Feed Ingredients")}
                    </h2>
                    <Badge tone="emerald">{usedIngredients.length}</Badge>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-pressed={mobileTableMode}
                      onClick={handleToggleMobileTableMode}
                      className={cn(
                        "min-h-11 min-w-11 px-0 md:min-h-8 md:min-w-8",
                        !isAntiSlop && "neu-pill-btn rounded-lg",
                      )}
                      aria-label={pickLang(
                        language,
                        "Ganti tampilan Kartu atau Tabel Kompak",
                        "Toggle Card or Compact Table View",
                      )}
                    >
                      <Table className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button variant="secondary" size="sm" onClick={onOpenAddIngredient}>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{pickLang(language, "Tambah", "Add")}</span>
                    </Button>
                  </div>
                </div>

                {usedIngredients.length === 0 ? (
                  <Card
                    interactive={false}
                    className="p-6 text-center text-xs text-[var(--text-secondary)]"
                  >
                    <p>
                      {pickLang(
                        language,
                        "Belum ada bahan aktif dalam formulasi. Tambahkan bahan baru atau aktifkan dari Database Bahan.",
                        "No active feeds in this formulation yet. Add a new feed or enable feeds from the Ingredient Database.",
                      )}
                    </p>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={onOpenAddIngredient}
                      className="mt-3"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{pickLang(language, "Tambah Bahan Baru", "Add New Feed")}</span>
                    </Button>
                  </Card>
                ) : mobileTableMode ? (
                  <div className="landscape-table-box h-[55dvh]">
                    <IngredientDesktopTable
                      ingredients={usedIngredients}
                      allIngredients={store.ingredients}
                      allNutrients={store.allNutrients}
                      composition={store.result.composition}
                      activeSpecies={activeSpecies}
                      activeBasis={store.config.activeBasis}
                      showAdvanceColumns={store.config.enableAdvanceNutrients}
                      showNdf={showNdf}
                      showBetn={showBetn}
                      tableViewTier={tableViewTier}
                      onChangeTableViewTier={store.setTableViewTier}
                      decimalPlaces={decimalPlaces}
                      simpleMode={simpleMode}
                      language={language}
                      sessionModifiedIngredientIds={store.sessionModifiedIngredientIds}
                      onUpdateIngredient={store.updateIngredient}
                      onResetPriceOverride={store.resetPriceOverride}
                      onResetIngredientSessionEdit={store.resetIngredientSessionEdit}
                      onOpenDetail={handleOpenDetail}
                      onBatchIngredientsUpdate={store.batchUpdateSessionIngredients}
                    />
                  </div>
                ) : (
                  <IngredientMobileCards
                    ingredients={usedIngredients}
                    activeSpecies={activeSpecies}
                    activeBasis={store.config.activeBasis}
                    decimalPlaces={decimalPlaces}
                    simpleMode={simpleMode}
                    language={language}
                    sessionModifiedIngredientIds={store.sessionModifiedIngredientIds}
                    onUpdateIngredient={store.updateIngredient}
                    onResetPriceOverride={store.resetPriceOverride}
                    onResetIngredientSessionEdit={store.resetIngredientSessionEdit}
                    onOpenDetail={handleOpenDetail}
                  />
                )}
              </KeepAliveStepFreeze>
            </div>
          )}

          {isMobileStepMounted("targets") && (
            <div
              data-mobile-step-pane="targets"
              hidden={activeMobileStep !== "targets"}
              aria-hidden={activeMobileStep !== "targets" || undefined}
              className={activeMobileStep === "targets" ? "route-pane-enter" : "hidden"}
            >
              <KeepAliveStepFreeze active={activeMobileStep === "targets"}>
                {targetPanel}
              </KeepAliveStepFreeze>
            </div>
          )}

          {isMobileStepMounted("results") && (
            <div
              data-mobile-step-pane="results"
              hidden={activeMobileStep !== "results"}
              aria-hidden={activeMobileStep !== "results" || undefined}
              className={activeMobileStep === "results" ? "route-pane-enter" : "hidden"}
            >
              <KeepAliveStepFreeze active={activeMobileStep === "results"}>
                {resultsPanel}
              </KeepAliveStepFreeze>
            </div>
          )}
        </div>
      )}

      <MobileStickyActionBar
        status={store.result.status}
        costPerKg={store.result.costPerKg}
        activeStep={activeMobileStep}
        language={language}
        isSolving={store.isSolving}
        onShowResults={handleShowResultsStep}
      />

      {editingIngredient !== null && (
        <IngredientDetailSheet
          ingredient={editingIngredient}
          allNutrients={store.allNutrients}
          open
          stochasticEnabled={store.config.enableStochasticSlp === true}
          globalZeroInclusion={store.config.globalZeroInclusion}
          decimalPlaces={decimalPlaces}
          isSessionModified={store.sessionModifiedIngredientIds.has(editingIngredient.id)}
          onClose={handleCloseDetail}
          onUpdate={store.updateIngredient}
          onResetPrice={store.resetPriceOverride}
          onResetToDatabase={store.resetIngredientSessionEdit}
          language={language}
        />
      )}
    </div>
  );
});
