import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDown, ChevronRight, Pencil } from "lucide-react";
import { getFeedClassLabel, type FeedClassDefinition } from "../../data/feed-classes";
import { getNutrientDisplayName, getNutrientFullName, pickLang } from "../../i18n";
import { isCustomIngredient } from "../../storage";
import type { AppLanguage, FeedClassCode, Ingredient, Nutrient } from "../../types";
import { cn } from "../../utils/cn";
import { isDerivedNutrient, resolveNutrientValue } from "../../utils/equations";
import { resolveDisplayDigits } from "../../utils/locale-number";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { FeedClassIcon } from "../ui/FeedClassIcon";
import { formatCachedCurrencyIdr, formatCachedNumber } from "./formatCache";
import type { FeedClassGroup } from "./ingredientIndexCache";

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

export interface UnifiedFeedDatabaseTableProps {
  readonly groups: readonly FeedClassGroup[];
  readonly collapsedClasses: ReadonlySet<FeedClassCode>;
  readonly language: AppLanguage;
  readonly decimalPlaces: 0 | 1 | 2;
  readonly simpleMode: boolean;
  readonly isProfesional: boolean;
  readonly expandNameCol: boolean;
  readonly nameColWidth: number;
  readonly coreCols: CoreColsVisibility;
  readonly visibleNutrients: readonly Nutrient[];
  readonly hasSearchQuery: boolean;
  readonly hasClassFilter: boolean;
  readonly filterResetKey: string;
  readonly onToggleGroupCollapse: (code: FeedClassCode) => void;
  readonly onToggleExpandNameCol: () => void;
  readonly onStartResizeNameCol: (e: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onToggleActive: (id: string, active: boolean) => void;
  readonly onEditIngredient?: ((ingredient: Ingredient) => void) | undefined;
  readonly onResetSearch: () => void;
  readonly onResetClassFilter: () => void;
}

interface RowStaticLabels {
  readonly usePrefix: string;
  readonly editLabel: string;
  readonly customBadge: string;
  readonly editCustomTitle: string;
  readonly editRootTitle: string;
  readonly dmBasis: string;
}

const ROW_ESTIMATE_PX = 54;
const HEADER_ROW_ESTIMATE_PX = 64;
const EMPTY_ROW_ESTIMATE_PX = 68;
const VIEWPORT_HEIGHT_PX = 360;
const SINGLE_TABLE_VIRTUAL_THRESHOLD = 10;
const UNIFIED_VIRTUAL_THRESHOLD = 28;

function findVerticalScrollAncestor(el: HTMLElement | null): HTMLElement | null {
  if (!el || typeof window === "undefined") return null;
  let current: HTMLElement | null = el.parentElement;
  while (current && current !== document.body && current !== document.documentElement) {
    const style = window.getComputedStyle(current);
    const overflowY = style.overflowY;
    if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") {
      return current;
    }
    current = current.parentElement;
  }
  return document.getElementById("main-content");
}

function buildRowStaticLabels(language: AppLanguage): RowStaticLabels {
  return {
    usePrefix: pickLang(language, "Pakai", "Use"),
    editLabel: pickLang(language, "Edit", "Edit"),
    customBadge: pickLang(language, "Custom", "Custom"),
    editCustomTitle: pickLang(language, "Edit bahan custom ini", "Edit this custom feed"),
    editRootTitle: pickLang(
      language,
      "Edit & buat salinan custom (katalog bawaan tetap terlindungi)",
      "Edit & create custom copy (built-in catalog stays protected)",
    ),
    dmBasis: pickLang(language, "BK", "DM"),
  };
}

interface FeedClassRowProps {
  readonly ing: Ingredient;
  readonly language: AppLanguage;
  readonly decimalPlaces: 0 | 1 | 2;
  readonly isProfesional: boolean;
  readonly expandNameCol: boolean;
  readonly nameColWidth: number;
  readonly coreCols: CoreColsVisibility;
  readonly visibleNutrients: readonly Nutrient[];
  readonly labels: RowStaticLabels;
  readonly classIcon: ReactNode;
  readonly editIcon: ReactNode;
  readonly onToggleExpandNameCol: () => void;
  readonly onToggleActive: (id: string, active: boolean) => void;
  readonly onEditIngredient?: ((ingredient: Ingredient) => void) | undefined;
}

const BASIS_AF_CLASS =
  "inline-flex items-center gap-1 rounded-full border border-[var(--status-info-border)] bg-[var(--status-info-soft)] px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[var(--status-info)] shadow-[0_2px_10px_-2px_color-mix(in_srgb,var(--status-info)_22%,transparent)]";
const BASIS_DM_CLASS =
  "glow-pill-emerald inline-flex items-center gap-1 rounded-full border border-[var(--status-success-border)] px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[var(--status-success)]";
const BASIS_AF_PRO_CLASS =
  "inline-flex items-center gap-1 rounded-md border border-[var(--status-info-border)] bg-[var(--status-info-soft)] px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[var(--status-info)]";
const BASIS_DM_PRO_CLASS =
  "inline-flex items-center gap-1 rounded-md border border-[var(--status-success-border)] bg-[var(--status-success-soft)] px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[var(--status-success)]";
const CUSTOM_BADGE_CLASS =
  "inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--status-warning-border)] bg-[var(--status-warning-soft)] px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[var(--status-warning)] shadow-[0_2px_10px_-2px_color-mix(in_srgb,var(--status-warning)_22%,transparent)]";
const CUSTOM_BADGE_PRO_CLASS =
  "inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-soft)] px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[var(--status-warning)]";

const FeedClassRow = memo(function FeedClassRow({
  ing,
  language,
  decimalPlaces,
  isProfesional,
  expandNameCol,
  nameColWidth,
  coreCols,
  visibleNutrients,
  labels,
  classIcon,
  editIcon,
  onToggleExpandNameCol,
  onToggleActive,
  onEditIngredient,
}: FeedClassRowProps) {
  const isActive = ing.isActive !== false;
  const isCustom = isCustomIngredient(ing);
  const displayName = language === "id" ? ing.name : (ing.nameEn ?? ing.name);
  const minInc = ing.inclusion?.min ?? 0;
  const maxInc = ing.inclusion?.max ?? 100;

  return (
    <tr
      data-custom-ingredient={isCustom ? "true" : undefined}
      className={cn(
        "h-[54px] transition-colors hover:bg-[var(--bg-sunken)]",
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
            aria-label={`${labels.usePrefix} ${displayName}`}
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
          {classIcon}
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
                <span className={isProfesional ? CUSTOM_BADGE_PRO_CLASS : CUSTOM_BADGE_CLASS}>
                  {labels.customBadge}
                </span>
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
          aria-label={`${labels.editLabel} ${displayName}`}
          title={isCustom ? labels.editCustomTitle : labels.editRootTitle}
          className={cn(
            "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--text-primary)] md:min-h-7 md:min-w-0",
            isProfesional
              ? "border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] hover:border-[var(--color-primary)]"
              : "neu-pill-btn",
          )}
        >
          {editIcon}
          <span>{labels.editLabel}</span>
        </button>
      </td>
      {coreCols.basis && (
        <td className="px-2 py-1.5 text-center">
          <span
            className={
              ing.basis === "as_fed"
                ? isProfesional
                  ? BASIS_AF_PRO_CLASS
                  : BASIS_AF_CLASS
                : isProfesional
                  ? BASIS_DM_PRO_CLASS
                  : BASIS_DM_CLASS
            }
          >
            {ing.basis === "as_fed" ? "AF" : labels.dmBasis}
          </span>
        </td>
      )}
      {coreCols.price && (
        <td className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums text-[var(--text-primary)]">
          {formatCachedCurrencyIdr(ing.priceOverride ?? ing.pricePerKg)}
        </td>
      )}
      {coreCols.dm && (
        <td className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
          {formatCachedNumber(
            ing.dryMatter,
            resolveDisplayDigits("%", "dm", decimalPlaces, ing.dryMatter),
          )}
        </td>
      )}
      {coreCols.bounds && (
        <>
          <td className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
            {formatCachedNumber(minInc, resolveDisplayDigits("%", "min", decimalPlaces, minInc))}
          </td>
          <td className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
            {formatCachedNumber(maxInc, resolveDisplayDigits("%", "max", decimalPlaces, maxInc))}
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
            {hasVal ? formatCachedNumber(rawVal, digits) : "N/A"}
          </td>
        );
      })}
    </tr>
  );
});

interface FeedClassHeaderRowProps {
  readonly meta: FeedClassDefinition;
  readonly itemCount: number;
  readonly isCollapsed: boolean;
  readonly totalColumns: number;
  readonly language: AppLanguage;
  readonly onToggleGroupCollapse: (code: FeedClassCode) => void;
}

const FeedClassHeaderRow = memo(function FeedClassHeaderRow({
  meta,
  itemCount,
  isCollapsed,
  totalColumns,
  language,
  onToggleGroupCollapse,
}: FeedClassHeaderRowProps) {
  return (
    <tr data-feed-class-header={meta.code} className="bg-[var(--bg-sunken)]">
      <td colSpan={totalColumns} className="p-0">
        <button
          type="button"
          onClick={() => onToggleGroupCollapse(meta.code)}
          aria-expanded={!isCollapsed}
          className="sticky left-0 flex min-h-[60px] w-[min(100%,calc(100vw-2rem))] cursor-pointer items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-4 py-2.5 text-left transition-colors hover:bg-[var(--bg-surface)] md:w-full"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            {isCollapsed ? (
              <ChevronRight
                className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
                aria-hidden="true"
              />
            ) : (
              <ChevronDown
                className="h-4 w-4 shrink-0 text-[var(--status-success)]"
                aria-hidden="true"
              />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  {getFeedClassLabel(language, meta.code)}
                </h2>
                <Badge tone={itemCount > 0 ? "emerald" : "neutral"}>
                  {itemCount} {pickLang(language, "bahan", "feeds")}
                </Badge>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                {pickLang(language, meta.descriptionId, meta.descriptionEn)}
              </p>
            </div>
          </div>
        </button>
      </td>
    </tr>
  );
});

interface FeedClassEmptyRowProps {
  readonly totalColumns: number;
  readonly language: AppLanguage;
  readonly hasSearchQuery: boolean;
  readonly hasClassFilter: boolean;
  readonly onResetSearch: () => void;
  readonly onResetClassFilter: () => void;
}

const FeedClassEmptyRow = memo(function FeedClassEmptyRow({
  totalColumns,
  language,
  hasSearchQuery,
  hasClassFilter,
  onResetSearch,
  onResetClassFilter,
}: FeedClassEmptyRowProps) {
  return (
    <tr>
      <td colSpan={totalColumns} className="p-0">
        <div className="sticky left-0 flex w-[min(100%,calc(100vw-2rem))] flex-wrap items-center justify-between gap-2 px-4 py-4 md:w-full">
          <p className="text-xs text-[var(--text-muted)]">
            {pickLang(
              language,
              "Belum ada bahan pada kelas ini untuk filter pencarian saat ini.",
              "No ingredients in this class match the current filter.",
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            {hasSearchQuery && (
              <Button variant="secondary" size="sm" onClick={onResetSearch}>
                {pickLang(language, "Reset Pencarian", "Reset Search")}
              </Button>
            )}
            {hasClassFilter && (
              <Button variant="secondary" size="sm" onClick={onResetClassFilter}>
                {pickLang(language, "Semua 8 Kelas", "All 8 Classes")}
              </Button>
            )}
          </div>
        </div>
      </td>
    </tr>
  );
});

interface TableHeaderAndColgroupProps {
  readonly language: AppLanguage;
  readonly simpleMode: boolean;
  readonly expandNameCol: boolean;
  readonly nameColWidth: number;
  readonly coreCols: CoreColsVisibility;
  readonly visibleNutrients: readonly Nutrient[];
  readonly onToggleExpandNameCol: () => void;
  readonly onStartResizeNameCol: (e: ReactPointerEvent<HTMLDivElement>) => void;
}

const TableColgroup = memo(function TableColgroup({
  simpleMode,
  expandNameCol,
  nameColWidth,
  coreCols,
  visibleNutrients,
}: {
  readonly simpleMode: boolean;
  readonly expandNameCol: boolean;
  readonly nameColWidth: number;
  readonly coreCols: CoreColsVisibility;
  readonly visibleNutrients: readonly Nutrient[];
}) {
  const namePx = expandNameCol ? 320 : nameColWidth;
  const nutPx = simpleMode ? 80 : 96;
  return (
    <colgroup>
      <col className="w-11 md:w-14" />
      <col style={{ width: `${namePx}px` }} />
      <col style={{ width: "78px" }} />
      {coreCols.basis && <col style={{ width: "68px" }} />}
      {coreCols.price && <col style={{ width: "106px" }} />}
      {coreCols.dm && <col style={{ width: "72px" }} />}
      {coreCols.bounds && (
        <>
          <col style={{ width: "68px" }} />
          <col style={{ width: "68px" }} />
        </>
      )}
      {visibleNutrients.map((nut) => (
        <col key={nut.id} style={{ width: `${nutPx}px` }} />
      ))}
    </colgroup>
  );
});

const TableHeaderSection = memo(function TableHeaderSection({
  language,
  simpleMode,
  expandNameCol,
  nameColWidth,
  coreCols,
  visibleNutrients,
  onToggleExpandNameCol,
  onStartResizeNameCol,
}: TableHeaderAndColgroupProps) {
  return (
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
  );
});

type FlatDatabaseRow =
  | {
      readonly kind: "header";
      readonly key: string;
      readonly meta: FeedClassDefinition;
      readonly itemCount: number;
      readonly isCollapsed: boolean;
    }
  | {
      readonly kind: "empty";
      readonly key: string;
      readonly meta: FeedClassDefinition;
    }
  | {
      readonly kind: "row";
      readonly key: string;
      readonly ing: Ingredient;
      readonly classCode: FeedClassCode;
    };

/**
 * Single unified virtualized table for all 8 Feed Classes on Mobile & Desktop.
 * - Eliminates 7 simultaneous expanded tables, 7 ResizeObservers, and 7 nested vertical scrollboxes.
 * - Uses fixed table layout (<colgroup>) so virtualized row mounting triggers ZERO column-width reflow.
 * - Attaches to the nearest vertical scroll ancestor (#main-content or mobile carousel pane)
 *   with keep-alive scroll-event gating so background tabs consume 0 CPU during sibling scrolling.
 */
export const UnifiedFeedDatabaseTable = memo(function UnifiedFeedDatabaseTable({
  groups,
  collapsedClasses,
  language,
  decimalPlaces,
  simpleMode,
  isProfesional,
  expandNameCol,
  nameColWidth,
  coreCols,
  visibleNutrients,
  hasSearchQuery,
  hasClassFilter,
  filterResetKey,
  onToggleGroupCollapse,
  onToggleExpandNameCol,
  onStartResizeNameCol,
  onToggleActive,
  onEditIngredient,
  onResetSearch,
  onResetClassFilter,
}: UnifiedFeedDatabaseTableProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const tableWrapperRef = useRef<HTMLDivElement | null>(null);
  const [scrollEl, setScrollEl] = useState<HTMLElement | null>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  const prevMarginRef = useRef(0);

  const labels = useMemo(() => buildRowStaticLabels(language), [language]);
  const editIcon = useMemo(() => <Pencil className="h-3 w-3 shrink-0" aria-hidden="true" />, []);
  const classIconMap = useMemo<Record<FeedClassCode, ReactNode>>(
    () => ({
      1: <FeedClassIcon code={1} language={language} className="mt-0.5 shrink-0" />,
      2: <FeedClassIcon code={2} language={language} className="mt-0.5 shrink-0" />,
      3: <FeedClassIcon code={3} language={language} className="mt-0.5 shrink-0" />,
      4: <FeedClassIcon code={4} language={language} className="mt-0.5 shrink-0" />,
      5: <FeedClassIcon code={5} language={language} className="mt-0.5 shrink-0" />,
      6: <FeedClassIcon code={6} language={language} className="mt-0.5 shrink-0" />,
      7: <FeedClassIcon code={7} language={language} className="mt-0.5 shrink-0" />,
      8: <FeedClassIcon code={8} language={language} className="mt-0.5 shrink-0" />,
    }),
    [language],
  );

  const flatRows = useMemo<readonly FlatDatabaseRow[]>(() => {
    const out: FlatDatabaseRow[] = [];
    for (let i = 0; i < groups.length; i++) {
      const { meta, items } = groups[i]!;
      const isCollapsed = collapsedClasses.has(meta.code);
      out.push({
        kind: "header",
        key: `hdr-${meta.code}`,
        meta,
        itemCount: items.length,
        isCollapsed,
      });
      if (!isCollapsed) {
        if (items.length === 0) {
          out.push({
            kind: "empty",
            key: `empty-${meta.code}`,
            meta,
          });
        } else {
          for (let j = 0; j < items.length; j++) {
            const ing = items[j]!;
            out.push({
              kind: "row",
              key: ing.id,
              ing,
              classCode: meta.code,
            });
          }
        }
      }
    }
    return out;
  }, [groups, collapsedClasses]);

  const measureScrollMargin = useCallback((targetScrollEl: HTMLElement | null) => {
    if (!targetScrollEl || !tableWrapperRef.current) return;
    const pane = tableWrapperRef.current.closest<HTMLElement>("[data-route-pane]");
    if (pane?.getAttribute("data-route-active") === "false") return;
    const elRect = tableWrapperRef.current.getBoundingClientRect();
    const scrollRect = targetScrollEl.getBoundingClientRect();
    if (elRect.height === 0 && scrollRect.height === 0) return;
    const next = Math.max(0, Math.round(elRect.top - scrollRect.top + targetScrollEl.scrollTop));
    if (Math.abs(next - prevMarginRef.current) > 2) {
      prevMarginRef.current = next;
      setScrollMargin(next);
    }
  }, []);

  useLayoutEffect(() => {
    const syncScrollContainer = () => {
      const ancestor = findVerticalScrollAncestor(cardRef.current);
      setScrollEl((prev) => (prev === ancestor ? prev : ancestor));
      measureScrollMargin(ancestor);
    };
    syncScrollContainer();
    window.addEventListener("resize", syncScrollContainer, { passive: true });
    return () => {
      window.removeEventListener("resize", syncScrollContainer);
    };
  }, [measureScrollMargin]);

  useEffect(() => {
    if (!scrollEl || !cardRef.current || typeof ResizeObserver === "undefined") return;
    const parent = cardRef.current.parentElement;
    if (!parent) return;
    const ro = new ResizeObserver(() => {
      measureScrollMargin(scrollEl);
    });
    ro.observe(parent);
    return () => ro.disconnect();
  }, [scrollEl, measureScrollMargin]);

  useEffect(() => {
    if (!scrollEl) return;
    const pane = cardRef.current?.closest<HTMLElement>("[data-route-pane]");
    if (pane?.getAttribute("data-route-active") === "false") return;
    if (scrollEl.scrollTop > prevMarginRef.current + 24) {
      scrollEl.scrollTop = 0;
    }
  }, [filterResetKey, scrollEl]);

  const useVirtual = flatRows.length > UNIFIED_VIRTUAL_THRESHOLD && scrollEl !== null;

  const estimateRowSize = useCallback(
    (index: number) => {
      const item = flatRows[index];
      if (!item) return ROW_ESTIMATE_PX;
      if (item.kind === "header") return HEADER_ROW_ESTIMATE_PX;
      if (item.kind === "empty") return EMPTY_ROW_ESTIMATE_PX;
      return ROW_ESTIMATE_PX;
    },
    [flatRows],
  );

  const observeElementOffset = useCallback(
    (
      instance: { scrollElement: HTMLElement | null },
      cb: (offset: number, isScrolling: boolean) => void,
    ) => {
      const el = instance.scrollElement;
      if (!el) return undefined;
      const pane = cardRef.current?.closest<HTMLElement>("[data-route-pane]") ?? null;
      const isSharedOuterScroll = Boolean(pane && !pane.contains(el));

      let lastCommittedOffset = el.scrollTop;
      const QUANTIZE_STEP_PX = 240;

      const emit = (isScrolling: boolean, force = false) => {
        if (isSharedOuterScroll && pane?.getAttribute("data-route-active") === "false") return;
        const currentTop = el.scrollTop;
        if (
          !force &&
          isScrolling &&
          Math.abs(currentTop - lastCommittedOffset) < QUANTIZE_STEP_PX
        ) {
          return;
        }
        lastCommittedOffset = currentTop;
        cb(currentTop, isScrolling);
      };

      emit(false, true);
      let rafId: number | null = null;
      let scrollEndTimer: ReturnType<typeof setTimeout> | null = null;

      const onScroll = () => {
        if (isSharedOuterScroll && pane?.getAttribute("data-route-active") === "false") return;
        if (rafId === null) {
          rafId = requestAnimationFrame(() => {
            rafId = null;
            emit(true, false);
          });
        }
        if (scrollEndTimer !== null) clearTimeout(scrollEndTimer);
        scrollEndTimer = setTimeout(() => {
          scrollEndTimer = null;
          emit(false, true);
        }, 120);
      };

      el.addEventListener("scroll", onScroll, { passive: true });

      let mo: MutationObserver | null = null;
      if (isSharedOuterScroll && pane && typeof MutationObserver !== "undefined") {
        mo = new MutationObserver(() => {
          if (pane.getAttribute("data-route-active") !== "false") {
            measureScrollMargin(el);
            emit(false, true);
          }
        });
        mo.observe(pane, { attributes: true, attributeFilter: ["data-route-active"] });
      }

      return () => {
        el.removeEventListener("scroll", onScroll);
        if (rafId !== null) cancelAnimationFrame(rafId);
        if (scrollEndTimer !== null) clearTimeout(scrollEndTimer);
        mo?.disconnect();
      };
    },
    [measureScrollMargin],
  );

  const rowVirtualizer = useVirtualizer({
    count: useVirtual ? flatRows.length : 0,
    getScrollElement: () => scrollEl,
    estimateSize: estimateRowSize,
    overscan: 6,
    scrollMargin,
    initialRect: { width: 960, height: 840 },
    observeElementOffset,
  });

  const virtualRows = useVirtual ? rowVirtualizer.getVirtualItems() : [];
  const totalVirtualSize = useVirtual ? rowVirtualizer.getTotalSize() : 0;

  const renderedRows: readonly FlatDatabaseRow[] = useVirtual
    ? virtualRows.length > 0
      ? virtualRows.map((vr) => flatRows[vr.index]!).filter(Boolean)
      : flatRows.slice(0, UNIFIED_VIRTUAL_THRESHOLD)
    : flatRows;

  const topPad =
    useVirtual && virtualRows.length > 0 ? Math.max(0, virtualRows[0]!.start - scrollMargin) : 0;
  const bottomPad =
    useVirtual && virtualRows.length > 0
      ? Math.max(0, totalVirtualSize - (virtualRows[virtualRows.length - 1]!.end - scrollMargin))
      : 0;

  const totalColumns =
    3 +
    (coreCols.basis ? 1 : 0) +
    (coreCols.price ? 1 : 0) +
    (coreCols.dm ? 1 : 0) +
    (coreCols.bounds ? 2 : 0) +
    visibleNutrients.length;

  const tableMinWidthPx =
    48 +
    (expandNameCol ? 320 : nameColWidth) +
    78 +
    (coreCols.basis ? 68 : 0) +
    (coreCols.price ? 106 : 0) +
    (coreCols.dm ? 72 : 0) +
    (coreCols.bounds ? 136 : 0) +
    visibleNutrients.length * (simpleMode ? 80 : 96);

  return (
    <div ref={cardRef}>
      <div
        className={cn(
          "contain-db-table overflow-hidden",
          isProfesional
            ? "rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]"
            : "rounded-2xl border border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--bg-surface-elevated)] shadow-[inset_0_1px_0_0_var(--glass-rim-top,rgba(255,255,255,0.65)),0_8px_24px_-12px_rgba(0,0,0,0.2)]",
        )}
      >
        <div
          ref={tableWrapperRef}
          style={{ touchAction: "pan-x pan-y" }}
          className="custom-scrollbar overflow-x-auto"
        >
          <table
            style={{ minWidth: `${tableMinWidthPx}px` }}
            className="w-full table-fixed border-collapse text-left text-xs"
          >
            <TableColgroup
              simpleMode={simpleMode}
              expandNameCol={expandNameCol}
              nameColWidth={nameColWidth}
              coreCols={coreCols}
              visibleNutrients={visibleNutrients}
            />
            <TableHeaderSection
              language={language}
              simpleMode={simpleMode}
              expandNameCol={expandNameCol}
              nameColWidth={nameColWidth}
              coreCols={coreCols}
              visibleNutrients={visibleNutrients}
              onToggleExpandNameCol={onToggleExpandNameCol}
              onStartResizeNameCol={onStartResizeNameCol}
            />
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {topPad > 0 && (
                <tr aria-hidden="true">
                  <td
                    colSpan={totalColumns}
                    style={{ height: `${topPad}px`, padding: 0, border: 0 }}
                  />
                </tr>
              )}
              {renderedRows.map((entry) => {
                if (entry.kind === "header") {
                  return (
                    <FeedClassHeaderRow
                      key={entry.key}
                      meta={entry.meta}
                      itemCount={entry.itemCount}
                      isCollapsed={entry.isCollapsed}
                      totalColumns={totalColumns}
                      language={language}
                      onToggleGroupCollapse={onToggleGroupCollapse}
                    />
                  );
                }
                if (entry.kind === "empty") {
                  return (
                    <FeedClassEmptyRow
                      key={entry.key}
                      totalColumns={totalColumns}
                      language={language}
                      hasSearchQuery={hasSearchQuery}
                      hasClassFilter={hasClassFilter}
                      onResetSearch={onResetSearch}
                      onResetClassFilter={onResetClassFilter}
                    />
                  );
                }
                return (
                  <FeedClassRow
                    key={entry.key}
                    ing={entry.ing}
                    language={language}
                    decimalPlaces={decimalPlaces}
                    isProfesional={isProfesional}
                    expandNameCol={expandNameCol}
                    nameColWidth={nameColWidth}
                    coreCols={coreCols}
                    visibleNutrients={visibleNutrients}
                    labels={labels}
                    classIcon={classIconMap[entry.classCode]}
                    editIcon={editIcon}
                    onToggleExpandNameCol={onToggleExpandNameCol}
                    onToggleActive={onToggleActive}
                    onEditIngredient={onEditIngredient}
                  />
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
      </div>
    </div>
  );
});

/**
 * Standalone virtualized feed-class table (kept for direct consumers/tests).
 * Upgraded with fixed table layout (<colgroup>) and cached Intl.NumberFormat formatters.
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
  const useVirtual = items.length > SINGLE_TABLE_VIRTUAL_THRESHOLD;
  const labels = useMemo(() => buildRowStaticLabels(language), [language]);
  const editIcon = useMemo(() => <Pencil className="h-3 w-3 shrink-0" aria-hidden="true" />, []);
  const classIcon = useMemo(
    () => <FeedClassIcon code={meta.code} language={language} className="mt-0.5 shrink-0" />,
    [meta.code, language],
  );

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
    ? virtualRows.length > 0
      ? virtualRows.map((vr) => items[vr.index]!).filter(Boolean)
      : items.slice(0, SINGLE_TABLE_VIRTUAL_THRESHOLD)
    : items;

  const topPad = useVirtual && virtualRows.length > 0 ? virtualRows[0]!.start : 0;
  const bottomPad =
    useVirtual && virtualRows.length > 0
      ? Math.max(0, totalVirtualSize - virtualRows[virtualRows.length - 1]!.end)
      : 0;

  const totalColumns =
    3 +
    (coreCols.basis ? 1 : 0) +
    (coreCols.price ? 1 : 0) +
    (coreCols.dm ? 1 : 0) +
    (coreCols.bounds ? 2 : 0) +
    visibleNutrients.length;

  const tableMinWidthPx =
    48 +
    (expandNameCol ? 320 : nameColWidth) +
    78 +
    (coreCols.basis ? 68 : 0) +
    (coreCols.price ? 106 : 0) +
    (coreCols.dm ? 72 : 0) +
    (coreCols.bounds ? 136 : 0) +
    visibleNutrients.length * (simpleMode ? 80 : 96);

  return (
    <div
      ref={scrollContainerRef}
      style={{ touchAction: "pan-x pan-y" }}
      className={cn(
        "custom-scrollbar overflow-auto overscroll-y-auto",
        useVirtual ? "h-[360px]" : "max-h-[360px]",
      )}
    >
      <table
        style={{ minWidth: `${tableMinWidthPx}px` }}
        className="w-full table-fixed border-collapse text-left text-xs"
      >
        <TableColgroup
          simpleMode={simpleMode}
          expandNameCol={expandNameCol}
          nameColWidth={nameColWidth}
          coreCols={coreCols}
          visibleNutrients={visibleNutrients}
        />
        <TableHeaderSection
          language={language}
          simpleMode={simpleMode}
          expandNameCol={expandNameCol}
          nameColWidth={nameColWidth}
          coreCols={coreCols}
          visibleNutrients={visibleNutrients}
          onToggleExpandNameCol={onToggleExpandNameCol}
          onStartResizeNameCol={onStartResizeNameCol}
        />
        <tbody className="divide-y divide-[var(--border-subtle)]">
          {topPad > 0 && (
            <tr aria-hidden="true">
              <td colSpan={totalColumns} style={{ height: `${topPad}px`, padding: 0, border: 0 }} />
            </tr>
          )}
          {renderedItems.map((ing) => (
            <FeedClassRow
              key={ing.id}
              ing={ing}
              language={language}
              decimalPlaces={decimalPlaces}
              isProfesional={isProfesional}
              expandNameCol={expandNameCol}
              nameColWidth={nameColWidth}
              coreCols={coreCols}
              visibleNutrients={visibleNutrients}
              labels={labels}
              classIcon={classIcon}
              editIcon={editIcon}
              onToggleExpandNameCol={onToggleExpandNameCol}
              onToggleActive={onToggleActive}
              onEditIngredient={onEditIngredient}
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
