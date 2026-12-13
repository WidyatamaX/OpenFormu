import {
  memo,
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Plus, RefreshCw, Search, X } from "lucide-react";
import { MOCK_NUTRIENTS } from "../../data/mock-state";
import { pickLang } from "../../i18n";
import { fetchRemoteCatalogUpdate } from "../../storage/catalogSync";
import { useOptionalThemeContext } from "../../theme";
import type { AppLanguage, FeedClassCode, Ingredient, Nutrient, TableViewTier } from "../../types";
import { cn } from "../../utils/cn";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Input } from "../ui/Input";
import { DatabaseClassTabsBar, type DatabaseClassFilter } from "./DatabaseClassTabsBar";
import { DatabaseColumnControls } from "./DatabaseColumnControls";
import { filterAndGroupIngredients, getCachedIngredientIndex } from "./ingredientIndexCache";
import { UnifiedFeedDatabaseTable } from "./VirtualizedFeedClassTable";

export interface IngredientLibraryPageProps {
  readonly ingredients: readonly Ingredient[];
  readonly allNutrients?: readonly Nutrient[] | undefined;
  readonly customNutrients?: readonly Nutrient[] | undefined;
  readonly language: AppLanguage;
  readonly decimalPlaces?: 0 | 1 | 2 | undefined;
  readonly simpleMode?: boolean | undefined;
  readonly tableViewTier?: TableViewTier | undefined;
  readonly onChangeTableViewTier?: ((tier: TableViewTier) => void) | undefined;
  readonly showNdf?: boolean | undefined;
  readonly showBetn?: boolean | undefined;
  readonly onToggleActive: (id: string, active: boolean) => void;
  readonly onOpenAdd: () => void;
  readonly onEditIngredient?: ((ingredient: Ingredient) => void) | undefined;
  readonly onDeleteIngredient?: ((id: string) => void) | undefined;
  readonly onImportIngredients?: (nextIngredients: readonly Ingredient[]) => void;
}

const BASIC_NUTRIENT_IDS = new Set(["cp", "me_poultry", "tdn", "ee", "cf", "ca", "p"]);
const STANDARD_EXTRA_IDS = new Set(["ndf", "adf", "betn"]);

/**
 * Database Bahan Pakan dikelompokkan berdasarkan 8 klasifikasi bahan pakan standar
 * (IFN / NRC / Hartadi 1980) dengan kontrol Tampilan Kolom (Dasar | Standar | Lanjutan),
 * Popover Kolom, tab horizontal scrollable, dan virtualisasi terpadu lintas Mobile & Desktop.
 */
export const IngredientLibraryPage = memo(function IngredientLibraryPage({
  ingredients,
  allNutrients,
  customNutrients,
  language,
  decimalPlaces = 0,
  simpleMode = true,
  tableViewTier,
  onChangeTableViewTier,
  showNdf = false,
  showBetn = false,
  onToggleActive,
  onOpenAdd,
  onEditIngredient,
  onDeleteIngredient,
  onImportIngredients,
}: IngredientLibraryPageProps) {
  const themeCtx = useOptionalThemeContext();
  const isAntiSlop = themeCtx?.uiMode === "profesional";
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [classFilter, setClassFilter] = useState<DatabaseClassFilter>("all");
  const [syncingDb, setSyncingDb] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{
    readonly tone: "success" | "info" | "error";
    readonly text: string;
  } | null>(null);
  const [collapsedClasses, setCollapsedClasses] = useState<ReadonlySet<FeedClassCode>>(
    () => new Set(),
  );
  const [localTier, setLocalTier] = useState<TableViewTier>(tableViewTier ?? "basic");
  const activeTier: TableViewTier = tableViewTier ?? localTier;
  const [colOverrides, setColOverrides] = useState<Readonly<Record<string, boolean>>>({});
  const [expandNameCol, setExpandNameCol] = useState(false);
  const [nameColWidth, setNameColWidth] = useState<number>(210);
  const dragNameRef = useRef<{ startX: number; startW: number } | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const nutrientsCatalog = useMemo<readonly Nutrient[]>(() => {
    if (allNutrients && allNutrients.length > 0) return allNutrients;
    return [...MOCK_NUTRIENTS, ...(customNutrients ?? [])];
  }, [allNutrients, customNutrients]);

  const handleSelectTier = useCallback(
    (nextTier: TableViewTier) => {
      startTransition(() => {
        setLocalTier(nextTier);
        setColOverrides({});
        onChangeTableViewTier?.(nextTier);
      });
    },
    [onChangeTableViewTier],
  );

  const handleSelectClassFilter = useCallback((next: DatabaseClassFilter) => {
    startTransition(() => {
      setClassFilter(next);
    });
  }, []);

  const handleResetSearch = useCallback(() => setQuery(""), []);
  const handleResetClassFilter = useCallback(() => {
    startTransition(() => {
      setClassFilter("all");
    });
  }, []);
  const handleResetOverrides = useCallback(() => setColOverrides({}), []);

  const isColVisibleByDefault = useCallback(
    (colId: string): boolean => {
      if (colId === "price" || colId === "basis") return true;
      if (colId === "dm") return activeTier !== "basic";
      if (colId === "bounds") return activeTier !== "basic";
      return true;
    },
    [activeTier],
  );

  const isColVisible = useCallback(
    (colId: string): boolean => {
      const override = colOverrides[colId];
      return override !== undefined ? override : isColVisibleByDefault(colId);
    },
    [colOverrides, isColVisibleByDefault],
  );

  const toggleColumn = useCallback(
    (colId: string) => {
      setColOverrides((prev) => {
        const current = prev[colId] ?? isColVisibleByDefault(colId);
        return { ...prev, [colId]: !current };
      });
    },
    [isColVisibleByDefault],
  );

  const candidateNutrients = useMemo(() => {
    return nutrientsCatalog.filter((n) => {
      if (BASIC_NUTRIENT_IDS.has(n.id) || n.isCustom === true) return true;
      if (activeTier === "standard" && STANDARD_EXTRA_IDS.has(n.id)) return true;
      if (showBetn && n.id === "betn") return true;
      if (showNdf && (n.id === "ndf" || n.id === "adf")) return true;
      return activeTier === "advanced";
    });
  }, [nutrientsCatalog, activeTier, showBetn, showNdf]);

  const visibleNutrients = useMemo(
    () => candidateNutrients.filter((n) => isColVisible(n.id)),
    [candidateNutrients, isColVisible],
  );

  const coreCols = useMemo(
    () => ({
      basis: isColVisible("basis"),
      price: isColVisible("price"),
      dm: isColVisible("dm"),
      bounds: isColVisible("bounds"),
    }),
    [isColVisible],
  );

  const hasCustomOverrides = Object.keys(colOverrides).length > 0;

  // WeakMap-cached pre-index & grouping: O(1) on repeat opens or unrelated UI state changes.
  const ingredientIndex = useMemo(
    () => getCachedIngredientIndex(ingredients, language),
    [ingredients, language],
  );

  const groupedByClass = useMemo(
    () => filterAndGroupIngredients(ingredientIndex, deferredQuery, classFilter),
    [ingredientIndex, deferredQuery, classFilter],
  );

  const handleUpdateDatabase = useCallback(async () => {
    setSyncingDb(true);
    setSyncNotice(null);
    try {
      const outcome = await fetchRemoteCatalogUpdate(ingredients);
      if (outcome.status === "updated") {
        onImportIngredients?.(outcome.merged);
        setSyncNotice({
          tone: "success",
          text: pickLang(
            language,
            `Database diperbarui ke v${outcome.version}: +${outcome.addedCount} bahan baru, ${outcome.updatedCount} diperbarui. ${outcome.preservedCustomCount} bahan custom Anda tetap aman.`,
            `Database updated to v${outcome.version}: +${outcome.addedCount} new feeds, ${outcome.updatedCount} updated. Your ${outcome.preservedCustomCount} custom feeds remain safe.`,
          ),
        });
      } else if (outcome.status === "up_to_date") {
        setSyncNotice({
          tone: "info",
          text: pickLang(
            language,
            `Database sudah versi terbaru (v${outcome.version}). ${outcome.preservedCustomCount} bahan custom Anda tetap tersimpan aman.`,
            `Database is already up to date (v${outcome.version}). Your ${outcome.preservedCustomCount} custom feeds are safe.`,
          ),
        });
      } else if (outcome.status === "offline") {
        setSyncNotice({
          tone: "info",
          text: pickLang(
            language,
            outcome.message,
            "Device is offline. Your local database and custom feeds remain fully usable offline.",
          ),
        });
      } else {
        setSyncNotice({
          tone: "error",
          text: outcome.message,
        });
      }
    } finally {
      setSyncingDb(false);
    }
  }, [ingredients, language, onImportIngredients]);

  const handleToggleExpandNameCol = useCallback(() => {
    setExpandNameCol((prev) => !prev);
  }, []);

  const handleStartResizeNameCol = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      dragCleanupRef.current?.();
      setExpandNameCol(false);
      dragNameRef.current = {
        startX: e.clientX,
        startW: nameColWidth,
      };
      let rafId: number | null = null;
      let pendingW: number | null = null;
      const flushW = () => {
        rafId = null;
        if (pendingW !== null) {
          setNameColWidth(pendingW);
          pendingW = null;
        }
      };
      const onMove = (ev: PointerEvent) => {
        if (!dragNameRef.current) return;
        pendingW = Math.max(
          148,
          Math.min(
            440,
            Math.round(dragNameRef.current.startW + (ev.clientX - dragNameRef.current.startX)),
          ),
        );
        if (rafId === null) {
          rafId = requestAnimationFrame(flushW);
        }
      };
      const cleanup = () => {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (pendingW !== null) {
          setNameColWidth(pendingW);
          pendingW = null;
        }
        dragNameRef.current = null;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", cleanup);
        window.removeEventListener("pointercancel", cleanup);
        dragCleanupRef.current = null;
      };
      dragCleanupRef.current = cleanup;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", cleanup);
      window.addEventListener("pointercancel", cleanup);
    },
    [nameColWidth],
  );

  const toggleGroupCollapse = useCallback((code: FeedClassCode) => {
    setCollapsedClasses((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }, []);

  const filterResetKey = `${String(classFilter)}|${deferredQuery.trim().toLowerCase()}`;

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-[-0.025em] text-[var(--text-primary)]">
            {pickLang(language, "Database Kandungan Bahan Pakan", "Feed Ingredient Database")}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {pickLang(
              language,
              "Dikelompokkan berdasarkan 8 klasifikasi bahan pakan standar internasional. Nilai kosong ditampilkan N/A.",
              "Grouped into the 8 standard international feed classes. Missing lab data is marked N/A.",
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={syncingDb}
            onClick={() => void handleUpdateDatabase()}
            title={pickLang(
              language,
              "Ambil pembaruan katalog bahan pakan resmi dari GitHub tanpa menghapus bahan custom Anda",
              "Fetch official feed catalog updates from GitHub without removing your custom feeds",
            )}
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", syncingDb && "animate-spin")}
              aria-hidden="true"
            />
            <span>
              {syncingDb
                ? pickLang(language, "Memeriksa...", "Checking...")
                : pickLang(language, "Update Database", "Update Database")}
            </span>
          </Button>
          <Button variant="primary" size="sm" onClick={onOpenAdd}>
            <Plus className="h-3.5 w-3.5" />
            <span>{pickLang(language, "Tambah Bahan", "Add Feed")}</span>
          </Button>
        </div>
      </div>

      {syncNotice && (
        <div
          role={syncNotice.tone === "error" ? "alert" : "status"}
          className={cn(
            "flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs font-medium",
            syncNotice.tone === "success" &&
              "border-[var(--status-success-border)] bg-[var(--status-success-soft)] text-[var(--text-primary)]",
            syncNotice.tone === "info" &&
              "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]",
            syncNotice.tone === "error" &&
              "border-[var(--status-danger-border)] bg-[var(--status-danger-soft)] text-[var(--status-danger)]",
          )}
        >
          <span>{syncNotice.text}</span>
          <button
            type="button"
            onClick={() => setSyncNotice(null)}
            aria-label={pickLang(language, "Tutup notifikasi", "Dismiss notice")}
            className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-sunken)] hover:text-[var(--text-primary)] md:h-6 md:w-6 md:min-h-0 md:min-w-0"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Pencarian, Baris Tab 8 Kelas yang Bisa Digulir, & Kontrol Tampilan Kolom (Dasar/Standar/Lanjutan) */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={pickLang(
              language,
              "Cari nama bahan, kelas pakan, atau sumber (Hartadi, NRC, Feedipedia)…",
              "Search feed name, feed class, or source (Hartadi, NRC, Feedipedia)…",
            )}
            className="pl-10"
          />
        </div>

        <DatabaseClassTabsBar
          language={language}
          isProfesional={isAntiSlop}
          classFilter={classFilter}
          totalCount={ingredients.length}
          customCount={ingredientIndex.customCount}
          classCounts={ingredientIndex.classCounts}
          onSelectClassFilter={handleSelectClassFilter}
        />

        <DatabaseColumnControls
          language={language}
          isProfesional={isAntiSlop}
          simpleMode={simpleMode}
          activeTier={activeTier}
          candidateNutrients={candidateNutrients}
          visibleNutrientsCount={visibleNutrients.length}
          hasCustomOverrides={hasCustomOverrides}
          isColVisible={isColVisible}
          onSelectTier={handleSelectTier}
          onToggleColumn={toggleColumn}
          onResetOverrides={handleResetOverrides}
        />
      </div>

      {/* Daftar Terpadu Ter-virtualisasi 8 Klasifikasi Bahan Pakan */}
      <div className="selectable-panel space-y-3">
        {groupedByClass.length === 0 ? (
          <Card interactive={false} className="p-6 text-center">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              {ingredients.length === 0
                ? pickLang(
                    language,
                    "Database bahan pakan masih kosong. Tambahkan bahan pakan pertama untuk mulai memformulasi ransum.",
                    "The feed ingredient database is empty. Add your first ingredient to start formulating.",
                  )
                : query.trim() !== ""
                  ? pickLang(
                      language,
                      `Tidak ada bahan pakan yang cocok dengan pencarian “${query}”.`,
                      `No feed ingredients match “${query}”.`,
                    )
                  : classFilter === "custom"
                    ? pickLang(
                        language,
                        "Belum ada bahan custom. Klik 'Tambah Bahan' untuk menambahkan bahan pakan buatan Anda sendiri (ditandai warna kuning dan tidak terhapus saat Update Database).",
                        "No custom feeds yet. Click 'Add Feed' to add your own feed ingredient (highlighted in yellow and preserved during Database Update).",
                      )
                    : pickLang(
                        language,
                        "Tidak ada bahan pakan pada kelas yang dipilih.",
                        "No feed ingredients found in the selected class.",
                      )}
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {ingredients.length === 0 && (
                <Button variant="primary" size="sm" onClick={onOpenAdd}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{pickLang(language, "Tambah Bahan", "Add Feed")}</span>
                </Button>
              )}
              {query.trim() !== "" && (
                <Button variant="secondary" size="sm" onClick={handleResetSearch}>
                  {pickLang(language, "Reset Pencarian", "Reset Search")}
                </Button>
              )}
              {classFilter !== "all" && (
                <Button variant="secondary" size="sm" onClick={handleResetClassFilter}>
                  {pickLang(language, "Tampilkan Semua 8 Kelas", "Show All 8 Classes")}
                </Button>
              )}
            </div>
          </Card>
        ) : (
          <UnifiedFeedDatabaseTable
            groups={groupedByClass}
            collapsedClasses={collapsedClasses}
            language={language}
            decimalPlaces={decimalPlaces}
            simpleMode={simpleMode}
            isProfesional={isAntiSlop}
            expandNameCol={expandNameCol}
            nameColWidth={nameColWidth}
            coreCols={coreCols}
            visibleNutrients={visibleNutrients}
            hasSearchQuery={query.trim() !== ""}
            hasClassFilter={classFilter !== "all"}
            filterResetKey={filterResetKey}
            onToggleGroupCollapse={toggleGroupCollapse}
            onToggleExpandNameCol={handleToggleExpandNameCol}
            onStartResizeNameCol={handleStartResizeNameCol}
            onToggleActive={onToggleActive}
            onEditIngredient={onEditIngredient}
            onDeleteIngredient={onDeleteIngredient}
            onResetSearch={handleResetSearch}
            onResetClassFilter={handleResetClassFilter}
          />
        )}
      </div>
    </div>
  );
});
