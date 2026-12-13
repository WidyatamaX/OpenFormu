import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Target } from "lucide-react";
import { MOCK_NUTRIENTS } from "../../data/mock-state";
import {
  getFormulationStatusLabel,
  getNutrientDisplayName,
  getNutrientFullName,
  pickLang,
} from "../../i18n";
import {
  evaluateNutrientTargetStatus,
  isHardZeroMaxTolerance,
  isUpperBoundOnlyNutrient,
  normalizeConstraintTier,
  RATIO_DENOMINATOR_FLOOR,
  resolveSingleTargetValue,
} from "../../solver";
import { useOptionalThemeContext } from "../../theme";
import type {
  AppLanguage,
  FormulationConfig,
  FormulationResult,
  Ingredient,
  Nutrient,
  NutrientResult,
  Requirement,
} from "../../types";
import { cn } from "../../utils/cn";
import { isDerivedNutrient } from "../../utils/equations";
import { buildFeedSafetyNotes } from "../../utils/feed-safety-notes";
import {
  formatCurrencyIdr,
  formatCurrencyIdrAdaptive,
  formatNumberLocale,
  resolveDisplayDigits,
} from "../../utils/locale-number";
import { isPoultrySpecies, isRuminantSpecies } from "../../utils/species";
import { NutrientStatusBadge } from "../formulation/NutrientStatusBadge";
import { Badge } from "../ui/Badge";
import { Card } from "../ui/Card";
import { SegmentedTabs } from "../ui/SegmentedTabs";
import { Switch } from "../ui/Switch";
import { BatchMixerCalculator } from "./BatchMixerCalculator";
import { ConflictDiagnosticsBanner } from "./ConflictDiagnosticsBanner";
import { FormulationCharts } from "./FormulationCharts";
import { ShadowPriceTab } from "./ShadowPriceTab";
import { WhatIfManualLock } from "./WhatIfManualLock";

const NDF_IDS = new Set(["ndf", "adf"]);
const BETN_IDS = new Set(["betn"]);

export type ResultSubTab = "batch" | "charts" | "dual" | "whatif";
export type ResultSpotlightTarget = "dual" | "whatif" | "rumen" | null;

export interface ResultsPanelProps {
  readonly result: FormulationResult;
  readonly ingredients: readonly Ingredient[];
  readonly allNutrients?: readonly Nutrient[];
  readonly requirement?: Requirement;
  readonly config: FormulationConfig;
  readonly decimalPlaces?: 0 | 1 | 2;
  readonly simpleMode?: boolean;
  readonly language?: AppLanguage;
  readonly hideKpiStrip?: boolean;
  readonly activeSubTab?: ResultSubTab;
  readonly spotlightTarget?: ResultSpotlightTarget;
  readonly onClearSpotlight?: () => void;
  readonly onSubTabChange?: (tab: ResultSubTab) => void;
  readonly onSetBatchSize: (kg: number) => void;
  readonly onToggleElastic: (enabled: boolean) => void;
  readonly onSetManualLock: (id: string, pct: number | null) => void;
  readonly onClearManualLocks: () => void;
}

export const ResultsPanel = memo(function ResultsPanel({
  result,
  ingredients,
  allNutrients,
  requirement,
  config,
  decimalPlaces = 0,
  simpleMode = !config.enableAdvanceNutrients,
  language = "id",
  hideKpiStrip = false,
  activeSubTab,
  spotlightTarget = null,
  onClearSpotlight,
  onSubTabChange,
  onSetBatchSize,
  onToggleElastic,
  onSetManualLock,
  onClearManualLocks,
}: ResultsPanelProps) {
  const isAntiSlop = useOptionalThemeContext()?.uiMode === "profesional";
  const emptyDash = isAntiSlop ? "-" : "-";
  const [internalSubTab, setInternalSubTab] = useState<ResultSubTab>("batch");
  const subTab = activeSubTab ?? internalSubTab;
  const setSubTab = (next: ResultSubTab) => {
    setInternalSubTab(next);
    onSubTabChange?.(next);
    onClearSpotlight?.();
  };

  const dualRef = useRef<HTMLDivElement | null>(null);
  const whatIfRef = useRef<HTMLDivElement | null>(null);
  const rumenRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!spotlightTarget) return;
    const targetEl =
      spotlightTarget === "dual" && subTab === "dual"
        ? dualRef.current
        : spotlightTarget === "whatif" && subTab === "whatif"
          ? whatIfRef.current
          : spotlightTarget === "rumen" && subTab === "batch"
            ? rumenRef.current
            : null;
    if (!targetEl || typeof targetEl.scrollIntoView !== "function") return;
    const id = requestAnimationFrame(() => {
      targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => cancelAnimationFrame(id);
  }, [spotlightTarget, subTab]);

  const nutrientsCatalog = useMemo(
    () => allNutrients ?? [...MOCK_NUTRIENTS, ...(config.customNutrients ?? [])],
    [allNutrients, config.customNutrients],
  );

  const isPoultry = isPoultrySpecies(requirement?.species);
  const isRuminant = isRuminantSpecies(requirement?.species);
  const safetyNotes = useMemo(
    () =>
      buildFeedSafetyNotes({
        species: requirement?.species,
        composition: result.composition,
        ingredients,
        language,
      }),
    [requirement?.species, result.composition, ingredients, language],
  );
  const showNdf = config.showNdf === true;
  const showBetn = config.showBetn === true;
  const enableAdvance = config.enableAdvanceNutrients;
  const enableDigestible = config.enableDigestibleBasis;
  const singleMode = (config.targetInputMode ?? "range") === "single";

  const visibleSummaryNutrients = useMemo(() => {
    return nutrientsCatalog.filter((nut) => {
      if (nut.isCustom) return true;
      if (isPoultry && nut.id === "tdn") return false;
      if (isRuminant && nut.id === "me_poultry") return false;
      const isBasic = (nut.tier ?? "basic") === "basic";
      if (isBasic) return true;
      if (isDerivedNutrient(nut.id)) {
        const hasActiveDerivedConstraint =
          requirement?.constraints.some(
            (c) =>
              c.nutrientId === nut.id &&
              c.enabled !== false &&
              (c.min !== undefined || c.max !== undefined),
          ) ?? false;
        if (hasActiveDerivedConstraint) return true;
      }
      if (showBetn && BETN_IDS.has(nut.id)) return true;
      if (showNdf && NDF_IDS.has(nut.id)) return true;
      if (!enableAdvance) return false;
      if (nut.isDigestibleVariant && !enableDigestible) return false;
      return true;
    });
  }, [
    nutrientsCatalog,
    isPoultry,
    isRuminant,
    requirement,
    showBetn,
    showNdf,
    enableAdvance,
    enableDigestible,
  ]);

  const nutrientResultMap = useMemo(
    () => new Map<string, NutrientResult>(result.nutrients.map((n) => [n.nutrientId, n])),
    [result.nutrients],
  );

  const constraintMap = useMemo(
    () => new Map((requirement?.constraints ?? []).map((c) => [c.nutrientId, c])),
    [requirement?.constraints],
  );

  const evaluatedSummaryRows = useMemo(() => {
    const stochasticActive =
      config.enableStochasticSlp === true && (result.stochasticIterations ?? 0) >= 0;
    return visibleSummaryNutrients.map((nut) => {
      const res = nutrientResultMap.get(nut.id);
      const rawConstraint = constraintMap.get(nut.id);
      const isDefaultEnabled =
        (nut.tier ?? "basic") === "basic" || nut.isCustom === true || isDerivedNutrient(nut.id);
      const isConstraintActive =
        res !== undefined
          ? res.status !== "unconstrained"
          : rawConstraint !== undefined && (rawConstraint.enabled ?? isDefaultEnabled);
      const constraint = isConstraintActive ? rawConstraint : undefined;
      const singleTarget = constraint ? resolveSingleTargetValue(constraint) : null;
      const isUpperOnly = isUpperBoundOnlyNutrient(nut.id, constraint);
      const minVal = res?.min ?? constraint?.min;
      const maxVal = res?.max ?? constraint?.max;
      const actualVal = res?.value;
      const hasStochasticMargin = res?.stochasticMargin !== undefined && res.stochasticMargin > 0;
      const allowBoundTolerance =
        config.enableElasticFallback !== false && !(stochasticActive && hasStochasticMargin);

      const evaluated =
        actualVal !== undefined && isConstraintActive
          ? evaluateNutrientTargetStatus({
              nutrientId: nut.id,
              actual: actualVal,
              min: minVal,
              max: maxVal,
              ...(constraint?.idealTarget !== undefined
                ? { idealTarget: constraint.idealTarget }
                : {}),
              singleMode,
              singleTarget,
              isUpperOnly,
              species: requirement?.species,
              customNutrient: nut,
              ...(hasStochasticMargin ? { stochasticMargin: res.stochasticMargin } : {}),
              allowBoundTolerance,
              ...(constraint?.tier !== undefined ? { tier: constraint.tier } : {}),
            })
          : null;

      const status = evaluated ? evaluated.status : (res?.status ?? "unconstrained");
      const deviation = evaluated ? evaluated.deviation : res?.deviation;

      return {
        nut,
        res,
        constraint,
        singleTarget,
        isUpperOnly,
        minVal,
        maxVal,
        actualVal,
        evaluated,
        status,
        deviation,
        allowBoundTolerance,
      };
    });
  }, [
    visibleSummaryNutrients,
    nutrientResultMap,
    constraintMap,
    requirement,
    singleMode,
    config.enableElasticFallback,
    config.enableStochasticSlp,
    result.stochasticIterations,
  ]);

  const { metTargetCount, totalEvaluatedTargetCount, unmetRatioCount } = useMemo(() => {
    const constrained = evaluatedSummaryRows.filter((row) => row.status !== "unconstrained");
    const pool = constrained.length > 0 ? constrained : evaluatedSummaryRows;
    const met = pool.filter((row) => row.status === "met").length;
    let failedRatios = 0;
    for (const ratio of requirement?.ratios ?? []) {
      if (ratio.min === undefined && ratio.max === undefined) continue;
      const numRes = nutrientResultMap.get(ratio.numerator);
      const denRes = nutrientResultMap.get(ratio.denominator);
      if (!numRes || !denRes) continue;
      const numVal = numRes.value;
      const denVal = denRes.value;
      if (
        !Number.isFinite(numVal) ||
        !Number.isFinite(denVal) ||
        denVal < RATIO_DENOMINATOR_FLOOR - 1e-6 ||
        (ratio.min !== undefined && numVal < ratio.min * denVal - 1e-6) ||
        (ratio.max !== undefined && numVal > ratio.max * denVal + 1e-6)
      ) {
        failedRatios += 1;
      }
    }
    return {
      metTargetCount: met,
      totalEvaluatedTargetCount: pool.length,
      unmetRatioCount: failedRatios,
    };
  }, [evaluatedSummaryRows, nutrientResultMap, requirement?.ratios]);

  const statusBadge =
    result.status === "optimal" ? (
      <Badge tone="emerald">{getFormulationStatusLabel(language, "optimal")}</Badge>
    ) : result.status === "near_feasible" ? (
      <Badge tone="amber">{getFormulationStatusLabel(language, "near_feasible")}</Badge>
    ) : (
      <Badge tone="rose">{getFormulationStatusLabel(language, result.status)}</Badge>
    );

  const fracNutMeta = config.fractionalObjective
    ? nutrientsCatalog.find((n) => n.id === config.fractionalObjective?.nutrientId)
    : undefined;
  const pureCostDelta =
    result.status === "optimal" &&
    result.costPerKg !== null &&
    result.pureCostPerKg !== null &&
    result.pureCostPerKg !== undefined &&
    config.optimizationMode === 1 &&
    (config.rubberBandStrength ?? "balanced") !== "off"
      ? result.costPerKg - result.pureCostPerKg
      : null;

  const isBlockingFailure = result.status === "infeasible" || result.status === "error";
  const activeManualLockCount = Object.keys(config.manualLocks ?? {}).length;

  const displayedBatchTotalCost = useMemo(() => {
    const unitAsFedCost =
      result.costPerKgAsFed ?? (result.basis === "as_fed" ? result.costPerKg : null);
    if (
      result.batchSizeKg !== undefined &&
      result.batchSizeKg > 0 &&
      result.batchSizeKg !== config.batchSizeKg
    ) {
      if (unitAsFedCost !== null && unitAsFedCost !== undefined && Number.isFinite(unitAsFedCost)) {
        return unitAsFedCost * config.batchSizeKg;
      }
      if (result.batchTotalCost !== null && result.batchTotalCost !== undefined) {
        return (result.batchTotalCost / result.batchSizeKg) * config.batchSizeKg;
      }
    }
    if (result.batchTotalCost !== null && result.batchTotalCost !== undefined) {
      return result.batchTotalCost;
    }
    if (unitAsFedCost !== null && unitAsFedCost !== undefined && Number.isFinite(unitAsFedCost)) {
      return unitAsFedCost * config.batchSizeKg;
    }
    return null;
  }, [
    result.batchTotalCost,
    result.batchSizeKg,
    result.costPerKgAsFed,
    result.costPerKg,
    result.basis,
    config.batchSizeKg,
  ]);

  return (
    <Card
      interactive={false}
      highlight={isBlockingFailure ? "coral" : "none"}
      className={cn("contain-panel selectable-panel flex flex-col", !isAntiSlop && "acrylic-panel")}
    >
      {!hideKpiStrip && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <span className="block text-[11px] font-semibold text-[var(--text-secondary)]">
                {pickLang(language, "Biaya / kg", "Cost / kg")} (
                {result.basis === "as_fed" ? "As-Fed" : pickLang(language, "BK", "DM")})
              </span>
              <span className="text-base font-bold tracking-tight tabular-nums text-[var(--status-warning)]">
                {result.costPerKg !== null ? formatCurrencyIdr(result.costPerKg) : emptyDash}
              </span>
              {pureCostDelta !== null && pureCostDelta > 1 && result.pureCostPerKg != null && (
                <span
                  className="block text-[10px] font-medium tabular-nums text-[var(--text-muted)]"
                  title={pickLang(
                    language,
                    `Biaya murni tanpa keseimbangan nutrien (Rubber Band): ${formatCurrencyIdr(result.pureCostPerKg)}/kg. Selisih ini menjaga profil nutrien tetap natural.`,
                    `Pure least-cost without Nutrient Balance Pull (Rubber Band): ${formatCurrencyIdr(result.pureCostPerKg)}/kg. This delta keeps the nutrient profile natural.`,
                  )}
                >
                  +{formatCurrencyIdr(pureCostDelta)}{" "}
                  {pickLang(language, "keseimbangan", "balance")}
                </span>
              )}
            </div>

            <div
              className="border-l border-[var(--border-subtle)] pl-4"
              title={
                result.basis === "dry_matter"
                  ? pickLang(
                      language,
                      "Total biaya batch fisik segar (As-Fed) dihitung dari berat timbang As-Fed × harga per kg As-Fed.",
                      "Physical fresh As-Fed batch cost calculated from As-Fed scale weights × As-Fed price/kg.",
                    )
                  : undefined
              }
            >
              <span className="block text-[11px] font-semibold text-[var(--text-secondary)]">
                {pickLang(language, "Biaya", "Cost")} / {config.batchSizeKg} kg
              </span>
              <span className="text-base font-bold tracking-tight tabular-nums text-[var(--status-success)]">
                {displayedBatchTotalCost !== null
                  ? formatCurrencyIdr(displayedBatchTotalCost)
                  : emptyDash}
              </span>
              {result.basis === "dry_matter" &&
                result.costPerKgAsFed !== null &&
                result.costPerKgAsFed !== undefined && (
                  <span className="block text-[10px] font-medium tabular-nums text-[var(--text-muted)]">
                    As-Fed: {formatCurrencyIdr(result.costPerKgAsFed)}/kg
                  </span>
                )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
              <Switch
                checked={config.enableElasticFallback}
                onCheckedChange={onToggleElastic}
                label={pickLang(
                  language,
                  "Aktifkan toleransi batas saat target terlalu ketat",
                  "Enable flexible bounds when targets are too tight",
                )}
              />
              <span>{pickLang(language, "Toleransi Target", "Flexible Bounds")}</span>
            </label>
            {statusBadge}
          </div>
        </div>
      )}

      {!isBlockingFailure && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-2.5 py-2 sm:px-3">
          <SegmentedTabs
            fitMobile
            ariaLabel={pickLang(
              language,
              "Sub-tampilan hasil formulasi",
              "Formulation result views",
            )}
            value={subTab}
            onChange={setSubTab}
            options={[
              {
                value: "batch",
                label: pickLang(language, "Komposisi & Batch", "Composition & Batch"),
                mobileLabel: pickLang(language, "Komposisi", "Mix"),
                badge: result.composition.length,
              },
              { value: "charts", label: pickLang(language, "Grafik", "Charts") },
              {
                value: "dual",
                label: pickLang(language, "Harga Bayangan", "Shadow Price"),
                mobileLabel: pickLang(language, "Bayangan", "Shadow"),
              },
              {
                value: "whatif",
                label: "What-If",
                badge: Object.keys(config.manualLocks ?? {}).length || undefined,
              },
            ]}
          />

          <div className="flex flex-wrap items-center gap-1.5">
            {result.fractionalCost !== undefined && result.fractionalCost !== null && (
              <Badge tone="sky">
                {formatCurrencyIdrAdaptive(result.fractionalCost, { unit: fracNutMeta?.unit })} /{" "}
                {fracNutMeta
                  ? getNutrientDisplayName(fracNutMeta, language, simpleMode)
                  : config.fractionalObjective?.nutrientId}
              </Badge>
            )}
            {result.stochasticIterations !== undefined && (
              <Badge tone="amber">
                SLP {result.stochasticIterations} {pickLang(language, "iter", "iter")}
              </Badge>
            )}
          </div>
        </div>
      )}

      <div className="space-y-3 p-3">
        <ConflictDiagnosticsBanner
          status={result.status}
          conflicts={result.conflicts ?? []}
          messages={result.messages}
          iis={result.iis ?? []}
          relaxationPenalty={result.relaxationPenalty}
          activeManualLockCount={activeManualLockCount}
          onClearManualLocks={onClearManualLocks}
          language={language}
        />

        {!isBlockingFailure && (
          <>
            {subTab === "batch" && (
              <>
                <BatchMixerCalculator
                  batchSizeKg={config.batchSizeKg}
                  onSetBatchSize={onSetBatchSize}
                  composition={result.composition}
                  ingredients={ingredients}
                  activeBasis={result.basis}
                  requirement={requirement}
                  costPerKg={result.costPerKg}
                  decimalPlaces={decimalPlaces}
                  language={language}
                />

                {/* Tabel Ringkasan Capaian Nutrien Hasil Formulasi (Target vs Aktual & Kedekatan) */}
                {visibleSummaryNutrients.length > 0 && (
                  <div
                    aria-label={pickLang(
                      language,
                      "Ringkasan Capaian Nutrien Hasil Formulasi",
                      "Formulation Nutrient Achievement Summary",
                    )}
                    className="contain-card overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <Target className="h-3.5 w-3.5 text-[var(--status-success)]" />
                        <h3 className="text-xs font-bold text-[var(--text-primary)]">
                          {pickLang(
                            language,
                            "Capaian Nutrien Hasil Formulasi (Target vs Aktual)",
                            "Formulated Nutrient Achievement (Target vs Actual)",
                          )}
                        </h3>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          tone={
                            metTargetCount === totalEvaluatedTargetCount &&
                            totalEvaluatedTargetCount > 0 &&
                            unmetRatioCount === 0
                              ? "emerald"
                              : "amber"
                          }
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          <span>
                            {metTargetCount}/{totalEvaluatedTargetCount}{" "}
                            {pickLang(language, "Terpenuhi", "Met")}
                          </span>
                        </Badge>
                        {unmetRatioCount > 0 && (
                          <Badge tone="rose">
                            <AlertTriangle className="h-3 w-3" />
                            <span>
                              {unmetRatioCount}{" "}
                              {pickLang(
                                language,
                                "Rasio Belum Terpenuhi",
                                unmetRatioCount === 1 ? "Ratio Unmet" : "Ratios Unmet",
                              )}
                            </span>
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="custom-scrollbar overflow-x-auto overflow-y-hidden overscroll-x-contain overscroll-y-auto">
                      <table className="w-full border-collapse text-xs">
                        <thead
                          className={cn(
                            "text-[11px] font-bold tracking-wide text-[var(--text-secondary)]",
                            isAntiSlop ? "bg-[var(--bg-sunken)]" : "bg-[var(--bg-sunken)]/65",
                          )}
                        >
                          <tr>
                            <th className="px-3 py-1.5 text-left">
                              {pickLang(language, "Nutrien", "Nutrient")}
                            </th>
                            <th className="px-2.5 py-1.5 text-right">
                              {pickLang(language, "Target Dipasang", "Target Set")}
                            </th>
                            <th className="px-2.5 py-1.5 text-right">
                              {pickLang(language, "Hasil Aktual", "Actual Result")}
                            </th>
                            <th className="px-2.5 py-1.5 text-right">
                              {pickLang(language, "Selisih / Kedekatan", "Proximity / Delta")}
                            </th>
                            <th className="px-3 py-1.5 text-right">
                              {pickLang(language, "Status", "Status")}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                          {evaluatedSummaryRows.map((row) => {
                            const {
                              nut,
                              res,
                              singleTarget,
                              isUpperOnly,
                              minVal,
                              maxVal,
                              actualVal,
                              evaluated,
                              status: effectiveStatus,
                              deviation: effectiveDeviation,
                            } = row;
                            const digits = resolveDisplayDigits(
                              nut.unit,
                              nut.id,
                              decimalPlaces,
                              res?.value ?? singleTarget ?? minVal ?? maxVal,
                            );
                            const displayName = getNutrientDisplayName(nut, language, simpleMode);
                            const fullName = getNutrientFullName(nut, language);

                            const targetText = singleMode
                              ? singleTarget !== null
                                ? isUpperOnly
                                  ? `≤ ${formatNumberLocale(singleTarget, digits)} ${nut.unit}`
                                  : `${formatNumberLocale(singleTarget, digits)} ${nut.unit}`
                                : pickLang(language, "Bebas", "Free")
                              : minVal !== undefined && maxVal !== undefined
                                ? `${formatNumberLocale(minVal, digits)}-${formatNumberLocale(maxVal, digits)} ${nut.unit}`
                                : minVal !== undefined
                                  ? `≥ ${formatNumberLocale(minVal, digits)} ${nut.unit}`
                                  : maxVal !== undefined
                                    ? `≤ ${formatNumberLocale(maxVal, digits)} ${nut.unit}`
                                    : pickLang(language, "Bebas", "Free");

                            const relDelta = evaluated?.relativeDelta ?? null;
                            const rawDeltaVal =
                              actualVal !== undefined &&
                              evaluated?.referenceTarget !== null &&
                              evaluated?.referenceTarget !== undefined
                                ? actualVal - evaluated.referenceTarget
                                : null;

                            const deltaText =
                              relDelta === null
                                ? emptyDash
                                : Math.abs(relDelta) < 1e-4
                                  ? pickLang(language, "Tepat Target", "Exact Fit")
                                  : `${relDelta > 0 ? "+" : ""}${formatNumberLocale(relDelta * 100, 1)}%`;

                            const isP1Constraint =
                              row.constraint?.tier !== undefined &&
                              normalizeConstraintTier(row.constraint.tier) === "P1";
                            const isHardZeroMax = isHardZeroMaxTolerance(
                              nut.id,
                              row.constraint?.tier,
                              nut,
                            );
                            const hasStrictZeroTolerance =
                              !row.allowBoundTolerance ||
                              isP1Constraint ||
                              (isHardZeroMax && ((rawDeltaVal ?? 0) > 0 || isUpperOnly));

                            const deltaTooltip =
                              rawDeltaVal !== null && Math.abs(rawDeltaVal) >= 1e-4
                                ? `${pickLang(language, "Selisih aktual", "Actual delta")}: ${rawDeltaVal > 0 ? "+" : ""}${formatNumberLocale(rawDeltaVal, nut.unit === "%" ? 2 : digits)} ${nut.unit} (${hasStrictZeroTolerance ? pickLang(language, "batas ketat 0%", "strict 0% bound") : pickLang(language, "toleransi terpenuhi ±2,5%", "met tolerance ±2.5%")})`
                                : undefined;

                            const isAlert =
                              effectiveStatus === "below_min" || effectiveStatus === "above_max";

                            return (
                              <tr
                                key={nut.id}
                                className={cn(
                                  "transition-colors hover:bg-[var(--bg-surface)]",
                                  isAlert &&
                                    (isAntiSlop
                                      ? "bg-[var(--status-danger-soft)]"
                                      : "bg-[var(--status-danger-soft)]/50"),
                                )}
                              >
                                <td
                                  title={`${fullName} (${nut.unit})`}
                                  className="px-3 py-1.5 font-semibold text-[var(--text-primary)]"
                                >
                                  <span>{displayName}</span>{" "}
                                  <span className="text-[10px] font-normal text-[var(--text-muted)]">
                                    ({nut.unit})
                                  </span>
                                </td>
                                <td className="px-2.5 py-1.5 text-right tabular-nums text-[var(--text-secondary)]">
                                  {targetText}
                                </td>
                                <td className="px-2.5 py-1.5 text-right font-bold tabular-nums text-[var(--text-primary)]">
                                  {actualVal !== undefined
                                    ? `${formatNumberLocale(actualVal, nut.unit === "%" ? 2 : digits)} ${nut.unit}`
                                    : emptyDash}
                                </td>
                                <td
                                  title={deltaTooltip}
                                  className={cn(
                                    "px-2.5 py-1.5 text-right font-semibold tabular-nums",
                                    isAlert
                                      ? "text-[var(--status-danger)]"
                                      : "text-[var(--status-success)]",
                                  )}
                                >
                                  {deltaText}
                                </td>
                                <td className="px-3 py-1.5 text-right">
                                  <NutrientStatusBadge
                                    status={effectiveStatus}
                                    deviation={effectiveDeviation}
                                    digits={digits}
                                    language={language}
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Peringatan aktif bahan asal hewan pada ransum ruminansia */}
                {safetyNotes.ruminantActiveAlert && (
                  <div
                    role="alert"
                    aria-label={safetyNotes.ruminantActiveAlert.title}
                    className={cn(
                      "flex items-start gap-2 rounded-lg border border-[var(--status-danger-border)] px-3 py-2.5 text-[11px] leading-relaxed text-[var(--text-primary)]",
                      isAntiSlop
                        ? "bg-[var(--status-danger-soft)]"
                        : "bg-[var(--status-danger-soft)]/85",
                    )}
                  >
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-danger)]"
                      aria-hidden="true"
                    />
                    <div className="space-y-0.5">
                      <p className="font-bold text-[var(--status-danger)]">
                        {safetyNotes.ruminantActiveAlert.title}
                      </p>
                      <p className="text-[var(--text-primary)]">
                        {safetyNotes.ruminantActiveAlert.body}
                      </p>
                    </div>
                  </div>
                )}

                {/* Catatan lapangan, zat antinutrisi & keamanan pakan */}
                <div
                  role="note"
                  className={cn(
                    "space-y-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-2.5 text-[10.5px] leading-relaxed text-[var(--text-secondary)]",
                    isAntiSlop ? "bg-[var(--bg-sunken)]" : "bg-[var(--bg-sunken)]/70",
                  )}
                >
                  <p>
                    <span className="font-semibold text-[var(--text-primary)]">
                      {safetyNotes.estimation.label}:{" "}
                    </span>
                    {safetyNotes.estimation.leadText}
                    <span className="font-semibold text-[var(--text-primary)]">
                      {safetyNotes.estimation.moistureHighlight}
                    </span>
                    {safetyNotes.estimation.tailText}
                  </p>
                  <p>
                    <span className="font-semibold text-[var(--text-primary)]">
                      {safetyNotes.antinutrient.label}:{" "}
                    </span>
                    {safetyNotes.antinutrient.text}
                  </p>
                  {safetyNotes.ruminantAnimalProteinNote && (
                    <p className="border-t border-[var(--border-subtle)] pt-1.5">
                      <span className="font-semibold text-[var(--status-warning)]">
                        {safetyNotes.ruminantAnimalProteinNote.label}:{" "}
                      </span>
                      {safetyNotes.ruminantAnimalProteinNote.text}
                    </p>
                  )}
                </div>

                {result.rumenEvaluation && (
                  <div
                    ref={rumenRef}
                    onPointerDown={onClearSpotlight}
                    onClick={onClearSpotlight}
                    className={cn(
                      "contain-card rounded-xl p-3 text-xs",
                      isAntiSlop
                        ? "border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]"
                        : "glass-card",
                      spotlightTarget === "rumen" && "feature-spotlight-glow",
                    )}
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 font-bold text-[var(--text-primary)]">
                        <Activity className="h-3.5 w-3.5 text-[var(--status-success)]" />
                        <span>
                          {pickLang(
                            language,
                            "Evaluator Rumen (CNCPS / NASEM)",
                            "Rumen Biology Evaluator (CNCPS / NASEM)",
                          )}
                        </span>
                      </h3>
                      <Badge
                        tone={
                          result.rumenEvaluation.acidosisRisk === "low"
                            ? "emerald"
                            : result.rumenEvaluation.acidosisRisk === "moderate"
                              ? "amber"
                              : "rose"
                        }
                      >
                        {pickLang(language, "Risiko Asidosis", "Acidosis Risk")}:{" "}
                        {result.rumenEvaluation.acidosisRisk === "low"
                          ? pickLang(language, "Rendah", "Low")
                          : result.rumenEvaluation.acidosisRisk === "moderate"
                            ? pickLang(language, "Sedang", "Moderate")
                            : pickLang(language, "Tinggi", "High")}
                      </Badge>
                    </div>
                    <div className="neu-well grid grid-cols-2 gap-2.5 rounded-lg p-2.5 tabular-nums sm:grid-cols-4">
                      <div>
                        <span className="block text-[10px] text-[var(--text-secondary)]">
                          {pickLang(language, "Hijauan / NDF (BK)", "Forage / NDF (DM)")}
                        </span>
                        <span className="font-bold text-[var(--text-primary)]">
                          {formatNumberLocale(
                            result.rumenEvaluation.forageFractionPct,
                            resolveDisplayDigits(
                              "%",
                              "inclusion",
                              decimalPlaces,
                              result.rumenEvaluation.forageFractionPct,
                            ),
                          )}
                          % /{" "}
                          {formatNumberLocale(
                            result.rumenEvaluation.ndfPct,
                            resolveDisplayDigits(
                              "%",
                              "ndf",
                              decimalPlaces,
                              result.rumenEvaluation.ndfPct,
                            ),
                          )}
                          %
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[var(--text-secondary)]">
                          {pickLang(
                            language,
                            "peuNDF240 (BK) / Est. DMI",
                            "peuNDF240 (DM) / Est. DMI",
                          )}
                        </span>
                        <span className="font-bold text-[var(--text-primary)]">
                          {formatNumberLocale(
                            result.rumenEvaluation.peuNdf240Pct,
                            resolveDisplayDigits(
                              "%",
                              "ndf",
                              decimalPlaces,
                              result.rumenEvaluation.peuNdf240Pct,
                            ),
                          )}
                          % / {formatNumberLocale(result.rumenEvaluation.estimatedDmiPctBw, 2)}% BW
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[var(--text-secondary)]">
                          {pickLang(language, "Laju Alir kp (F/C)", "Passage kp (F/C)")}
                        </span>
                        <span className="font-bold text-[var(--text-primary)]">
                          {formatNumberLocale(result.rumenEvaluation.kpForagePctPerH, 2)} /{" "}
                          {formatNumberLocale(result.rumenEvaluation.kpConcPctPerH, 2)} %/h
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[var(--text-secondary)]">
                          {pickLang(language, "MCP / Metana eCH4", "MCP / Methane eCH4")}
                        </span>
                        <span className="font-bold text-[var(--text-primary)]">
                          {formatNumberLocale(result.rumenEvaluation.microbialProteinGPerKgDm, 0)} /{" "}
                          {formatNumberLocale(result.rumenEvaluation.predictedMethaneGPerKgDm, 1)}{" "}
                          {pickLang(language, "g/kg BK", "g/kg DM")}
                        </span>
                      </div>
                    </div>
                    {result.rumenEvaluation.forageFractionPct < 5 && (
                      <p className="mt-2 text-[10.5px] leading-relaxed text-[var(--text-secondary)]">
                        {pickLang(
                          language,
                          "Catatan konsentrat: porsi hijauan < 5% BK — risiko asidosis tinggi berlaku bila diberikan tunggal tanpa hijauan pendamping.",
                          "Concentrate note: forage share < 5% DM — high acidosis risk applies if fed alone without companion forage.",
                        )}
                      </p>
                    )}
                  </div>
                )}
              </>
            )}

            {subTab === "charts" && (
              <FormulationCharts
                composition={result.composition}
                nutrients={result.nutrients}
                allNutrients={nutrientsCatalog}
                ingredients={ingredients}
                batchTotalCost={displayedBatchTotalCost}
                decimalPlaces={decimalPlaces}
                simpleMode={simpleMode}
                language={language}
              />
            )}

            {subTab === "dual" && (
              <div
                ref={dualRef}
                onPointerDown={onClearSpotlight}
                onClick={onClearSpotlight}
                className={cn(
                  "rounded-xl",
                  spotlightTarget === "dual" && "feature-spotlight-glow p-1.5",
                )}
              >
                <ShadowPriceTab
                  status={result.status}
                  nutrients={result.nutrients}
                  allNutrients={nutrientsCatalog}
                  composition={result.composition}
                  opportunityCosts={result.opportunityCosts ?? []}
                  boundDuals={result.boundDuals ?? []}
                  ingredients={ingredients}
                  {...(requirement ? { requirement } : {})}
                  config={config}
                  decimalPlaces={decimalPlaces}
                  simpleMode={simpleMode}
                  language={language}
                />
              </div>
            )}

            {subTab === "whatif" && (
              <div
                ref={whatIfRef}
                onPointerDown={onClearSpotlight}
                onClick={onClearSpotlight}
                className={cn(
                  "rounded-xl",
                  spotlightTarget === "whatif" && "feature-spotlight-glow p-1.5",
                )}
              >
                <WhatIfManualLock
                  ingredients={ingredients}
                  composition={result.composition}
                  manualLocks={config.manualLocks ?? {}}
                  decimalPlaces={decimalPlaces}
                  onSetManualLock={onSetManualLock}
                  onClearLocks={onClearManualLocks}
                  language={language}
                />
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
});
