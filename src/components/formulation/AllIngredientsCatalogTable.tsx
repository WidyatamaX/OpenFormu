import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { formatCachedCurrencyIdr, formatCachedNumber } from "../database/formatCache";
import { getFeedClassCached } from "../database/ingredientIndexCache";
import { MOCK_NUTRIENTS } from "../../data/mock-state";
import { getNutrientDisplayName, getNutrientFullName, pickLang } from "../../i18n";
import { useOptionalThemeContext } from "../../theme";
import type { AppLanguage, Ingredient, Nutrient, TableViewTier } from "../../types";
import { cn } from "../../utils/cn";
import { isDerivedNutrient, resolveNutrientValue } from "../../utils/equations";
import { resolveDisplayDigits } from "../../utils/locale-number";
import { isPoultrySpecies, isRuminantSpecies } from "../../utils/species";
import { Button } from "../ui/Button";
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

const ROW_HEIGHT_DESKTOP = 38;
const ROW_HEIGHT_TOUCH = 52;
const VIEWPORT_HEIGHT = 240;
const OVERSCAN = 5;
const VIRTUAL_THRESHOLD = 28;

interface CatalogTableRowProps {
  readonly ing: Ingredient;
  readonly language: AppLanguage;
  readonly showStandardCols: boolean;
  readonly expandNameCol: boolean;
  readonly isAntiSlop: boolean;
  readonly visibleNutrients: readonly Nutrient[];
  readonly simpleMode: boolean;
  readonly decimalPlaces: 0 | 1 | 2;
  readonly usePrefix: string;
  readonly dmBasisLabel: string;
  readonly detailLabel: string;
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
  simpleMode,
  decimalPlaces,
  usePrefix,
  dmBasisLabel,
  detailLabel,
  onToggleActive,
  onToggleExpandNameCol,
  onOpenDetail,
}: CatalogTableRowProps) {
  const isActive = ing.isActive !== false;
  const feedClass = getFeedClassCached(ing);
  const displayName = language === "id" ? ing.name : (ing.nameEn ?? ing.name);
  const dmDigits = resolveDisplayDigits("%", "dm", decimalPlaces, ing.dryMatter);

  return (
    <tr
      className={cn(
        "group min-h-[52px] bg-[var(--glass-row-bg,transparent)] transition-colors duration-120 hover:bg-[var(--glass-row-hover,var(--bg-surface-elevated))] md:h-[38px] md:min-h-[38px]",
        isActive && "bg-[var(--glass-row-active,var(--status-success-soft))]",
      )}
    >
      <td className="w-11 border-r border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--glass-sticky-bg,var(--bg-surface))] px-1 py-1 text-center transition-colors group-hover:bg-[var(--glass-row-hover,var(--bg-surface-elevated))] md:sticky md:left-0 md:z-10 md:w-14 md:px-2">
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
        title={displayName}
        onClick={onToggleExpandNameCol}
        className={cn(
          "cursor-pointer border-r border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--glass-sticky-bg,var(--bg-surface))] px-2 py-1 transition-colors group-hover:bg-[var(--glass-row-hover,var(--bg-surface-elevated))] md:sticky md:left-14 md:z-10 md:px-2.5",
          expandNameCol
            ? "w-72 min-w-72 max-w-96 md:w-88 md:min-w-88 md:max-w-96"
            : "w-44 min-w-44 max-w-56 md:w-56 md:min-w-56 md:max-w-56",
          !isAntiSlop && "shadow-[2px_0_8px_-4px_rgba(0,0,0,0.08)]",
        )}
      >
        <div className="flex items-center gap-1.5">
          <FeedClassIcon code={feedClass} language={language} />
          <span
            className={cn(
              "font-semibold text-[var(--text-primary)]",
              expandNameCol ? "leading-snug break-words whitespace-normal" : "truncate",
            )}
          >
            {displayName}
          </span>
        </div>
      </td>
      {showStandardCols && (
        <td className="w-16 min-w-16 px-2 py-1 text-center">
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
      <td className="w-24 min-w-24 px-2 py-1 text-right whitespace-nowrap tabular-nums text-[var(--text-primary)]">
        {formatCachedCurrencyIdr(ing.priceOverride ?? ing.pricePerKg)}
      </td>
      {showStandardCols && (
        <td className="w-16 min-w-16 px-2 py-1 text-right whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
          {formatCachedNumber(ing.dryMatter, dmDigits)}%
        </td>
      )}
      {visibleNutrients.map((nut) => {
        const isEnergySlot = nut.id === "me_poultry" || nut.id === "tdn";
        const cellWidthClass = !simpleMode
          ? "min-w-[88px]"
          : isEnergySlot
            ? "w-[86px] min-w-[86px] max-w-[86px]"
            : "w-[74px] min-w-[74px] max-w-[74px]";
        const rawVal = isDerivedNutrient(nut.id)
          ? resolveNutrientValue(ing, nut.id)
          : ing.nutrients[nut.id];
        const hasVal = rawVal !== null && rawVal !== undefined;
        const digits = resolveDisplayDigits(nut.unit, nut.id, decimalPlaces, rawVal);

        return (
          <td
            key={nut.id}
            className={cn(
              cellWidthClass,
              "px-2 py-1 text-right whitespace-nowrap tabular-nums",
              hasVal ? "text-[var(--text-primary)]" : "text-[var(--text-muted)]",
            )}
          >
            {hasVal ? formatCachedNumber(rawVal, digits) : "N/A"}
          </td>
        );
      })}
      <td className="w-16 min-w-16 px-2 py-1 text-center">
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
  const estimateRowHeight = useCallback(
    () => (isTouchWidth ? ROW_HEIGHT_TOUCH : ROW_HEIGHT_DESKTOP),
    [isTouchWidth],
  );
  const rowVirtualizer = useVirtualizer({
    count: useVirtual ? items.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: estimateRowHeight,
    overscan: OVERSCAN,
    initialRect: { width: 920, height: VIEWPORT_HEIGHT },
  });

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

  const totalColumns =
    4 + // Pakai, Nama Bahan, Harga/kg, Detail
    (showStandardCols ? 2 : 0) + // Basis, BK%
    visibleNutrients.length;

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
  const totalVirtualSize = useVirtual ? rowVirtualizer.getTotalSize() : 0;
  const visibleSlice: readonly Ingredient[] = useVirtual
    ? virtualItems.map((vi) => items[vi.index]!).filter(Boolean)
    : items;
  const topPad = useVirtual && virtualItems.length > 0 ? virtualItems[0]!.start : 0;
  const bottomPad =
    useVirtual && virtualItems.length > 0
      ? Math.max(0, totalVirtualSize - virtualItems[virtualItems.length - 1]!.end)
      : 0;

  return (
    <div
      ref={scrollRef}
      style={{ touchAction: "pan-x pan-y" }}
      className={cn(
        "custom-scrollbar overflow-auto overscroll-y-auto rounded-xl border border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--glass-table-bg,var(--bg-surface))]",
        useVirtual ? "h-[240px]" : "max-h-[240px]",
      )}
    >
      <table className="w-max min-w-full border-collapse text-left text-xs">
        <thead className="sticky top-0 z-10 bg-[var(--glass-sticky-bg,var(--bg-sunken))] text-[11px] font-bold text-[var(--text-secondary)]">
          <tr>
            <th className="w-11 border-r border-b border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--glass-sticky-bg,var(--bg-sunken))] px-1.5 py-2 text-center md:sticky md:left-0 md:z-20 md:w-14 md:px-2">
              {pickLang(language, "Pakai", "Use")}
            </th>
            <th
              className={cn(
                "border-r border-b border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--glass-sticky-bg,var(--bg-sunken))] px-2 py-2 md:sticky md:left-14 md:z-20 md:px-2.5",
                expandNameCol
                  ? "w-72 min-w-72 max-w-96 md:w-88 md:min-w-88 md:max-w-96"
                  : "w-44 min-w-44 max-w-56 md:w-56 md:min-w-56 md:max-w-56",
                !isAntiSlop && "shadow-[2px_0_8px_-4px_rgba(0,0,0,0.08)]",
              )}
            >
              <div className="flex items-center justify-between gap-1">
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
              <th className="w-16 min-w-16 border-b border-[var(--border-subtle)] px-2 py-2 text-center">
                {pickLang(language, "Basis", "Basis")}
              </th>
            )}
            <th className="w-24 min-w-24 border-b border-[var(--border-subtle)] px-2 py-2 text-right">
              {pickLang(language, "Harga/kg", "Price/kg")}
            </th>
            {showStandardCols && (
              <th className="w-16 min-w-16 border-b border-[var(--border-subtle)] px-2 py-2 text-right">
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
                  title={`${fullName} (${nut.unit})`}
                  className={cn(
                    "border-b border-[var(--border-subtle)] px-2 py-2 text-right whitespace-nowrap",
                    !simpleMode
                      ? "min-w-[88px]"
                      : isEnergySlot
                        ? "w-[86px] min-w-[86px] max-w-[86px]"
                        : "w-[74px] min-w-[74px] max-w-[74px]",
                  )}
                >
                  <div className="text-[var(--text-primary)]">{shortLabel}</div>
                  <div className="text-[10px] font-medium lowercase text-[var(--text-muted)]">
                    {nut.unit}
                  </div>
                </th>
              );
            })}
            <th className="w-16 min-w-16 border-b border-[var(--border-subtle)] px-2 py-2 text-center">
              {pickLang(language, "Detail", "Detail")}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border-subtle)]">
          {topPad > 0 && (
            <tr aria-hidden="true">
              <td colSpan={totalColumns} style={{ height: `${topPad}px`, padding: 0, border: 0 }} />
            </tr>
          )}
          {visibleSlice.map((ing) => (
            <CatalogTableRow
              key={ing.id}
              ing={ing}
              language={language}
              showStandardCols={showStandardCols}
              expandNameCol={expandNameCol}
              isAntiSlop={isAntiSlop}
              visibleNutrients={visibleNutrients}
              simpleMode={simpleMode}
              decimalPlaces={decimalPlaces}
              usePrefix={usePrefix}
              dmBasisLabel={dmBasisLabel}
              detailLabel={detailLabel}
              onToggleActive={onToggleActive}
              onToggleExpandNameCol={handleToggleExpandNameCol}
              onOpenDetail={onOpenDetail}
            />
          ))}
          {bottomPad > 0 && (
            <tr aria-hidden="true">
              <td
                colSpan={totalColumns}
                style={{ height: `${bottomPad}px`, padding: 0, border: 0 }}
              />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
});
