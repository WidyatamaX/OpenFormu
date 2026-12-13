import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Columns3, X } from "lucide-react";
import { getNutrientDisplayName, getNutrientFullName, pickLang } from "../../i18n";
import type { AppLanguage, Nutrient, NutrientTier, TableViewTier } from "../../types";
import { cn } from "../../utils/cn";

const TIER_GROUP_LABEL: Record<
  NutrientTier | "custom",
  { readonly id: string; readonly en: string }
> = {
  basic: { id: "Makro & Energi", en: "Macro & Energy" },
  mineral_electrolyte: { id: "Mineral & Elektrolit", en: "Minerals & Electrolytes" },
  amino_acid: { id: "Asam Amino", en: "Amino Acids" },
  fiber_carb: { id: "Serat & BETN", en: "Fiber & NFE" },
  anf_physical: { id: "ANF & Fisik", en: "ANF & Physical" },
  custom: { id: "Nutrien Kustom", en: "Custom Nutrients" },
};

export interface DatabaseColumnControlsProps {
  readonly language: AppLanguage;
  readonly isProfesional: boolean;
  readonly simpleMode: boolean;
  readonly activeTier: TableViewTier;
  readonly candidateNutrients: readonly Nutrient[];
  readonly visibleNutrientsCount: number;
  readonly hasCustomOverrides: boolean;
  readonly isColVisible: (colId: string) => boolean;
  readonly onSelectTier: (tier: TableViewTier) => void;
  readonly onToggleColumn: (colId: string) => void;
  readonly onResetOverrides: () => void;
}

export const DatabaseColumnControls = memo(function DatabaseColumnControls({
  language,
  isProfesional,
  simpleMode,
  activeTier,
  candidateNutrients,
  visibleNutrientsCount,
  hasCustomOverrides,
  isColVisible,
  onSelectTier,
  onToggleColumn,
  onResetOverrides,
}: DatabaseColumnControlsProps) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 767px)").matches
      : false,
  );

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const closePopover = useCallback((options?: { restoreFocus?: boolean }) => {
    setPopoverOpen(false);
    if (options?.restoreFocus) {
      queueMicrotask(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 767px)");
    const syncViewport = () => setIsMobileViewport(mq.matches);
    syncViewport();
    mq.addEventListener?.("change", syncViewport);
    return () => mq.removeEventListener?.("change", syncViewport);
  }, []);

  useEffect(() => {
    if (!popoverOpen) return;

    const getFocusable = (): HTMLElement[] => {
      if (!dialogRef.current) return [];
      const raw = dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      return Array.from(raw);
    };

    const first = getFocusable()[0];
    if (first) {
      first.focus();
    } else {
      dialogRef.current?.focus();
    }

    const handleOutside = (event: MouseEvent) => {
      const targetNode = event.target as Node;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(targetNode) &&
        !(dialogRef.current && dialogRef.current.contains(targetNode))
      ) {
        closePopover();
      }
    };

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        closePopover({ restoreFocus: true });
        return;
      }
      if (event.key === "Tab" && dialogRef.current) {
        const focusables = getFocusable();
        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }
        const firstEl = focusables[0];
        const lastEl = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (event.shiftKey) {
          if (!active || active === firstEl || !dialogRef.current.contains(active)) {
            event.preventDefault();
            lastEl?.focus();
          }
        } else if (!active || active === lastEl || !dialogRef.current.contains(active)) {
          event.preventDefault();
          firstEl?.focus();
        }
      }
    };

    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [popoverOpen, closePopover]);

  const coreToggleItems = useMemo<ReadonlyArray<{ readonly id: string; readonly label: string }>>(
    () => [
      { id: "basis", label: "Basis" },
      { id: "price", label: pickLang(language, "Harga", "Price") },
      { id: "dm", label: pickLang(language, "BK", "DM") },
      { id: "bounds", label: "Min/Max" },
    ],
    [language],
  );

  const groupedNutrients = useMemo(() => {
    const groups = new Map<string, Nutrient[]>();
    for (const nut of candidateNutrients) {
      const key = nut.isCustom ? "custom" : (nut.tier ?? "basic");
      const list = groups.get(key) ?? [];
      list.push(nut);
      groups.set(key, list);
    }
    return Array.from(groups.entries());
  }, [candidateNutrients]);

  const totalColCount = coreToggleItems.length + candidateNutrients.length;
  const visibleColCount =
    coreToggleItems.filter((c) => isColVisible(c.id)).length + visibleNutrientsCount;

  const tierOptions = useMemo(
    () =>
      [
        {
          id: "basic" as const,
          label: pickLang(language, "Dasar", "Basic"),
          hint: pickLang(
            language,
            "Tampilkan nutrien dasar utama (PK, EM, TDN, LK, SK, Ca, P)",
            "Show primary basic nutrients (CP, ME, TDN, EE, CF, Ca, P)",
          ),
        },
        {
          id: "standard" as const,
          label: pickLang(language, "Standar", "Standard"),
          hint: pickLang(
            language,
            "Tampilkan BK %, Min/Max %, NDF, ADF, dan BETN",
            "Show DM %, Min/Max %, NDF, ADF, and NFE",
          ),
        },
        {
          id: "advanced" as const,
          label: pickLang(language, "Lanjutan", "Advanced"),
          hint: pickLang(
            language,
            "Tampilkan seluruh nutrien lanjutan (Asam Amino, Elektrolit, Serat, ANF)",
            "Show all advanced nutrients (Amino Acids, Electrolytes, Fiber, ANF)",
          ),
        },
      ] as const,
    [language],
  );

  const renderPopoverPanel = () => {
    const panel = (
      <div
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        aria-modal={isMobileViewport ? "true" : undefined}
        aria-label={pickLang(
          language,
          "Pilih kolom database yang ditampilkan",
          "Toggle database columns",
        )}
        className={cn(
          "border bg-[var(--bg-surface-elevated)] p-3 text-xs outline-none",
          isProfesional
            ? "border-[var(--border-strong)] shadow-[var(--shadow-neu-elevated)]"
            : "border-[var(--border-subtle)] shadow-[0_14px_34px_-10px_rgba(0,0,0,0.28)]",
          isMobileViewport
            ? "w-full max-w-md rounded-t-2xl pb-[calc(1rem+env(safe-area-inset-bottom))]"
            : "absolute right-0 z-40 mt-1.5 w-72 rounded-xl sm:w-80",
        )}
      >
        <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-1.5">
          <span className="font-bold text-[var(--text-primary)]">
            {pickLang(language, "Atur Kolom Database", "Customize Database Columns")}
          </span>
          <div className="flex items-center gap-1">
            {hasCustomOverrides && (
              <button
                type="button"
                onClick={onResetOverrides}
                className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded px-2 text-[10px] font-semibold text-[var(--status-success)] hover:bg-[var(--status-success-soft)] md:min-h-7 md:min-w-0 md:px-1.5"
              >
                {pickLang(language, "Reset", "Reset")}
              </button>
            )}
            <button
              type="button"
              onClick={() => closePopover({ restoreFocus: true })}
              aria-label={pickLang(language, "Tutup pengatur kolom", "Close column picker")}
              className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-sunken)] hover:text-[var(--text-primary)] md:min-h-7 md:min-w-7"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="custom-scrollbar max-h-64 space-y-2.5 overflow-y-auto overscroll-contain pr-1">
          <div>
            <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
              {pickLang(language, "Inti & Batasan", "Core & Bounds")}
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {coreToggleItems.map((col) => {
                const checked = isColVisible(col.id);
                return (
                  <label
                    key={col.id}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-2 py-1 text-[11px] font-medium text-[var(--text-primary)] select-none md:min-h-0 md:gap-1.5 md:py-0"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleColumn(col.id)}
                      className="h-4 w-4 cursor-pointer rounded border-[var(--border-subtle)] accent-[var(--color-primary)] md:h-3.5 md:w-3.5"
                    />
                    <span>{col.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {groupedNutrients.map(([groupKey, nuts]) => {
            const groupMeta =
              TIER_GROUP_LABEL[groupKey as NutrientTier | "custom"] ?? TIER_GROUP_LABEL.basic;
            return (
              <div key={groupKey} className="border-t border-[var(--border-subtle)] pt-2">
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                  {pickLang(language, groupMeta.id, groupMeta.en)}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {nuts.map((nut) => {
                    const checked = isColVisible(nut.id);
                    const shortLabel = getNutrientDisplayName(nut, language, simpleMode);
                    const fullName = getNutrientFullName(nut, language);
                    return (
                      <label
                        key={nut.id}
                        title={fullName}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-2 py-1 text-[11px] font-medium text-[var(--text-primary)] select-none md:min-h-0 md:gap-1.5 md:py-0"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => onToggleColumn(nut.id)}
                          className="h-4 w-4 cursor-pointer rounded border-[var(--border-subtle)] accent-[var(--color-primary)] md:h-3.5 md:w-3.5"
                        />
                        <span className="truncate">{shortLabel}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );

    if (!isMobileViewport) {
      return panel;
    }

    const mobileOverlay = (
      <div
        className="safe-area-dialog-backdrop fixed inset-0 z-[90] flex items-end justify-center bg-black/55"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            closePopover({ restoreFocus: true });
          }
        }}
      >
        {panel}
      </div>
    );

    return typeof document !== "undefined"
      ? createPortal(mobileOverlay, document.body)
      : mobileOverlay;
  };

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-[11px]",
        isProfesional
          ? "border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
          : "acrylic-subcard",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-[var(--text-secondary)]">
          {pickLang(language, "Tampilan Kolom:", "Column View:")}
        </span>
        <div
          role="group"
          aria-label={pickLang(language, "Tingkat tampilan kolom tabel", "Table column tier")}
          className={cn(
            "inline-flex rounded-xl border border-[var(--border-subtle)] p-0.5",
            isProfesional
              ? "bg-[var(--bg-sunken)]"
              : "border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--bg-sunken)]/70",
          )}
        >
          {tierOptions.map((t) => {
            const active = activeTier === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                title={t.hint}
                onClick={() => onSelectTier(t.id)}
                className={cn(
                  "elastic-size-box relative min-h-11 min-w-11 cursor-pointer rounded-lg px-2.5 py-0.5 text-[11px] font-semibold transition-colors duration-150 md:min-h-0 md:min-w-0",
                  !isProfesional &&
                    "transition-[transform,color] active:scale-[0.97] motion-reduce:transform-none",
                  active
                    ? t.id === "advanced"
                      ? "text-[var(--text-on-primary)]"
                      : isProfesional
                        ? "text-[var(--text-primary)]"
                        : "text-[var(--status-success)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                )}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute inset-0 rounded-lg transition-colors duration-150",
                      t.id === "advanced"
                        ? cn(
                            "bg-[var(--color-primary)]",
                            !isProfesional &&
                              "shadow-[0_2px_10px_-2px_var(--glow-primary-soft,rgba(0,0,0,0.18))]",
                          )
                        : cn(
                            "bg-[var(--bg-surface-elevated)]",
                            isProfesional
                              ? "border border-[var(--border-strong)]"
                              : "glow-pill-emerald border border-[var(--status-success-border)]",
                          ),
                    )}
                  />
                )}
                <span className="relative z-10">{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="relative" ref={popoverRef}>
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={popoverOpen}
          aria-haspopup="dialog"
          onClick={() => {
            if (popoverOpen) {
              closePopover({ restoreFocus: true });
            } else {
              setIsMobileViewport(
                typeof window !== "undefined" &&
                  (window.innerWidth <= 767 ||
                    Boolean(window.matchMedia?.("(max-width: 767px)").matches)),
              );
              setPopoverOpen(true);
            }
          }}
          className={cn(
            "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] md:min-h-0",
            isProfesional
              ? "border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] hover:border-[var(--color-primary)]"
              : "neu-pill-btn",
            popoverOpen && "border-[var(--color-primary)] bg-[var(--bg-surface-elevated)]",
          )}
        >
          <Columns3 className="h-3.5 w-3.5 text-[var(--color-primary)]" aria-hidden="true" />
          <span>
            {pickLang(language, "Kolom", "Columns")} ({visibleColCount}/{totalColCount})
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "h-3 w-3 text-[var(--text-muted)] transition-transform duration-150",
              popoverOpen && "rotate-180",
            )}
          />
        </button>

        {popoverOpen && renderPopoverPanel()}
      </div>
    </div>
  );
});
