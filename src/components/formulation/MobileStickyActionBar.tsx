import { memo } from "react";
import { Calculator } from "lucide-react";
import { getFormulationStatusLabel, pickLang } from "../../i18n";
import { useOptionalThemeContext } from "../../theme";
import type { AppLanguage, FormulationStatus } from "../../types";
import { cn } from "../../utils/cn";
import { hapticMedium } from "../../utils/haptics";
import { formatCurrencyIdr } from "../../utils/locale-number";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";

export interface MobileStickyActionBarProps {
  readonly status: FormulationStatus;
  readonly costPerKg: number | null;
  readonly activeStep: "ingredients" | "targets" | "results";
  readonly language?: AppLanguage;
  readonly isSolving?: boolean;
  readonly onShowResults: () => void;
  /** @deprecated Redundant manual recalculate button was removed; formulation recalculates automatically. */
  readonly onRecalculate?: (() => void) | undefined;
}

/** Bar aksi lengket di mobile tepat di atas Bottom Navigation Bar (safe-area aware). */
export const MobileStickyActionBar = memo(function MobileStickyActionBar({
  status,
  costPerKg,
  activeStep,
  language = "id",
  isSolving = false,
  onShowResults,
}: MobileStickyActionBarProps) {
  const uiMode = useOptionalThemeContext()?.uiMode ?? "enhanced";
  const isAntiSlop = uiMode === "profesional";
  const isEnhanced = uiMode === "enhanced";
  const isResultsStep = activeStep === "results";

  const handleShowResults = () => {
    hapticMedium();
    onShowResults();
  };

  const statusBadge =
    status === "optimal" ? (
      <Badge tone="emerald">Optimal</Badge>
    ) : status === "near_feasible" ? (
      <Badge tone="amber">{pickLang(language, "Terdekat", "Closest")}</Badge>
    ) : (
      <Badge tone="rose">{getFormulationStatusLabel(language, status)}</Badge>
    );

  return (
    <div
      data-sticky-bar-mode={
        isEnhanced ? "enhanced-float" : isAntiSlop ? "profesional-dock" : "biasa-dock"
      }
      className={cn(
        "safe-area-sticky-bar fixed z-30 flex items-center justify-between gap-3 py-2 md:hidden",
        isEnhanced
          ? "inset-x-3 rounded-2xl border border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--bg-surface-elevated)] px-3.5 shadow-[inset_0_1px_0_var(--glass-rim-top,rgba(255,255,255,0.24)),0_8px_24px_-10px_rgba(0,0,0,0.32)]"
          : isAntiSlop
            ? "inset-x-0 border-t border-[var(--border-strong)] bg-[var(--bg-surface-elevated)]"
            : "inset-x-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] shadow-[0_-2px_8px_rgba(0,0,0,0.06)]",
      )}
    >
      <div className="landscape-sticky-meta min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
            {pickLang(language, "Estimasi/kg", "Est./kg")}
          </span>
          {!isResultsStep && statusBadge}
        </div>
        <p className="truncate text-sm font-bold tabular-nums text-[var(--text-primary)]">
          {costPerKg !== null
            ? formatCurrencyIdr(costPerKg)
            : pickLang(language, "Belum layak", "Not feasible")}
        </p>
      </div>

      {isResultsStep ? (
        <div className="flex shrink-0 items-center gap-2">
          {isSolving && (
            <span
              role="status"
              aria-live="polite"
              className="text-[11px] font-semibold text-[var(--text-secondary)]"
            >
              {pickLang(language, "Menghitung…", "Calculating…")}
            </span>
          )}
          {statusBadge}
        </div>
      ) : (
        <Button
          variant="primary"
          size="md"
          onClick={handleShowResults}
          className="landscape-sticky-cta min-h-11 shrink-0 md:min-h-9"
        >
          <Calculator className="h-4 w-4" aria-hidden="true" />
          <span>{pickLang(language, "Lihat Hasil", "View Results")}</span>
        </Button>
      )}
    </div>
  );
});
