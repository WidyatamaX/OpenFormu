import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { getFormattedIngredientCache, getFormattedNutrientCell } from "../database/formatCache";
import { getFeedClassCached } from "../database/ingredientIndexCache";
import { MOCK_NUTRIENTS } from "../../data/mock-state";
import { getNutrientDisplayName, getNutrientFullName, pickLang } from "../../i18n";
import { useOptionalThemeContext } from "../../theme";
import type { AppLanguage, FeedClassCode, Ingredient, Nutrient, TableViewTier } from "../../types";
import { cn } from "../../utils/cn";
import { isPoultrySpecies, isRuminantSpecies } from "../../utils/species";
import { Button } from "../ui/Button";
import { getRecyclePoolSize } from "../ui/virtualRecyclePool";
import { FeedClassIcon } from "../ui/FeedClassIcon";

export interface AllIngredientsCatalogTableProps {
  readonly items: readonly Ingredient[];
  readonly allNutrients?: readonly Nutrient[];
  readonly language: AppLanguage;
  readonly activeSpecies?: string;
  readonly tableViewTier?: TableViewTier;
  readonly showNdf?: boolean;
  readonly showBetn?: boolean;
  readonly decimalPlaces?: 0 | 1 | 2;
  readonly simpleMode?: boolean;
  readonly searchQuery: string;
  readonly onToggleActive: (id: string, active: boolean) => void;
  readonly onOpenDetail: (ingredient: Ingredient) => void;
  readonly onResetFilter: () => void;
}

const BASIC_NUTRIENT_IDS = new Set(["cp", "me_poultry", "tdn", "ee", "cf", "ca", "p"]);
const NDF_NUTRIENT_IDS = new Set(["ndf", "adf"]);
const BETN_NUTRIENT_IDS = new Set(["betn"]);

const ROW_HEIGHT_DESKTOP = 40;
const ROW_HEIGHT_EXPANDED = 56;
const ROW_HEIGHT_TOUCH = 52;
const VIEWPORT_HEIGHT = 240;
const OVERSCAN = 5;
const VIRTUAL_THRESHOLD = 28;

interface CatalogColumnStyles {
  readonly use: CSSProperties;
  readonly name: CSSProperties;
  readonly basis: CSSProperties;
  readonly price: CSSProperties;
  readonly dm: CSSProperties;
  readonly energyNut: CSSProperties;
  readonly regularNut: CSSProperties;
  readonly detail: CSSProperties;
  readonly totalMinWidthPx: number;
}

function buildCatalogColumnStyles(
  expandNameCol: boolean,
  showStandardCols: boolean,
  simpleMode: boolean,
  visibleNutrients: readonly Nutrient[],
): CatalogColumnStyles {
  const usePx = 56;
  const namePx = expandNameCol ? 320 : 224;
  const basisPx = 64;
  const pricePx = 96;
  const dmPx = 64;
  const energyPx = simpleMode ? 86 : 88;
  const regularPx = simpleMode ? 74 : 88;
  const detailPx = 64;
  let nutSum = 0;
  for (let i = 0; i < visibleNutrients.length; i++) {
    const id = visibleNutrients[i]!.id;
    nutSum += id === "me_poultry" || id === "tdn" ? energyPx : regularPx;
  }
  const totalMinWidthPx =
    usePx + namePx + (showStandardCols ? basisPx + dmPx : 0) + pricePx + nutSum + detailPx;
  return {
    use: { width: `${usePx}px`, flex: `0 0 ${usePx}px` },
    name: { width: `${namePx}px`, flex: `1 0 ${namePx}px` },
    basis: { width: `${basisPx}px`, flex: `0 0 ${basisPx}px` },
    price: { width: `${pricePx}px`, flex: `0 0 ${pricePx}px` },
    dm: { width: `${dmPx}px`, flex: `0 0 ${dmPx}px` },
    energyNut: { width: `${energyPx}px`, flex: `0 0 ${energyPx}px` },
    regularNut: { width: `${regularPx}px`, flex: `0 0 ${regularPx}px` },
    detail: { width: `${detailPx}px`, flex: `0 0 ${detailPx}px` },
    totalMinWidthPx,
  };
}

interface CatalogTableRowProps {
  readonly ing: Ingredient;
  readonly language: AppLanguage;
  readonly showStandardCols: boolean;
  readonly expandNameCol: boolean;
  readonly isAntiSlop: boolean;
  readonly visibleNutrients: readonly Nutrient[];
  readonly colStyles: CatalogColumnStyles;
  readonly rowHeightPx: number;
  readonly strictContain: boolean;
  readonly translateY?: number | undefined;
  readonly decimalPlaces: 0 | 1 | 2;
  readonly usePrefix: string;
  readonly dmBasisLabel: string;
  readonly detailLabel: string;
  readonly classIcon: ReactNode;
  readonly onToggleActive: (id: string, active: boolean) => void;
  readonly onToggleExpandNameCol: () => void;
  readonly onOpenDetail: (ingredient: Ingredient) => void;
}

const CatalogTableRow = memo(function CatalogTableRow({
  ing,
  language,
  showStandardCols,
  expandNameCol,
  isAntiSlop,
  visibleNutrients,
  colStyles,
  rowHeightPx,
  strictContain,
  translateY,
  decimalPlaces,
  usePrefix,
  dmBasisLabel,
  detailLabel,
  classIcon,
  onToggleActive,
  onToggleExpandNameCol,
  onOpenDetail,
}: CatalogTableRowProps) {
  const isActive = ing.isActive !== false;
  const displayName = language === "id" ? ing.name : (ing.nameEn ?? ing.name);
  const formatted = getFormattedIngredientCache(ing, decimalPlaces);
  const rowContain = strictContain ? "strict" : "size layout style";
  const rowStyle: CSSProperties =
    translateY !== undefined
      ? {
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: `${rowHeightPx}px`,
          transform: `translate3d(0, ${translateY}px, 0)`,
          contain: rowContain,
        }
      : {
          height: `${rowHeightPx}px`,
          contain: rowContain,
        };

  return (
    <tr
      role="row"
      style={rowStyle}
      className={cn(
        "group flex w-full items-stretch border-b border-[var(--border-subtle)] bg-[var(--glass-row-bg,transparent)] hover:bg-[var(--glass-row-hover,var(--bg-surface-elevated))]",
        isActive && "bg-[var(--glass-row-active,var(--status-success-soft))]",
      )}
    >
      <td
        role="cell"
        style={colStyles.use}
        className="flex items-center justify-center border-r border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--glass-sticky-bg,var(--bg-surface))] px-1 py-1 text-center group-hover:bg-[var(--glass-row-hover,var(--bg-surface-elevated))] md:sticky md:left-0 md:z-10 md:px-2"
      >
        <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center md:min-h-0 md:min-w-0">
          <input
            type="checkbox"
            checked={isActive}
            aria-label={`${usePrefix} ${displayName}`}
            onChange={(e) => onToggleActive(ing.id, e.target.checked)}
            className="h-4 w-4 cursor-pointer rounded border-[var(--border-subtle)] accent-[var(--color-primary)]"
          />
        </label>
      </td>
      <td
        role="cell"
        title={displayName}
        onClick={onToggleExpandNameCol}
        style={colStyles.name}
        className={cn(
          "flex min-w-0 cursor-pointer items-center overflow-hidden border-r border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--glass-sticky-bg,var(--bg-surface))] px-2 py-1 group-hover:bg-[var(--glass-row-hover,var(--bg-surface-elevated))] md:sticky md:left-14 md:z-10 md:px-2.5",
          !isAntiSlop && "shadow-[2px_0_8px_-4px_rgba(0,0,0,0.08)]",
        )}
      >
        <div className="flex w-full min-w-0 items-center gap-1.5">
          {classIcon}
          <span
            className={cn(
              "min-w-0 font-semibold text-[var(--text-primary)]",
              expandNameCol
                ? "line-clamp-2 leading-snug break-words whitespace-normal"
                : "truncate",
            )}
          >
            {displayName}
          </span>
        </div>
      </td>
      {showStandardCols && (
        <td
          role="cell"
          style={colStyles.basis}
          className="flex items-center justify-center px-2 py-1 text-center"
        >
          <span
            className={cn(
              "inline-block border px-2 py-0.5 text-[10px] font-semibold",
              isAntiSlop ? "rounded-md" : "rounded-full",
              ing.basis === "as_fed"
                ? "border-[var(--status-info-border)] bg-[var(--status-info-soft)] text-[var(--status-info)]"
                : "border-[var(--status-success-border)] bg-[var(--status-success-soft)] text-[var(--status-success)]",
            )}
          >
            {ing.basis === "as_fed" ? "AF" : dmBasisLabel}
          </span>
        </td>
      )}
      <td
        role="cell"
        style={colStyles.price}
        className="flex items-center justify-end overflow-hidden px-2 py-1 text-right whitespace-nowrap tabular-nums text-[var(--text-primary)]"
      >
        {formatted.priceText}
      </td>
      {showStandardCols && (
        <td
          role="cell"
          style={colStyles.dm}
          className="flex items-center justify-end overflow-hidden px-2 py-1 text-right whitespace-nowrap tabular-nums text-[var(--text-secondary)]"
        >
          {formatted.dmText}%
        </td>
      )}
      {visibleNutrients.map((nut) => {
        const isEnergySlot = nut.id === "me_poultry" || nut.id === "tdn";
        const textVal = getFormattedNutrientCell(ing, nut, decimalPlaces, formatted);
        const hasVal = textVal !== null;
        return (
          <td
            key={nut.id}
            role="cell"
            style={isEnergySlot ? colStyles.energyNut : colStyles.regularNut}
            className={cn(
              "flex items-center justify-end overflow-hidden px-2 py-1 text-right whitespace-nowrap tabular-nums",
              hasVal ? "text-[var(--text-primary)]" : "text-[var(--text-muted)]",
            )}
          >
            {hasVal ? textVal : "N/A"}
          </td>
        );
      })}
      <td
        role="cell"
        style={colStyles.detail}
        className="flex items-center justify-center px-2 py-1 text-center"
      >
        <button
          type="button"
          onClick={() => onOpenDetail(ing)}
          aria-label={`${detailLabel} ${displayName}`}
          className={cn(
            "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md px-2.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] md:min-h-0 md:min-w-0 md:px-2 md:py-0.5",
            isAntiSlop
              ? "border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] hover:border-[var(--color-primary)]"
              : "neu-pill-btn",
          )}
        >
          {detailLabel}
        </button>
      </td>
    </tr>
  );
});

/**
 * Tabel terpisah "Daftar Semua Bahan" tervirtualisasi dengan @tanstack/react-virtual (0 scroll React state per piksel).
 */
export const AllIngredientsCatalogTable = memo(function AllIngredientsCatalogTable({
  items,
  allNutrients = MOCK_NUTRIENTS,
  language,
  activeSpecies,
  tableViewTier = "basic",
  showNdf = false,
  showBetn = false,
  decimalPlaces = 0,
  simpleMode = true,
  searchQuery,
  onToggleActive,
  onOpenDetail,
  onResetFilter,
}: AllIngredientsCatalogTableProps) {
  const isAntiSlop = useOptionalThemeContext()?.uiMode === "profesional";
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [expandNameCol, setExpandNameCol] = useState(false);
  const [isTouchWidth, setIsTouchWidth] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 767px)").matches
      : false,
  );
  const handleToggleExpandNameCol = useCallback(() => {
    setExpandNameCol((prev) => !prev);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 767px)");
    const sync = () => setIsTouchWidth(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);

  const useVirtual = items.length > VIRTUAL_THRESHOLD;
  const rowHeightPx = isTouchWidth
    ? ROW_HEIGHT_TOUCH
    : expandNameCol
      ? ROW_HEIGHT_EXPANDED
      : ROW_HEIGHT_DESKTOP;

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
          if (delta < 120) return;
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

  const estimateRowHeight = useCallback(() => rowHeightPx, [rowHeightPx]);
  const rowVirtualizer = useVirtualizer({
    count: useVirtual ? items.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: estimateRowHeight,
    overscan: OVERSCAN,
    initialRect: { width: 920, height: VIEWPORT_HEIGHT },
    observeElementOffset,
  });

  useEffect(() => {
    if (useVirtual) {
      rowVirtualizer.measure();
    }
  }, [useVirtual, rowHeightPx, rowVirtualizer]);

  const classIconMap = useMemo<Record<FeedClassCode, ReactNode>>(
    () => ({
      1: <FeedClassIcon code={1} language={language} />,
      2: <FeedClassIcon code={2} language={language} />,
      3: <FeedClassIcon code={3} language={language} />,
      4: <FeedClassIcon code={4} language={language} />,
      5: <FeedClassIcon code={5} language={language} />,
      6: <FeedClassIcon code={6} language={language} />,
      7: <FeedClassIcon code={7} language={language} />,
      8: <FeedClassIcon code={8} language={language} />,
    }),
    [language],
  );

  const usePrefix = pickLang(language, "Gunakan", "Use");
  const dmBasisLabel = pickLang(language, "BK", "DM");
  const detailLabel = pickLang(language, "Detail", "Detail");

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [items.length, searchQuery]);

  const isPoultry = isPoultrySpecies(activeSpecies);
  const isRuminant = isRuminantSpecies(activeSpecies);
  const showStandardCols = tableViewTier !== "basic";

  const visibleNutrients = useMemo(() => {
    return allNutrients.filter((n) => {
      if (isPoultry && n.id === "tdn") return false;
      if (isRuminant && n.id === "me_poultry") return false;
      if (BASIC_NUTRIENT_IDS.has(n.id) || n.isCustom === true) return true;
      if (showBetn && BETN_NUTRIENT_IDS.has(n.id)) return true;
      if (showNdf && NDF_NUTRIENT_IDS.has(n.id)) return true;
      return tableViewTier === "advanced";
    });
  }, [allNutrients, isPoultry, isRuminant, showBetn, showNdf, tableViewTier]);

  const colStyles = useMemo(
    () => buildCatalogColumnStyles(expandNameCol, showStandardCols, simpleMode, visibleNutrients),
    [expandNameCol, showStandardCols, simpleMode, visibleNutrients],
  );

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sunken)] py-8 text-center text-xs text-[var(--text-secondary)]">
        <p>
          {pickLang(
            language,
            `Tidak ada bahan yang cocok dengan pencarian “${searchQuery}”.`,
            `No feed matches “${searchQuery}”.`,
          )}
        </p>
        <Button variant="secondary" size="sm" onClick={onResetFilter}>
          {pickLang(language, "Reset Pencarian", "Reset Filter")}
        </Button>
      </div>
    );
  }

  const virtualItems = useVirtual ? rowVirtualizer.getVirtualItems() : [];
  const catalogPoolSize = getRecyclePoolSize(
    rowVirtualizer.scrollRect?.height ?? VIEWPORT_HEIGHT,
    rowHeightPx,
    OVERSCAN,
    virtualItems.length,
  );
  const totalVirtualSize = useVirtual ? rowVirtualizer.getTotalSize() : 0;
  const usePositionedVirtual = useVirtual && virtualItems.length > 0;

  return (
    <div
      ref={scrollRef}
      style={{ touchAction: "pan-x pan-y" }}
      className={cn(
        "custom-scrollbar overflow-auto overscroll-x-contain overscroll-y-auto rounded-xl border border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--glass-table-bg,var(--bg-surface))]",
        useVirtual ? "h-[240px]" : "max-h-[240px]",
      )}
    >
      <table
        role="table"
        style={{ minWidth: `${colStyles.totalMinWidthPx}px` }}
        className="block w-full border-collapse text-left text-xs"
      >
        <thead
          role="rowgroup"
          className="sticky top-0 z-20 block w-full bg-[var(--glass-sticky-bg,var(--bg-sunken))] text-[11px] font-bold text-[var(--text-secondary)]"
        >
          <tr
            role="row"
            className="flex w-full items-stretch border-b border-[var(--border-subtle)]"
          >
            <th
              role="columnheader"
              style={colStyles.use}
              className="flex items-center justify-center border-r border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--glass-sticky-bg,var(--bg-sunken))] px-1.5 py-2 text-center md:sticky md:left-0 md:z-20 md:px-2"
            >
              {pickLang(language, "Pakai", "Use")}
            </th>
            <th
              role="columnheader"
              style={colStyles.name}
              className={cn(
                "flex items-center border-r border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--glass-sticky-bg,var(--bg-sunken))] px-2 py-2 md:sticky md:left-14 md:z-20 md:px-2.5",
                !isAntiSlop && "shadow-[2px_0_8px_-4px_rgba(0,0,0,0.08)]",
              )}
            >
              <div className="flex w-full items-center justify-between gap-1">
                <span>{pickLang(language, "Nama Bahan", "Ingredient Name")}</span>
                <button
                  type="button"
                  onClick={handleToggleExpandNameCol}
                  aria-pressed={expandNameCol}
                  title={pickLang(
                    language,
                    "Tampilkan nama bahan secara penuh atau ringkas",
                    "Toggle full or compact ingredient name column",
                  )}
                  aria-label={pickLang(
                    language,
                    "Tampilkan nama bahan secara penuh",
                    "Show full ingredient name",
                  )}
                  className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 text-[10px] font-bold text-[var(--text-secondary)] hover:border-[var(--color-primary)] hover:text-[var(--text-primary)] md:h-6 md:min-h-6 md:min-w-0 md:px-1.5"
                >
                  {expandNameCol ? "→←" : "↔"}
                </button>
              </div>
            </th>
            {showStandardCols && (
              <th
                role="columnheader"
                style={colStyles.basis}
                className="flex items-center justify-center px-2 py-2 text-center"
              >
                {pickLang(language, "Basis", "Basis")}
              </th>
            )}
            <th
              role="columnheader"
              style={colStyles.price}
              className="flex items-center justify-end px-2 py-2 text-right"
            >
              {pickLang(language, "Harga/kg", "Price/kg")}
            </th>
            {showStandardCols && (
              <th
                role="columnheader"
                style={colStyles.dm}
                className="flex items-center justify-end px-2 py-2 text-right"
              >
                {pickLang(language, "BK %", "DM %")}
              </th>
            )}
            {visibleNutrients.map((nut) => {
              const shortLabel = getNutrientDisplayName(nut, language, simpleMode);
              const fullName = getNutrientFullName(nut, language);
              const isEnergySlot = nut.id === "me_poultry" || nut.id === "tdn";
              return (
                <th
                  key={nut.id}
                  role="columnheader"
                  title={`${fullName} (${nut.unit})`}
                  style={isEnergySlot ? colStyles.energyNut : colStyles.regularNut}
                  className="flex flex-col items-end justify-center px-2 py-2 text-right whitespace-nowrap"
                >
                  <div className="text-[var(--text-primary)]">{shortLabel}</div>
                  <div className="text-[10px] font-medium lowercase text-[var(--text-muted)]">
                    {nut.unit}
                  </div>
                </th>
              );
            })}
            <th
              role="columnheader"
              style={colStyles.detail}
              className="flex items-center justify-center px-2 py-2 text-center"
            >
              {pickLang(language, "Detail", "Detail")}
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
                  contain: "size layout style",
                }
              : { display: "block", width: "100%" }
          }
        >
          {usePositionedVirtual
            ? virtualItems.map((vi) => {
                const ing = items[vi.index];
                if (!ing) return null;
                return (
                  <CatalogTableRow
                    key={`cat-slot-${vi.index % catalogPoolSize}`}
                    ing={ing}
                    language={language}
                    showStandardCols={showStandardCols}
                    expandNameCol={expandNameCol}
                    isAntiSlop={isAntiSlop}
                    visibleNutrients={visibleNutrients}
                    colStyles={colStyles}
                    rowHeightPx={rowHeightPx}
                    strictContain={isTouchWidth}
                    translateY={vi.start}
                    decimalPlaces={decimalPlaces}
                    usePrefix={usePrefix}
                    dmBasisLabel={dmBasisLabel}
                    detailLabel={detailLabel}
                    classIcon={classIconMap[getFeedClassCached(ing)]}
                    onToggleActive={onToggleActive}
                    onToggleExpandNameCol={handleToggleExpandNameCol}
                    onOpenDetail={onOpenDetail}
                  />
                );
              })
            : (useVirtual ? items.slice(0, VIRTUAL_THRESHOLD) : items).map((ing) => (
                <CatalogTableRow
                  key={ing.id}
                  ing={ing}
                  language={language}
                  showStandardCols={showStandardCols}
                  expandNameCol={expandNameCol}
                  isAntiSlop={isAntiSlop}
                  visibleNutrients={visibleNutrients}
                  colStyles={colStyles}
                  rowHeightPx={rowHeightPx}
                  strictContain={isTouchWidth}
                  decimalPlaces={decimalPlaces}
                  usePrefix={usePrefix}
                  dmBasisLabel={dmBasisLabel}
                  detailLabel={detailLabel}
                  classIcon={classIconMap[getFeedClassCached(ing)]}
                  onToggleActive={onToggleActive}
                  onToggleExpandNameCol={handleToggleExpandNameCol}
                  onOpenDetail={onOpenDetail}
                />
              ))}
        </tbody>
      </table>
    </div>
  );
});
