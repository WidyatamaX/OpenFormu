import { memo, useMemo, useState } from "react";
import { AlertTriangle, Download, FileSpreadsheet, FileText, Printer } from "lucide-react";
import { MOCK_NUTRIENTS } from "../../data/mock-state";
import { pickLang } from "../../i18n";
import { RATIO_DENOMINATOR_FLOOR } from "../../solver";
import { sanitizeFilenameSlug } from "../../storage/recipeTransfer";
import { useOptionalThemeContext } from "../../theme";
import type {
  AppLanguage,
  FormulationConfig,
  FormulationResult,
  Ingredient,
  Nutrient,
  Requirement,
} from "../../types";
import { cn } from "../../utils/cn";
import { downloadBinaryFile } from "../../utils/download";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { SheetDialog } from "../ui/SheetDialog";

export interface ExportDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly ingredients: readonly Ingredient[];
  readonly nutrientsCatalog?: readonly Nutrient[];
  readonly requirement: Requirement;
  readonly config: FormulationConfig;
  readonly result: FormulationResult;
  readonly recipeName?: string;
  readonly decimalPlaces?: 0 | 1 | 2;
  readonly language?: AppLanguage;
}

/**
 * Dialog Ekspor profesional untuk hasil formulasi (PDF Executive berlogo OpenFormu & Excel 4-Sheet).
 */
export const ExportDialog = memo(function ExportDialog(props: ExportDialogProps) {
  if (!props.open) return null;
  return <ExportDialogBody {...props} />;
});

function ExportDialogBody({
  open,
  onClose,
  ingredients,
  nutrientsCatalog = MOCK_NUTRIENTS,
  requirement,
  config,
  result,
  recipeName,
  decimalPlaces = 0,
  language = "id",
}: ExportDialogProps) {
  const isAntiSlop = useOptionalThemeContext()?.uiMode === "profesional";
  const [notice, setNotice] = useState<{
    readonly tone: "success" | "error";
    readonly text: string;
  } | null>(null);

  const effectiveTitle = (
    recipeName?.trim() ||
    `${requirement.name} (${config.activeBasis === "dry_matter" ? "BK" : "As-Fed"})`
  ).trim();
  const slug = sanitizeFilenameSlug(effectiveTitle);

  const isInfeasibleOrEmpty =
    result.status === "infeasible" || result.status === "error" || result.composition.length === 0;
  const isNearFeasible = result.status === "near_feasible";
  const isOptimal = result.status === "optimal" && result.composition.length > 0;
  const constrainedNutrients = result.nutrients.filter((n) => n.status !== "unconstrained");
  const metNutrientCount = constrainedNutrients.filter((n) => n.status === "met").length;
  const unmetNutrientCount = constrainedNutrients.filter(
    (n) => n.status === "below_min" || n.status === "above_max",
  ).length;
  const unmetRatioCount = useMemo(() => {
    const nutMap = new Map(result.nutrients.map((n) => [n.nutrientId, n.value]));
    let failed = 0;
    for (const ratio of requirement.ratios ?? []) {
      if (ratio.min === undefined && ratio.max === undefined) continue;
      const numVal = nutMap.get(ratio.numerator);
      const denVal = nutMap.get(ratio.denominator);
      if (numVal === undefined || denVal === undefined) continue;
      if (
        !Number.isFinite(numVal) ||
        !Number.isFinite(denVal) ||
        denVal < RATIO_DENOMINATOR_FLOOR - 1e-6 ||
        (ratio.min !== undefined && numVal < ratio.min * denVal - 1e-6) ||
        (ratio.max !== undefined && numVal > ratio.max * denVal + 1e-6)
      ) {
        failed += 1;
      }
    }
    return failed;
  }, [requirement.ratios, result.nutrients]);

  const exportResult = useMemo<FormulationResult>(() => {
    if (
      result.batchSizeKg === undefined ||
      result.batchSizeKg <= 0 ||
      result.batchSizeKg === config.batchSizeKg
    ) {
      return result;
    }
    const unitAsFedCost =
      result.costPerKgAsFed ?? (result.basis === "as_fed" ? result.costPerKg : null);
    const alignedBatchTotalCost =
      unitAsFedCost !== null && unitAsFedCost !== undefined && Number.isFinite(unitAsFedCost)
        ? unitAsFedCost * config.batchSizeKg
        : result.batchTotalCost !== null && result.batchTotalCost !== undefined
          ? (result.batchTotalCost / result.batchSizeKg) * config.batchSizeKg
          : null;
    return {
      ...result,
      batchSizeKg: config.batchSizeKg,
      batchTotalCost: alignedBatchTotalCost,
      composition: result.composition.map((item) => ({
        ...item,
        weightKg: (item.asFedFraction ?? item.fraction) * config.batchSizeKg,
      })),
    };
  }, [result, config.batchSizeKg]);

  const handleDownloadPdfFull = async () => {
    try {
      const { generateFormulationPdf } = await import("../../storage/exportPdf");
      const bytes = generateFormulationPdf({
        recipeName: effectiveTitle,
        mode: "full",
        ingredients,
        nutrientsCatalog,
        requirement,
        result: exportResult,
        decimalPlaces,
        themeStyle: "executive_slate",
        language,
      });
      downloadBinaryFile(bytes, `${slug}-lengkap.pdf`, "application/pdf");
      setNotice({
        tone: "success",
        text: pickLang(
          language,
          `Laporan PDF ${slug}-lengkap.pdf berhasil diunduh.`,
          `PDF report ${slug}-lengkap.pdf downloaded.`,
        ),
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : pickLang(language, "Gagal membuat PDF Lengkap.", "Failed to generate Full PDF."),
      });
    }
  };

  const handleDownloadPdfBatch = async () => {
    try {
      const { generateFormulationPdf } = await import("../../storage/exportPdf");
      const bytes = generateFormulationPdf({
        recipeName: effectiveTitle,
        mode: "batch_only",
        ingredients,
        nutrientsCatalog,
        requirement,
        result: exportResult,
        decimalPlaces,
        themeStyle: "executive_slate",
        language,
      });
      downloadBinaryFile(bytes, `${slug}-batch.pdf`, "application/pdf");
      setNotice({
        tone: "success",
        text: pickLang(
          language,
          `Lembar Timbang Gudang ${slug}-batch.pdf berhasil diunduh.`,
          `Mill Batch Sheet ${slug}-batch.pdf downloaded.`,
        ),
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : pickLang(
                language,
                "Gagal membuat PDF Lembar Timbang.",
                "Failed to generate Mill Batch PDF.",
              ),
      });
    }
  };

  const handleDownloadXlsxFull = async () => {
    try {
      const { generateFormulationXlsx } = await import("../../storage/exportCsvXlsx");
      const bytes = generateFormulationXlsx({
        recipeName: effectiveTitle,
        ingredients,
        nutrientsCatalog,
        requirement,
        result: exportResult,
        decimalPlaces,
        language,
      });
      downloadBinaryFile(
        bytes,
        `${slug}-formulasi-lengkap.xlsx`,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      setNotice({
        tone: "success",
        text: pickLang(
          language,
          `Workbook Excel ${slug}-formulasi-lengkap.xlsx (4 sheet lengkap) berhasil diunduh.`,
          `Excel workbook ${slug}-formulasi-lengkap.xlsx (4 full sheets) downloaded.`,
        ),
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : pickLang(
                language,
                "Gagal membuat file Excel (.xlsx).",
                "Failed to generate Excel (.xlsx) file.",
              ),
      });
    }
  };

  return (
    <SheetDialog
      open={open}
      onClose={() => {
        setNotice(null);
        onClose();
      }}
      title={pickLang(language, "Ekspor Hasil Formulasi", "Export Formulation Report")}
      subtitle={pickLang(
        language,
        "Unduh dokumen PDF Executive berlogo resmi OpenFormu yang siap cetak, atau workbook Excel 4-sheet lengkap.",
        "Download print-ready Executive PDF reports with official OpenFormu letterhead, or the 4-sheet Excel workbook.",
      )}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (typeof window !== "undefined" && typeof window.print === "function") {
                window.print();
              }
            }}
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{pickLang(language, "Cetak Langsung", "Print Page")}</span>
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setNotice(null);
              onClose();
            }}
          >
            {pickLang(language, "Tutup", "Close")}
          </Button>
        </div>
      }
    >
      <div className="selectable-panel space-y-4 text-xs">
        {isOptimal && (unmetNutrientCount > 0 || unmetRatioCount > 0) && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-soft)] p-3 font-medium text-[var(--text-primary)]"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]"
              aria-hidden="true"
            />
            <div>
              <p className="font-bold">
                {pickLang(
                  language,
                  `Catatan Target Nutrien: ${metNutrientCount}/${constrainedNutrients.length} Terpenuhi${unmetRatioCount > 0 ? ` (${unmetRatioCount} Rasio Belum Terpenuhi)` : ""}`,
                  `Nutrient Target Note: ${metNutrientCount}/${constrainedNutrients.length} Met${unmetRatioCount > 0 ? ` (${unmetRatioCount} ${unmetRatioCount === 1 ? "Ratio" : "Ratios"} Unmet)` : ""}`,
                )}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                {pickLang(
                  language,
                  `Status LP Optimal, namun ${unmetNutrientCount} nutrien menyimpang > ±2,5% dari angka target${unmetRatioCount > 0 ? ` dan ${unmetRatioCount} rasio belum terpenuhi` : " (mis. surplus pada batas satu sisi)"}. Periksa Profil Nutrien pada PDF Lengkap sebelum produksi.`,
                  `LP status is Optimal, but ${unmetNutrientCount} nutrient(s) deviate > ±2.5% from target${unmetRatioCount > 0 ? ` and ${unmetRatioCount} ratio(s) are unmet` : " (e.g. one-sided bound surplus)"}. Review the Nutrient Profile in the Full PDF before mixing.`,
                )}
              </p>
            </div>
          </div>
        )}

        {isNearFeasible && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-soft)] p-3 font-medium text-[var(--text-primary)]"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]"
              aria-hidden="true"
            />
            <div>
              <p className="font-bold">
                {pickLang(
                  language,
                  `Mode Toleransi Target - Formula Mendekati Standar${unmetRatioCount > 0 ? ` (${unmetRatioCount} Rasio Belum Terpenuhi)` : ""}`,
                  `Flexible Bounds Mode - Closest-Fit Ration${unmetRatioCount > 0 ? ` (${unmetRatioCount} ${unmetRatioCount === 1 ? "Ratio" : "Ratios"} Unmet)` : ""}`,
                )}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                {pickLang(
                  language,
                  "PDF Lengkap menyertakan penanda kompromi nutrisi, sedangkan PDF Lembar Timbang Gudang dikunci hingga formula mencapai status Optimal penuh.",
                  "Full PDF includes compromise warnings, while Batch-Only PDF is locked until status is fully Optimal.",
                )}
              </p>
            </div>
          </div>
        )}

        {isInfeasibleOrEmpty && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-soft)] p-3 font-medium text-[var(--text-primary)]"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-danger)]"
              aria-hidden="true"
            />
            <div>
              <p className="font-bold">
                {pickLang(
                  language,
                  "Ekspor PDF diblokir (Formula Tidak Ditemukan)",
                  "PDF export blocked (Infeasible / Empty status)",
                )}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                {pickLang(
                  language,
                  "Sesuaikan bahan atau target nutrien hingga formula mencapai status Optimal atau Mendekati Target.",
                  "Adjust ingredients or nutrient bounds until a valid solution is reached.",
                )}
              </p>
            </div>
          </div>
        )}

        {notice && (
          <div
            role={notice.tone === "error" ? "alert" : "status"}
            className={cn(
              "rounded-xl border p-3 font-medium text-[var(--text-primary)]",
              notice.tone === "success"
                ? "border-[var(--status-success-border)] bg-[var(--status-success-soft)]"
                : "border-[var(--status-danger-border)] bg-[var(--status-danger-soft)]",
            )}
          >
            {notice.text}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={isInfeasibleOrEmpty}
            onClick={() => {
              void handleDownloadPdfFull();
            }}
            className={cn(
              "group flex min-h-24 cursor-pointer flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 text-left transition-[border-color,background-color,transform] duration-150 hover:border-[var(--color-primary)] hover:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50",
              !isAntiSlop &&
                "hover:-translate-y-0.5 active:scale-[0.99] motion-reduce:transform-none",
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--accent-soft)] text-[var(--color-primary)]">
                <FileText className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] group-hover:border-[var(--color-primary)]/40 group-hover:text-[var(--color-primary)]">
                <Download className="h-3 w-3" aria-hidden="true" />
                <span>PDF</span>
              </span>
            </div>
            <div className="mt-3">
              <p className="text-[13px] font-bold tracking-tight text-[var(--text-primary)]">
                {pickLang(language, "Laporan Formula Lengkap", "Full Formula Report")}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                {pickLang(
                  language,
                  "Kop resmi berlogo, 4 kartu ringkasan biaya & batch, tabel komposisi, profil nutrien, catatan kadar air, dan kolom pengesahan.",
                  "Official logo letterhead, 4 KPI summary cards, composition table, nutrient profile, moisture field note, and sign-off block.",
                )}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!isOptimal}
            onClick={() => {
              void handleDownloadPdfBatch();
            }}
            title={
              isOptimal
                ? pickLang(
                    language,
                    "Unduh PDF instruksi penimbangan gudang tanpa harga & rahasia nutrisi",
                    "Download warehouse weighing PDF without prices or nutrient secrets",
                  )
                : pickLang(language, "Khusus status Optimal", "Optimal status only")
            }
            className={cn(
              "group flex min-h-24 cursor-pointer flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 text-left transition-[border-color,background-color,transform] duration-150 hover:border-amber-500/70 hover:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50",
              !isAntiSlop &&
                "hover:-translate-y-0.5 active:scale-[0.99] motion-reduce:transform-none",
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-amber-300">
                <Printer className="h-4 w-4" aria-hidden="true" />
              </span>
              <Badge tone="amber">{pickLang(language, "Operator Gudang", "Mill Sheet")}</Badge>
            </div>
            <div className="mt-3">
              <p className="text-[13px] font-bold tracking-tight text-[var(--text-primary)]">
                {pickLang(language, "Lembar Timbang Gudang", "Warehouse Batch Sheet")}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                {isOptimal
                  ? pickLang(
                      language,
                      "Khusus operator adukan: daftar bahan, berat kg, dan kotak centang penimbangan tanpa harga.",
                      "For mixer operators: lists feeds, kg weights, and weighing checkboxes without prices.",
                    )
                  : pickLang(
                      language,
                      "Terkunci - hanya tersedia bila status formulasi Optimal penuh.",
                      "Locked - available only when formulation status is fully Optimal.",
                    )}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={isInfeasibleOrEmpty}
            onClick={() => {
              void handleDownloadXlsxFull();
            }}
            className={cn(
              "group flex min-h-20 cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 text-left transition-[border-color,background-color,transform] duration-150 hover:border-emerald-500/70 hover:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-2",
              !isAntiSlop &&
                "hover:-translate-y-0.5 active:scale-[0.99] motion-reduce:transform-none",
            )}
          >
            <div className="flex items-start gap-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-[13px] font-bold tracking-tight text-[var(--text-primary)]">
                    {pickLang(
                      language,
                      "Workbook Excel (.xlsx) Lengkap",
                      "Complete Excel Workbook (.xlsx)",
                    )}
                  </p>
                  <Badge tone="emerald">4 Sheet</Badge>
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  {pickLang(
                    language,
                    "Komposisi & berat timbang (presisi & bulat), konsumsi harian BK/As-Fed, profil nutrien, Harga Bayangan, dan matriks 25 nutrien.",
                    "Composition & dual weights, daily DM/As-Fed intake, nutrient profile, Shadow Prices, and full 25-nutrient matrix.",
                  )}
                </p>
              </div>
            </div>
            <Download
              className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-colors group-hover:text-emerald-600 dark:group-hover:text-emerald-400"
              aria-hidden="true"
            />
          </button>
        </div>
      </div>
    </SheetDialog>
  );
}
