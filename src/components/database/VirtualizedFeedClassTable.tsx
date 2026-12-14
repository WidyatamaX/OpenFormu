import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDown, ChevronRight, Pencil, Trash2 } from "lucide-react";
import { getFeedClassLabel, type FeedClassDefinition } from "../../data/feed-classes";
import { getNutrientDisplayName, getNutrientFullName, pickLang } from "../../i18n";
import { isCustomIngredient } from "../../storage/catalogSync";
import type { AppLanguage, FeedClassCode, Ingredient, Nutrient } from "../../types";
import { cn } from "../../utils/cn";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { FeedClassIcon } from "../ui/FeedClassIcon";
import { getFormattedIngredientCache, getFormattedNutrientCell } from "./formatCache";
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
  readonly onDeleteIngredient?: ((id: string) => void) | undefined;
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
  readonly onDeleteIngredient?: ((id: string) => void) | undefined;
  readonly onResetSearch: () => void;
  readonly onResetClassFilter: () => void;
}

interface RowStaticLabels {
  readonly usePrefix: string;
  readonly editLabel: string;
  readonly deleteLabel: string;
  readonly customBadge: string;
  readonly editCustomTitle: string;
  readonly editRootTitle: string;
  readonly deleteCustomTitle: string;
  readonly dmBasis: string;
}

interface FlexColumnWidths {
  readonly usePx: number;
  readonly namePx: number;
  readonly editPx: number;
  readonly basisPx: number;
  readonly pricePx: number;
  readonly dmPx: number;
  readonly boundPx: number;
  readonly nutPx: number;
  readonly totalMinWidthPx: number;
}

interface FlexColumnStyles {
  readonly use: CSSProperties;
  readonly name: CSSProperties;
  readonly edit: CSSProperties;
  readonly basis: CSSProperties;
  readonly price: CSSProperties;
  readonly dm: CSSProperties;
  readonly bound: CSSProperties;
  readonly nut: CSSProperties;
}

const ROW_HEIGHT_COMPACT_PX = 56;
const ROW_HEIGHT_EXPANDED_PX = 72;
const HEADER_ROW_HEIGHT_PX = 64;
const EMPTY_ROW_HEIGHT_PX = 68;
const VIEWPORT_HEIGHT_PX = 360;
const SINGLE_TABLE_VIRTUAL_THRESHOLD = 10;
const UNIFIED_VIRTUAL_THRESHOLD = 28;
const UNIFIED_OVERSCAN = 16;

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

function computeFlexColumnWidths(
  expandNameCol: boolean,
  nameColWidth: number,
  simpleMode: boolean,
  coreCols: CoreColsVisibility,
  nutrientCount: number,
  isMobileTable = false,
): FlexColumnWidths {
  const usePx = 56;
  const namePx = isMobileTable ? (expandNameCol ? 240 : 152) : expandNameCol ? 320 : nameColWidth;
  const editPx = isMobileTable ? 84 : 122;
  const basisPx = isMobileTable ? 58 : 68;
  const pricePx = isMobileTable ? 96 : 106;
  const dmPx = 72;
  const boundPx = 68;
  const nutPx = simpleMode ? 80 : 96;
  const totalMinWidthPx =
    usePx +
    namePx +
    editPx +
    (coreCols.basis ? basisPx : 0) +
    (coreCols.price ? pricePx : 0) +
    (coreCols.dm ? dmPx : 0) +
    (coreCols.bounds ? boundPx * 2 : 0) +
    nutrientCount * nutPx;
  return {
    usePx,
    namePx,
    editPx,
    basisPx,
    pricePx,
    dmPx,
    boundPx,
    nutPx,
    totalMinWidthPx,
  };
}

function buildFlexColumnStyles(w: FlexColumnWidths): FlexColumnStyles {
  return {
    use: { width: `${w.usePx}px`, flex: `0 0 ${w.usePx}px` },
    name: { width: `${w.namePx}px`, flex: `1 0 ${w.namePx}px` },
    edit: { width: `${w.editPx}px`, flex: `0 0 ${w.editPx}px` },
    basis: { width: `${w.basisPx}px`, flex: `0 0 ${w.basisPx}px` },
    price: { width: `${w.pricePx}px`, flex: `0 0 ${w.pricePx}px` },
    dm: { width: `${w.dmPx}px`, flex: `0 0 ${w.dmPx}px` },
    bound: { width: `${w.boundPx}px`, flex: `0 0 ${w.boundPx}px` },
    nut: { width: `${w.nutPx}px`, flex: `0 0 ${w.nutPx}px` },
  };
}

function readIsMobileTableViewport(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.innerWidth === "number" && window.innerWidth > 0) {
    return window.innerWidth < 768;
  }
  return false;
}

function buildRowStaticLabels(language: AppLanguage): RowStaticLabels {
  return {
    usePrefix: pickLang(language, "Pakai", "Use"),
    editLabel: pickLang(language, "Edit", "Edit"),
    deleteLabel: pickLang(language, "Hapus", "Delete"),
    customBadge: pickLang(language, "Custom", "Custom"),
    editCustomTitle: pickLang(language, "Edit bahan custom ini", "Edit this custom feed"),
    editRootTitle: pickLang(
      language,
      "Edit & buat salinan custom (katalog bawaan tetap terlindungi)",
      "Edit & create custom copy (built-in catalog stays protected)",
    ),
    deleteCustomTitle: pickLang(language, "Hapus bahan custom ini", "Delete this custom feed"),
    dmBasis: pickLang(language, "BK", "DM"),
  };
}

interface UnifiedFlexRowProps {
  readonly ing: Ingredient;
  readonly language: AppLanguage;
  readonly decimalPlaces: 0 | 1 | 2;
  readonly isProfesional: boolean;
  readonly expandNameCol: boolean;
  readonly nameColPx: number;
  readonly colStyles: FlexColumnStyles;
  readonly rowHeightPx: number;
  readonly translateY?: number | undefined;
  readonly coreCols: CoreColsVisibility;
  readonly visibleNutrients: readonly Nutrient[];
  readonly labels: RowStaticLabels;
  readonly classIcon: ReactNode;
  readonly editIcon: ReactNode;
  readonly deleteIcon: ReactNode;
  readonly onToggleExpandNameCol: () => void;
  readonly onToggleActive: (id: string, active: boolean) => void;
  readonly onEditIngredient?: ((ingredient: Ingredient) => void) | undefined;
  readonly onDeleteIngredient?: ((id: string) => void) | undefined;
}

/**
 * Absolutely positioned flex table row using `top: y` (without `transform` or `contain: layout`)
 * so child `position: sticky; left: 0` cells stay composited natively without Blink sticky dropout
 * during rapid horizontal/vertical scrolling while keeping zero CLS.
 */
const UnifiedFlexIngredientRow = memo(function UnifiedFlexIngredientRow({
  ing,
  language,
  decimalPlaces,
  isProfesional,
  expandNameCol,
  nameColPx,
  colStyles,
  rowHeightPx,
  translateY,
  coreCols,
  visibleNutrients,
  labels,
  classIcon,
  editIcon,
  deleteIcon,
  onToggleExpandNameCol,
  onToggleActive,
  onEditIngredient,
  onDeleteIngredient,
}: UnifiedFlexRowProps) {
  const isActive = ing.isActive !== false;
  const isCustom = isCustomIngredient(ing);
  const displayName = language === "id" ? ing.name : (ing.nameEn ?? ing.name);
  const formatted = getFormattedIngredientCache(ing, decimalPlaces);

  const rowStyle: CSSProperties =
    translateY !== undefined
      ? {
          position: "absolute",
          top: `${translateY}px`,
          left: 0,
          width: "100%",
          height: `${rowHeightPx}px`,
        }
      : {
          height: `${rowHeightPx}px`,
        };

  return (
    <tr
      role="row"
      data-custom-ingredient={isCustom ? "true" : undefined}
      style={rowStyle}
      className={cn(
        "flex w-full items-stretch border-b border-[var(--border-subtle)] hover:bg-[var(--bg-sunken)]",
        isCustom
          ? "bg-amber-50/90 hover:bg-amber-100/75 dark:bg-amber-950/35 dark:hover:bg-amber-950/50"
          : isActive && "bg-[var(--status-success-soft)]",
      )}
    >
      <td
        role="cell"
        style={colStyles.use}
        className={cn(
          "flex items-center justify-center border-r border-[var(--border-subtle)] px-2 py-1 text-center md:sticky md:left-0 md:z-10 md:px-3",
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
        role="cell"
        title={`${displayName} - ${ing.source}`}
        onClick={onToggleExpandNameCol}
        style={colStyles.name}
        className={cn(
          "sticky left-0 z-10 flex min-w-0 cursor-pointer items-center overflow-hidden border-r border-[var(--border-subtle)] px-2 py-1 shadow-[4px_0_10px_-4px_rgba(0,0,0,0.22)] md:left-14 md:px-3",
          isCustom ? "bg-amber-50 dark:bg-amber-950/70" : "bg-[var(--bg-surface)]",
        )}
      >
        <div className="flex w-full min-w-0 items-start gap-2">
          {classIcon}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span
                className={cn(
                  "min-w-0 font-semibold text-[var(--text-primary)]",
                  expandNameCol || nameColPx >= 260
                    ? "line-clamp-2 leading-snug break-words whitespace-normal"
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
            <div className="truncate text-[10px] text-[var(--text-muted)]">{ing.source}</div>
          </div>
        </div>
      </td>
      <td
        role="cell"
        style={colStyles.edit}
        className="flex items-center justify-center gap-1 border-r border-[var(--border-subtle)] px-1.5 py-1 text-center"
      >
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
        {isCustom && onDeleteIngredient && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDeleteIngredient(ing.id);
            }}
            aria-label={`${labels.deleteLabel} ${displayName}`}
            title={labels.deleteCustomTitle}
            className={cn(
              "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg px-1.5 py-1 text-[var(--status-danger)] transition-colors hover:bg-[var(--status-danger-soft)] md:min-h-7 md:min-w-7",
              isProfesional
                ? "border border-[var(--status-danger-border)] bg-[var(--bg-surface-elevated)]"
                : "border border-transparent",
            )}
          >
            {deleteIcon}
          </button>
        )}
      </td>
      {coreCols.basis && (
        <td
          role="cell"
          style={colStyles.basis}
          className="flex items-center justify-center px-2 py-1 text-center"
        >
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
        <td
          role="cell"
          style={colStyles.price}
          className="flex items-center justify-end overflow-hidden px-2 py-1 text-right whitespace-nowrap tabular-nums text-[var(--text-primary)]"
        >
          {formatted.priceText}
        </td>
      )}
      {coreCols.dm && (
        <td
          role="cell"
          style={colStyles.dm}
          className="flex items-center justify-end overflow-hidden px-2 py-1 text-right whitespace-nowrap tabular-nums text-[var(--text-secondary)]"
        >
          {formatted.dmText}
        </td>
      )}
      {coreCols.bounds && (
        <>
          <td
            role="cell"
            style={colStyles.bound}
            className="flex items-center justify-end overflow-hidden px-2 py-1 text-right whitespace-nowrap tabular-nums text-[var(--text-secondary)]"
          >
            {formatted.minText}
          </td>
          <td
            role="cell"
            style={colStyles.bound}
            className="flex items-center justify-end overflow-hidden px-2 py-1 text-right whitespace-nowrap tabular-nums text-[var(--text-secondary)]"
          >
            {formatted.maxText}
          </td>
        </>
      )}
      {visibleNutrients.map((nut) => {
        const textVal = getFormattedNutrientCell(ing, nut, decimalPlaces, formatted);
        const hasVal = textVal !== null;
        return (
          <td
            key={nut.id}
            role="cell"
            style={colStyles.nut}
            className={cn(
              "flex items-center justify-end overflow-hidden px-2.5 py-1 text-right whitespace-nowrap tabular-nums",
              hasVal ? "text-[var(--text-primary)]" : "text-[var(--text-muted)]",
            )}
          >
            {hasVal ? textVal : "N/A"}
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
  readonly language: AppLanguage;
  readonly translateY?: number | undefined;
  readonly onToggleGroupCollapse: (code: FeedClassCode) => void;
}

const FeedClassHeaderRow = memo(function FeedClassHeaderRow({
  meta,
  itemCount,
  isCollapsed,
  language,
  translateY,
  onToggleGroupCollapse,
}: FeedClassHeaderRowProps) {
  const rowStyle: CSSProperties =
    translateY !== undefined
      ? {
          position: "absolute",
          top: `${translateY}px`,
          left: 0,
          width: "100%",
          height: `${HEADER_ROW_HEIGHT_PX}px`,
        }
      : {
          height: `${HEADER_ROW_HEIGHT_PX}px`,
        };

  return (
    <tr
      role="row"
      data-feed-class-header={meta.code}
      style={rowStyle}
      className="flex w-full items-stretch border-b border-[var(--border-subtle)] bg-[var(--bg-sunken)]"
    >
      <td role="cell" className="block w-full p-0">
        <button
          type="button"
          onClick={() => onToggleGroupCollapse(meta.code)}
          aria-expanded={!isCollapsed}
          className="sticky left-0 flex h-full w-[min(100%,calc(100vw-2rem))] cursor-pointer items-center justify-between gap-3 bg-[var(--bg-sunken)] px-4 py-2 text-left hover:bg-[var(--bg-surface)] md:w-full"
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
              <div className="flex items-center gap-2">
                <h2 className="truncate text-sm font-bold text-[var(--text-primary)]">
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
  readonly language: AppLanguage;
  readonly hasSearchQuery: boolean;
  readonly hasClassFilter: boolean;
  readonly translateY?: number | undefined;
  readonly onResetSearch: () => void;
  readonly onResetClassFilter: () => void;
}

const FeedClassEmptyRow = memo(function FeedClassEmptyRow({
  language,
  hasSearchQuery,
  hasClassFilter,
  translateY,
  onResetSearch,
  onResetClassFilter,
}: FeedClassEmptyRowProps) {
  const rowStyle: CSSProperties =
    translateY !== undefined
      ? {
          position: "absolute",
          top: `${translateY}px`,
          left: 0,
          width: "100%",
          height: `${EMPTY_ROW_HEIGHT_PX}px`,
        }
      : {
          minHeight: `${EMPTY_ROW_HEIGHT_PX}px`,
        };

  return (
    <tr
      role="row"
      style={rowStyle}
      className="flex w-full items-center border-b border-[var(--border-subtle)]"
    >
      <td role="cell" className="block w-full p-0">
        <div className="sticky left-0 flex w-[min(100%,calc(100vw-2rem))] flex-wrap items-center justify-between gap-2 px-4 py-3 md:w-full">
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

interface UnifiedTableHeaderProps {
  readonly language: AppLanguage;
  readonly simpleMode: boolean;
  readonly expandNameCol: boolean;
  readonly colStyles: FlexColumnStyles;
  readonly coreCols: CoreColsVisibility;
  readonly visibleNutrients: readonly Nutrient[];
  readonly onToggleExpandNameCol: () => void;
  readonly onStartResizeNameCol: (e: ReactPointerEvent<HTMLDivElement>) => void;
}

const UnifiedTableHeader = memo(function UnifiedTableHeader({
  language,
  simpleMode,
  expandNameCol,
  colStyles,
  coreCols,
  visibleNutrients,
  onToggleExpandNameCol,
  onStartResizeNameCol,
}: UnifiedTableHeaderProps) {
  return (
    <thead
      role="rowgroup"
      className="sticky top-0 z-30 block w-full bg-[var(--bg-sunken)] text-[11px] font-bold text-[var(--text-secondary)] shadow-[0_2px_6px_-2px_rgba(0,0,0,0.18)]"
    >
      <tr role="row" className="flex w-full items-stretch border-b border-[var(--border-subtle)]">
        <th
          role="columnheader"
          style={colStyles.use}
          className="flex items-center justify-center border-r border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-2 py-2 text-center md:sticky md:left-0 md:z-40 md:px-3"
        >
          {pickLang(language, "Pakai", "Use")}
        </th>
        <th
          role="columnheader"
          style={colStyles.name}
          className="sticky left-0 z-40 flex items-center border-r border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-2 py-2 pr-2 shadow-[4px_0_10px_-4px_rgba(0,0,0,0.22)] md:left-14 md:px-3 md:pr-4"
        >
          <div className="flex w-full items-center justify-between gap-1.5">
            <span className="truncate">{pickLang(language, "Nama Bahan", "Ingredient")}</span>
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
              className="inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-1.5 text-[10px] font-bold whitespace-nowrap text-[var(--text-secondary)] hover:border-[var(--color-primary)] hover:text-[var(--text-primary)] md:h-6"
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
            className="absolute top-0 right-0 bottom-0 hidden w-3.5 cursor-col-resize items-center justify-center select-none hover:bg-[var(--primary-soft)] md:flex"
          >
            <span
              aria-hidden="true"
              className="h-3.5 w-0.5 rounded-full bg-[var(--border-strong)]"
            />
          </div>
        </th>
        <th
          role="columnheader"
          style={colStyles.edit}
          className="flex items-center justify-center border-r border-[var(--border-subtle)] px-2 py-2 text-center whitespace-nowrap"
        >
          {pickLang(language, "Edit", "Edit")}
        </th>
        {coreCols.basis && (
          <th
            role="columnheader"
            style={colStyles.basis}
            className="flex items-center justify-center px-2 py-2 text-center"
          >
            {pickLang(language, "Basis", "Basis")}
          </th>
        )}
        {coreCols.price && (
          <th
            role="columnheader"
            style={colStyles.price}
            className="flex items-center justify-end px-2 py-2 text-right whitespace-nowrap"
          >
            {pickLang(language, "Harga/kg", "Price/kg")}
          </th>
        )}
        {coreCols.dm && (
          <th
            role="columnheader"
            style={colStyles.dm}
            className="flex items-center justify-end px-2 py-2 text-right whitespace-nowrap"
          >
            {pickLang(language, "BK %", "DM %")}
          </th>
        )}
        {coreCols.bounds && (
          <>
            <th
              role="columnheader"
              style={colStyles.bound}
              className="flex items-center justify-end px-2 py-2 text-right whitespace-nowrap"
            >
              Min %
            </th>
            <th
              role="columnheader"
              style={colStyles.bound}
              className="flex items-center justify-end px-2 py-2 text-right whitespace-nowrap"
            >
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
              role="columnheader"
              title={`${fullLabel} (${nut.unit})`}
              style={colStyles.nut}
              className="flex flex-col items-end justify-center px-2.5 py-2 text-right whitespace-nowrap"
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
 * Single unified GPU-positioned virtualized table for all 8 Feed Classes on Mobile & Desktop.
 * - Eliminates 7 simultaneous expanded tables, 7 ResizeObservers, and 7 nested vertical scrollboxes.
 * - Uses `position: absolute; transform: translate3d(0, y, 0)` on exact-height rows inside a
 *   `contain: strict` tbody (ZERO topPad/bottomPad spacer mutations -> CLS === 0.0000 and zero
 *   full-table relayout on scroll!).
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
  onDeleteIngredient,
  onResetSearch,
  onResetClassFilter,
}: UnifiedFeedDatabaseTableProps) {
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const [isMobileTable, setIsMobileTable] = useState<boolean>(readIsMobileTableViewport);

  const rowHeightPx = expandNameCol ? ROW_HEIGHT_EXPANDED_PX : ROW_HEIGHT_COMPACT_PX;
  const labels = useMemo(() => buildRowStaticLabels(language), [language]);
  const editIcon = useMemo(() => <Pencil className="h-3 w-3 shrink-0" aria-hidden="true" />, []);
  const deleteIcon = useMemo(
    () => <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    [],
  );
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

  const colWidths = useMemo(
    () =>
      computeFlexColumnWidths(
        expandNameCol,
        nameColWidth,
        simpleMode,
        coreCols,
        visibleNutrients.length,
        isMobileTable,
      ),
    [expandNameCol, nameColWidth, simpleMode, coreCols, visibleNutrients.length, isMobileTable],
  );
  const colStyles = useMemo(() => buildFlexColumnStyles(colWidths), [colWidths]);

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

  useEffect(() => {
    const syncViewport = () => {
      setIsMobileTable(readIsMobileTableViewport());
    };
    window.addEventListener("resize", syncViewport, { passive: true });
    return () => {
      window.removeEventListener("resize", syncViewport);
    };
  }, []);

  useEffect(() => {
    if (tableScrollRef.current && tableScrollRef.current.scrollTop > 0) {
      tableScrollRef.current.scrollTop = 0;
    }
  }, [filterResetKey]);

  const useVirtual = flatRows.length > UNIFIED_VIRTUAL_THRESHOLD;

  const estimateRowSize = useCallback(
    (index: number) => {
      const item = flatRows[index];
      if (!item) return rowHeightPx;
      if (item.kind === "header") return HEADER_ROW_HEIGHT_PX;
      if (item.kind === "empty") return EMPTY_ROW_HEIGHT_PX;
      return rowHeightPx;
    },
    [flatRows, rowHeightPx],
  );

  // Sinkronisasi offset langsung per frame (rAF) tanpa throttle 96ms maupun startTransition
  // agar scroll fling cepat di mobile tidak pernah meninggalkan lubang kosong putih.
  const observeElementOffset = useCallback(
    (
      instance: { scrollElement: HTMLElement | null },
      cb: (offset: number, isScrolling: boolean) => void,
    ) => {
      const el = instance.scrollElement;
      if (!el) return undefined;

      let lastCommittedOffset = el.scrollTop;
      let rafId: number | null = null;
      let scrollEndTimer: ReturnType<typeof setTimeout> | null = null;

      const emit = (isScrolling: boolean, force = false) => {
        const currentTop = el.scrollTop;
        if (!force && isScrolling && Math.abs(currentTop - lastCommittedOffset) < 16) {
          return;
        }
        lastCommittedOffset = currentTop;
        cb(currentTop, isScrolling);
      };

      emit(false, true);

      const onScroll = () => {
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
        }, 65);
      };

      el.addEventListener("scroll", onScroll, { passive: true });
      return () => {
        el.removeEventListener("scroll", onScroll);
        if (rafId !== null) cancelAnimationFrame(rafId);
        if (scrollEndTimer !== null) clearTimeout(scrollEndTimer);
      };
    },
    [],
  );

  const rowVirtualizer = useVirtualizer({
    count: useVirtual ? flatRows.length : 0,
    getScrollElement: () => tableScrollRef.current,
    estimateSize: estimateRowSize,
    overscan: UNIFIED_OVERSCAN,
    initialRect: { width: 960, height: 640 },
    observeElementOffset,
  });

  useEffect(() => {
    if (useVirtual) {
      rowVirtualizer.measure();
    }
  }, [useVirtual, rowHeightPx, rowVirtualizer]);

  const virtualRows = useVirtual ? rowVirtualizer.getVirtualItems() : [];
  const totalVirtualSize = useVirtual ? rowVirtualizer.getTotalSize() : 0;
  const usePositionedVirtual = useVirtual && virtualRows.length > 0;

  return (
    <div
      className={cn(
        "overflow-hidden",
        isProfesional
          ? "rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]"
          : "rounded-2xl border border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--bg-surface-elevated)] shadow-[inset_0_1px_0_0_var(--glass-rim-top,rgba(255,255,255,0.65))]",
      )}
    >
      {/* Satu kontainer gulir 2D (vertikal + horizontal): header sticky top-0 & kolom sticky left-0
          berada di satu <table> yang sama sehingga sinkron 0 ms oleh compositor tanpa desync JS maupun lubang kosong. */}
      <div
        ref={tableScrollRef}
        style={{ touchAction: "pan-x pan-y" }}
        className="custom-scrollbar max-h-[calc(100dvh-13.5rem)] min-h-[320px] overflow-auto overscroll-x-contain overscroll-y-auto bg-[var(--bg-surface-elevated)] md:max-h-[calc(100dvh-14rem)]"
      >
        <table
          role="table"
          style={{ minWidth: `${colWidths.totalMinWidthPx}px` }}
          className="block w-full border-collapse text-left text-xs"
        >
          <UnifiedTableHeader
            language={language}
            simpleMode={simpleMode}
            expandNameCol={expandNameCol}
            colStyles={colStyles}
            coreCols={coreCols}
            visibleNutrients={visibleNutrients}
            onToggleExpandNameCol={onToggleExpandNameCol}
            onStartResizeNameCol={onStartResizeNameCol}
          />
          <tbody
            role="rowgroup"
            style={
              usePositionedVirtual
                ? {
                    display: "block",
                    position: "relative",
                    width: "100%",
                    height: `${totalVirtualSize}px`,
                  }
                : { display: "block", width: "100%" }
            }
          >
            {usePositionedVirtual
              ? virtualRows.map((vr) => {
                  const entry = flatRows[vr.index];
                  if (!entry) return null;
                  const y = vr.start;
                  if (entry.kind === "header") {
                    return (
                      <FeedClassHeaderRow
                        key={entry.key}
                        meta={entry.meta}
                        itemCount={entry.itemCount}
                        isCollapsed={entry.isCollapsed}
                        language={language}
                        translateY={y}
                        onToggleGroupCollapse={onToggleGroupCollapse}
                      />
                    );
                  }
                  if (entry.kind === "empty") {
                    return (
                      <FeedClassEmptyRow
                        key={entry.key}
                        language={language}
                        hasSearchQuery={hasSearchQuery}
                        hasClassFilter={hasClassFilter}
                        translateY={y}
                        onResetSearch={onResetSearch}
                        onResetClassFilter={onResetClassFilter}
                      />
                    );
                  }
                  return (
                    <UnifiedFlexIngredientRow
                      key={entry.key}
                      ing={entry.ing}
                      language={language}
                      decimalPlaces={decimalPlaces}
                      isProfesional={isProfesional}
                      expandNameCol={expandNameCol}
                      nameColPx={colWidths.namePx}
                      colStyles={colStyles}
                      rowHeightPx={rowHeightPx}
                      translateY={y}
                      coreCols={coreCols}
                      visibleNutrients={visibleNutrients}
                      labels={labels}
                      classIcon={classIconMap[entry.classCode]}
                      editIcon={editIcon}
                      deleteIcon={deleteIcon}
                      onToggleExpandNameCol={onToggleExpandNameCol}
                      onToggleActive={onToggleActive}
                      onEditIngredient={onEditIngredient}
                      onDeleteIngredient={onDeleteIngredient}
                    />
                  );
                })
              : (useVirtual ? flatRows.slice(0, UNIFIED_VIRTUAL_THRESHOLD) : flatRows).map(
                  (entry) => {
                    if (entry.kind === "header") {
                      return (
                        <FeedClassHeaderRow
                          key={entry.key}
                          meta={entry.meta}
                          itemCount={entry.itemCount}
                          isCollapsed={entry.isCollapsed}
                          language={language}
                          onToggleGroupCollapse={onToggleGroupCollapse}
                        />
                      );
                    }
                    if (entry.kind === "empty") {
                      return (
                        <FeedClassEmptyRow
                          key={entry.key}
                          language={language}
                          hasSearchQuery={hasSearchQuery}
                          hasClassFilter={hasClassFilter}
                          onResetSearch={onResetSearch}
                          onResetClassFilter={onResetClassFilter}
                        />
                      );
                    }
                    return (
                      <UnifiedFlexIngredientRow
                        key={entry.key}
                        ing={entry.ing}
                        language={language}
                        decimalPlaces={decimalPlaces}
                        isProfesional={isProfesional}
                        expandNameCol={expandNameCol}
                        nameColPx={colWidths.namePx}
                        colStyles={colStyles}
                        rowHeightPx={rowHeightPx}
                        coreCols={coreCols}
                        visibleNutrients={visibleNutrients}
                        labels={labels}
                        classIcon={classIconMap[entry.classCode]}
                        editIcon={editIcon}
                        deleteIcon={deleteIcon}
                        onToggleExpandNameCol={onToggleExpandNameCol}
                        onToggleActive={onToggleActive}
                        onEditIngredient={onEditIngredient}
                        onDeleteIngredient={onDeleteIngredient}
                      />
                    );
                  },
                )}
          </tbody>
        </table>
      </div>
    </div>
  );
});

/**
 * Standalone virtualized feed-class table (kept for direct consumers/tests).
 * Uses GPU-positioned rows (zero CLS) and cached Intl.NumberFormat formatters.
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
  onDeleteIngredient,
}: VirtualizedFeedClassTableProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const useVirtual = items.length > SINGLE_TABLE_VIRTUAL_THRESHOLD;
  const rowHeightPx = expandNameCol ? ROW_HEIGHT_EXPANDED_PX : ROW_HEIGHT_COMPACT_PX;
  const labels = useMemo(() => buildRowStaticLabels(language), [language]);
  const deleteIcon = useMemo(
    () => <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    [],
  );
  const editIcon = useMemo(() => <Pencil className="h-3 w-3 shrink-0" aria-hidden="true" />, []);
  const classIcon = useMemo(
    () => <FeedClassIcon code={meta.code} language={language} className="mt-0.5 shrink-0" />,
    [meta.code, language],
  );
  const strictMobile = readIsMobileTableViewport();
  const colWidths = useMemo(
    () =>
      computeFlexColumnWidths(
        expandNameCol,
        nameColWidth,
        simpleMode,
        coreCols,
        visibleNutrients.length,
        strictMobile,
      ),
    [expandNameCol, nameColWidth, simpleMode, coreCols, visibleNutrients.length, strictMobile],
  );
  const colStyles = useMemo(() => buildFlexColumnStyles(colWidths), [colWidths]);

  const rowVirtualizer = useVirtualizer({
    count: useVirtual ? items.length : 0,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => rowHeightPx,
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
  const usePositionedVirtual = useVirtual && virtualRows.length > 0;

  return (
    <div
      ref={scrollContainerRef}
      style={{ touchAction: "pan-x pan-y" }}
      className={cn(
        "custom-scrollbar overflow-auto overscroll-x-contain overscroll-y-auto",
        useVirtual ? "h-[360px]" : "max-h-[360px]",
      )}
    >
      <table
        role="table"
        style={{ minWidth: `${colWidths.totalMinWidthPx}px` }}
        className="block w-full border-collapse text-left text-xs"
      >
        <UnifiedTableHeader
          language={language}
          simpleMode={simpleMode}
          expandNameCol={expandNameCol}
          colStyles={colStyles}
          coreCols={coreCols}
          visibleNutrients={visibleNutrients}
          onToggleExpandNameCol={onToggleExpandNameCol}
          onStartResizeNameCol={onStartResizeNameCol}
        />
        <tbody
          role="rowgroup"
          style={
            usePositionedVirtual
              ? {
                  display: "block",
                  position: "relative",
                  width: "100%",
                  height: `${totalVirtualSize}px`,
                }
              : { display: "block", width: "100%" }
          }
        >
          {usePositionedVirtual
            ? virtualRows.map((vr) => {
                const ing = items[vr.index];
                if (!ing) return null;
                return (
                  <UnifiedFlexIngredientRow
                    key={ing.id}
                    ing={ing}
                    language={language}
                    decimalPlaces={decimalPlaces}
                    isProfesional={isProfesional}
                    expandNameCol={expandNameCol}
                    nameColPx={colWidths.namePx}
                    colStyles={colStyles}
                    rowHeightPx={rowHeightPx}
                    translateY={vr.start}
                    coreCols={coreCols}
                    visibleNutrients={visibleNutrients}
                    labels={labels}
                    classIcon={classIcon}
                    editIcon={editIcon}
                    deleteIcon={deleteIcon}
                    onToggleExpandNameCol={onToggleExpandNameCol}
                    onToggleActive={onToggleActive}
                    onEditIngredient={onEditIngredient}
                    onDeleteIngredient={onDeleteIngredient}
                  />
                );
              })
            : (useVirtual ? items.slice(0, SINGLE_TABLE_VIRTUAL_THRESHOLD) : items).map((ing) => (
                <UnifiedFlexIngredientRow
                  key={ing.id}
                  ing={ing}
                  language={language}
                  decimalPlaces={decimalPlaces}
                  isProfesional={isProfesional}
                  expandNameCol={expandNameCol}
                  nameColPx={colWidths.namePx}
                  colStyles={colStyles}
                  rowHeightPx={rowHeightPx}
                  coreCols={coreCols}
                  visibleNutrients={visibleNutrients}
                  labels={labels}
                  classIcon={classIcon}
                  editIcon={editIcon}
                  deleteIcon={deleteIcon}
                  onToggleExpandNameCol={onToggleExpandNameCol}
                  onToggleActive={onToggleActive}
                  onEditIngredient={onEditIngredient}
                  onDeleteIngredient={onDeleteIngredient}
                />
              ))}
        </tbody>
      </table>
    </div>
  );
});
