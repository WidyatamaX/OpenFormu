import { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronsRight,
  Plus,
  Sprout,
  Target,
  Trash2,
  X,
} from "lucide-react";
import { getFeedClassCached } from "../database/ingredientIndexCache";
import { MOCK_NUTRIENTS } from "../../data/mock-state";
import type { ConstraintPatch } from "../../hooks/use-prototype-store";
import {
  getNutrientDisplayName,
  getNutrientFullName,
  getTierDescription,
  getTierLabel,
  pickLang,
  translateConflict,
} from "../../i18n";
import {
  diagnoseAdvisorBottleneck,
  isUpperBoundOnlyNutrient,
  recommendIngredientsForGaps,
  resolveSingleTargetValue,
  type IngredientSuggestion,
} from "../../solver";
import { isCeilingOnlyMaxNutrient } from "../../solver/modelHelpers";
import { useOptionalThemeContext } from "../../theme";
import type {
  AppLanguage,
  Basis,
  ConflictDiagnostic,
  FormulationConfig,
  FormulationResult,
  Ingredient,
  Nutrient,
  NutrientConstraint,
  NutrientResult,
  NutrientUnit,
  Requirement,
  TableViewTier,
  TargetInputMode,
} from "../../types";
import { cn } from "../../utils/cn";
import { isDerivedNutrient } from "../../utils/equations";
import {
  formatNumberLocale,
  isThousandGroupedNutrient,
  parseLocaleDecimal,
  resolveDisplayDigits,
} from "../../utils/locale-number";
import { CONSTRAINT_TIERS, normalizeConstraintTier } from "../../utils/priorityTier";
import { isPoultrySpecies, isRuminantSpecies } from "../../utils/species";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { FeedClassIcon } from "../ui/FeedClassIcon";
import { Input } from "../ui/Input";
import { Switch } from "../ui/Switch";
import { ThemedSelect } from "../ui/ThemedSelect";
import { NutrientStatusBadge } from "./NutrientStatusBadge";
import { NumericCellInput } from "./NumericCellInput";
import { RatioConstraintsSection } from "./RatioConstraintsSection";
import {
  computeNutrientProximityColors,
  computeNutrientProximityMeter,
} from "./nutrient-proximity";

export interface NutrientTargetsPanelProps {
  readonly requirement: Requirement;
  readonly allNutrients?: readonly Nutrient[];
  readonly allIngredients?: readonly Ingredient[];
  readonly config?: FormulationConfig;
  readonly result?: FormulationResult;
  /** Saran bahan yang sudah terverifikasi LP HiGHS aktual (> 0% inklusi) dari store. */
  readonly verifiedSuggestions?: readonly IngredientSuggestion[] | null;
  readonly activeBasis: Basis;
  readonly targetInputMode?: TargetInputMode;
  readonly onChangeTargetInputMode?: (mode: TargetInputMode) => void;
  readonly onActivateSuggestedIngredient?: (
    ingredientId: string,
    options?: { readonly relaxAntiZero?: boolean },
  ) => void;
  readonly onActivateSuggestedPair?: (
    ingredientIds: readonly string[],
    options?: { readonly relaxAntiZero?: boolean },
  ) => void;
  readonly enableAdvance: boolean;
  readonly tableViewTier?: TableViewTier | undefined;
  readonly showNdf?: boolean;
  readonly showBetn?: boolean;
  readonly decimalPlaces?: 0 | 1 | 2;
  readonly simpleMode?: boolean;
  readonly enableDigestible: boolean;
  readonly enableStochastic?: boolean;
  readonly onToggleDigestible: (val: boolean) => void;
  readonly nutrientResults: readonly NutrientResult[];
  readonly conflicts: readonly ConflictDiagnostic[];
  readonly language: AppLanguage;
  readonly onUpdateConstraint: (nutrientId: string, patch: ConstraintPatch) => void;
  readonly onAddCustomNutrient?: (input: {
    readonly name: string;
    readonly unit: NutrientUnit;
    readonly defaultBasis?: Basis;
    readonly min?: number;
    readonly max?: number;
  }) => { readonly ok: boolean; readonly error?: string };
  readonly onRemoveCustomNutrient?: (nutrientId: string) => void;
  readonly onUpdateCustomNutrientBasis?: (nutrientId: string, defaultBasis: Basis) => void;
  readonly onCollapse?: () => void;
}

const NUTRIENT_UNITS: readonly NutrientUnit[] = [
  "%",
  "kcal/kg",
  "MJ/kg",
  "mg/kg",
  "IU/kg",
  "mEq/kg",
];

const NDF_IDS = new Set(["ndf", "adf"]);
const BETN_IDS = new Set(["betn"]);
const STOCHASTIC_PROB_OPTIONS = [
  { value: "0.9", label: "90%" },
  { value: "0.95", label: "95%" },
  { value: "0.99", label: "99%" },
] as const;

interface NutrientTargetRowProps {
  readonly nut: Nutrient;
  readonly constraint: NutrientConstraint | undefined;
  readonly res: NutrientResult | undefined;
  readonly species: string;
  readonly activeBasis: Basis;
  readonly singleMode: boolean;
  readonly allowTol: boolean;
  readonly effectiveDecimalPlaces: 0 | 1 | 2;
  readonly resolvedTier: TableViewTier;
  readonly simpleMode: boolean;
  readonly enableStochastic: boolean;
  readonly isAntiSlop: boolean;
  readonly isDark: boolean;
  readonly isExpanded: boolean;
  readonly language: AppLanguage;
  readonly onToggleExpanded: (id: string) => void;
  readonly onUpdateConstraint: (nutrientId: string, patch: ConstraintPatch) => void;
  readonly onRemoveCustomNutrient?: ((nutrientId: string) => void) | undefined;
  readonly onUpdateCustomNutrientBasis?:
    ((nutrientId: string, defaultBasis: Basis) => void) | undefined;
}

const NutrientTargetRow = memo(function NutrientTargetRow({
  nut,
  constraint: c,
  res,
  species,
  activeBasis,
  singleMode,
  allowTol,
  effectiveDecimalPlaces,
  resolvedTier,
  simpleMode,
  enableStochastic,
  isAntiSlop,
  isDark,
  isExpanded: expandedProp,
  language,
  onToggleExpanded,
  onUpdateConstraint,
  onRemoveCustomNutrient,
  onUpdateCustomNutrientBasis,
}: NutrientTargetRowProps) {
  const displayName = getNutrientDisplayName(nut, language, simpleMode);
  const fullName = getNutrientFullName(nut, language);
  const isCustomRow = nut.isCustom === true;
  const isAdvanceRow = !isCustomRow && (nut.tier ?? "basic") !== "basic";
  const enabled = c?.enabled ?? (!isAdvanceRow || isCustomRow);
  const invalidRange = !singleMode && c?.min !== undefined && c?.max !== undefined && c.min > c.max;
  const isUpperOnly = isUpperBoundOnlyNutrient(nut.id, c);
  const singleTarget = c ? resolveSingleTargetValue(c) : null;
  const isCeilingOnly = isCeilingOnlyMaxNutrient(
    nut.id,
    species,
    nut,
    singleMode ? (singleTarget ?? c?.max) : c?.max,
    c?.idealTarget,
  );
  const effectiveStatus = enabled ? (res?.status ?? "unconstrained") : "unconstrained";
  const digits = resolveDisplayDigits(
    nut.unit,
    nut.id,
    effectiveDecimalPlaces,
    res?.value ?? singleTarget ?? c?.min ?? c?.max,
  );
  const isAlert = enabled && (effectiveStatus === "below_min" || effectiveStatus === "above_max");
  const activeTier = normalizeConstraintTier(c?.tier);
  const isExpanded = expandedProp || invalidRange;
  const boundSummary = singleMode
    ? singleTarget !== null
      ? isUpperOnly
        ? `${pickLang(language, "Maks", "Max")} ${formatNumberLocale(singleTarget, digits)}`
        : formatNumberLocale(singleTarget, digits)
      : pickLang(language, "Tanpa target", "No target")
    : formatCompactBoundSummary(c?.min, c?.max, digits, language);

  const meter = computeNutrientProximityMeter({
    actual: res?.value,
    min: c?.min,
    max: c?.max,
    singleMode,
    singleTarget,
    isUpperOnly,
    status: effectiveStatus,
    nutrientId: nut.id,
    species,
    customNutrient: nut,
    enabled,
    idealTarget: c?.idealTarget,
  });
  const trackPct = meter.pct;
  const colors =
    meter.tone === "neutral"
      ? null
      : computeNutrientProximityColors(trackPct, {
          isOver: meter.isOver,
          status: effectiveStatus,
          isDark,
        });
  const hintSep = isAntiSlop ? ": " : " - ";
  const meterHint =
    meter.tone === "exact"
      ? trackPct >= 95
        ? pickLang(
            language,
            `${Math.round(trackPct)}%${hintSep}Tepat target`,
            `${Math.round(trackPct)}%${hintSep}Exact target`,
          )
        : pickLang(
            language,
            `${Math.round(trackPct)}%${hintSep}Terpenuhi (mendekati target)`,
            `${Math.round(trackPct)}%${hintSep}Met (approaching target)`,
          )
      : meter.tone === "over"
        ? pickLang(
            language,
            `${Math.round(trackPct)}%${hintSep}Melebihi target`,
            `${Math.round(trackPct)}%${hintSep}Over target`,
          )
        : meter.tone === "alert"
          ? pickLang(
              language,
              meter.isOver
                ? `${Math.round(trackPct)}%${hintSep}Melebihi batas maksimal`
                : `${Math.round(trackPct)}%${hintSep}Di bawah target`,
              meter.isOver
                ? `${Math.round(trackPct)}%${hintSep}Above max limit`
                : `${Math.round(trackPct)}%${hintSep}Below target`,
            )
          : pickLang(language, "Tanpa batas target", "No target bound");

  const handleSingleCommit = useCallback(
    (next: number | null) => {
      if (next === null) {
        onUpdateConstraint(nut.id, {
          min: null,
          max: null,
          idealTarget: null,
        });
      } else if (isUpperOnly) {
        onUpdateConstraint(nut.id, {
          min: null,
          max: next,
          idealTarget: next,
        });
      } else {
        onUpdateConstraint(nut.id, {
          min: next,
          max: null,
          idealTarget: next,
        });
      }
    },
    [isUpperOnly, nut.id, onUpdateConstraint],
  );

  const handleMinCommit = useCallback(
    (next: number | null) => {
      onUpdateConstraint(nut.id, { min: next });
    },
    [nut.id, onUpdateConstraint],
  );

  const handleMaxCommit = useCallback(
    (next: number | null) => {
      onUpdateConstraint(nut.id, { max: next });
    },
    [nut.id, onUpdateConstraint],
  );

  const handleProbChange = useCallback(
    (val: string) => {
      onUpdateConstraint(nut.id, {
        targetProbability: Number(val),
      });
    },
    [nut.id, onUpdateConstraint],
  );

  return (
    <div
      className={cn(
        "contain-card rounded-xl border transition-[border-color,background-color] duration-150",
        isAlert || invalidRange
          ? "border-[var(--status-danger-border)] bg-[var(--status-danger-soft)]"
          : isAntiSlop
            ? "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            : "acrylic-subcard",
        !enabled && "opacity-55",
      )}
    >
      <div className="flex items-center justify-between gap-1.5 px-2.5 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {(isAdvanceRow || isCustomRow) && (
            <label className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center md:min-h-0 md:min-w-0">
              <input
                type="checkbox"
                checked={enabled}
                aria-label={`${pickLang(language, "Kontrol", "Toggle")} ${fullName}`}
                onChange={(e) => onUpdateConstraint(nut.id, { enabled: e.target.checked })}
                className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-[var(--border-subtle)] accent-[var(--color-primary)]"
              />
            </label>
          )}
          <button
            type="button"
            onClick={() => onToggleExpanded(nut.id)}
            aria-expanded={isExpanded}
            aria-label={
              singleMode
                ? pickLang(
                    language,
                    `Atur target 1 angka ${fullName}`,
                    `Edit single target for ${fullName}`,
                  )
                : pickLang(
                    language,
                    `Atur batas Min dan Max ${fullName}`,
                    `Edit Min and Max bounds for ${fullName}`,
                  )
            }
            title={`${fullName} (${nut.unit}) · ${meterHint}`}
            className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-left"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-1 truncate">
                <span className="text-xs font-bold text-[var(--text-primary)]">{displayName}</span>
                <span className="text-[10px] text-[var(--text-secondary)]">({nut.unit})</span>
                {c?.sourceType === "literature_range" && (
                  <span
                    title={
                      c.sourceCitation ??
                      pickLang(
                        language,
                        "Rentang normal dari literatur nutrisi pendukung",
                        "Normal physiological range from supplementary nutrition literature",
                      )
                    }
                    className="shrink-0 rounded border border-amber-400/50 bg-amber-500/15 px-1 py-0.2 text-[8.5px] font-bold text-amber-700 dark:text-amber-300"
                  >
                    {pickLang(language, "Ref. Literatur", "Lit. Ref")}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 text-[10px] tabular-nums text-[var(--text-muted)]">
                <span>
                  {singleMode
                    ? singleTarget !== null
                      ? `${pickLang(language, "Target:", "Target:")} ${boundSummary}`
                      : boundSummary
                    : `${pickLang(language, "Target:", "Target:")} ${boundSummary}`}
                </span>
                {singleMode && isUpperOnly && singleTarget !== null && (
                  <span
                    title={
                      isCeilingOnly
                        ? pickLang(
                            language,
                            allowTol
                              ? "Plafon maksimal: lebih rendah tetap terpenuhi (toleransi atas +2,5%)"
                              : "Plafon maksimal ketat: lebih rendah tetap terpenuhi (tidak boleh melebihi batas)",
                            allowTol
                              ? "Maximum ceiling: lower values stay met (+2.5% upper tolerance)"
                              : "Strict maximum ceiling: lower values stay met (0% upper tolerance)",
                          )
                        : pickLang(
                            language,
                            allowTol
                              ? "Batas maksimal (toleransi atas +2,5%) dan diusahakan tetap mendekati"
                              : "Batas maksimal ketat (0%) dan diusahakan tetap mendekati",
                            allowTol
                              ? "Maximum cap (+2.5% upper tolerance) while staying close"
                              : "Strict maximum cap (0%) while staying close",
                          )
                    }
                    className="rounded bg-[var(--status-warning-soft)] px-1 py-0.2 text-[9px] font-bold text-[var(--status-warning)]"
                  >
                    ≤
                  </span>
                )}
              </div>
              {/* Mini Visual Proximity Progress Bar (skor optimalitas 0-100 & warna HSL kontinu) */}
              <div className="mt-1.5 flex items-center gap-1.5">
                <div
                  aria-hidden="true"
                  data-nutrient-track={nut.id}
                  data-track-pct={String(Math.round(trackPct))}
                  data-track-tone={meter.tone}
                  title={meterHint}
                  style={colors ? { borderColor: colors.borderColor } : undefined}
                  className={cn(
                    "relative h-1.5 w-full max-w-[110px] rounded-full border border-transparent",
                    isAntiSlop ? "bg-[var(--bg-sunken)]" : "bg-[var(--bg-sunken)]/85",
                  )}
                >
                  <div
                    className={cn(
                      "h-full origin-left rounded-full transition-[transform,background-color] duration-220 motion-reduce:transition-none",
                      !isAntiSlop && "nutrient-bar-glow",
                      !colors && "bg-[var(--text-muted)]/45",
                    )}
                    style={{
                      transform: `scaleX(${Math.max(0, Math.min(1, trackPct / 100))})`,
                      ...(colors ? { backgroundColor: colors.barColor } : {}),
                    }}
                  />
                  <span
                    className={cn(
                      "absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/80 transition-colors duration-220",
                      !isAntiSlop && "shadow-xs",
                      !colors && "bg-[var(--text-muted)]",
                    )}
                    style={{
                      left: `clamp(5px, ${trackPct}%, calc(100% - 5px))`,
                      ...(colors ? { backgroundColor: colors.thumbColor } : {}),
                    }}
                  />
                </div>
                {colors && (
                  <span
                    aria-hidden="true"
                    data-nutrient-score={nut.id}
                    style={{
                      color: colors.badgeTextColor,
                      backgroundColor: colors.badgeBgColor,
                      borderColor: colors.borderColor,
                    }}
                    className="shrink-0 rounded border px-1 py-0.2 text-[9px] font-bold tabular-nums leading-none"
                  >
                    {Math.round(trackPct)}%
                  </span>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <div
                className={cn(
                  "px-2 py-0.5 text-right",
                  isAntiSlop
                    ? "rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]"
                    : "acrylic-value-pill rounded-xl",
                )}
              >
                <span className="block text-[8px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  {pickLang(language, "Aktual", "Actual")}
                </span>
                <span className="text-xs font-bold tabular-nums text-[var(--text-primary)]">
                  {res ? formatNumberLocale(res.value, digits) : isAntiSlop ? "-" : "-"}
                </span>
              </div>
              {isExpanded ? (
                <ChevronUp
                  className="h-3.5 w-3.5 text-[var(--text-secondary)]"
                  aria-hidden="true"
                />
              ) : (
                <ChevronDown
                  className="h-3.5 w-3.5 text-[var(--text-secondary)]"
                  aria-hidden="true"
                />
              )}
            </div>
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {isCustomRow && (
            <>
              {onUpdateCustomNutrientBasis && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateCustomNutrientBasis(
                      nut.id,
                      (nut.defaultBasis ?? activeBasis) === "as_fed" ? "dry_matter" : "as_fed",
                    )
                  }
                  className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded bg-[var(--status-info-soft)] px-2 text-[10px] font-bold text-[var(--status-info)] transition-colors hover:brightness-95 md:min-h-0 md:min-w-0 md:px-1.5 md:py-0.5"
                  title={pickLang(
                    language,
                    "Klik untuk ubah basis nutrien kustom",
                    "Click to toggle custom nutrient basis",
                  )}
                >
                  {(nut.defaultBasis ?? activeBasis) === "as_fed"
                    ? "AF"
                    : pickLang(language, "BK", "DM")}
                </button>
              )}
              {onRemoveCustomNutrient && (
                <button
                  type="button"
                  onClick={() => onRemoveCustomNutrient(nut.id)}
                  aria-label={`${pickLang(language, "Hapus", "Remove")} ${fullName}`}
                  className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded p-1 text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] md:min-h-7 md:min-w-7 md:p-0.5"
                >
                  <Trash2 className="h-3.5 w-3.5 md:h-3 md:w-3" aria-hidden="true" />
                </button>
              )}
            </>
          )}
          <NutrientStatusBadge
            status={effectiveStatus}
            deviation={enabled ? res?.deviation : undefined}
            digits={digits}
            language={language}
          />
        </div>
      </div>

      {isExpanded && (
        <div className="border-t border-[var(--border-subtle)] px-2 pt-1.5 pb-2">
          {c?.sourceType === "literature_range" && c.sourceCitation && (
            <p className="mb-1.5 rounded-md border border-amber-400/40 bg-amber-500/10 px-2 py-1 text-[10px] leading-snug text-amber-800 dark:text-amber-200">
              <span className="font-bold">
                {pickLang(language, "Sumber rentang normal:", "Literature range source:")}{" "}
              </span>
              {c.sourceCitation}
            </p>
          )}
          {singleMode ? (
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold text-[var(--text-secondary)]">
                  {isUpperOnly
                    ? pickLang(
                        language,
                        isAntiSlop
                          ? `Batas Maksimal (${nut.unit}): ${allowTol ? "plafon toleransi +2,5%" : "batas ketat 0%"}`
                          : `Batas Maksimal (${nut.unit}) - ${allowTol ? "plafon toleransi +2,5%" : "batas ketat 0%"}`,
                        isAntiSlop
                          ? `Maximum Limit (${nut.unit}): ${allowTol ? "+2.5% tolerance cap" : "strict 0% cap"}`
                          : `Maximum Limit (${nut.unit}) - ${allowTol ? "+2.5% tolerance cap" : "strict 0% cap"}`,
                      )
                    : pickLang(
                        language,
                        isAntiSlop
                          ? `Target Standar (${nut.unit}): pendekatan presisi`
                          : `Target Standar (${nut.unit}) - pendekatan presisi`,
                        isAntiSlop
                          ? `Target Standard (${nut.unit}): close approach`
                          : `Target Standard (${nut.unit}) - close approach`,
                      )}
                </span>
              </div>
              <NumericCellInput
                value={singleTarget}
                allowNull
                allowNegative={nut.id === "dcad" || nut.id === "deb" || nut.isCustom === true}
                treatSingleThousandDot={isThousandGroupedNutrient(nut.id, nut.unit)}
                disabled={!enabled}
                fractionDigits={digits}
                ariaLabel={`${pickLang(language, "Target 1 Angka", "Single Target")} ${fullName}`}
                onCommit={handleSingleCommit}
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 items-end gap-1.5">
              <div>
                <span className="mb-0.5 block text-[10px] font-medium text-[var(--text-secondary)]">
                  Min ({nut.unit})
                </span>
                <NumericCellInput
                  value={c?.min ?? null}
                  allowNull
                  allowNegative={nut.id === "dcad" || nut.id === "deb" || nut.isCustom === true}
                  treatSingleThousandDot={isThousandGroupedNutrient(nut.id, nut.unit)}
                  disabled={!enabled}
                  fractionDigits={digits}
                  invalid={invalidRange}
                  errorTooltip={pickLang(
                    language,
                    "Min tidak boleh > Max",
                    "Min cannot exceed Max",
                  )}
                  ariaLabel={`${pickLang(language, "Target Min", "Min Target")} ${fullName}`}
                  onCommit={handleMinCommit}
                />
              </div>
              <div>
                <span className="mb-0.5 block text-[10px] font-medium text-[var(--text-secondary)]">
                  Max ({nut.unit})
                </span>
                <NumericCellInput
                  value={c?.max ?? null}
                  allowNull
                  allowNegative={nut.id === "dcad" || nut.id === "deb" || nut.isCustom === true}
                  treatSingleThousandDot={isThousandGroupedNutrient(nut.id, nut.unit)}
                  disabled={!enabled}
                  fractionDigits={digits}
                  invalid={invalidRange}
                  errorTooltip={pickLang(language, "Max harus >= Min", "Max must be >= Min")}
                  ariaLabel={`${pickLang(language, "Target Max", "Max Target")} ${fullName}`}
                  onCommit={handleMaxCommit}
                />
              </div>
            </div>
          )}

          {(resolvedTier === "standard" || resolvedTier === "advanced") && enabled && (
            <div className="mt-2 space-y-1 text-[10px]">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-medium text-[var(--text-secondary)]">
                  {pickLang(language, "Prioritas Batas", "Bound Priority")}
                </span>
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 text-[10px] font-bold",
                    activeTier === "P1"
                      ? "bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                      : activeTier === "P2"
                        ? "bg-[var(--status-warning-soft)] text-[var(--status-warning)]"
                        : activeTier === "P3"
                          ? "bg-[var(--status-success-soft)] text-[var(--status-success)]"
                          : "bg-[var(--bg-surface)] text-[var(--text-secondary)]",
                  )}
                >
                  {getTierLabel(language, activeTier)}
                </span>
              </div>
              <div
                role="radiogroup"
                aria-label={`${pickLang(language, "Prioritas Batas", "Bound Priority")} ${fullName}`}
                className="grid grid-cols-5 gap-1"
              >
                {CONSTRAINT_TIERS.map((tier) => {
                  const selected = activeTier === tier;
                  const tierLabel = getTierLabel(language, tier);
                  const tierDesc = getTierDescription(language, tier);
                  return (
                    <button
                      key={tier}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={tierLabel}
                      title={`${tierLabel}: ${tierDesc}`}
                      onClick={() => onUpdateConstraint(nut.id, { tier })}
                      className={cn(
                        "min-h-11 sm:min-h-7 cursor-pointer rounded-md border px-1 py-1 text-[10px] font-bold transition-colors",
                        selected
                          ? tier === "P1"
                            ? "border-[var(--status-danger-border)] bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                            : tier === "P2"
                              ? "border-[var(--status-warning-border)] bg-[var(--status-warning-soft)] text-[var(--status-warning)]"
                              : "border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--text-on-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
                      )}
                    >
                      {tier}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {enableStochastic && enabled && (c?.min !== undefined || c?.max !== undefined) && (
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border-subtle)] pt-1.5 text-[10px]">
              <div className="flex items-center gap-1">
                <span className="text-[var(--text-secondary)]">p:</span>
                <div className="w-18">
                  <ThemedSelect
                    ariaLabel={`Target probability ${fullName}`}
                    modalTitle={pickLang(
                      language,
                      "Tingkat Keyakinan Stokastik",
                      "Stochastic Confidence Level",
                    )}
                    value={String(c?.targetProbability ?? 0.95)}
                    language={language}
                    popoverMinWidthPx={120}
                    onChange={handleProbChange}
                    options={STOCHASTIC_PROB_OPTIONS}
                    className="min-h-11 px-1.5 py-0 text-[10px] md:h-6 md:min-h-6"
                  />
                </div>
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-1 text-[var(--text-secondary)] md:min-h-0 md:gap-1 md:px-0">
                  <input
                    type="checkbox"
                    checked={c?.useCantelli === true}
                    onChange={(e) => onUpdateConstraint(nut.id, { useCantelli: e.target.checked })}
                    className="h-3 w-3 accent-[var(--status-warning)]"
                  />
                  <span>Cantelli</span>
                </label>
              </div>
              {res?.stochasticMargin !== undefined && res.stochasticMargin > 0 && (
                <span className="font-semibold tabular-nums text-[var(--status-warning)]">
                  ±{formatNumberLocale(res.stochasticMargin, digits)}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

function formatCompactBoundSummary(
  min: number | undefined,
  max: number | undefined,
  digits: number,
  language: AppLanguage,
): string {
  if (min !== undefined && max !== undefined) {
    return `${formatNumberLocale(min, digits)}-${formatNumberLocale(max, digits)}`;
  }
  if (min !== undefined) {
    return `≥ ${formatNumberLocale(min, digits)}`;
  }
  if (max !== undefined) {
    return `≤ ${formatNumberLocale(max, digits)}`;
  }
  return pickLang(language, "Tanpa batas", "No limit");
}

/**
 * Panel Target Nutrien dengan 2 mode target:
 * - Mode Rentang ("range"): Min-Max standar, default ringkas & expand saat diklik
 * - Mode Pendekatan 1 Angka ("single"): 1 angka target presisi (batas maks mengikuti toleransi +2,5% saat aktif)
 * - Dilengkapi visual range track bercahaya + kapsul Aktual 3-layer Acrylic Glass
 */
export const NutrientTargetsPanel = memo(function NutrientTargetsPanel({
  requirement,
  allNutrients = MOCK_NUTRIENTS,
  allIngredients,
  config,
  result,
  verifiedSuggestions,
  activeBasis,
  targetInputMode = config?.targetInputMode ?? "range",
  onChangeTargetInputMode,
  onActivateSuggestedIngredient,
  onActivateSuggestedPair,
  enableAdvance,
  tableViewTier,
  showNdf = false,
  showBetn = false,
  decimalPlaces = 0,
  simpleMode = !enableAdvance,
  enableDigestible,
  enableStochastic = false,
  onToggleDigestible,
  nutrientResults,
  conflicts,
  language,
  onUpdateConstraint,
  onAddCustomNutrient,
  onRemoveCustomNutrient,
  onUpdateCustomNutrientBasis,
  onCollapse,
}: NutrientTargetsPanelProps) {
  const themeCtx = useOptionalThemeContext();
  const isAntiSlop = themeCtx?.uiMode === "profesional";
  const isDark = themeCtx?.resolvedMode === "dark";
  const resolvedTier: TableViewTier = tableViewTier ?? (enableAdvance ? "advanced" : "basic");
  const defaultDecimalDetail = decimalPlaces > 0 || resolvedTier !== "basic";
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [manualDecimalDetail, setManualDecimalDetail] = useState<boolean | null>(null);
  const showDecimalDetail = manualDecimalDetail ?? defaultDecimalDetail;
  const [showCalcBreakdown, setShowCalcBreakdown] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customUnit, setCustomUnit] = useState<NutrientUnit>("%");
  const [customBasis, setCustomBasis] = useState<Basis>(activeBasis);
  const [customMinRaw, setCustomMinRaw] = useState("");
  const [customMaxRaw, setCustomMaxRaw] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);
  const [expandedNutrients, setExpandedNutrients] = useState<ReadonlySet<string>>(() => new Set());
  const [dismissedSuggestions, setDismissedSuggestions] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const activeIngredientIds = useMemo(
    () => new Set((allIngredients ?? []).filter((i) => i.isActive !== false).map((i) => i.id)),
    [allIngredients],
  );

  const suggestionResetKey = useMemo(() => {
    const reqSig = requirement.constraints
      .map(
        (c) =>
          `${c.nutrientId}:${c.min ?? ""}:${c.max ?? ""}:${c.idealTarget ?? ""}:${c.enabled ?? ""}:${c.tier ?? ""}`,
      )
      .join("|");
    const activeSig = Array.from(activeIngredientIds).sort().join(",");
    return `${requirement.id}::${activeBasis}::${targetInputMode}::${reqSig}::${activeSig}`;
  }, [requirement.id, requirement.constraints, activeBasis, targetInputMode, activeIngredientIds]);

  // Reset daftar saran saat standar, parameter dinamis, basis, mode target, atau komposisi bahan aktif berubah
  useEffect(() => {
    setDismissedSuggestions(new Set());
  }, [suggestionResetKey]);

  const effectiveDecimalPlaces: 0 | 1 | 2 =
    manualDecimalDetail === null
      ? showDecimalDetail
        ? decimalPlaces > 0
          ? decimalPlaces
          : 2
        : 0
      : manualDecimalDetail
        ? 2
        : 0;

  const singleMode = targetInputMode === "single";
  const allowTol = config?.enableElasticFallback !== false;

  const resultMap = useMemo(
    () => new Map<string, NutrientResult>(nutrientResults.map((r) => [r.nutrientId, r])),
    [nutrientResults],
  );
  const achievedMap = useMemo(
    () => new Map<string, number>(nutrientResults.map((r) => [r.nutrientId, r.value])),
    [nutrientResults],
  );
  const constraintMap = useMemo(
    () =>
      new Map<string, NutrientConstraint>(requirement.constraints.map((c) => [c.nutrientId, c])),
    [requirement.constraints],
  );

  const isPoultry = isPoultrySpecies(requirement.species);
  const isRuminant = isRuminantSpecies(requirement.species);

  const visibleNutrients = useMemo(
    () =>
      allNutrients.filter((nut) => {
        if (nut.isCustom) return true;
        if (isPoultry && nut.id === "tdn") return false;
        if (isRuminant && nut.id === "me_poultry") return false;
        const isBasic = (nut.tier ?? "basic") === "basic";
        if (isBasic) return true;
        if (isDerivedNutrient(nut.id)) {
          const derivedC = constraintMap.get(nut.id);
          if (
            derivedC &&
            derivedC.enabled !== false &&
            (derivedC.min !== undefined || derivedC.max !== undefined)
          ) {
            return true;
          }
        }
        if (showBetn && BETN_IDS.has(nut.id)) return true;
        if (showNdf && NDF_IDS.has(nut.id)) return true;
        if (!enableAdvance) return false;
        if (nut.isDigestibleVariant && !enableDigestible) return false;
        return true;
      }),
    [
      allNutrients,
      isPoultry,
      isRuminant,
      constraintMap,
      showBetn,
      showNdf,
      enableAdvance,
      enableDigestible,
    ],
  );

  const fastSuggestions = useMemo(() => {
    if (!allIngredients || !config || !result) return [];
    if (verifiedSuggestions !== undefined && verifiedSuggestions !== null) {
      return [];
    }
    return recommendIngredientsForGaps(allIngredients, requirement, config, result, allNutrients, {
      maxSuggestions: 3,
      dismissedIds: dismissedSuggestions,
    });
  }, [
    allIngredients,
    requirement,
    config,
    result,
    allNutrients,
    dismissedSuggestions,
    verifiedSuggestions,
  ]);

  const suggestions = useMemo(() => {
    const base =
      verifiedSuggestions !== undefined && verifiedSuggestions !== null
        ? verifiedSuggestions
        : fastSuggestions;
    const filtered = base.filter(
      (s) =>
        !dismissedSuggestions.has(s.ingredient.id) && !activeIngredientIds.has(s.ingredient.id),
    );
    return filtered.slice(0, 3);
  }, [verifiedSuggestions, fastSuggestions, dismissedSuggestions, activeIngredientIds]);

  const bottleneckReport = useMemo(() => {
    if (
      suggestions.length > 0 ||
      verifiedSuggestions === undefined ||
      verifiedSuggestions === null ||
      !allIngredients ||
      !config ||
      !result
    ) {
      return null;
    }
    return diagnoseAdvisorBottleneck(allIngredients, requirement, config, result, allNutrients);
  }, [
    suggestions.length,
    verifiedSuggestions,
    allIngredients,
    requirement,
    config,
    result,
    allNutrients,
  ]);

  const toggleNutrientExpanded = useCallback((id: string) => {
    setExpandedNutrients((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleSaveCustom = () => {
    if (!onAddCustomNutrient) return;
    const treatThousandDot = isThousandGroupedNutrient("", customUnit);
    const minVal =
      customMinRaw.trim() !== ""
        ? parseLocaleDecimal(customMinRaw, { treatSingleThousandDot: treatThousandDot })
        : undefined;
    const maxVal =
      customMaxRaw.trim() !== ""
        ? parseLocaleDecimal(customMaxRaw, { treatSingleThousandDot: treatThousandDot })
        : undefined;
    if (minVal === null || maxVal === null) {
      setCustomError(
        pickLang(
          language,
          "Nilai Min/Max harus berupa angka valid.",
          "Min/Max must be valid numbers.",
        ),
      );
      return;
    }
    const res = onAddCustomNutrient({
      name: customName,
      unit: customUnit,
      defaultBasis: customBasis,
      ...(minVal !== undefined ? { min: minVal } : {}),
      ...(maxVal !== undefined ? { max: maxVal } : {}),
    });
    if (!res.ok) {
      setCustomError(
        res.error ??
          pickLang(language, "Gagal menambah nutrien kustom.", "Failed to add custom nutrient."),
      );
      return;
    }
    setCustomName("");
    setCustomMinRaw("");
    setCustomMaxRaw("");
    setCustomError(null);
    setShowCustomForm(false);
  };

  const advanceNullWarning = conflicts.find((c) => c.code === "ADVANCE_NULL_DATA");

  return (
    <Card
      interactive={false}
      className={cn(
        "contain-panel selectable-panel flex flex-col lg:h-full lg:overflow-hidden",
        !isAntiSlop && "acrylic-panel",
      )}
    >
      <div className="space-y-2 border-b border-[var(--glass-border-tint,var(--border-subtle))] px-3 py-2.5 sm:px-3.5 sm:py-3">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className={cn(
                "inline-flex h-7 w-7 shrink-0 items-center justify-center border border-[var(--status-success-border)] bg-[var(--status-success-soft)] text-[var(--status-success)]",
                isAntiSlop
                  ? "rounded-lg"
                  : "rounded-xl shadow-[0_0_12px_var(--glow-success-pill,transparent)]",
              )}
            >
              <Target className="h-4 w-4" />
            </span>
            <h2 className="text-xs font-bold tracking-tight text-[var(--text-primary)]">
              {pickLang(language, "Target Nutrien", "Nutrient Targets")}
            </h2>
          </div>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-1">
            <Button
              variant={showDecimalDetail ? "primary" : "secondary"}
              size="sm"
              aria-pressed={showDecimalDetail}
              onClick={() => setManualDecimalDetail((prev) => !(prev ?? defaultDecimalDetail))}
              aria-label={pickLang(
                language,
                "Desimal: tampilkan detail 2 angka di belakang koma pada target nutrien",
                "Decimal: toggle 2-decimal precision on nutrient targets",
              )}
              title={pickLang(
                language,
                "Tampilkan 2 angka desimal untuk target & aktual nutrien",
                "Show 2 decimal places for nutrient targets and actuals",
              )}
              className={cn(
                "min-h-11 min-w-11 px-2.5 text-[10px] font-bold md:min-h-7 md:min-w-0 md:px-2",
                !isAntiSlop && "rounded-xl",
                !showDecimalDetail && !isAntiSlop && "acrylic-control-capsule",
              )}
            >
              {pickLang(language, "Desimal", "Decimal")}
            </Button>
            {requirement.dynamicCalculation && (
              <Button
                variant={showCalcBreakdown ? "primary" : "secondary"}
                size="sm"
                aria-pressed={showCalcBreakdown}
                onClick={() => setShowCalcBreakdown((prev) => !prev)}
                aria-label={pickLang(
                  language,
                  "Tampilkan atau sembunyikan rincian hitung kebutuhan nutrien dinamis",
                  "Toggle dynamic nutrient calculation breakdown",
                )}
                className={cn(
                  "min-h-11 px-2.5 text-[10px] md:min-h-7 md:px-2",
                  !isAntiSlop && "rounded-xl",
                  !showCalcBreakdown && !isAntiSlop && "acrylic-control-capsule",
                )}
              >
                <Calculator className="h-3 w-3" aria-hidden="true" />
                <span>{pickLang(language, "Rincian Hitung", "Calc Details")}</span>
              </Button>
            )}
            {onAddCustomNutrient && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setCustomBasis(activeBasis);
                  setShowCustomForm((prev) => !prev);
                  setCustomError(null);
                }}
                aria-label={pickLang(language, "Tambah Nutrien Kustom", "Add Custom Nutrient")}
                className={cn(
                  "min-h-11 px-2.5 text-[10px] md:min-h-7 md:px-2",
                  !isAntiSlop && "acrylic-control-capsule rounded-xl",
                )}
              >
                {showCustomForm ? (
                  <X className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Plus className="h-3 w-3" aria-hidden="true" />
                )}
                <span>
                  {showCustomForm
                    ? pickLang(language, "Tutup", "Close")
                    : pickLang(language, "Kustom", "Custom")}
                </span>
              </Button>
            )}
            {onCollapse && (
              <span className="hidden lg:inline-flex">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onCollapse}
                  aria-label={pickLang(
                    language,
                    "Tutup panel target nutrien",
                    "Close nutrient targets panel",
                  )}
                  title={pickLang(
                    language,
                    "Sembunyikan panel target nutrien",
                    "Hide nutrient targets panel",
                  )}
                  className="min-h-11 w-11 p-0 lg:min-h-7 lg:w-7"
                >
                  <ChevronsRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </span>
            )}
          </div>
        </div>

        {/* Baris 2: Toggle Mode Rentang vs Pendekatan 1 Angka + Badge Basis */}
        <div className="flex items-center justify-between gap-2">
          {onChangeTargetInputMode ? (
            <div
              role="group"
              aria-label={pickLang(
                language,
                "Pilih mode target Rentang atau Pendekatan 1 Angka",
                "Switch between Range or Single Target approach",
              )}
              className={cn(
                "inline-flex min-h-11 items-center p-0.5 md:h-7 md:min-h-7",
                isAntiSlop
                  ? "rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sunken)]"
                  : "rounded-xl border border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--bg-sunken)]/70",
              )}
            >
              <button
                type="button"
                aria-pressed={!singleMode}
                onClick={() => onChangeTargetInputMode("range")}
                title={pickLang(
                  language,
                  "Mode Rentang: atur batas Min dan Max nutrien",
                  "Range mode: set Min and Max nutrient bounds",
                )}
                className={cn(
                  "relative min-h-11 cursor-pointer rounded-md px-3 py-1 text-[10px] font-bold transition-[transform,color] duration-150 md:min-h-6 md:px-2.5 md:py-0.5 motion-reduce:transform-none",
                  !isAntiSlop && "elastic-size-box rounded-lg active:scale-[0.97]",
                  !singleMode
                    ? isAntiSlop
                      ? "text-[var(--text-primary)]"
                      : "text-[var(--status-success)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                )}
              >
                {!singleMode && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute inset-0 transition-colors duration-150",
                      isAntiSlop
                        ? "rounded-md border border-[var(--color-primary)] bg-[var(--bg-surface-elevated)]"
                        : "glow-pill-emerald rounded-lg border border-[var(--status-success-border)]",
                    )}
                  />
                )}
                <span className="relative z-10">{pickLang(language, "Rentang", "Range")}</span>
              </button>
              <button
                type="button"
                aria-pressed={singleMode}
                onClick={() => onChangeTargetInputMode("single")}
                title={pickLang(
                  language,
                  "Mode Pendekatan 1 Angka: target tunggal sepresisi mungkin (batas maksimal mengikuti plafon +2,5% saat Toleransi Target aktif)",
                  "Single-Number Approach: get as close as possible to each single standard (max bounds allow up to +2.5% when Flexible Bounds is on)",
                )}
                className={cn(
                  "relative min-h-11 cursor-pointer rounded-md px-3 py-1 text-[10px] font-bold transition-[transform,color] duration-150 md:min-h-6 md:px-2.5 md:py-0.5 motion-reduce:transform-none",
                  !isAntiSlop && "elastic-size-box rounded-lg active:scale-[0.97]",
                  singleMode
                    ? "text-[var(--text-on-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                )}
              >
                {singleMode && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute inset-0 bg-[var(--color-primary)] transition-colors duration-150",
                      isAntiSlop
                        ? "rounded-md"
                        : "rounded-lg shadow-[0_2px_10px_-2px_var(--glow-primary-soft,rgba(0,0,0,0.18))]",
                    )}
                  />
                )}
                <span className="relative z-10">{pickLang(language, "1 Angka", "1 Target")}</span>
              </button>
            </div>
          ) : (
            <span />
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={activeBasis === "as_fed" ? "sky" : "emerald"}>
              {pickLang(language, "Basis", "Basis")}:{" "}
              {activeBasis === "as_fed" ? "As-Fed" : pickLang(language, "BK (DM)", "DM")}
            </Badge>
            {activeBasis !== requirement.basis && (
              <Badge
                tone="amber"
                title={pickLang(
                  language,
                  `Basis standar kebutuhan (${requirement.basis === "dry_matter" ? "BK/DM" : "As-Fed"}) berbeda dari basis formulasi aktif (${activeBasis === "dry_matter" ? "BK/DM" : "As-Fed"}).`,
                  `Requirement standard basis (${requirement.basis === "dry_matter" ? "DM" : "As-Fed"}) differs from active formulation basis (${activeBasis === "dry_matter" ? "DM" : "As-Fed"}).`,
                )}
              >
                {pickLang(
                  language,
                  `Target: ${requirement.basis === "dry_matter" ? "BK" : "As-Fed"} ≠ Model`,
                  `Target: ${requirement.basis === "dry_matter" ? "DM" : "As-Fed"} ≠ Model`,
                )}
              </Badge>
            )}
          </div>
        </div>

        <p className="min-w-0 truncate text-[11px] font-medium text-[var(--text-secondary)]">
          {language === "id" ? requirement.name : (requirement.nameEn ?? requirement.name)}
        </p>
      </div>

      {/* Pada mobile (< lg), menyatu ke scroll view utama halaman agar tidak terjepit */}
      <div className="custom-scrollbar p-2.5 lg:flex-1 lg:overflow-y-auto">
        {showCalcBreakdown && requirement.dynamicCalculation && (
          <section
            aria-label={pickLang(
              language,
              "Rincian Perhitungan Kebutuhan Dinamis",
              "Dynamic Requirement Calculation Breakdown",
            )}
            className="acrylic-subcard mb-3 space-y-2 rounded-xl border border-[var(--status-info-border,var(--border-subtle))] p-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-[var(--text-primary)]">
                  {requirement.dynamicCalculation.standardName}
                </p>
                <p className="text-[10px] text-[var(--text-secondary)]">
                  {pickLang(
                    language,
                    requirement.dynamicCalculation.inputsSummaryId,
                    requirement.dynamicCalculation.inputsSummaryEn,
                  )}
                </p>
              </div>
              <Badge
                tone={
                  requirement.dynamicCalculation.method === "extrapolated" ? "amber" : "emerald"
                }
              >
                {requirement.dynamicCalculation.method === "extrapolated"
                  ? pickLang(language, "Ekstrapolasi", "Extrapolated")
                  : pickLang(language, "Interpolasi", "Interpolated")}
              </Badge>
            </div>
            <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
              {requirement.dynamicCalculation.steps.map((step) => (
                <div
                  key={step.nutrientId}
                  className={cn(
                    "rounded-lg px-2 py-1.5 text-[10px]",
                    isAntiSlop ? "bg-[var(--bg-sunken)]" : "bg-[var(--bg-sunken)]/60",
                  )}
                >
                  <div className="flex items-center justify-between gap-2 font-bold text-[var(--text-primary)]">
                    <span>{pickLang(language, step.labelId, step.labelEn)}</span>
                    <span className="tabular-nums text-[var(--status-success)]">
                      {step.resultLabel}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-2 text-[var(--text-secondary)]">
                    <span>{step.dailyAmountLabel}</span>
                    <span className="font-mono text-[9.5px] text-[var(--text-muted)]">
                      {step.formulaText}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
        {showCustomForm && onAddCustomNutrient && (
          <div className="neu-pressed mb-3 space-y-2 rounded-xl p-2.5 text-xs">
            <p className="font-bold text-[var(--text-primary)]">
              {pickLang(language, "Tambah Nutrien Kustom", "Add Custom Nutrient")}
            </p>
            <Input
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder={pickLang(language, "Mis. Beta-Glukan / Na", "e.g. Beta-Glucan / Na")}
              aria-label={pickLang(language, "Nama Nutrien Kustom", "Custom Nutrient Name")}
            />
            <div className="grid grid-cols-2 gap-1.5">
              <ThemedSelect
                ariaLabel={pickLang(language, "Satuan Nutrien Kustom", "Custom Nutrient Unit")}
                modalTitle={pickLang(language, "Pilih Satuan Nutrien", "Select Nutrient Unit")}
                value={customUnit}
                language={language}
                popoverMinWidthPx={150}
                onChange={(val) => setCustomUnit(val as NutrientUnit)}
                options={NUTRIENT_UNITS.map((u) => ({ value: u, label: u }))}
              />
              <ThemedSelect
                ariaLabel={pickLang(language, "Basis Nutrien Kustom", "Custom Nutrient Basis")}
                modalTitle={pickLang(language, "Pilih Basis Nutrien", "Select Nutrient Basis")}
                value={customBasis}
                language={language}
                popoverMinWidthPx={170}
                onChange={(val) => setCustomBasis(val as Basis)}
                options={[
                  { value: "as_fed", label: pickLang(language, "Basis As-Fed", "As-Fed Basis") },
                  {
                    value: "dry_matter",
                    label: pickLang(language, "Basis BK (DM)", "DM Basis"),
                  },
                ]}
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <Input
                numeric
                data-compact-input="true"
                value={customMinRaw}
                onChange={(e) => setCustomMinRaw(e.target.value)}
                placeholder={pickLang(language, "Min (opsional)", "Min (optional)")}
                aria-label={pickLang(
                  language,
                  "Target Min Nutrien Kustom",
                  "Custom Nutrient Min Target",
                )}
                className="font-sans text-xs font-semibold tabular-nums"
              />
              <Input
                numeric
                data-compact-input="true"
                value={customMaxRaw}
                onChange={(e) => setCustomMaxRaw(e.target.value)}
                placeholder={pickLang(language, "Max (opsional)", "Max (optional)")}
                aria-label={pickLang(
                  language,
                  "Target Max Nutrien Kustom",
                  "Custom Nutrient Max Target",
                )}
                className="font-sans text-xs font-semibold tabular-nums"
              />
            </div>
            <Button variant="primary" size="sm" onClick={handleSaveCustom} className="w-full">
              {pickLang(language, "Simpan Nutrien", "Save Nutrient")}
            </Button>
            {customError && (
              <p role="alert" className="text-[11px] font-semibold text-[var(--status-danger)]">
                {customError}
              </p>
            )}
          </div>
        )}

        {enableAdvance && (
          <div className="neu-well mb-2.5 flex items-center justify-between gap-2 rounded-lg px-2.5 py-2">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[var(--text-primary)]">
                {pickLang(language, "Basis Tercerna (SID & AvP)", "Digestible Basis (SID & AvP)")}
              </p>
              <p className="text-[10px] text-[var(--text-secondary)]">
                Standardized Ileal Digestible &amp; AvP
              </p>
            </div>
            <Switch
              checked={enableDigestible}
              onCheckedChange={onToggleDigestible}
              label={pickLang(
                language,
                "Gunakan Basis Digestible SID dan AvP",
                "Use Digestible SID and AvP Basis",
              )}
            />
          </div>
        )}

        {advanceNullWarning &&
          (() => {
            const localizedWarning = translateConflict(language, advanceNullWarning);
            return (
              <div
                role="alert"
                className="mb-2.5 flex items-start gap-2 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-soft)] p-2 text-[11px] text-[var(--text-primary)]"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-warning)]" />
                <div>
                  <p className="font-semibold">{localizedWarning.message}</p>
                  {localizedWarning.suggestion && (
                    <p className="mt-0.5 text-[10px] text-[var(--text-secondary)]">
                      {localizedWarning.suggestion}
                    </p>
                  )}
                </div>
              </div>
            );
          })()}

        {!singleMode && (
          <p className="mb-2 text-[10px] leading-relaxed text-[var(--text-muted)]">
            {pickLang(
              language,
              "Nilai aktual tampil otomatis. Klik baris nutrien untuk membuka batas Min/Max.",
              "Actual values shown by default. Click any row to expand Min/Max bounds.",
            )}
          </p>
        )}

        {/* Daftar Nutrien Kompak */}
        <div className="space-y-1.5">
          {visibleNutrients.map((nut) => (
            <NutrientTargetRow
              key={nut.id}
              nut={nut}
              constraint={constraintMap.get(nut.id)}
              res={resultMap.get(nut.id)}
              species={requirement.species}
              activeBasis={activeBasis}
              singleMode={singleMode}
              allowTol={allowTol}
              effectiveDecimalPlaces={effectiveDecimalPlaces}
              resolvedTier={resolvedTier}
              simpleMode={simpleMode}
              enableStochastic={enableStochastic}
              isAntiSlop={isAntiSlop}
              isDark={isDark}
              isExpanded={expandedNutrients.has(nut.id)}
              language={language}
              onToggleExpanded={toggleNutrientExpanded}
              onUpdateConstraint={onUpdateConstraint}
              onRemoveCustomNutrient={onRemoveCustomNutrient}
              onUpdateCustomNutrientBasis={onUpdateCustomNutrientBasis}
            />
          ))}
        </div>

        {suggestions.length > 0 && onActivateSuggestedIngredient && (
          <section
            aria-label={pickLang(
              language,
              "Saran bahan pakan mudah didapat di Indonesia",
              "Recommended Indonesian feed ingredients",
            )}
            className="mt-3 rounded-xl border border-[var(--status-info-border)] bg-[var(--status-info-soft)] p-2.5"
          >
            <div className="mb-2 flex items-start gap-2">
              <Sprout
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-info)]"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <h3 className="text-[11px] font-bold text-[var(--text-primary)]">
                  {pickLang(
                    language,
                    "Saran Bahan untuk Mendekati Standar",
                    "Suggested Feeds to Approach Standard",
                  )}
                </h3>
                <p className="text-[10px] leading-snug text-[var(--text-secondary)]">
                  {pickLang(
                    language,
                    isAntiSlop
                      ? "Prioritas bahan yang mudah didapat di Indonesia. Hanya saran, pilih apakah ingin dimasukkan."
                      : "Prioritas bahan yang mudah didapat di Indonesia. Hanya saran - pilih apakah ingin dimasukkan.",
                    isAntiSlop
                      ? "Prioritizing widely available Indonesian feeds. Optional suggestion, choose Yes or No."
                      : "Prioritizing widely available Indonesian feeds. Optional suggestion - choose Yes or No.",
                  )}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              {suggestions.map((sug) => {
                const ingName =
                  language === "id"
                    ? sug.ingredient.name
                    : (sug.ingredient.nameEn ?? sug.ingredient.name);
                const feedClass = getFeedClassCached(sug.ingredient);
                return (
                  <div
                    key={sug.ingredient.id}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-2"
                  >
                    <div className="flex items-start gap-1.5">
                      <FeedClassIcon code={feedClass} language={language} className="mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <p className="text-[11px] leading-tight font-bold text-[var(--text-primary)]">
                            {ingName}
                          </p>
                          <Badge tone={sug.availabilityTier === "high" ? "emerald" : "sky"}>
                            {sug.availabilityTier === "high"
                              ? pickLang(language, "Mudah di ID", "Common in ID")
                              : sug.availabilityTier === "medium"
                                ? pickLang(language, "Cukup Mudah", "Regional")
                                : pickLang(language, "Alternatif", "Specialty")}
                          </Badge>
                          {sug.estimatedOnlyInElastic ? (
                            <Badge tone="amber">
                              {pickLang(language, "Butuh Toleransi", "Needs Flexible Bounds")}
                            </Badge>
                          ) : (
                            sug.estimatedInclusionPct !== undefined &&
                            sug.estimatedInclusionPct > 0.05 && (
                              <Badge tone="neutral">
                                ~{formatNumberLocale(sug.estimatedInclusionPct, 1)}%
                              </Badge>
                            )
                          )}
                          {sug.achievesAllGreen && (
                            <Badge tone="emerald">
                              {sug.companionIngredient
                                ? pickLang(language, "2 Bahan → Semua Hijau", "2 Feeds → All Green")
                                : pickLang(language, "1 Klik → Semua Hijau", "1-Click → All Green")}
                            </Badge>
                          )}
                        </div>
                        <p className="mt-0.5 text-[10px] leading-snug text-[var(--text-secondary)]">
                          {(() => {
                            const rawReason = pickLang(language, sug.reasonId, sug.reasonEn);
                            return isAntiSlop
                              ? rawReason.replace(/\s*\u2014\s*/g, ", ")
                              : rawReason;
                          })()}
                        </p>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setDismissedSuggestions((prev) => {
                            const next = new Set(prev);
                            next.add(sug.ingredient.id);
                            return next;
                          })
                        }
                        aria-label={pickLang(
                          language,
                          `Tolak saran ${ingName}`,
                          `Dismiss ${ingName}`,
                        )}
                        className="min-h-11 min-w-11 px-3 text-[10px] md:min-h-7 md:min-w-0 md:px-2"
                      >
                        {pickLang(language, "Tidak", "No")}
                      </Button>
                      {sug.companionIngredient && onActivateSuggestedPair && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() =>
                            onActivateSuggestedPair(
                              [sug.ingredient.id, sug.companionIngredient!.id],
                              { relaxAntiZero: true },
                            )
                          }
                          aria-label={pickLang(
                            language,
                            `Masukkan pasangan ${ingName} dan ${sug.companionIngredient.name}`,
                            `Include pair ${ingName} and ${sug.companionIngredient.nameEn ?? sug.companionIngredient.name}`,
                          )}
                          className="min-h-11 px-3 text-[10px] md:min-h-7 md:px-2.5"
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                          <span>{pickLang(language, "Masukkan 2 Bahan", "Include 2 Feeds")}</span>
                        </Button>
                      )}
                      <Button
                        variant={
                          sug.companionIngredient && onActivateSuggestedPair
                            ? "secondary"
                            : "primary"
                        }
                        size="sm"
                        onClick={() =>
                          onActivateSuggestedIngredient(
                            sug.ingredient.id,
                            sug.relaxAntiZeroOnInclude ? { relaxAntiZero: true } : undefined,
                          )
                        }
                        aria-label={pickLang(
                          language,
                          `Masukkan saran ${ingName}`,
                          `Include ${ingName}`,
                        )}
                        className="min-h-11 px-3 text-[10px] md:min-h-7 md:px-2.5"
                      >
                        <Check className="h-3 w-3" aria-hidden="true" />
                        <span>{pickLang(language, "Ya, Masukkan", "Yes, Include")}</span>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {suggestions.length === 0 && bottleneckReport !== null && (
          <section
            aria-label={pickLang(
              language,
              "Diagnosis hambatan formulasi",
              "Formulation bottleneck diagnostics",
            )}
            className="mt-3 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-soft)] p-2.5"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-warning)]"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <h3 className="text-[11px] font-bold text-[var(--text-primary)]">
                  {pickLang(
                    language,
                    "Tidak Ada Bahan Tambahan yang Cukup — Sumber Hambatan Terdeteksi",
                    "No Single Feed Can Fix Remaining Gaps — Bottleneck Detected",
                  )}
                </h3>
                <ul className="mt-1 list-disc space-y-1 pl-3.5 text-[10px] leading-snug text-[var(--text-secondary)]">
                  {(language === "id"
                    ? bottleneckReport.reasonsId
                    : bottleneckReport.reasonsEn
                  ).map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        )}

        <RatioConstraintsSection
          ratios={requirement.ratios ?? []}
          achievedMap={achievedMap}
          nutrientsCatalog={allNutrients}
          language={language}
        />
      </div>
    </Card>
  );
});
