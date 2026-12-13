import { memo, useCallback } from "react";
import { ChevronRight, RotateCcw } from "lucide-react";
import { getFeedClassCached } from "../database/ingredientIndexCache";
import { getCategoryLabel, pickLang } from "../../i18n";
import { useOptionalThemeContext } from "../../theme";
import type { AppLanguage, Basis, Ingredient } from "../../types";
import { convertNutrientValue } from "../../utils/basis";
import { cn } from "../../utils/cn";
import {
  formatCurrencyIdr,
  formatNumberLocale,
  resolveDisplayDigits,
} from "../../utils/locale-number";
import { isPoultrySpecies, isRuminantSpecies } from "../../utils/species";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { FeedClassIcon } from "../ui/FeedClassIcon";
import { NumericCellInput } from "./NumericCellInput";

export interface IngredientMobileCardsProps {
  readonly ingredients: readonly Ingredient[];
  readonly activeSpecies?: string | undefined;
  readonly activeBasis?: Basis | undefined;
  readonly decimalPlaces?: 0 | 1 | 2;
  readonly simpleMode?: boolean;
  readonly language: AppLanguage;
  readonly sessionModifiedIngredientIds?: ReadonlySet<string> | undefined;
  readonly onUpdateIngredient: (id: string, patch: Partial<Ingredient>) => void;
  readonly onResetPriceOverride: (id: string) => void;
  readonly onResetIngredientSessionEdit?: ((id: string) => void) | undefined;
  readonly onOpenDetail: (ingredient: Ingredient) => void;
}

interface IngredientMobileCardProps {
  readonly ing: Ingredient;
  readonly isRuminant: boolean;
  readonly isPoultry: boolean;
  readonly activeBasis?: Basis | undefined;
  readonly decimalPlaces: 0 | 1 | 2;
  readonly isAntiSlop: boolean;
  readonly isSessionModified: boolean;
  readonly language: AppLanguage;
  readonly cpLabel: string;
  readonly meLabelShort: string;
  readonly eeLabel: string;
  readonly cfLabel: string;
  readonly dmLabel: string;
  readonly marketLabel: string;
  readonly onUpdateIngredient: (id: string, patch: Partial<Ingredient>) => void;
  readonly onResetPriceOverride: (id: string) => void;
  readonly onResetIngredientSessionEdit?: ((id: string) => void) | undefined;
  readonly onOpenDetail: (ingredient: Ingredient) => void;
}

function formatMobilePctOrNa(
  val: number | null | undefined,
  nutrientId: string,
  decimalPlaces: 0 | 1 | 2,
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "N/A";
  return `${formatNumberLocale(val, resolveDisplayDigits("%", nutrientId, decimalPlaces, val))}%`;
}

function toMobileDisplayBasis(
  val: number | null | undefined,
  ing: Ingredient,
  activeBasis: Basis | undefined,
): number | null {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  if (!activeBasis || activeBasis === ing.basis || ing.dryMatter <= 0 || ing.dryMatter > 100) {
    return val;
  }
  return convertNutrientValue(val, ing.basis, activeBasis, ing.dryMatter);
}

const IngredientMobileCard = memo(function IngredientMobileCard({
  ing,
  isRuminant,
  isPoultry,
  activeBasis,
  decimalPlaces,
  isAntiSlop,
  isSessionModified,
  language,
  cpLabel,
  meLabelShort,
  eeLabel,
  cfLabel,
  dmLabel,
  marketLabel,
  onUpdateIngredient,
  onResetPriceOverride,
  onResetIngredientSessionEdit,
  onOpenDetail,
}: IngredientMobileCardProps) {
  const isActive = ing.isActive !== false;
  const min = ing.inclusion?.min ?? 0;
  const max = ing.inclusion?.max ?? 100;
  const invalidBounds = min > max;
  const hasOverride = ing.priceOverride !== undefined;
  const feedClass = getFeedClassCached(ing);
  const ingName = language === "id" ? ing.name : (ing.nameEn ?? ing.name);

  const handlePriceCommit = useCallback(
    (next: number | null) => {
      if (next === null) return;
      if (Math.abs(next - ing.pricePerKg) < 0.01) {
        onResetPriceOverride(ing.id);
      } else {
        onUpdateIngredient(ing.id, { priceOverride: next });
      }
    },
    [ing.id, ing.pricePerKg, onResetPriceOverride, onUpdateIngredient],
  );

  const handleMinCommit = useCallback(
    (next: number | null) => {
      onUpdateIngredient(ing.id, {
        inclusion: { ...ing.inclusion, min: Math.max(0, Math.min(100, next ?? 0)) },
      });
    },
    [ing.id, ing.inclusion, onUpdateIngredient],
  );

  const handleMaxCommit = useCallback(
    (next: number | null) => {
      onUpdateIngredient(ing.id, {
        inclusion: { ...ing.inclusion, max: Math.max(0, Math.min(100, next ?? 100)) },
      });
    },
    [ing.id, ing.inclusion, onUpdateIngredient],
  );

  const tdnVal = toMobileDisplayBasis(ing.nutrients.tdn, ing, activeBasis);
  const meVal = toMobileDisplayBasis(ing.nutrients.me_poultry, ing, activeBasis);
  let energyTitle = meLabelShort;
  let energyText = "N/A";
  if (isRuminant) {
    energyTitle = "TDN";
    energyText = formatMobilePctOrNa(tdnVal, "tdn", decimalPlaces);
  } else if (isPoultry) {
    energyTitle = meLabelShort;
    energyText = meVal !== null && Number.isFinite(meVal) ? formatNumberLocale(meVal, 0) : "N/A";
  } else if (meVal !== null) {
    energyTitle = meLabelShort;
    energyText = formatNumberLocale(meVal, 0);
  } else if (tdnVal !== null) {
    energyTitle = "TDN";
    energyText = formatMobilePctOrNa(tdnVal, "tdn", decimalPlaces);
  }

  const nutrientCells = [
    {
      id: "cp",
      label: cpLabel,
      value: formatMobilePctOrNa(
        toMobileDisplayBasis(ing.nutrients.cp, ing, activeBasis),
        "cp",
        decimalPlaces,
      ),
    },
    { id: "energy", label: energyTitle, value: energyText },
    {
      id: "ee",
      label: eeLabel,
      value: formatMobilePctOrNa(
        toMobileDisplayBasis(ing.nutrients.ee, ing, activeBasis),
        "ee",
        decimalPlaces,
      ),
    },
    {
      id: "cf",
      label: cfLabel,
      value: formatMobilePctOrNa(
        toMobileDisplayBasis(ing.nutrients.cf, ing, activeBasis),
        "cf",
        decimalPlaces,
      ),
    },
    {
      id: "ca",
      label: "Ca",
      value: formatMobilePctOrNa(
        toMobileDisplayBasis(ing.nutrients.ca, ing, activeBasis),
        "ca",
        decimalPlaces,
      ),
    },
    {
      id: "p",
      label: "P",
      value: formatMobilePctOrNa(
        toMobileDisplayBasis(ing.nutrients.p, ing, activeBasis),
        "p",
        decimalPlaces,
      ),
    },
    {
      id: "dm",
      label: dmLabel,
      value: formatMobilePctOrNa(ing.dryMatter, "dm", decimalPlaces),
    },
    {
      id: "market",
      label: marketLabel,
      value: formatCurrencyIdr(ing.pricePerKg),
    },
  ] as const;

  return (
    <Card
      highlight={invalidBounds ? "coral" : isSessionModified || hasOverride ? "amber" : "none"}
      className={cn("cv-auto-card p-3.5", !isActive && "opacity-60")}
    >
      {/* Baris 1A: Checkbox + Ikon Kelas Kontekstual + Judul Nama Bahan Penuh (max 2 baris) */}
      <label className="flex min-h-11 min-w-0 cursor-pointer items-start gap-2.5 md:min-h-9">
        <input
          type="checkbox"
          checked={isActive}
          aria-label={`${pickLang(language, "Aktifkan", "Enable")} ${ingName}`}
          onChange={(e) => onUpdateIngredient(ing.id, { isActive: e.target.checked })}
          className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded border-[var(--border-subtle)] accent-[var(--color-primary)]"
        />
        <FeedClassIcon code={feedClass} language={language} className="mt-0.5 h-6 w-6 rounded-lg" />
        <p className="line-clamp-2 min-w-0 flex-1 text-sm leading-snug font-bold text-[var(--text-primary)]">
          {ingName}
        </p>
      </label>

      {/* Baris 1B: Badge Kategori / Basis sejajar dengan tombol Nutrien > di kanan */}
      <div className="mt-2 flex items-center justify-between gap-2 pl-7">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge tone="neutral">{getCategoryLabel(language, ing.category)}</Badge>
          <Badge tone={ing.basis === "as_fed" ? "sky" : "emerald"}>
            {ing.basis === "as_fed" ? "As-Fed" : pickLang(language, "BK", "DM")}
          </Badge>
          {hasOverride && (
            <Badge tone="amber">{pickLang(language, "Harga Custom", "Custom Price")}</Badge>
          )}
          {isSessionModified && (
            <Badge
              tone="amber"
              title={pickLang(
                language,
                "Nilai bahan dimodifikasi sementara untuk sesi ini",
                "Feed values temporarily modified for this session",
              )}
            >
              {pickLang(language, "Sesi", "Session")}
            </Badge>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isSessionModified && onResetIngredientSessionEdit && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onResetIngredientSessionEdit(ing.id)}
              aria-label={pickLang(language, `Reset ke DB ${ingName}`, `Reset to DB ${ingName}`)}
              className={cn(
                "min-h-11 rounded-lg px-2 text-xs text-[var(--status-warning)] md:min-h-8",
                isAntiSlop
                  ? "border border-[var(--status-warning-border)] bg-[var(--status-warning-soft)]"
                  : "neu-pill-btn",
              )}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{pickLang(language, "Reset ke DB", "Reset to DB")}</span>
            </Button>
          )}
          <Button
            variant={isAntiSlop ? "secondary" : "ghost"}
            size="sm"
            onClick={() => onOpenDetail(ing)}
            aria-label={`${pickLang(language, "Edit nutrien", "Edit nutrients")} ${ingName}`}
            className={cn(
              "min-h-11 shrink-0 rounded-lg px-2.5 text-xs md:min-h-8",
              !isAntiSlop && "neu-pill-btn",
            )}
          >
            <span>{pickLang(language, "Nutrien", "Nutrients")}</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Baris 2: Input Harga/kg, Min %, dan Max % selalu aktif & simetris */}
      <div className="mt-3 grid grid-cols-3 items-end gap-2">
        <div>
          <div className="mb-1 flex min-h-6 items-center justify-between gap-1">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
              {pickLang(language, "Harga/kg", "Price/kg")}
            </span>
            {hasOverride && (
              <button
                type="button"
                onClick={() => onResetPriceOverride(ing.id)}
                aria-label={`Reset harga pasar ${ing.name}`}
                className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md text-[var(--status-warning)] hover:bg-[var(--status-warning-soft)] md:min-h-6 md:min-w-6"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          <NumericCellInput
            value={ing.priceOverride ?? ing.pricePerKg}
            treatSingleThousandDot
            fractionDigits={0}
            ariaLabel={`Harga ${ing.name}`}
            onCommit={handlePriceCommit}
          />
        </div>

        <div>
          <span className="mb-1 flex min-h-6 items-center text-[11px] font-semibold text-[var(--text-secondary)]">
            Min %
          </span>
          <NumericCellInput
            value={min}
            min={0}
            max={100}
            fractionDigits={resolveDisplayDigits("%", "min", decimalPlaces, min)}
            invalid={invalidBounds}
            ariaLabel={`Min % ${ing.name}`}
            onCommit={handleMinCommit}
          />
        </div>

        <div>
          <span className="mb-1 flex min-h-6 items-center text-[11px] font-semibold text-[var(--text-secondary)]">
            Max %
          </span>
          <NumericCellInput
            value={max}
            min={0}
            max={100}
            fractionDigits={resolveDisplayDigits("%", "max", decimalPlaces, max)}
            invalid={invalidBounds}
            ariaLabel={`Max % ${ing.name}`}
            onCommit={handleMaxCommit}
          />
        </div>
      </div>

      {invalidBounds && (
        <p className="mt-2 text-xs font-semibold text-[var(--status-danger)]">
          {pickLang(
            language,
            `Nilai Min (${min}%) tidak boleh melebihi Max (${max}%).`,
            `Min (${min}%) cannot exceed Max (${max}%).`,
          )}
        </p>
      )}

      {/* Baris 3: Kisi ringkas seluruh nutrien dasar (PK, EM/TDN, LK, SK, Ca, P, BK & Pasar) */}
      <div
        aria-label={pickLang(language, `Nutrien dasar ${ingName}`, `Basic nutrients ${ingName}`)}
        className={cn(
          "mt-3 grid grid-cols-4 gap-1.5 rounded-xl border border-[var(--border-subtle)] p-2 tabular-nums",
          isAntiSlop ? "bg-[var(--bg-sunken)]" : "bg-[var(--bg-sunken)]/50",
        )}
      >
        {nutrientCells.map((cell) => (
          <div key={cell.id} className="min-w-0 rounded-lg px-1 py-0.5">
            <span className="block truncate text-[10px] font-medium text-[var(--text-muted)]">
              {cell.label}
            </span>
            <span className="block truncate text-[11px] font-bold text-[var(--text-primary)]">
              {cell.value}
            </span>
          </div>
        ))}
      </div>
    </Card>
  );
});

/**
 * Transformasi tabel matriks bahan untuk layar sempit (<768px):
 * - Nama bahan pakan tampil penuh hingga 2 baris (line-clamp-2) tanpa terjepit tombol Nutrien >
 * - Input Harga/kg, Min %, dan Max % selalu aktif permanen dalam grid 3 kolom yang simetris
 * - Menampilkan seluruh nutrien dasar (PK, EM/TDN adaptif spesies, LK, SK, Ca, P, BK & Pasar) dalam kisi 4×2 yang lapang
 */
export const IngredientMobileCards = memo(function IngredientMobileCards({
  ingredients,
  activeSpecies,
  activeBasis,
  decimalPlaces = 0,
  simpleMode = true,
  language,
  sessionModifiedIngredientIds,
  onUpdateIngredient,
  onResetPriceOverride,
  onResetIngredientSessionEdit,
  onOpenDetail,
}: IngredientMobileCardsProps) {
  const isAntiSlop = useOptionalThemeContext()?.uiMode === "profesional";
  const isRuminant = isRuminantSpecies(activeSpecies);
  const isPoultry = isPoultrySpecies(activeSpecies);

  const cpLabel = simpleMode
    ? pickLang(language, "PK", "CP")
    : pickLang(language, "Protein Kasar", "Crude Protein");
  const meLabelShort = simpleMode
    ? pickLang(language, "EM", "ME")
    : pickLang(language, "Energi Met.", "ME");
  const eeLabel = simpleMode ? pickLang(language, "LK", "EE") : pickLang(language, "Lemak", "Fat");
  const cfLabel = simpleMode
    ? pickLang(language, "SK", "CF")
    : pickLang(language, "Serat", "Fiber");
  const dmLabel = pickLang(language, "BK", "DM");
  const marketLabel = pickLang(language, "Pasar", "Market");

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {ingredients.map((ing) => (
        <IngredientMobileCard
          key={ing.id}
          ing={ing}
          isRuminant={isRuminant}
          isPoultry={isPoultry}
          activeBasis={activeBasis}
          decimalPlaces={decimalPlaces}
          isAntiSlop={isAntiSlop}
          isSessionModified={sessionModifiedIngredientIds?.has(ing.id) ?? false}
          language={language}
          cpLabel={cpLabel}
          meLabelShort={meLabelShort}
          eeLabel={eeLabel}
          cfLabel={cfLabel}
          dmLabel={dmLabel}
          marketLabel={marketLabel}
          onUpdateIngredient={onUpdateIngredient}
          onResetPriceOverride={onResetPriceOverride}
          onResetIngredientSessionEdit={onResetIngredientSessionEdit}
          onOpenDetail={onOpenDetail}
        />
      ))}
    </div>
  );
});
