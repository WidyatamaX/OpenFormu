import { memo, useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Pencil } from "lucide-react";
import type { FeedClassDefinition } from "../../data/feed-classes";
import { getNutrientDisplayName, getNutrientFullName, pickLang } from "../../i18n";
import { isCustomIngredient } from "../../storage";
import type { AppLanguage, Ingredient, Nutrient } from "../../types";
import { cn } from "../../utils/cn";
import { isDerivedNutrient, resolveNutrientValue } from "../../utils/equations";
import {
  formatCurrencyIdr,
  formatNumberLocale,
  resolveDisplayDigits,
} from "../../utils/locale-number";
import { Badge } from "../ui/Badge";
import { FeedClassIcon } from "../ui/FeedClassIcon";

export interface CoreColsVisibility {
  readonly basis: boolean;
  readonly price: boolean;
  readonly dm: boolean;
  readonly bounds: boolean;
}

export interface VirtualizedFeedClassTableProps {
  readonly meta: FeedClassDefinition;
  readonly items: readonly Ingredient[];
  readonly language: AppLanguage;
  readonly decimalPlaces: 0 | 1 | 2;
  readonly simpleMode: boolean;
  readonly isProfesional: boolean;
  readonly expandNameCol: boolean;
  readonly nameColWidth: number;
  readonly coreCols: CoreColsVisibility;
  readonly visibleNutrients: readonly Nutrient[];
  readonly onToggleExpandNameCol: () => void;
  readonly onStartResizeNameCol: (e: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onToggleActive: (id: string, active: boolean) => void;
  readonly onEditIngredient?: ((ingredient: Ingredient) => void) | undefined;
}

const ROW_ESTIMATE_PX = 54;
const VIEWPORT_HEIGHT_PX = 360;
const VIRTUAL_THRESHOLD = 16;

/**
 * Virtualized feed-class table powered by @tanstack/react-virtual.
 * Keeps DOM node count tiny (~10 rendered rows per populated class instead of 355 rows at once)
 * while preserving native HTML table sticky columns, keyboard navigation, and resize handles.
 */
export const VirtualizedFeedClassTable = memo(function VirtualizedFeedClassTable({
  meta,
  items,
  language,
  decimalPlaces,
  simpleMode,
  isProfesional,
  expandNameCol,
  nameColWidth,
  coreCols,
  visibleNutrients,
  onToggleExpandNameCol,
  onStartResizeNameCol,
  onToggleActive,
  onEditIngredient,
}: VirtualizedFeedClassTableProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const useVirtual = items.length > VIRTUAL_THRESHOLD;

  const rowVirtualizer = useVirtualizer({
    count: useVirtual ? items.length : 0,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => ROW_ESTIMATE_PX,
    overscan: 3,
    initialRect: { width: 960, height: VIEWPORT_HEIGHT_PX },
  });

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [items.length]);

  const virtualRows = useVirtual ? rowVirtualizer.getVirtualItems() : [];
  const totalVirtualSize = useVirtual ? rowVirtualizer.getTotalSize() : 0;
  const renderedItems: readonly Ingredient[] = useVirtual
    ? virtualRows.map((vr) => items[vr.index]!).filter(Boolean)
    : items;

  const topPad = useVirtual && virtualRows.length > 0 ? virtualRows[0]!.start : 0;
  const bottomPad =
    useVirtual && virtualRows.length > 0
      ? Math.max(0, totalVirtualSize - virtualRows[virtualRows.length - 1]!.end)
      : 0;

  const totalColumns =
    3 + // Pakai, Nama Bahan, Edit
    (coreCols.basis ? 1 : 0) +
    (coreCols.price ? 1 : 0) +
    (coreCols.dm ? 1 : 0) +
    (coreCols.bounds ? 2 : 0) +
    visibleNutrients.length;

  return (
    <div
      ref={scrollContainerRef}
      style={{ touchAction: "pan-x pan-y" }}
      className={cn(
        "custom-scrollbar overflow-auto overscroll-y-auto",
        useVirtual ? "h-[360px]" : "max-h-[360px]",
      )}
    >
      <table className="w-max min-w-full border-collapse text-left text-xs">
        <thead className="sticky top-0 z-10 bg-[var(--bg-sunken)] text-[11px] font-bold text-[var(--text-secondary)]">
          <tr>
            <th className="w-11 border-r border-b border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-2 py-2 text-center md:sticky md:left-0 md:z-20 md:w-14 md:px-3">
              {pickLang(language, "Pakai", "Use")}
            </th>
            <th
              style={
                expandNameCol
                  ? { minWidth: "280px", maxWidth: "420px" }
                  : {
                      width: `${nameColWidth}px`,
                      minWidth: `${nameColWidth}px`,
                      maxWidth: `${nameColWidth}px`,
                    }
              }
              className="relative border-r border-b border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-2 py-2 pr-4 md:sticky md:left-14 md:z-20 md:px-3"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span>{pickLang(language, "Nama Bahan", "Ingredient")}</span>
                <button
                  type="button"
                  onClick={onToggleExpandNameCol}
                  aria-pressed={expandNameCol}
                  title={pickLang(
                    language,
                    "Perlebar untuk melihat nama bahan dan sumber secara penuh",
                    "Expand to view full ingredient name and source",
                  )}
                  aria-label={pickLang(
                    language,
                    "Lihat nama bahan secara penuh",
                    "View full ingredient name",
                  )}
                  className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 text-[10px] font-bold text-[var(--text-secondary)] hover:border-[var(--color-primary)] hover:text-[var(--text-primary)] md:h-6 md:min-h-6 md:min-w-0 md:px-1.5"
                >
                  {expandNameCol
                    ? pickLang(language, "Ringkas", "Compact")
                    : pickLang(language, "↔ Full", "↔ Full")}
                </button>
              </div>
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={pickLang(
                  language,
                  "Geser lebar kolom nama bahan",
                  "Resize ingredient name column",
                )}
                style={{ touchAction: "none" }}
                onPointerDown={onStartResizeNameCol}
                className="absolute top-0 right-0 bottom-0 flex w-3.5 cursor-col-resize items-center justify-center select-none hover:bg-[var(--primary-soft)]"
              >
                <span
                  aria-hidden="true"
                  className="h-3.5 w-0.5 rounded-full bg-[var(--border-strong)]"
                />
              </div>
            </th>
            <th className="border-r border-b border-[var(--border-subtle)] px-2 py-2 text-center whitespace-nowrap">
              {pickLang(language, "Edit", "Edit")}
            </th>
            {coreCols.basis && (
              <th className="border-b border-[var(--border-subtle)] px-2 py-2 text-center">
                {pickLang(language, "Basis", "Basis")}
              </th>
            )}
            {coreCols.price && (
              <th className="border-b border-[var(--border-subtle)] px-2 py-2 text-right whitespace-nowrap">
                {pickLang(language, "Harga/kg", "Price/kg")}
              </th>
            )}
            {coreCols.dm && (
              <th className="border-b border-[var(--border-subtle)] px-2 py-2 text-right whitespace-nowrap">
                {pickLang(language, "BK %", "DM %")}
              </th>
            )}
            {coreCols.bounds && (
              <>
                <th className="border-b border-[var(--border-subtle)] px-2 py-2 text-right whitespace-nowrap">
                  Min %
                </th>
                <th className="border-b border-[var(--border-subtle)] px-2 py-2 text-right whitespace-nowrap">
                  Max %
                </th>
              </>
            )}
            {visibleNutrients.map((nut) => {
              const headerLabel = getNutrientDisplayName(nut, language, simpleMode);
              const fullLabel = getNutrientFullName(nut, language);
              return (
                <th
                  key={nut.id}
                  title={`${fullLabel} (${nut.unit})`}
                  className="border-b border-[var(--border-subtle)] px-2.5 py-2 text-right whitespace-nowrap"
                >
                  <div className="text-[var(--text-primary)]">{headerLabel}</div>
                  <div className="text-[10px] font-medium lowercase text-[var(--text-muted)]">
                    {nut.unit}
                  </div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border-subtle)]">
          {topPad > 0 && (
            <tr aria-hidden="true">
              <td colSpan={totalColumns} style={{ height: `${topPad}px`, padding: 0, border: 0 }} />
            </tr>
          )}
          {renderedItems.map((ing) => {
            const isActive = ing.isActive !== false;
            const isCustom = isCustomIngredient(ing);
            const displayName = language === "id" ? ing.name : (ing.nameEn ?? ing.name);
            const minInc = ing.inclusion?.min ?? 0;
            const maxInc = ing.inclusion?.max ?? 100;

            return (
              <tr
                key={ing.id}
                data-custom-ingredient={isCustom ? "true" : undefined}
                className={cn(
                  "transition-colors hover:bg-[var(--bg-sunken)]",
                  isCustom
                    ? "bg-amber-50/90 hover:bg-amber-100/75 dark:bg-amber-950/35 dark:hover:bg-amber-950/50"
                    : isActive && "bg-[var(--status-success-soft)]",
                )}
              >
                <td
                  className={cn(
                    "w-11 border-r border-[var(--border-subtle)] px-2 py-1.5 text-center md:sticky md:left-0 md:z-10 md:w-14 md:px-3",
                    isCustom
                      ? "border-l-4 border-l-amber-400 bg-amber-50 dark:border-l-amber-400 dark:bg-amber-950/70"
                      : "bg-[var(--bg-surface)]",
                  )}
                >
                  <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center md:min-h-0 md:min-w-0">
                    <input
                      type="checkbox"
                      checked={isActive}
                      aria-label={`${pickLang(language, "Pakai", "Use")} ${displayName}`}
                      onChange={(e) => onToggleActive(ing.id, e.target.checked)}
                      className="h-4 w-4 cursor-pointer rounded border-[var(--border-subtle)] accent-[var(--color-primary)]"
                    />
                  </label>
                </td>
                <td
                  title={`${displayName} - ${ing.source}`}
                  onClick={onToggleExpandNameCol}
                  style={
                    expandNameCol
                      ? { minWidth: "280px", maxWidth: "420px" }
                      : {
                          width: `${nameColWidth}px`,
                          minWidth: `${nameColWidth}px`,
                          maxWidth: `${nameColWidth}px`,
                        }
                  }
                  className={cn(
                    "cursor-pointer border-r border-[var(--border-subtle)] px-2 py-1.5 md:sticky md:left-14 md:z-10 md:px-3",
                    isCustom ? "bg-amber-50 dark:bg-amber-950/70" : "bg-[var(--bg-surface)]",
                  )}
                >
                  <div className="flex items-start gap-2">
                    <FeedClassIcon
                      code={meta.code}
                      language={language}
                      className="mt-0.5 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            "min-w-0 font-semibold text-[var(--text-primary)]",
                            expandNameCol || nameColWidth >= 260
                              ? "leading-snug break-words whitespace-normal"
                              : "truncate",
                          )}
                        >
                          {displayName}
                        </span>
                        {isCustom && (
                          <Badge tone="amber" className="shrink-0">
                            {pickLang(language, "Custom", "Custom")}
                          </Badge>
                        )}
                      </div>
                      <div
                        className={cn(
                          "text-[10px] text-[var(--text-muted)]",
                          expandNameCol || nameColWidth >= 260
                            ? "leading-snug break-words whitespace-normal"
                            : "truncate",
                        )}
                      >
                        {ing.source}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="border-r border-[var(--border-subtle)] px-2 py-1.5 text-center">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditIngredient?.(ing);
                    }}
                    aria-label={`${pickLang(language, "Edit", "Edit")} ${displayName}`}
                    title={
                      isCustom
                        ? pickLang(language, "Edit bahan custom ini", "Edit this custom feed")
                        : pickLang(
                            language,
                            "Edit & buat salinan custom (katalog bawaan tetap terlindungi)",
                            "Edit & create custom copy (built-in catalog stays protected)",
                          )
                    }
                    className={cn(
                      "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--text-primary)] md:min-h-7 md:min-w-0",
                      isProfesional
                        ? "border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] hover:border-[var(--color-primary)]"
                        : "neu-pill-btn",
                    )}
                  >
                    <Pencil className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{pickLang(language, "Edit", "Edit")}</span>
                  </button>
                </td>
                {coreCols.basis && (
                  <td className="px-2 py-1.5 text-center">
                    <Badge tone={ing.basis === "as_fed" ? "sky" : "emerald"}>
                      {ing.basis === "as_fed" ? "AF" : pickLang(language, "BK", "DM")}
                    </Badge>
                  </td>
                )}
                {coreCols.price && (
                  <td className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums text-[var(--text-primary)]">
                    {formatCurrencyIdr(ing.priceOverride ?? ing.pricePerKg)}
                  </td>
                )}
                {coreCols.dm && (
                  <td className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
                    {formatNumberLocale(
                      ing.dryMatter,
                      resolveDisplayDigits("%", "dm", decimalPlaces, ing.dryMatter),
                    )}
                  </td>
                )}
                {coreCols.bounds && (
                  <>
                    <td className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
                      {formatNumberLocale(
                        minInc,
                        resolveDisplayDigits("%", "min", decimalPlaces, minInc),
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
                      {formatNumberLocale(
                        maxInc,
                        resolveDisplayDigits("%", "max", decimalPlaces, maxInc),
                      )}
                    </td>
                  </>
                )}
                {visibleNutrients.map((nut) => {
                  const rawVal = isDerivedNutrient(nut.id)
                    ? resolveNutrientValue(ing, nut.id)
                    : ing.nutrients[nut.id];
                  const hasVal = rawVal !== null && rawVal !== undefined;
                  const digits = resolveDisplayDigits(nut.unit, nut.id, decimalPlaces, rawVal);
                  return (
                    <td
                      key={nut.id}
                      className={cn(
                        "px-2.5 py-1.5 text-right whitespace-nowrap tabular-nums",
                        hasVal ? "text-[var(--text-primary)]" : "text-[var(--text-muted)]",
                      )}
                    >
                      {hasVal ? formatNumberLocale(rawVal, digits) : "N/A"}
                    </td>
                  );
                })}
              </tr>
            );
          })}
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
