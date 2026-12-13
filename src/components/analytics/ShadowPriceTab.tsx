import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Info, TrendingUp } from "lucide-react";
import { MOCK_NUTRIENTS } from "../../data/mock-state";
import { getNutrientDisplayName, getNutrientFullName, pickLang } from "../../i18n";
import { computeCriticalPriceLadder, type CriticalStep } from "../../solver";
import { useOptionalThemeContext } from "../../theme";
import type {
  AppLanguage,
  BoundDualItem,
  CompositionItem,
  FormulationConfig,
  FormulationStatus,
  Ingredient,
  Nutrient,
  NutrientResult,
  OpportunityCostItem,
  Requirement,
} from "../../types";
import { cn } from "../../utils/cn";
import {
  formatCurrencyIdr,
  formatCurrencyIdrAdaptive,
  formatNumberLocale,
  resolveDisplayDigits,
  resolveIdrFractionDigits,
} from "../../utils/locale-number";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { ThemedSelect } from "../ui/ThemedSelect";

export interface ShadowPriceTabProps {
  readonly status?: FormulationStatus;
  readonly nutrients: readonly NutrientResult[];
  readonly allNutrients?: readonly Nutrient[];
  readonly composition: readonly CompositionItem[];
  readonly opportunityCosts: readonly OpportunityCostItem[];
  readonly boundDuals: readonly BoundDualItem[];
  readonly ingredients: readonly Ingredient[];
  readonly requirement?: Requirement;
  readonly config?: FormulationConfig;
  readonly decimalPlaces?: 0 | 1 | 2;
  readonly simpleMode?: boolean;
  readonly language?: AppLanguage;
}

export const ShadowPriceTab = memo(function ShadowPriceTab({
  status,
  nutrients,
  allNutrients = MOCK_NUTRIENTS,
  composition,
  opportunityCosts,
  boundDuals,
  ingredients,
  requirement,
  config,
  decimalPlaces = 0,
  simpleMode = true,
  language = "id",
}: ShadowPriceTabProps) {
  const isAntiSlop = useOptionalThemeContext()?.uiMode === "profesional";
  const emptyDash = "-";
  const isDryMatter = config?.activeBasis === "dry_matter";
  const isRubberBandActive =
    config !== undefined &&
    config.optimizationMode < 5 &&
    !config.fractionalObjective &&
    (config.rubberBandStrength ?? "balanced") !== "off";
  const isNonPureCostMode =
    config !== undefined &&
    (config.optimizationMode !== 1 || config.targetInputMode === "single" || isRubberBandActive);
  const ingMap = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients]);
  const nutMap = useMemo(() => new Map(allNutrients.map((n) => [n.id, n])), [allNutrients]);
  const selectedComposition = useMemo(
    () => composition.filter((item) => item.fraction > 1e-6),
    [composition],
  );

  const activeIngredients = useMemo(
    () => ingredients.filter((i) => i.isActive !== false),
    [ingredients],
  );
  const [selectedIngId, setSelectedIngId] = useState<string>(
    () => composition[0]?.ingredientId ?? activeIngredients[0]?.id ?? "",
  );
  const [ladderSteps, setLadderSteps] = useState<readonly CriticalStep[] | null>(null);
  const [ladderLoading, setLadderLoading] = useState(false);
  const [ladderError, setLadderError] = useState<string | null>(null);
  const ladderRequestIdRef = useRef(0);

  const effectiveTargetId = useMemo(() => {
    if (activeIngredients.some((i) => i.id === selectedIngId)) return selectedIngId;
    return composition[0]?.ingredientId ?? activeIngredients[0]?.id ?? "";
  }, [activeIngredients, composition, selectedIngId]);

  useEffect(() => {
    ladderRequestIdRef.current += 1;
    setLadderLoading(false);
    setLadderSteps(null);
    setLadderError(null);
  }, [effectiveTargetId, requirement, config, ingredients]);

  useEffect(() => {
    return () => {
      ladderRequestIdRef.current += 1;
    };
  }, []);

  const handleComputeLadder = async () => {
    if (!requirement || !config || !effectiveTargetId) return;
    const reqId = ++ladderRequestIdRef.current;
    setLadderLoading(true);
    setLadderError(null);
    try {
      const steps = await computeCriticalPriceLadder(
        ingredients,
        requirement,
        config,
        effectiveTargetId,
      );
      if (reqId !== ladderRequestIdRef.current) return;
      setLadderSteps(steps);
    } catch (err) {
      if (reqId !== ladderRequestIdRef.current) return;
      setLadderSteps(null);
      setLadderError(
        err instanceof Error
          ? err.message
          : pickLang(
              language,
              "Gagal menghitung kurva tangga harga. Silakan coba lagi.",
              "Failed to compute price ladder. Please try again.",
            ),
      );
    } finally {
      if (reqId === ladderRequestIdRef.current) {
        setLadderLoading(false);
      }
    }
  };

  const cardSurfaceClass = isAntiSlop
    ? "rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3"
    : "glass-card rounded-xl p-3";

  return (
    <div className="space-y-3 text-xs">
      {/* Kotak penjelasan ramah peternak tentang fungsi Harga Bayangan */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[var(--status-success-border)] bg-[var(--status-success-soft)] p-3 text-[11px] text-[var(--text-primary)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-success)]" aria-hidden="true" />
        <div className="space-y-1 leading-relaxed">
          <p className="font-bold text-[var(--status-success)]">
            {pickLang(
              language,
              "Cara Membaca Harga Bayangan & Analisis Sensitivitas",
              "How to Read Shadow Price & Sensitivity Analysis",
            )}
          </p>
          <p className="text-[var(--text-secondary)]">
            {pickLang(
              language,
              "Semua angka di tab ini dihitung berdasarkan biaya per 1 kg campuran ransum (bukan per adukan batch). Harga Bayangan menunjukkan perubahan biaya per kg ransum jika batas suatu nutrien digeser 1 satuan (contoh: Rp 180 berarti menurunkan syarat minimal PK 1% dapat menghemat sekitar Rp 180/kg pakan). Nilai Rp 0 (Longgar) berarti nutrien tersebut tidak sedang menekan biaya.",
              "All figures in this tab are calculated per 1 kg of mixed ration (not per batch). Shadow Price shows how much ration cost per kg shifts if a nutrient bound moves by 1 unit. A value of Rp 0 (Slack) means that constraint is not currently driving up cost.",
            )}
          </p>
          {isNonPureCostMode && (
            <p className="text-[10.5px] font-medium text-[var(--text-primary)]">
              {pickLang(
                language,
                "Catatan Mode: Karena Anda memakai mode presisi/pendekatan (Mode 2-5, 1 Angka, atau Keseimbangan Nutrien / Rubber Band), nilai Harga Bayangan, Rentang Harga Aman (selain Mode 1+RB), dan Tangga Harga dihitung pada basis biaya termurah murni (Mode 1) agar angka Rupiah/kg tetap akurat secara ekonomi.",
                "Mode Note: Because you are using a precision/target mode or Nutrient Balance Pull (Mode 2-5, Single Target, or Rubber Band), Shadow Prices and Price Ladder are evaluated on pure Least-Cost (Mode 1 without Rubber Band) so IDR/kg values remain economically accurate.",
              )}
            </p>
          )}
        </div>
      </div>

      {/* Harga Bayangan Nutrisi */}
      <div className={cardSurfaceClass}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-[var(--text-primary)]">
            {pickLang(
              language,
              "Harga Bayangan Kendala Nutrisi",
              "Nutrient Constraint Shadow Prices",
            )}
          </h3>
          <Badge tone="emerald">
            {pickLang(language, "Analisis Sensitivitas", "Sensitivity Analysis")}
          </Badge>
        </div>

        {nutrients.length === 0 ? (
          <p className="py-4 text-center text-xs text-[var(--text-secondary)]">
            {pickLang(
              language,
              "Belum ada kendala nutrien yang dievaluasi. Aktifkan bahan dan target nutrien untuk melihat harga bayangan.",
              "No evaluated nutrient constraints yet. Enable feeds and targets to inspect shadow prices.",
            )}
          </p>
        ) : (
          <>
            {/* Mobile Cards (< md) */}
            <div className="space-y-2 md:hidden">
              {nutrients.map((n) => {
                const meta = nutMap.get(n.nutrientId);
                const sp = n.shadowPrice ?? 0;
                const nutLabel = meta
                  ? getNutrientDisplayName(meta, language, simpleMode)
                  : n.nutrientId;
                const nutTitle = meta ? getNutrientFullName(meta, language) : n.nutrientId;
                const validRangeText =
                  n.rhsRange && (n.rhsRange.min !== null || n.rhsRange.max !== null)
                    ? `${
                        n.rhsRange.min !== null
                          ? formatNumberLocale(
                              n.rhsRange.min,
                              resolveDisplayDigits(
                                meta?.unit,
                                n.nutrientId,
                                decimalPlaces,
                                n.rhsRange.min,
                              ),
                            )
                          : "-∞"
                      } - ${
                        n.rhsRange.max !== null
                          ? formatNumberLocale(
                              n.rhsRange.max,
                              resolveDisplayDigits(
                                meta?.unit,
                                n.nutrientId,
                                decimalPlaces,
                                n.rhsRange.max,
                              ),
                            )
                          : pickLang(language, "Tanpa batas", "No limit")
                      }`
                    : emptyDash;

                return (
                  <div
                    key={n.nutrientId}
                    className={cn(
                      "rounded-xl border border-[var(--border-subtle)] p-2.5",
                      isAntiSlop ? "bg-[var(--bg-surface)]" : "bg-[var(--bg-surface)]/80",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        title={nutTitle}
                        className="min-w-0 truncate font-bold text-[var(--text-primary)]"
                      >
                        {nutLabel} ({meta?.unit ?? ""})
                      </span>
                      {n.isDegenerate ? (
                        <Badge tone="rose">{pickLang(language, "Degenerat", "Degenerate")}</Badge>
                      ) : (
                        <Badge tone={sp !== 0 ? "amber" : "neutral"}>
                          {sp !== 0
                            ? pickLang(language, "Mengikat Biaya", "Binding")
                            : pickLang(language, "Longgar", "Slack")}
                        </Badge>
                      )}
                    </div>

                    <div className="mt-2 grid grid-cols-2 gap-2 border-t border-[var(--border-subtle)] pt-2 text-[11px] tabular-nums">
                      <div className="min-w-0">
                        <span className="block text-[10px] font-medium text-[var(--text-muted)]">
                          {isDryMatter
                            ? pickLang(
                                language,
                                "Harga Bayangan (Rp/kg BK)",
                                "Shadow Price (Rp/kg DM)",
                              )
                            : pickLang(
                                language,
                                "Harga Bayangan (Rp/kg As-Fed)",
                                "Shadow Price (Rp/kg As-Fed)",
                              )}
                        </span>
                        <span className="font-bold text-[var(--text-primary)]">
                          {sp !== 0 ? formatCurrencyIdrAdaptive(sp, { unit: meta?.unit }) : "Rp 0"}
                        </span>
                        {n.isDegenerate &&
                          (n.shadowPriceDown !== undefined || n.shadowPriceUp !== undefined) && (
                            <span className="block text-[10px] text-[var(--text-muted)]">
                              ↓{" "}
                              {n.shadowPriceDown != null
                                ? formatCurrencyIdrAdaptive(n.shadowPriceDown, {
                                    unit: meta?.unit,
                                  })
                                : emptyDash}{" "}
                              · ↑{" "}
                              {n.shadowPriceUp != null
                                ? formatCurrencyIdrAdaptive(n.shadowPriceUp, { unit: meta?.unit })
                                : emptyDash}
                            </span>
                          )}
                      </div>
                      <div className="min-w-0 text-right">
                        <span className="block text-[10px] font-medium text-[var(--text-muted)]">
                          {pickLang(language, "Rentang Batas Valid", "Valid Bound Range")}
                        </span>
                        <span className="font-semibold text-[var(--text-secondary)]">
                          {validRangeText}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (>= md) */}
            <div className="hidden overflow-x-auto overflow-y-hidden overscroll-x-contain overscroll-y-auto md:block">
              <table className="w-full border-collapse">
                <thead className="border-b border-[var(--border-subtle)] text-[11px] font-bold text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-2.5 py-2 text-left whitespace-nowrap">
                      {pickLang(language, "Nutrien", "Nutrient")}
                    </th>
                    <th className="px-2.5 py-2 text-right whitespace-nowrap">
                      {isDryMatter
                        ? pickLang(language, "Harga Bayangan (Rp/kg BK)", "Shadow Price (Rp/kg DM)")
                        : pickLang(
                            language,
                            "Harga Bayangan (Rp/kg As-Fed)",
                            "Shadow Price (Rp/kg As-Fed)",
                          )}
                    </th>
                    <th className="px-2.5 py-2 text-right whitespace-nowrap">
                      {pickLang(language, "Rentang Batas Valid", "Valid Bound Range")}
                    </th>
                    <th className="px-2.5 py-2 text-right whitespace-nowrap">
                      {pickLang(language, "Status Batas", "Bound Status")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {nutrients.map((n) => {
                    const meta = nutMap.get(n.nutrientId);
                    const sp = n.shadowPrice ?? 0;
                    const nutLabel = meta
                      ? getNutrientDisplayName(meta, language, simpleMode)
                      : n.nutrientId;
                    const nutTitle = meta ? getNutrientFullName(meta, language) : n.nutrientId;
                    return (
                      <tr key={n.nutrientId}>
                        <td
                          title={nutTitle}
                          className="px-2.5 py-2 font-semibold whitespace-nowrap text-[var(--text-primary)]"
                        >
                          {nutLabel} ({meta?.unit ?? ""})
                        </td>
                        <td className="px-2.5 py-2 text-right font-medium whitespace-nowrap tabular-nums text-[var(--text-primary)]">
                          <div>
                            {sp !== 0
                              ? formatCurrencyIdrAdaptive(sp, { unit: meta?.unit })
                              : "Rp 0"}
                          </div>
                          {n.isDegenerate &&
                            (n.shadowPriceDown !== undefined || n.shadowPriceUp !== undefined) && (
                              <div className="text-[10px] font-normal text-[var(--text-muted)]">
                                ↓{" "}
                                {n.shadowPriceDown != null
                                  ? formatCurrencyIdrAdaptive(n.shadowPriceDown, {
                                      unit: meta?.unit,
                                    })
                                  : emptyDash}{" "}
                                · ↑{" "}
                                {n.shadowPriceUp != null
                                  ? formatCurrencyIdrAdaptive(n.shadowPriceUp, {
                                      unit: meta?.unit,
                                    })
                                  : emptyDash}
                              </div>
                            )}
                        </td>
                        <td className="px-2.5 py-2 text-right font-medium whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
                          {n.rhsRange && (n.rhsRange.min !== null || n.rhsRange.max !== null)
                            ? `${
                                n.rhsRange.min !== null
                                  ? formatNumberLocale(
                                      n.rhsRange.min,
                                      resolveDisplayDigits(
                                        meta?.unit,
                                        n.nutrientId,
                                        decimalPlaces,
                                        n.rhsRange.min,
                                      ),
                                    )
                                  : "-∞"
                              } - ${
                                n.rhsRange.max !== null
                                  ? formatNumberLocale(
                                      n.rhsRange.max,
                                      resolveDisplayDigits(
                                        meta?.unit,
                                        n.nutrientId,
                                        decimalPlaces,
                                        n.rhsRange.max,
                                      ),
                                    )
                                  : pickLang(language, "Tanpa batas", "No limit")
                              }`
                            : emptyDash}
                        </td>
                        <td className="px-2.5 py-2 text-right whitespace-nowrap">
                          {n.isDegenerate ? (
                            <Badge tone="rose">
                              {pickLang(language, "Degenerat", "Degenerate")}
                            </Badge>
                          ) : (
                            <Badge tone={sp !== 0 ? "amber" : "neutral"}>
                              {sp !== 0
                                ? pickLang(language, "Mengikat Biaya", "Binding")
                                : pickLang(language, "Longgar", "Slack")}
                            </Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Peta Tangga Harga Beli */}
      {requirement && config && activeIngredients.length > 0 && (
        <div className={cardSurfaceClass}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-1.5 font-bold text-[var(--text-primary)]">
                <TrendingUp className="h-3.5 w-3.5 text-[var(--status-info)]" aria-hidden="true" />
                <span>
                  {pickLang(
                    language,
                    "Peta Tangga Harga Beli (Titik Layak Beli)",
                    "Buy / No-Buy Price Ladder",
                  )}
                </span>
              </h3>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                {pickLang(
                  language,
                  "Menunjukkan pada titik harga berapa persentase suatu bahan berubah dalam racikan.",
                  "Shows the exact price breakpoints where an ingredient's inclusion share shifts.",
                )}
              </p>
            </div>

            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <div className="min-w-0 flex-1 sm:w-48 sm:flex-none">
                <ThemedSelect
                  ariaLabel={pickLang(
                    language,
                    "Pilih bahan untuk kurva tangga harga",
                    "Select ingredient for price ladder",
                  )}
                  modalTitle={pickLang(
                    language,
                    "Pilih Bahan Kurva Harga",
                    "Select Ingredient for Price Ladder",
                  )}
                  value={effectiveTargetId}
                  language={language}
                  popoverMinWidthPx={230}
                  onChange={setSelectedIngId}
                  options={activeIngredients.map((ing) => ({
                    value: ing.id,
                    label: language === "id" ? ing.name : (ing.nameEn ?? ing.name),
                  }))}
                  className="min-h-11 py-0 text-[11px] md:h-8 md:min-h-8"
                />
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={ladderLoading}
                onClick={() => void handleComputeLadder()}
                className="shrink-0 whitespace-nowrap"
              >
                {ladderLoading
                  ? pickLang(language, "Menghitung...", "Computing...")
                  : pickLang(language, "Hitung Tangga Harga", "Compute Price Ladder")}
              </Button>
            </div>
          </div>

          {ladderLoading && (
            <div role="status" className="space-y-2 py-2">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                {pickLang(
                  language,
                  "Menghitung titik perubahan harga bahan...",
                  "Computing ingredient price breakpoints...",
                )}
              </p>
              {!isAntiSlop && (
                <>
                  <div className="skeleton-shimmer h-4 w-2/3 rounded" />
                  <div className="skeleton-shimmer h-14 w-full rounded-lg" />
                </>
              )}
            </div>
          )}

          {!ladderLoading && ladderError && (
            <div
              role="alert"
              className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-soft)] p-2.5 text-[11px] font-medium text-[var(--status-danger)]"
            >
              {ladderError}
            </div>
          )}

          {!ladderLoading && !ladderError && ladderSteps && ladderSteps.length === 0 && (
            <p className="text-[11px] text-[var(--text-secondary)]">
              {status === "optimal" || status === "near_feasible"
                ? pickLang(
                    language,
                    "Kurva tangga harga tidak tersedia karena formulasi saat ini memakai relaksasi toleransi target di luar batas keras biaya murni.",
                    "Price ladder is unavailable because this formulation relies on flexible bound relaxation outside strict pure-cost bounds.",
                  )
                : pickLang(
                    language,
                    "Kurva tangga tidak tersedia pada kondisi target tidak terpenuhi.",
                    "Price ladder unavailable when formulation is infeasible.",
                  )}
            </p>
          )}

          {!ladderLoading && !ladderError && ladderSteps && ladderSteps.length > 0 && (
            <div className="space-y-2">
              {ladderSteps.length === 1 && (
                <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-2.5 py-2 text-[11px] text-[var(--text-secondary)]">
                  {pickLang(
                    language,
                    "Inklusi bahan ini tetap stabil pada rentang harga pasar wajar (terkunci oleh batas Min/Maks atau wajib ada untuk memenuhi target nutrien tanpa pengganti setara).",
                    "This ingredient's share stays stable across normal market prices (pinned by Min/Max limits or required to satisfy nutrient bounds with no equivalent substitute).",
                  )}
                </p>
              )}
              <div
                style={{ touchAction: "pan-x pan-y" }}
                className="overflow-x-auto overflow-y-hidden overscroll-x-contain overscroll-y-auto"
              >
                <table className="w-full border-collapse">
                  <thead className="border-b border-[var(--border-subtle)] text-[11px] font-bold text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-2.5 py-2 text-left whitespace-nowrap">
                        {isDryMatter
                          ? pickLang(
                              language,
                              "Titik Harga Bahan (As-Fed)",
                              "Ingredient Price (As-Fed)",
                            )
                          : pickLang(language, "Titik Harga Bahan", "Ingredient Price")}
                      </th>
                      <th className="px-2.5 py-2 text-right whitespace-nowrap">
                        {isDryMatter
                          ? pickLang(language, "Inklusi Target (% BK)", "Target Inclusion (% DM)")
                          : pickLang(language, "Inklusi Target", "Target Inclusion")}
                      </th>
                      <th className="px-2.5 py-2 text-right whitespace-nowrap">
                        {isDryMatter
                          ? pickLang(language, "Biaya Ransum / kg BK", "Ration Cost / kg DM")
                          : pickLang(language, "Biaya Ransum / kg", "Ration Cost / kg")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {ladderSteps.map((step, idx) => {
                      const frac =
                        step.composition.find((c) => c.ingredientId === effectiveTargetId)
                          ?.fraction ?? 0;
                      return (
                        <tr key={`${step.price}-${idx}`}>
                          <td className="px-2.5 py-2 font-semibold whitespace-nowrap tabular-nums text-[var(--text-primary)]">
                            {formatCurrencyIdr(step.price)}
                          </td>
                          <td className="px-2.5 py-2 text-right font-semibold whitespace-nowrap tabular-nums text-[var(--status-success)]">
                            {formatNumberLocale(
                              frac * 100,
                              resolveDisplayDigits("%", "inclusion", decimalPlaces, frac * 100),
                            )}
                            %
                          </td>
                          <td className="px-2.5 py-2 text-right whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
                            <div>
                              {step.costPerKg !== null
                                ? formatCurrencyIdr(step.costPerKg)
                                : emptyDash}
                            </div>
                            {isDryMatter &&
                              step.costPerKgAsFed !== null &&
                              step.costPerKgAsFed !== undefined && (
                                <div className="text-[10px] text-[var(--text-muted)]">
                                  As-Fed: {formatCurrencyIdr(step.costPerKgAsFed)}
                                </div>
                              )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Rentang Harga Aman & Harga Impas bahan belum terpakai */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <div className={cardSurfaceClass}>
          <h3 className="font-bold text-[var(--text-primary)]">
            {pickLang(
              language,
              "Rentang Harga Aman Bahan Terpilih",
              "Safe Price Range (Selected Feeds)",
            )}
          </h3>
          <p className="mb-2 mt-0.5 text-[10.5px] text-[var(--text-secondary)]">
            {pickLang(
              language,
              "Selama harga bahan di pasaran masih dalam rentang ini, persentase campuran ransum tidak perlu diubah.",
              "As long as market price stays within this range, the optimal ration mix stays unchanged.",
            )}
          </p>
          {selectedComposition.length === 0 ? (
            <p className="text-[11px] text-[var(--text-secondary)]">
              {pickLang(
                language,
                "Belum ada bahan terpilih dalam komposisi untuk menghitung rentang harga aman.",
                "No selected feeds in the composition yet to compute safe price ranges.",
              )}
            </p>
          ) : (
            <div className="space-y-1.5">
              {selectedComposition.map((item) => {
                const ing = ingMap.get(item.ingredientId);
                const ingLabel = ing
                  ? language === "id"
                    ? ing.name
                    : (ing.nameEn ?? ing.name)
                  : item.ingredientId;
                const hasRange = item.priceRange !== undefined;
                const hasUpperLimit =
                  hasRange &&
                  item.priceRange.maxPrice !== null &&
                  item.priceRange.maxPrice !== undefined;
                return (
                  <div
                    key={item.ingredientId}
                    className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-1.5 last:border-b-0"
                  >
                    <span className="truncate font-semibold text-[var(--text-primary)]">
                      {ingLabel}
                    </span>
                    <span
                      title={
                        hasRange && !hasUpperLimit
                          ? pickLang(
                              language,
                              "Bahan ini wajib dipakai dalam racikan (tidak ada pengganti setara pada batas nutrien saat ini), sehingga tidak memiliki batas atas harga.",
                              "This feed is required to satisfy current nutrient bounds with no equivalent substitute, so it has no upper price bound.",
                            )
                          : undefined
                      }
                      className="shrink-0 font-medium tabular-nums text-[var(--text-secondary)]"
                    >
                      {!hasRange
                        ? emptyDash
                        : `${
                            item.priceRange.minPrice !== null &&
                            item.priceRange.minPrice !== undefined
                              ? formatCurrencyIdr(item.priceRange.minPrice)
                              : "Rp 0"
                          } - ${
                            item.priceRange.maxPrice !== null &&
                            item.priceRange.maxPrice !== undefined
                              ? formatCurrencyIdr(item.priceRange.maxPrice)
                              : pickLang(language, "Tanpa batas atas", "No upper limit")
                          }`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className={cardSurfaceClass}>
          <h3 className="mb-2 font-bold text-[var(--text-primary)]">
            {pickLang(
              language,
              "Harga Impas Bahan Belum Dipakai (0%)",
              "Opportunity Cost (Unused Feeds 0%)",
            )}
          </h3>
          {opportunityCosts.length === 0 ? (
            <p className="text-[11px] text-[var(--text-secondary)]">
              {pickLang(
                language,
                "Semua bahan aktif sudah masuk dalam formula.",
                "All active ingredients are included in the ration.",
              )}
            </p>
          ) : (
            <div className="space-y-2">
              {opportunityCosts.map((opp) => {
                const ing = ingMap.get(opp.ingredientId);
                const ingLabel = ing
                  ? language === "id"
                    ? ing.name
                    : (ing.nameEn ?? ing.name)
                  : opp.ingredientId;
                const isBelowZeroBreakEven = opp.reducedCost > opp.currentPrice + 1e-6;
                return (
                  <div
                    key={opp.ingredientId}
                    className={cn(
                      "rounded-lg p-2",
                      isAntiSlop
                        ? "border border-[var(--border-subtle)] bg-[var(--bg-sunken)]"
                        : "neu-well",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5 font-semibold text-[var(--text-primary)]">
                      <span className="min-w-0 truncate">{ingLabel}</span>
                      <span
                        className={cn(
                          "shrink-0 tabular-nums",
                          isBelowZeroBreakEven
                            ? "text-[var(--status-danger)]"
                            : "text-[var(--status-success)]",
                        )}
                      >
                        {isBelowZeroBreakEven
                          ? pickLang(
                              language,
                              "Tidak ekonomis (bahkan Rp 0)",
                              "Uneconomical (even at Rp 0)",
                            )
                          : `${pickLang(language, "Layak ≤", "Break-even ≤")} ${formatCurrencyIdr(opp.opportunityPrice)}/kg`}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] tabular-nums text-[var(--text-secondary)]">
                      {isBelowZeroBreakEven
                        ? pickLang(
                            language,
                            `Harga saat ini ${formatCurrencyIdr(opp.currentPrice)} (defisit nilai nutrisi ${formatCurrencyIdr(opp.reducedCost)}/kg — tetap 0% bahkan di Rp 0)`,
                            `Current price ${formatCurrencyIdr(opp.currentPrice)} (nutritional deficit ${formatCurrencyIdr(opp.reducedCost)}/kg — stays 0% even at Rp 0)`,
                          )
                        : pickLang(
                            language,
                            `Harga saat ini ${formatCurrencyIdr(opp.currentPrice)} (turunkan ${formatCurrencyIdr(opp.reducedCost)} agar masuk ransum)`,
                            `Current price ${formatCurrencyIdr(opp.currentPrice)} (drop by ${formatCurrencyIdr(opp.reducedCost)} to enter ration)`,
                          )}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {boundDuals.length > 0 && (
            <div className="mt-3 border-t border-[var(--border-subtle)] pt-2">
              <p className="text-[11px] font-bold text-[var(--text-primary)]">
                {pickLang(
                  language,
                  "Dampak Batas Bahan (Menempel Min/Maks)",
                  "Bound Duals (Feeds at Min/Max Bounds)",
                )}
              </p>
              <p className="mb-1.5 text-[10px] text-[var(--text-secondary)]">
                {config?.activeBasis === "dry_matter"
                  ? pickLang(
                      language,
                      "Perkiraan perubahan biaya ransum (Rp/kg BK) jika batas Min/Maks bahan digeser 1%.",
                      "Estimated ration cost change (Rp/kg DM) if the ingredient Min/Max limit shifts by 1%.",
                    )
                  : pickLang(
                      language,
                      "Perkiraan perubahan biaya ransum (Rp/kg As-Fed) jika batas Min/Maks bahan digeser 1%.",
                      "Estimated ration cost change (Rp/kg As-Fed) if the ingredient Min/Max limit shifts by 1%.",
                    )}
              </p>
              {boundDuals.map((bd) => {
                const ing = ingMap.get(bd.ingredientId);
                const ingLabel = ing
                  ? language === "id"
                    ? ing.name
                    : (ing.nameEn ?? ing.name)
                  : bd.ingredientId;
                const boundUnit =
                  config?.activeBasis === "dry_matter"
                    ? pickLang(language, "Rp/kg BK per 1%", "Rp/kg DM per 1%")
                    : pickLang(language, "Rp/kg As-Fed per 1%", "Rp/kg As-Fed per 1%");
                return (
                  <div
                    key={bd.ingredientId}
                    className="flex justify-between gap-2 text-[11px] tabular-nums text-[var(--text-secondary)]"
                  >
                    <span className="min-w-0 truncate">
                      {ingLabel} (
                      {bd.boundHit === "min" ? "Min" : pickLang(language, "Maks", "Max")})
                    </span>
                    <span className="shrink-0">
                      {formatNumberLocale(bd.dualValue, resolveIdrFractionDigits(bd.dualValue))}{" "}
                      {boundUnit}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
