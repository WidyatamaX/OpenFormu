import { useState } from "react";
import {
  AlertTriangle,
  Check,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  Sparkles,
} from "lucide-react";
import { MOCK_NUTRIENTS } from "../../data/mock-state";
import { pickLang } from "../../i18n";
import {
  generateFormulationPdf,
  generateFormulationXlsx,
  sanitizeFilenameSlug,
  type PdfThemeStyle,
} from "../../storage";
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

interface PdfStyleOption {
  readonly id: PdfThemeStyle;
  readonly nameId: string;
  readonly nameEn: string;
  readonly descId: string;
  readonly descEn: string;
  readonly headerBg: string;
  readonly accentBg: string;
  readonly paperTint: string;
  readonly isLightHeader?: boolean;
}

const PDF_STYLE_OPTIONS: readonly PdfStyleOption[] = [
  {
    id: "executive_slate",
    nameId: "Executive Slate",
    nameEn: "Executive Slate",
    descId: "Kop obsidian gelap dengan aksen garis emas tipis - tegas & berkelas.",
    descEn: "Deep obsidian banner with champagne-gold hairline - sharp & refined.",
    headerBg: "#111827",
    accentBg: "#C8A24A",
    paperTint: "#F8FAFC",
  },
  {
    id: "swiss_minimal",
    nameId: "Swiss Minimalist",
    nameEn: "Swiss Minimalist",
    descId: "Tipografi editorial bersih di atas kertas putih dengan garis grafit halus.",
    descEn: "Clean editorial typography on pure white paper with crisp graphite rules.",
    headerBg: "#FFFFFF",
    accentBg: "#111827",
    paperTint: "#FAFAFA",
    isLightHeader: true,
  },
  {
    id: "botanical_atelier",
    nameId: "Botanical Atelier",
    nameEn: "Botanical Atelier",
    descId: "Hijau zamrud gelap berpadu nuansa gading hangat - khas laboratorium nutrisi.",
    descEn: "Deep forest emerald paired with warm ivory accents - nutrition lab elegance.",
    headerBg: "#0F3D3E",
    accentBg: "#10B981",
    paperTint: "#F7F5EE",
  },
];

/**
 * Dialog Ekspor premium untuk hasil formulasi (3 pilihan gaya PDF siap cetak & Excel 4-Sheet).
 */
export function ExportDialog({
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
  const isAntiSlop = useOptionalThemeContext()?.uiMode === "anti-slop";
  const [pdfTheme, setPdfTheme] = useState<PdfThemeStyle>("executive_slate");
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

  const activeStyleMeta =
    PDF_STYLE_OPTIONS.find((opt) => opt.id === pdfTheme) ?? PDF_STYLE_OPTIONS[0]!;

  const handleDownloadPdfFull = () => {
    try {
      const bytes = generateFormulationPdf({
        recipeName: effectiveTitle,
        mode: "full",
        ingredients,
        nutrientsCatalog,
        requirement,
        result,
        decimalPlaces,
        themeStyle: pdfTheme,
      });
      downloadBinaryFile(bytes, `${slug}-lengkap.pdf`, "application/pdf");
      setNotice({
        tone: "success",
        text: pickLang(
          language,
          `Laporan PDF (${activeStyleMeta.nameId}) ${slug}-lengkap.pdf berhasil diunduh.`,
          `PDF report (${activeStyleMeta.nameEn}) ${slug}-lengkap.pdf downloaded.`,
        ),
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "Gagal membuat PDF Lengkap.",
      });
    }
  };

  const handleDownloadPdfBatch = () => {
    try {
      const bytes = generateFormulationPdf({
        recipeName: effectiveTitle,
        mode: "batch_only",
        ingredients,
        nutrientsCatalog,
        requirement,
        result,
        decimalPlaces,
        themeStyle: pdfTheme,
      });
      downloadBinaryFile(bytes, `${slug}-batch.pdf`, "application/pdf");
      setNotice({
        tone: "success",
        text: pickLang(
          language,
          `Lembar Timbang Gudang (${activeStyleMeta.nameId}) ${slug}-batch.pdf berhasil diunduh.`,
          `Mill Batch Sheet (${activeStyleMeta.nameEn}) ${slug}-batch.pdf downloaded.`,
        ),
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "Gagal membuat PDF Lembar Timbang.",
      });
    }
  };

  const handleDownloadXlsxFull = () => {
    try {
      const bytes = generateFormulationXlsx({
        recipeName: effectiveTitle,
        ingredients,
        nutrientsCatalog,
        requirement,
        result,
        decimalPlaces,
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
        text: err instanceof Error ? err.message : "Gagal membuat file Excel (.xlsx).",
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
        "Pilih gaya dokumen PDF siap cetak yang rapi dan modern, atau unduh workbook Excel lengkap.",
        "Choose a refined print-ready PDF document style, or download the complete Excel workbook.",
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
                  "Mode Toleransi Target - Formula Mendekati Standar",
                  "Flexible Bounds Mode - Closest-Fit Ration",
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

        {/* Pilihan 3 Gaya Desain PDF Premium */}
        <section
          aria-label={pickLang(language, "Pilihan Gaya Desain PDF", "PDF Design Style Options")}
          className="modal-section-card rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[var(--color-primary)]" aria-hidden="true" />
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                {pickLang(language, "Gaya Desain Dokumen PDF (3 Pilihan)", "PDF Design Style (3 Options)")}
              </h3>
            </div>
            <Badge tone="neutral">{activeStyleMeta.nameId}</Badge>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {PDF_STYLE_OPTIONS.map((opt) => {
              const selected = pdfTheme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPdfTheme(opt.id)}
                  aria-pressed={selected}
                  className={cn(
                    "group relative flex cursor-pointer flex-col rounded-xl border p-2.5 text-left transition-[border-color,background-color,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]",
                    !isAntiSlop && "active:scale-[0.98] motion-reduce:transform-none",
                    selected
                      ? "border-[var(--color-primary)] bg-[var(--accent-soft)] ring-1 ring-[var(--color-primary)]/40"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]",
                  )}
                >
                  {/* Mini Paper Layout Preview */}
                  <div
                    aria-hidden="true"
                    className="mb-2 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs"
                  >
                    <div
                      className="flex h-6 items-center justify-between px-2"
                      style={{
                        backgroundColor: opt.headerBg,
                        borderBottom: `2px solid ${opt.accentBg}`,
                      }}
                    >
                      <span
                        className="h-1.5 w-12 rounded-full"
                        style={{
                          backgroundColor: opt.isLightHeader ? "#111827" : "#FFFFFF",
                          opacity: 0.9,
                        }}
                      />
                      <span
                        className="h-1.5 w-4 rounded-full"
                        style={{ backgroundColor: opt.accentBg }}
                      />
                    </div>
                    <div className="space-y-1 p-2" style={{ backgroundColor: opt.paperTint }}>
                      <div className="h-1.5 w-3/4 rounded-full bg-slate-300/80" />
                      <div className="grid grid-cols-3 gap-1 pt-0.5">
                        <div className="h-2 rounded-xs bg-slate-200/90" />
                        <div className="h-2 rounded-xs bg-slate-200/90" />
                        <div className="h-2 rounded-xs bg-slate-200/90" />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11.5px] font-bold text-[var(--text-primary)]">
                      {language === "id" ? opt.nameId : opt.nameEn}
                    </span>
                    {selected && (
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[var(--color-primary)] text-[var(--text-on-primary)]">
                        <Check className="h-2.5 w-2.5" aria-hidden="true" />
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[10px] leading-snug text-[var(--text-secondary)]">
                    {language === "id" ? opt.descId : opt.descEn}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Kartu Aksi Unduh Dokumen */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={isInfeasibleOrEmpty}
            onClick={handleDownloadPdfFull}
            className={cn(
              "group flex min-h-24 cursor-pointer flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 text-left transition-[border-color,background-color,transform] duration-150 hover:border-[var(--color-primary)] hover:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50",
              !isAntiSlop && "hover:-translate-y-0.5 active:scale-[0.99] motion-reduce:transform-none",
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
                  "Komposisi, berat timbang, biaya per kg & batch, profil nutrien, catatan kadar air, dan kolom pengesahan.",
                  "Composition, batch weights, cost breakdown, nutrient profile, moisture field note, and sign-off block.",
                )}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!isOptimal}
            onClick={handleDownloadPdfBatch}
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
              !isAntiSlop && "hover:-translate-y-0.5 active:scale-[0.99] motion-reduce:transform-none",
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
            onClick={handleDownloadXlsxFull}
            className={cn(
              "group flex min-h-20 cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 text-left transition-[border-color,background-color,transform] duration-150 hover:border-emerald-500/70 hover:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-2",
              !isAntiSlop && "hover:-translate-y-0.5 active:scale-[0.99] motion-reduce:transform-none",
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
