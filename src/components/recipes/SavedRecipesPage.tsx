import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { FileText, FolderOpen, Plus, Trash2, Upload } from "lucide-react";
import { MOCK_NUTRIENTS } from "../../data/mock-state";
import { pickLang } from "../../i18n";
import { sanitizeFilenameSlug } from "../../storage/recipeTransfer";
import { useOptionalThemeContext } from "../../theme";
import type { AppLanguage, Nutrient, Recipe } from "../../types";
import { cn } from "../../utils/cn";
import { downloadBinaryFile } from "../../utils/download";
import type { ValidationResult } from "../../utils/validators";
import { Badge } from "../ui/Badge";
import { getRecyclePoolSize } from "../ui/virtualRecyclePool";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";

export interface SavedRecipesPageProps {
  readonly recipes: readonly Recipe[];
  readonly nutrientsCatalog?: readonly Nutrient[];
  readonly language: AppLanguage;
  readonly decimalPlaces?: 0 | 1 | 2 | undefined;
  readonly onLoadRecipe: (id: string) => void;
  readonly onOpenSaveCurrent: () => void;
  readonly onOpenExport: () => void;
  readonly onImportFeedJson?: (
    rawText: string,
  ) => ValidationResult<{ readonly recipe: Recipe; readonly wasIdRenamed: boolean }>;
  readonly onDeleteRecipe?: (id: string) => void;
}

const RECIPE_ROW_HEIGHT_PX = 64;
const RECIPE_VIRTUAL_THRESHOLD = 20;
const RECIPE_OVERSCAN = 4;
const RECIPE_TABLE_MIN_WIDTH_PX = 820;

const RECIPE_COL_STYLES = {
  name: { flex: "1.2 0 210px", minWidth: "210px" } as CSSProperties,
  standard: { flex: "1 0 180px", minWidth: "180px" } as CSSProperties,
  feeds: { width: "68px", flex: "0 0 68px" } as CSSProperties,
  basis: { width: "88px", flex: "0 0 88px" } as CSSProperties,
  actions: { width: "274px", flex: "0 0 274px" } as CSSProperties,
} as const;

interface SavedRecipeRowProps {
  readonly recipe: Recipe;
  readonly activeFeedCount: number;
  readonly language: AppLanguage;
  readonly dmLabel: string;
  readonly exportPdfLabel: string;
  readonly openLabel: string;
  readonly deletePrefix: string;
  readonly translateY?: number | undefined;
  readonly onExportPdf: (recipe: Recipe) => void;
  readonly onLoadRecipe: (id: string) => void;
  readonly onDeleteRecipe?: ((id: string) => void) | undefined;
}

const SavedRecipeRow = memo(function SavedRecipeRow({
  recipe,
  activeFeedCount,
  language,
  dmLabel,
  exportPdfLabel,
  openLabel,
  deletePrefix,
  translateY,
  onExportPdf,
  onLoadRecipe,
  onDeleteRecipe,
}: SavedRecipeRowProps) {
  const rowStyle: CSSProperties =
    translateY !== undefined
      ? {
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: `${RECIPE_ROW_HEIGHT_PX}px`,
          transform: `translate3d(0, ${translateY}px, 0)`,
          contain: "size layout style",
        }
      : {
          height: `${RECIPE_ROW_HEIGHT_PX}px`,
          contain: "size layout style",
        };

  return (
    <tr
      role="row"
      style={rowStyle}
      className="flex w-full items-center border-b border-[var(--border-subtle)] transition-colors hover:bg-[var(--bg-sunken)]"
    >
      <td
        role="cell"
        style={RECIPE_COL_STYLES.name}
        className="min-w-0 overflow-hidden px-3.5 py-2"
      >
        <div className="truncate font-bold text-[var(--text-primary)]">{recipe.name}</div>
        {recipe.notes && (
          <div className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">{recipe.notes}</div>
        )}
      </td>
      <td
        role="cell"
        style={RECIPE_COL_STYLES.standard}
        className="min-w-0 truncate px-3 py-2 font-medium text-[var(--text-secondary)]"
      >
        {language === "id"
          ? recipe.requirement.name
          : (recipe.requirement.nameEn ?? recipe.requirement.name)}
      </td>
      <td
        role="cell"
        style={RECIPE_COL_STYLES.feeds}
        className="px-2.5 py-2 text-center tabular-nums text-[var(--text-secondary)]"
      >
        {activeFeedCount}
      </td>
      <td
        role="cell"
        style={RECIPE_COL_STYLES.basis}
        className="flex justify-center px-2.5 py-2 text-center"
      >
        <Badge tone={recipe.config?.activeBasis === "dry_matter" ? "emerald" : "sky"}>
          {recipe.config?.activeBasis === "dry_matter" ? dmLabel : "As-Fed"}
        </Badge>
      </td>
      <td
        role="cell"
        style={RECIPE_COL_STYLES.actions}
        className="flex justify-end px-3.5 py-2 text-right"
      >
        <div className="inline-flex items-center justify-end gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onExportPdf(recipe)}
            className="min-h-11 shrink-0 px-3 text-[11px] whitespace-nowrap md:min-h-7 md:px-2.5"
          >
            <FileText
              className="h-3.5 w-3.5 shrink-0 text-[var(--status-success)]"
              aria-hidden="true"
            />
            <span>{exportPdfLabel}</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => onLoadRecipe(recipe.id)}
            className="min-h-11 shrink-0 px-3 text-[11px] whitespace-nowrap md:min-h-7 md:px-2.5"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{openLabel}</span>
          </Button>
          {onDeleteRecipe && (
            <Button
              variant="ghost"
              size="sm"
              aria-label={`${deletePrefix} ${recipe.name}`}
              onClick={() => onDeleteRecipe(recipe.id)}
              className="min-h-11 min-w-11 px-2.5 text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] md:min-h-7 md:min-w-0 md:px-2"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
});

/**
 * Halaman Project Resep yang sederhana & praktis untuk peternak,
 * dengan ekspor khusus ke format PDF yang rapi serta virtualisasi otomatis untuk daftar panjang.
 */
export const SavedRecipesPage = memo(function SavedRecipesPage({
  recipes,
  nutrientsCatalog = MOCK_NUTRIENTS,
  language,
  decimalPlaces = 0,
  onLoadRecipe,
  onOpenSaveCurrent,
  onOpenExport,
  onImportFeedJson,
  onDeleteRecipe,
}: SavedRecipesPageProps) {
  const isAntiSlop = useOptionalThemeContext()?.uiMode === "profesional";
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [notice, setNotice] = useState<{
    readonly tone: "success" | "error";
    readonly text: string;
  } | null>(null);

  const handleImportFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file || !onImportFeedJson) return;
      try {
        const rawText = await file.text();
        const outcome = onImportFeedJson(rawText);
        if (!outcome.ok) {
          setNotice({
            tone: "error",
            text:
              outcome.errors.join(" ") ||
              pickLang(language, "Gagal mengimpor file resep.", "Failed to import recipe file."),
          });
          return;
        }
        const { recipe, wasIdRenamed } = outcome.data;
        setNotice({
          tone: "success",
          text: wasIdRenamed
            ? pickLang(
                language,
                `Resep "${recipe.name}" berhasil diimpor (ID baru dibuat otomatis agar tidak menimpa resep lama).`,
                `Recipe "${recipe.name}" imported (assigned a new ID to avoid overwriting an existing recipe).`,
              )
            : pickLang(
                language,
                `Resep "${recipe.name}" berhasil diimpor.`,
                `Recipe "${recipe.name}" imported successfully.`,
              ),
        });
      } catch (err) {
        setNotice({
          tone: "error",
          text:
            err instanceof Error
              ? err.message
              : pickLang(language, "Gagal membaca file resep.", "Failed to read recipe file."),
        });
      }
    },
    [language, onImportFeedJson],
  );

  const handleExportRecipePdf = useCallback(
    async (recipe: Recipe) => {
      try {
        const mergedMap = new Map<string, Nutrient>(nutrientsCatalog.map((n) => [n.id, n]));
        for (const custom of recipe.config?.customNutrients ?? []) {
          if (!mergedMap.has(custom.id)) {
            mergedMap.set(custom.id, custom);
          }
        }
        const { generateRecipePdf } = await import("../../storage/exportPdf");
        const bytes = generateRecipePdf({
          recipe,
          nutrientsCatalog: Array.from(mergedMap.values()),
          decimalPlaces,
        });
        const filename = `${sanitizeFilenameSlug(recipe.name)}.pdf`;
        downloadBinaryFile(bytes, filename, "application/pdf");
        setNotice({
          tone: "success",
          text: pickLang(
            language,
            `Resep "${recipe.name}" berhasil diekspor ke ${filename}.`,
            `Recipe "${recipe.name}" exported to ${filename}.`,
          ),
        });
      } catch (err) {
        setNotice({
          tone: "error",
          text:
            err instanceof Error
              ? err.message
              : pickLang(
                  language,
                  `Gagal mengekspor PDF untuk resep "${recipe.name}".`,
                  `Failed to export PDF for recipe "${recipe.name}".`,
                ),
        });
      }
    },
    [decimalPlaces, language, nutrientsCatalog],
  );

  const handleExportRecipePdfClick = useCallback(
    (recipe: Recipe) => {
      void handleExportRecipePdf(recipe);
    },
    [handleExportRecipePdf],
  );

  const observeElementOffset = useCallback(
    (
      instance: { scrollElement: HTMLElement | null },
      cb: (offset: number, isScrolling: boolean) => void,
    ) => {
      const el = instance.scrollElement;
      if (!el) return undefined;
      let lastOffset = el.scrollTop;
      let lastCommitTs = 0;
      let rafId: number | null = null;
      let endTimer: ReturnType<typeof setTimeout> | null = null;

      const emit = (isScrolling: boolean, force = false) => {
        const nextTop = el.scrollTop;
        const delta = Math.abs(nextTop - lastOffset);
        if (!force && isScrolling) {
          if (delta < 160) return;
          // Time-gate every in-flight commit (flings included); the 65ms scroll-end
          // timer always commits the exact resting offset.
          const now = performance.now();
          if (now - lastCommitTs < 80) return;
          lastCommitTs = now;
        }
        lastOffset = nextTop;
        if (isScrolling && !force) {
          startTransition(() => cb(nextTop, true));
        } else {
          cb(nextTop, isScrolling);
        }
      };

      emit(false, true);

      const onScroll = () => {
        if (rafId === null) {
          rafId = requestAnimationFrame(() => {
            rafId = null;
            emit(true, false);
          });
        }
        if (endTimer !== null) clearTimeout(endTimer);
        endTimer = setTimeout(() => {
          endTimer = null;
          emit(false, true);
        }, 65);
      };

      el.addEventListener("scroll", onScroll, { passive: true });
      return () => {
        el.removeEventListener("scroll", onScroll);
        if (rafId !== null) cancelAnimationFrame(rafId);
        if (endTimer !== null) clearTimeout(endTimer);
      };
    },
    [],
  );

  const recipeRows = useMemo(
    () =>
      recipes.map((r) => {
        let activeFeedCount = 0;
        for (let i = 0; i < r.ingredients.length; i++) {
          if (r.ingredients[i]!.isActive !== false) activeFeedCount += 1;
        }
        return { recipe: r, activeFeedCount };
      }),
    [recipes],
  );

  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(
    () => typeof window !== "undefined" && window.innerWidth < 768,
  );
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onResize = () => {
      setIsMobileViewport(window.innerWidth < 768);
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const useVirtual = !isMobileViewport && recipeRows.length > RECIPE_VIRTUAL_THRESHOLD;
  const rowVirtualizer = useVirtualizer({
    count: useVirtual ? recipeRows.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => RECIPE_ROW_HEIGHT_PX,
    overscan: RECIPE_OVERSCAN,
    initialRect: { width: 880, height: 540 },
    observeElementOffset,
  });

  const virtualRows = useVirtual ? rowVirtualizer.getVirtualItems() : [];
  const recipePoolSize = getRecyclePoolSize(
    rowVirtualizer.scrollRect?.height ?? 540,
    RECIPE_ROW_HEIGHT_PX,
    RECIPE_OVERSCAN,
    virtualRows.length,
  );
  const totalVirtualSize = useVirtual ? rowVirtualizer.getTotalSize() : 0;
  const usePositionedVirtual = useVirtual && virtualRows.length > 0;

  const dmLabel = pickLang(language, "BK", "DM");
  const exportPdfLabel = pickLang(language, "Ekspor PDF", "Export PDF");
  const openLabel = pickLang(language, "Buka", "Open");
  const deletePrefix = pickLang(language, "Hapus resep", "Delete recipe");

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-[-0.025em] text-[var(--text-primary)]">
            {pickLang(language, "Project Resep Tersimpan", "Saved Recipe Projects")}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {pickLang(
              language,
              "Simpan racikan favorit, muat kembali kapan saja, atau cetak langsung ke dokumen PDF.",
              "Save your favorite formulations, reload anytime, or export neatly to PDF.",
            )}
          </p>
        </div>

        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
          {onImportFeedJson && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.feed.json,application/json"
                aria-label={pickLang(language, "Pilih file resep", "Choose recipe file")}
                onChange={(e) => {
                  void handleImportFileChange(e);
                }}
                className="hidden"
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="w-full justify-center sm:w-auto"
              >
                <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {pickLang(language, "Impor Resep", "Import Recipe")}
                </span>
              </Button>
            </>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={onOpenExport}
            className="w-full justify-center sm:w-auto"
          >
            <FileText
              className="h-3.5 w-3.5 shrink-0 text-[var(--status-success)]"
              aria-hidden="true"
            />
            <span className="truncate">
              {pickLang(language, "Ekspor PDF Aktif", "Export Current PDF")}
            </span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={onOpenSaveCurrent}
            className="col-span-2 w-full justify-center sm:col-span-1 sm:w-auto"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{pickLang(language, "Simpan Sesi Saat Ini", "Save Current Session")}</span>
          </Button>
        </div>
      </div>

      {notice && (
        <div
          role={notice.tone === "error" ? "alert" : "status"}
          className={cn(
            "flex items-center justify-between gap-2 border px-3.5 py-2 text-xs font-medium",
            isAntiSlop ? "rounded-lg" : "rounded-xl",
            notice.tone === "error"
              ? "border-[var(--status-danger-border)] bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
              : "border-[var(--status-success-border)] bg-[var(--status-success-soft)] text-[var(--status-success)]",
          )}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded px-2.5 text-[11px] font-bold underline md:min-h-0 md:min-w-0 md:px-1"
          >
            {pickLang(language, "Tutup", "Close")}
          </button>
        </div>
      )}

      {recipes.length === 0 ? (
        <Card interactive={false} className="p-8 text-center text-xs text-[var(--text-secondary)]">
          <p>
            {pickLang(
              language,
              'Belum ada resep tersimpan. Klik "Simpan Sesi Saat Ini" untuk menyimpan racikan aktif.',
              'No saved recipes yet. Click "Save Current Session" to save your active ration.',
            )}
          </p>
          <Button variant="primary" size="sm" onClick={onOpenSaveCurrent} className="mt-3">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{pickLang(language, "Simpan Sesi Saat Ini", "Save Current Session")}</span>
          </Button>
        </Card>
      ) : isMobileViewport ? (
        /* Compact Mobile Cards (< 768px): bebas scroll horizontal & bebas tabrakan tombol vs badge */
        <div data-recipes-mobile-cards="true" className="space-y-2.5">
          {recipeRows.map(({ recipe, activeFeedCount }) => {
            const activeCount = activeFeedCount;
            const stdName =
              language === "id"
                ? recipe.requirement.name
                : (recipe.requirement.nameEn ?? recipe.requirement.name);
            const isDm = recipe.config?.activeBasis === "dry_matter";
            return (
              <Card
                key={recipe.id}
                interactive={false}
                className="cv-auto-card selectable-panel p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-sm font-bold text-[var(--text-primary)]">
                      {recipe.name}
                    </h2>
                    <p className="mt-0.5 truncate text-xs font-medium text-[var(--text-secondary)]">
                      {stdName}
                    </p>
                    {recipe.notes && (
                      <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                        {recipe.notes}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge tone="neutral">
                      {activeCount} {pickLang(language, "bahan", "feeds")}
                    </Badge>
                    <Badge tone={isDm ? "emerald" : "sky"}>{isDm ? dmLabel : "As-Fed"}</Badge>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2 border-t border-[var(--border-subtle)] pt-2.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleExportRecipePdfClick(recipe)}
                    className="min-h-11 flex-1 justify-center px-3 text-xs whitespace-nowrap"
                  >
                    <FileText
                      className="h-3.5 w-3.5 shrink-0 text-[var(--status-success)]"
                      aria-hidden="true"
                    />
                    <span>{exportPdfLabel}</span>
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onLoadRecipe(recipe.id)}
                    className="min-h-11 flex-1 justify-center px-3 text-xs whitespace-nowrap"
                  >
                    <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{openLabel}</span>
                  </Button>
                  {onDeleteRecipe && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`${deletePrefix} ${recipe.name}`}
                      onClick={() => onDeleteRecipe(recipe.id)}
                      className="min-h-11 min-w-11 shrink-0 px-2.5 text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        /* Tabel Desktop (>= 768px): kolom sinkron penuh 820px tanpa celah kanan thead & tanpa overlap */
        <Card interactive={false} className="contain-panel selectable-panel overflow-hidden">
          <div
            ref={scrollRef}
            style={{ touchAction: "pan-x pan-y" }}
            className={cn(
              "custom-scrollbar overflow-x-auto overscroll-x-contain",
              useVirtual && "max-h-[68vh] overflow-y-auto overscroll-y-auto",
            )}
          >
            <table
              role="table"
              style={{ minWidth: `${RECIPE_TABLE_MIN_WIDTH_PX}px` }}
              className="block w-full border-collapse text-left text-xs"
            >
              <thead
                role="rowgroup"
                className="sticky top-0 z-10 block w-full bg-[var(--bg-sunken)] text-[11px] font-bold text-[var(--text-secondary)]"
              >
                <tr
                  role="row"
                  className="flex w-full items-center border-b border-[var(--border-subtle)]"
                >
                  <th role="columnheader" style={RECIPE_COL_STYLES.name} className="px-3.5 py-2.5">
                    {pickLang(language, "Nama Project Resep", "Recipe Project Name")}
                  </th>
                  <th
                    role="columnheader"
                    style={RECIPE_COL_STYLES.standard}
                    className="px-3 py-2.5"
                  >
                    {pickLang(language, "Standar Ternak", "Livestock Standard")}
                  </th>
                  <th
                    role="columnheader"
                    style={RECIPE_COL_STYLES.feeds}
                    className="px-2.5 py-2.5 text-center"
                  >
                    {pickLang(language, "Bahan", "Feeds")}
                  </th>
                  <th
                    role="columnheader"
                    style={RECIPE_COL_STYLES.basis}
                    className="px-2.5 py-2.5 text-center"
                  >
                    {pickLang(language, "Basis", "Basis")}
                  </th>
                  <th
                    role="columnheader"
                    style={RECIPE_COL_STYLES.actions}
                    className="px-3.5 py-2.5 text-center"
                  >
                    {pickLang(language, "Aksi", "Actions")}
                  </th>
                </tr>
              </thead>
              <tbody
                role="rowgroup"
                style={
                  usePositionedVirtual
                    ? {
                        display: "block",
                        position: "relative",
                        width: "100%",
                        height: `${totalVirtualSize}px`,
                        contain: "strict",
                      }
                    : { display: "block", width: "100%" }
                }
              >
                {usePositionedVirtual
                  ? virtualRows.map((vr) => {
                      const row = recipeRows[vr.index];
                      if (!row) return null;
                      return (
                        <SavedRecipeRow
                          key={`rec-slot-${vr.index % recipePoolSize}`}
                          recipe={row.recipe}
                          activeFeedCount={row.activeFeedCount}
                          language={language}
                          dmLabel={dmLabel}
                          exportPdfLabel={exportPdfLabel}
                          openLabel={openLabel}
                          deletePrefix={deletePrefix}
                          translateY={vr.start}
                          onExportPdf={handleExportRecipePdfClick}
                          onLoadRecipe={onLoadRecipe}
                          onDeleteRecipe={onDeleteRecipe}
                        />
                      );
                    })
                  : (useVirtual ? recipeRows.slice(0, RECIPE_VIRTUAL_THRESHOLD) : recipeRows).map(
                      ({ recipe, activeFeedCount }) => (
                        <SavedRecipeRow
                          key={recipe.id}
                          recipe={recipe}
                          activeFeedCount={activeFeedCount}
                          language={language}
                          dmLabel={dmLabel}
                          exportPdfLabel={exportPdfLabel}
                          openLabel={openLabel}
                          deletePrefix={deletePrefix}
                          onExportPdf={handleExportRecipePdfClick}
                          onLoadRecipe={onLoadRecipe}
                          onDeleteRecipe={onDeleteRecipe}
                        />
                      ),
                    )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
});
