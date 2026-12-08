import { AlertCircle, AlertTriangle, Unlock } from "lucide-react";
import { formatIisBound, getTierLabel, pickLang, translateConflict } from "../../i18n";
import { useOptionalThemeContext } from "../../theme";
import type { AppLanguage, ConflictDiagnostic, FormulationStatus, IisItem } from "../../types";
import { cn } from "../../utils/cn";
import { formatNumberLocale } from "../../utils/locale-number";
import { Button } from "../ui/Button";

export interface ConflictDiagnosticsBannerProps {
  readonly status: FormulationStatus;
  readonly conflicts: readonly ConflictDiagnostic[];
  readonly messages: readonly string[];
  /** PR-01: subset kendala minimal pemicu infeasibility. */
  readonly iis?: readonly IisItem[] | undefined;
  readonly relaxationPenalty?: number | undefined;
  readonly activeManualLockCount?: number | undefined;
  readonly onClearManualLocks?: (() => void) | undefined;
  readonly language?: AppLanguage;
}

function localizeFallbackMessage(
  language: AppLanguage,
  msg: string,
  kind: "error" | "warning",
): string {
  if (language === "id") return msg;
  if (/mode toleransi target|mendekati/i.test(msg)) {
    return pickLang(
      language,
      msg,
      "Closest-fit ration found under Flexible Bounds (check red nutrient badges).",
    );
  }
  if (/tidak ditemukan|infeasible|kendala|terlalu tinggi/i.test(msg)) {
    return pickLang(language, msg, "No feasible formulation found under current constraints.");
  }
  if (/kesalahan.*solver|tak terduga/i.test(msg)) {
    return pickLang(
      language,
      msg,
      "An unexpected solver error occurred while optimizing the ration.",
    );
  }
  return kind === "error" ? msg : msg;
}

export function ConflictDiagnosticsBanner({
  status,
  conflicts,
  messages,
  iis,
  relaxationPenalty,
  activeManualLockCount = 0,
  onClearManualLocks,
  language = "id",
}: ConflictDiagnosticsBannerProps) {
  const isAntiSlop = useOptionalThemeContext()?.uiMode === "profesional";
  const errors = conflicts.filter((c) => c.severity === "error");
  const warnings = conflicts.filter(
    (c) => c.severity === "warning" && c.code !== "ADVANCE_NULL_DATA",
  );
  const isBlockingFailure = status === "infeasible" || status === "error";

  if (!isBlockingFailure && status !== "near_feasible" && warnings.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2.5">
      {(isBlockingFailure || errors.length > 0) && (
        <div
          role="alert"
          className={cn(
            "border border-[var(--status-danger-border)] bg-[var(--status-danger-soft)] p-3.5 text-xs text-[var(--text-primary)]",
            isAntiSlop ? "rounded-lg" : "glass-card glass-card-coral rounded-2xl",
          )}
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-danger)]"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="font-bold text-[var(--status-danger)]">
                {status === "error"
                  ? pickLang(
                      language,
                      "Kesalahan Solver: Optimasi Gagal Dijalankan",
                      "Solver Error: Optimization Failed",
                    )
                  : pickLang(
                      language,
                      isAntiSlop
                        ? "Formula Tidak Ditemukan (Target Terlalu Ketat): Kendala Konflik Terdeteksi"
                        : "Formula Tidak Ditemukan (Target Terlalu Ketat) - Kendala Konflik Terdeteksi",
                      isAntiSlop
                        ? "Infeasible Formulation: Conflicting Constraints Detected"
                        : "Infeasible Formulation - Conflicting Constraints Detected",
                    )}
              </p>
              <ul className="list-disc space-y-1 pl-4">
                {errors.map((err, i) => {
                  const localized = translateConflict(language, err);
                  return (
                    <li key={`${err.code}-${i}`}>
                      <span>{localized.message}</span>
                      {localized.suggestion && (
                        <span className="block text-[11px] text-[var(--text-secondary)]">
                          {pickLang(language, "Saran", "Tip")}: {localized.suggestion}
                        </span>
                      )}
                    </li>
                  );
                })}
                {errors.length === 0 &&
                  messages.map((msg, i) => (
                    <li key={`msg-${i}`}>{localizeFallbackMessage(language, msg, "error")}</li>
                  ))}
                {errors.length === 0 && messages.length === 0 && status === "error" && (
                  <li key="default-error">
                    {pickLang(
                      language,
                      "Terjadi kendala teknis saat memproses model LP. Coba muat ulang atau periksa nilai bahan.",
                      "A technical error occurred while running the LP solver. Retry or check ingredient values.",
                    )}
                  </li>
                )}
                {iis && iis.length > 0 && (
                  <li key="iis-list">
                    <span className="mt-1 block text-[10px] font-semibold text-[var(--status-danger)]">
                      {pickLang(language, "IIS minimal (Chinneck)", "Minimal IIS (Chinneck)")}:{" "}
                      {iis
                        .map(
                          (it) =>
                            `${it.kind}:${it.targetId} ${formatIisBound(language, it.bound)}${it.tier ? ` [${getTierLabel(language, it.tier)}]` : ""}`,
                        )
                        .join(" · ")}
                    </span>
                  </li>
                )}
              </ul>
              {isBlockingFailure && activeManualLockCount > 0 && onClearManualLocks && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--status-danger-border)]/70 bg-[var(--bg-surface-elevated)] px-2.5 py-2">
                  <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                    {pickLang(
                      language,
                      `Terdapat ${activeManualLockCount} kunci simulasi What-If aktif yang mungkin memicu konflik.`,
                      `${activeManualLockCount} active What-If lock(s) may be causing this conflict.`,
                    )}
                  </span>
                  <Button variant="secondary" size="sm" onClick={onClearManualLocks}>
                    <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {pickLang(language, "Reset Semua Kunci What-If", "Clear All What-If Locks")}
                    </span>
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {(status === "near_feasible" || warnings.length > 0) && !isBlockingFailure && (
        <div
          role="status"
          className={cn(
            "border border-[var(--status-warning-border)] bg-[var(--status-warning-soft)] p-3.5 text-xs text-[var(--text-primary)]",
            isAntiSlop ? "rounded-lg" : "glass-card glass-card-amber rounded-2xl",
          )}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" />
            <div className="space-y-1">
              <p className="font-bold text-[var(--status-warning)]">
                {status === "near_feasible"
                  ? pickLang(
                      language,
                      "Mendekati Target (Toleransi Batas Aktif)",
                      "Closest Fit (Flexible Bounds Active)",
                    )
                  : pickLang(language, "Peringatan Batasan Formulasi", "Formulation Warnings")}
                {status === "near_feasible" &&
                  relaxationPenalty !== undefined &&
                  relaxationPenalty > 0 && (
                    <span className="ml-2 text-[10px] font-medium text-[var(--text-secondary)]">
                      ({pickLang(language, "Penalti", "Penalty")}:{" "}
                      {formatNumberLocale(relaxationPenalty, 1)})
                    </span>
                  )}
              </p>
              <ul className="list-disc space-y-1 pl-4">
                {warnings.map((w, i) => {
                  const localized = translateConflict(language, w);
                  return (
                    <li key={`${w.code}-${i}`}>
                      <span>{localized.message}</span>
                      {localized.suggestion && (
                        <span className="block text-[11px] text-[var(--text-secondary)]">
                          {pickLang(language, "Saran", "Tip")}: {localized.suggestion}
                        </span>
                      )}
                    </li>
                  );
                })}
                {warnings.length === 0 &&
                  messages.map((m, i) => (
                    <li key={`warn-m-${i}`}>{localizeFallbackMessage(language, m, "warning")}</li>
                  ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
