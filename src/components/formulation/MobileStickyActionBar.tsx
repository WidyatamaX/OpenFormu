import { memo, useCallback, useEffect, useRef } from "react";
import { Calculator } from "lucide-react";
import { useLiquidScrollTarget, type LiquidScrollFrame } from "../../hooks/use-liquid-scroll";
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
  const themeCtx = useOptionalThemeContext();
  const uiMode = themeCtx?.uiMode ?? "enhanced";
  const isAntiSlop = uiMode === "profesional";
  const isEnhanced = uiMode === "enhanced";
  const isInstantMode = themeCtx?.motionEngine === "css_native";
  const isResultsStep = activeStep === "results";
  const barRef = useRef<HTMLDivElement | null>(null);

  const handleLiquidScrollFrame = useCallback((frame: LiquidScrollFrame) => {
    const bar = barRef.current;
    if (!bar) return;
    if (frame.active) {
      if (bar.style.willChange !== "transform") {
        bar.style.willChange = "transform";
      }
      const offsetY = Math.max(-2.5, Math.min(2.5, frame.wave * 2));
      bar.style.transform = `translate3d(0, ${offsetY.toFixed(2)}px, 0)`;
    } else {
      if (bar.style.transform !== "") {
        bar.style.transform = "";
      }
      if (bar.style.willChange !== "") {
        bar.style.willChange = "";
      }
    }
  }, []);

  useLiquidScrollTarget(handleLiquidScrollFrame, isEnhanced && !isInstantMode);

  useEffect(() => {
    if (isEnhanced && !isInstantMode) return;
    const bar = barRef.current;
    if (bar) {
      if (bar.style.transform !== "") bar.style.transform = "";
      if (bar.style.willChange !== "") bar.style.willChange = "";
    }
  }, [isEnhanced, isInstantMode]);

  const handleShowResults = () => {
    hapticMedium();
    onShowResults();
  };

  const statusBadge =
    status === "optimal" ? (
      <Badge tone="emerald">{getFormulationStatusLabel(language, "optimal")}</Badge>
    ) : status === "near_feasible" ? (
      <Badge tone="amber">{pickLang(language, "Terdekat", "Closest")}</Badge>
    ) : (
      <Badge tone="rose">{getFormulationStatusLabel(language, status)}</Badge>
    );

  return (
    <div
      ref={barRef}
      data-sticky-bar-mode={
        isEnhanced ? "enhanced-float" : isAntiSlop ? "profesional-dock" : "biasa-dock"
      }
      className={cn(
        "safe-area-sticky-bar fixed z-30 flex items-center justify-between gap-2.5 py-2 md:hidden",
        isEnhanced
          ? "opaque-glass-chrome inset-x-3 rounded-2xl px-3.5"
          : isAntiSlop
            ? "inset-x-0 border-t border-[var(--border-strong)] bg-[var(--bg-surface-elevated)]"
            : "inset-x-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] shadow-[0_-2px_8px_rgba(0,0,0,0.06)]",
      )}
    >
      <div className="landscape-sticky-meta min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[11px] font-semibold text-[var(--text-secondary)]">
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
          className="landscape-sticky-cta min-h-11 max-w-[52%] shrink-0 md:min-h-9"
        >
          <Calculator className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{pickLang(language, "Lihat Hasil", "View Results")}</span>
        </Button>
      )}
    </div>
  );
});
