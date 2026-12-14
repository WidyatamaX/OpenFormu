import { memo, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Gauge,
  RotateCcw,
  Scale,
  Sliders,
} from "lucide-react";
import { getNutrientFullName, pickLang } from "../../i18n";
import { useOptionalThemeContext } from "../../theme";
import type {
  AppLanguage,
  EnzymeConfig,
  FormulationConfig,
  Nutrient,
  NutrientId,
  RubberBandStrength,
} from "../../types";
import { cn } from "../../utils/cn";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { SheetDialog } from "../ui/SheetDialog";
import { Switch } from "../ui/Switch";
import { ThemedSelect } from "../ui/ThemedSelect";
import { NumericCellInput } from "./NumericCellInput";

export type PrecisionFocusSection = "fractional" | "stochastic" | "enzyme";

export interface PrecisionEngineDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly config: FormulationConfig;
  readonly allNutrients: readonly Nutrient[];
  readonly stochasticIterations?: number | undefined;
  readonly language: AppLanguage;
  readonly focusSection?: PrecisionFocusSection | null | undefined;
  readonly onClearFocus?: (() => void) | undefined;
  readonly hasRumenEvaluation?: boolean | undefined;
  readonly onJumpToRumenEvaluator?: (() => void) | undefined;
  readonly onUpdatePrecision: (patch: {
    readonly fractionalObjective?: FormulationConfig["fractionalObjective"] | null;
    readonly enableStochasticSlp?: boolean;
    readonly stochasticMaxIter?: number;
    readonly stochasticDamping?: number;
    readonly stochasticTolerance?: number;
    readonly enzymes?: FormulationConfig["enzymes"] | null;
    readonly enzymeSubAdditiveCap?: number | null;
    readonly rubberBandStrength?: RubberBandStrength;
  }) => void;
}

const ENZYME_PRESETS: ReadonlyArray<{
  readonly id: string;
  readonly type: EnzymeConfig["type"];
  readonly labelId: string;
  readonly labelEn: string;
  readonly matrix: Readonly<Record<NutrientId, number>>;
  readonly substrateNutrientId?: NutrientId;
}> = [
  {
    id: "preset-phytase",
    type: "phytase",
    labelId: "Fitase (AvP +0,12% · Ca +0,10%)",
    labelEn: "Phytase (AvP +0.12% · Ca +0.10%)",
    matrix: { avp: 0.12, ca: 0.1 },
    substrateNutrientId: "phytate_p",
  },
  {
    id: "preset-xylanase",
    type: "xylanase",
    labelId: "Xilanase (ME Unggas +80 kcal/kg)",
    labelEn: "Xylanase (Poultry ME +80 kcal/kg)",
    matrix: { me_poultry: 80, tdn: 1.5 },
    substrateNutrientId: "ndf",
  },
  {
    id: "preset-protease",
    type: "protease",
    labelId: "Protease (PK +0,80% · SID Lys +0,04%)",
    labelEn: "Protease (CP +0.80% · SID Lys +0.04%)",
    matrix: { cp: 0.8, sid_lys: 0.04, lys: 0.04 },
    substrateNutrientId: "cp",
  },
];

interface PrecisionGuideParam {
  readonly name: string;
  readonly desc: string;
}

interface PrecisionGuideProps {
  readonly language: AppLanguage;
  readonly isAntiSlop: boolean;
  readonly moduleTitle: string;
  readonly purpose: string;
  readonly fieldProblem: string;
  readonly params: readonly PrecisionGuideParam[];
}

function PrecisionPracticalGuide({
  language,
  isAntiSlop,
  moduleTitle,
  purpose,
  fieldProblem,
  params,
}: PrecisionGuideProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="mt-2.5 border-t border-[var(--border-subtle)] pt-2">
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={`${pickLang(language, "Panduan Praktis", "Practical Guide")}: ${moduleTitle}`}
        onClick={() => setExpanded((prev) => !prev)}
        className={cn(
          "flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] font-semibold transition-colors md:min-h-7",
          isAntiSlop
            ? "border border-[var(--border-subtle)] bg-[var(--bg-sunken)] text-[var(--text-primary)] hover:border-[var(--color-primary)]"
            : "bg-[var(--bg-sunken)]/70 text-[var(--text-primary)] hover:bg-[var(--bg-sunken)]",
        )}
      >
        <span className="inline-flex items-center gap-1.5">
          <BookOpen className="h-3.5 w-3.5 text-[var(--color-primary)]" aria-hidden="true" />
          <span>{pickLang(language, "Panduan Praktis", "Practical Guide")}</span>
        </span>
        {expanded ? (
          <ChevronUp
            className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
            aria-hidden="true"
          />
        ) : (
          <ChevronDown
            className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
            aria-hidden="true"
          />
        )}
      </button>

      {expanded && (
        <div
          className={cn(
            "mt-2 space-y-2 rounded-xl border p-2.5 text-[11px] leading-relaxed",
            isAntiSlop
              ? "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
              : "border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--bg-sunken)]/50",
          )}
        >
          <div>
            <p className="font-bold text-[var(--text-primary)]">
              {pickLang(language, "1. Fungsinya", "1. What It Does")}
            </p>
            <p className="mt-0.5 text-[var(--text-secondary)]">{purpose}</p>
          </div>

          <div>
            <p className="font-bold text-[var(--text-primary)]">
              {pickLang(
                language,
                "2. Masalah Lapangan, Kapan Dipakai & Contoh",
                "2. Field Problem, When to Enable & Example",
              )}
            </p>
            <p className="mt-0.5 text-[var(--text-secondary)]">{fieldProblem}</p>
          </div>

          <div>
            <p className="font-bold text-[var(--text-primary)]">
              {pickLang(language, "3. Arti Setiap Pengaturan", "3. Parameter Guide")}
            </p>
            <ul className="mt-1 space-y-1 text-[var(--text-secondary)]">
              {params.map((item) => (
                <li key={item.name} className="leading-snug">
                  <span className="font-semibold text-[var(--text-primary)]">{item.name}: </span>
                  <span>{item.desc}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

export const PrecisionEngineDialog = memo(function PrecisionEngineDialog(
  props: PrecisionEngineDialogProps,
) {
  if (!props.open) return null;
  return <PrecisionEngineDialogBody {...props} />;
});

function PrecisionEngineDialogBody({
  open,
  onClose,
  config,
  allNutrients,
  stochasticIterations,
  language,
  focusSection = null,
  onClearFocus,
  hasRumenEvaluation = false,
  onJumpToRumenEvaluator,
  onUpdatePrecision,
}: PrecisionEngineDialogProps) {
  const isAntiSlop = useOptionalThemeContext()?.uiMode === "profesional";
  const activeEnzymes = config.enzymes ?? [];
  const capPsi = config.enzymeSubAdditiveCap ?? 1;
  const rubberBandStrength: RubberBandStrength = config.rubberBandStrength ?? "balanced";
  const rubberBandBypassReason =
    config.fractionalObjective !== undefined
      ? pickLang(
          language,
          "Dijeda otomatis saat Optimasi Biaya per Nutrien aktif.",
          "Auto-paused while Cost-per-Nutrient fractional optimization is active.",
        )
      : config.optimizationMode === 5
        ? pickLang(
            language,
            "Dijeda otomatis pada Mode 5 (Chebyshev Minimax).",
            "Auto-paused in Mode 5 (Chebyshev Minimax).",
          )
        : config.targetInputMode === "single"
          ? pickLang(
              language,
              "Dijeda otomatis pada Mode Target 1 Angka agar tidak berkonflik dengan kotak hijau ±2,5% dan prioritas P1–P5.",
              "Auto-paused in Single-Target mode to avoid conflicting with the ±2.5% green box and P1–P5 priorities.",
            )
          : null;
  const isRubberBandBypassed = rubberBandStrength !== "off" && rubberBandBypassReason !== null;
  const isRubberBandSingleTargetActive = false;
  const fractionalRef = useRef<HTMLDivElement | null>(null);
  const stochasticRef = useRef<HTMLDivElement | null>(null);
  const enzymeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || !focusSection) return;
    const targetRef =
      focusSection === "fractional"
        ? fractionalRef
        : focusSection === "stochastic"
          ? stochasticRef
          : enzymeRef;
    const node = targetRef.current;
    if (!node) return;
    const timer = window.setTimeout(() => {
      node.scrollIntoView?.({ behavior: "smooth", block: "center" });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open, focusSection]);

  const dismissSpotlightIfMatched = (section: PrecisionFocusSection) => {
    if (focusSection === section) {
      onClearFocus?.();
    }
  };

  const toggleEnzymePreset = (preset: (typeof ENZYME_PRESETS)[number]) => {
    const exists = activeEnzymes.some((e) => e.id === preset.id);
    const next = exists
      ? activeEnzymes.filter((e) => e.id !== preset.id)
      : [
          ...activeEnzymes,
          {
            id: preset.id,
            type: preset.type,
            basis: config.activeBasis,
            matrix: preset.matrix,
            thermalRetention: 0.85,
            inclusionFraction: 1,
            ...(preset.substrateNutrientId
              ? { substrateNutrientId: preset.substrateNutrientId }
              : {}),
          },
        ];
    onUpdatePrecision({ enzymes: next });
  };

  const updateEnzymeRetention = (id: string, thermalRetention: number) => {
    const clamped = Math.min(1, Math.max(0, thermalRetention));
    onUpdatePrecision({
      enzymes: activeEnzymes.map((e) => (e.id === id ? { ...e, thermalRetention: clamped } : e)),
    });
  };

  return (
    <SheetDialog
      open={open}
      onClose={onClose}
      title={pickLang(
        language,
        "Pengaturan Presisi LP (Lanjutan)",
        "Precision LP Settings (Advanced)",
      )}
      subtitle={pickLang(
        language,
        "4 modul presisi lanjutan: Keseimbangan Nutrien (Rubber Band), Sasaran Objektif Fraksional, Formulasi Stokastik SLP, dan Matriks Multi-Enzim Sub-Aditif.",
        "4 advanced precision modules: Nutrient Balance (Rubber Band), Fractional Objective Target, Stochastic SLP Formulation, and Sub-Additive Multi-Enzyme Matrix.",
      )}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              onUpdatePrecision({
                fractionalObjective: null,
                enableStochasticSlp: false,
                enzymes: null,
                enzymeSubAdditiveCap: null,
                rubberBandStrength: "balanced",
              })
            }
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{pickLang(language, "Reset Modul Presisi", "Reset Precision Modules")}</span>
          </Button>
          <Button variant="primary" size="md" onClick={onClose}>
            {pickLang(language, "Selesai", "Done")}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        {/* Rubber Band: Soft-Target Deviation Penalty */}
        <div
          data-precision-section="rubber-band"
          className={cn("modal-section-card p-3.5", isAntiSlop ? "rounded-xl" : "rounded-2xl")}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-[var(--color-primary)]" aria-hidden="true" />
              <h3 className="font-bold text-[var(--text-primary)]">
                {pickLang(
                  language,
                  "Keseimbangan Nutrien (Rubber Band)",
                  "Nutrient Balance Pull (Rubber Band)",
                )}
              </h3>
            </div>
            <Badge
              tone={
                rubberBandStrength === "off"
                  ? "neutral"
                  : isRubberBandBypassed
                    ? "amber"
                    : "emerald"
              }
            >
              {rubberBandStrength === "off"
                ? pickLang(language, "Mati (Biaya Murni)", "Off (Pure Cost)")
                : isRubberBandBypassed
                  ? pickLang(language, "Dijeda Otomatis", "Auto-Paused")
                  : rubberBandStrength === "gentle"
                    ? pickLang(language, "Halus", "Gentle")
                    : pickLang(language, "Seimbang", "Balanced")}
            </Badge>
          </div>
          <p className="mb-2.5 text-[11px] text-[var(--text-secondary)]">
            {pickLang(
              language,
              "Mencegah hasil nutrien melenceng ekstrem (mis. PK terlalu tinggi di atas Min atau SK terlalu rendah di bawah Max) tanpa mengubah batas keras atau biaya riil pakan.",
              "Prevents extreme nutrient drift (such as excess CP above Min or collapsed CF below Max) without altering hard bounds or reported feed cost.",
            )}
          </p>
          <ThemedSelect
            ariaLabel={pickLang(
              language,
              "Kekuatan tarikan keseimbangan nutrien",
              "Nutrient balance rubber band strength",
            )}
            modalTitle={pickLang(
              language,
              "Pilih Kekuatan Tarikan Keseimbangan Nutrien",
              "Select Nutrient Balance Pull Strength",
            )}
            value={rubberBandStrength}
            language={language}
            popoverMinWidthPx={260}
            onChange={(val) => {
              if (val === "off" || val === "gentle" || val === "balanced") {
                onUpdatePrecision({ rubberBandStrength: val });
              }
            }}
            options={[
              {
                value: "balanced",
                label: pickLang(language, "Seimbang (Bawaan)", "Balanced (Default)"),
                subtitle: pickLang(
                  language,
                  "Tarikan elastis terkalibrasi harga pakan agar profil gizi tetap natural",
                  "Price-calibrated elastic pull to keep nutrient profiles natural",
                ),
              },
              {
                value: "gentle",
                label: pickLang(language, "Halus", "Gentle"),
                subtitle: pickLang(
                  language,
                  "Tarikan lebih ringan, memberi prioritas ekstra pada penghematan harga",
                  "Lighter pull giving extra priority to raw cost savings",
                ),
              },
              {
                value: "off",
                label: pickLang(language, "Mati (Off)", "Off"),
                subtitle: pickLang(
                  language,
                  "Biaya paling murah murni tanpa penalti deviasi lunak",
                  "Pure least-cost without soft deviation penalties",
                ),
              },
            ]}
          />
          {isRubberBandBypassed && rubberBandBypassReason && (
            <p role="status" className="mt-2 text-[11px] font-medium text-[var(--status-warning)]">
              {rubberBandBypassReason}
            </p>
          )}
          {isRubberBandSingleTargetActive && (
            <p role="status" className="mt-2 text-[11px] font-medium text-[var(--status-info)]">
              {pickLang(
                language,
                "Aktif dengan redaman halus bersama pendekatan Mode Target 1 Angka (SK memakai zona band khusus spesies).",
                "Active with gentle damping alongside Single-Target balancing (CF uses the species-specific fiber band).",
              )}
            </p>
          )}
          <PrecisionPracticalGuide
            language={language}
            isAntiSlop={isAntiSlop}
            moduleTitle={pickLang(
              language,
              "Keseimbangan Nutrien (Rubber Band)",
              "Nutrient Balance Pull (Rubber Band)",
            )}
            purpose={pickLang(
              language,
              "Menarik perlahan hasil nutrien supaya tidak terlalu jauh melampaui batas Min atau anjlok terlalu rendah di bawah batas Max, tanpa mengubah batas wajib ataupun mencemari harga riil pakan.",
              "Gently pulls achieved nutrients away from extreme overshoots above Min or drops far below Max, without altering hard bounds or inflating reported feed cost.",
            )}
            fieldProblem={pickLang(
              language,
              "Masalah di pabrik/kandang: pada LP harga termurah murni, saat harga bahan protein turun, PK broiler starter bisa melonjak menjadi 25-26% padahal target Min 21%, atau Serat Kasar (SK) turun ke 1,5% di bawah batas Maks 5% sehingga kotoran basah dan pencernaan terganggu. Aktifkan 'Seimbang' untuk racikan harian; matikan hanya jika Anda memang mencari harga paling murah absolut tanpa memedulikan kelebihan nutrien.",
              "Field problem: in pure least-cost LP, cheap protein meals can push starter CP to 25-26% against a 21% Min, or let Crude Fiber drop to 1.5% under a 5% Max causing wet litter. Keep 'Balanced' active for daily rations; choose 'Off' only when testing raw minimum-cost bounds.",
            )}
            params={[
              {
                name: pickLang(language, "Seimbang (Bawaan)", "Balanced (Default)"),
                desc: pickLang(
                  language,
                  "Tarikan elastis standar yang menjaga profil gizi tetap wajar dan proporsional terhadap harga bahan.",
                  "Standard price-calibrated elastic pull keeping nutrient profiles balanced and realistic.",
                ),
              },
              {
                name: pickLang(language, "Halus", "Gentle"),
                desc: pickLang(
                  language,
                  "Tarikan lebih ringan sehingga solver lebih leluasa menekan biaya bahan saat margin harga ketat.",
                  "Lighter pull giving extra priority to feed cost savings while still curbing extreme drift.",
                ),
              },
              {
                name: pickLang(language, "Mati (Off)", "Off"),
                desc: pickLang(
                  language,
                  "Mematikan tarikan lunak sepenuhnya (biaya termurah murni).",
                  "Disables soft deviation penalties completely (pure least-cost).",
                ),
              },
              {
                name: pickLang(language, "Jeda Otomatis", "Auto-Pause"),
                desc: pickLang(
                  language,
                  "Dijeda otomatis saat Mode Target 1 Angka, Sasaran Objektif Fraksional, atau Mode 5 (Minimax) aktif karena ketiganya sudah mengendalikan kedekatan target secara langsung.",
                  "Automatically pauses when Single-Target mode, Fractional Objective, or Mode 5 (Minimax) is active because those modes already control target proximity directly.",
                ),
              },
            ]}
          />
        </div>

        {/* PR-03: Fractional LP Objective */}
        <div
          ref={fractionalRef}
          data-precision-section="fractional"
          onPointerDown={() => dismissSpotlightIfMatched("fractional")}
          onKeyDown={() => dismissSpotlightIfMatched("fractional")}
          className={cn(
            "modal-section-card p-3.5",
            isAntiSlop ? "rounded-xl" : "rounded-2xl",
            focusSection === "fractional" &&
              (isAntiSlop
                ? "ring-2 ring-[var(--color-primary)]"
                : "feature-spotlight-glow ring-2 ring-[var(--color-accent)]"),
          )}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4 text-[var(--status-info)]" />
              <h3 className="font-bold text-[var(--text-primary)]">
                {pickLang(
                  language,
                  "Sasaran Objektif Fraksional (Biaya / Nutrien)",
                  "Fractional Objective (Cost / Nutrient)",
                )}
              </h3>
            </div>
            <Badge tone={config.fractionalObjective ? "emerald" : "neutral"}>
              {config.fractionalObjective
                ? pickLang(language, "Aktif", "Active")
                : pickLang(language, "Standar Rp/kg", "Standard Cost/kg")}
            </Badge>
          </div>
          <p className="mb-2.5 text-[11px] text-[var(--text-secondary)]">
            {pickLang(
              language,
              "Minimalkan biaya per unit energi atau asam amino (Rp/Mcal atau Rp/% nutrien) melalui iterasi Dinkelbach dengan pelindung penyebut 0/0.",
              "Minimize cost per unit of energy or amino acid using Dinkelbach iterations with 0/0 denominator protection.",
            )}
          </p>
          <ThemedSelect
            ariaLabel={pickLang(
              language,
              "Sasaran objektif formulasi",
              "Formulation objective target",
            )}
            modalTitle={pickLang(
              language,
              "Pilih Sasaran Objektif Formulasi",
              "Select Formulation Objective",
            )}
            searchPlaceholder={pickLang(
              language,
              "Cari nutrien sasaran…",
              "Search target nutrient…",
            )}
            searchable
            value={config.fractionalObjective?.nutrientId ?? ""}
            language={language}
            popoverMinWidthPx={300}
            onChange={(val) => {
              onUpdatePrecision({
                fractionalObjective: val ? { mode: "cost_per_nutrient", nutrientId: val } : null,
              });
            }}
            options={[
              {
                value: "",
                label: pickLang(
                  language,
                  "Least-Cost Standar (Biaya / kg pakan)",
                  "Standard Least-Cost (Cost / kg feed)",
                ),
              },
              ...allNutrients.map((nut) => ({
                value: nut.id,
                label: `${pickLang(language, "Biaya /", "Cost /")} ${getNutrientFullName(nut, language)} (${nut.unit})`,
                group: pickLang(language, "Biaya per Unit Nutrien", "Cost per Nutrient Unit"),
              })),
            ]}
          />
          <PrecisionPracticalGuide
            language={language}
            isAntiSlop={isAntiSlop}
            moduleTitle={pickLang(
              language,
              "Sasaran Objektif Fraksional (Biaya / Nutrien)",
              "Fractional Objective (Cost / Nutrient)",
            )}
            purpose={pickLang(
              language,
              "Mengubah tujuan solver dari sekadar mencari harga termurah per kg pakan menjadi mencari biaya termurah per unit energi atau asam amino yang benar-benar dimanfaatkan ternak.",
              "Shifts solver focus from lowest cost per kg of feed to lowest cost per unit of energy or amino acid delivered to the animal.",
            )}
            fieldProblem={pickLang(
              language,
              "Masalah lapangan: pakan Rp 6.200/kg dengan EM 2.900 kkal/kg berarti Rp 2,14 per kkal, sedangkan pakan Rp 6.500/kg dengan EM 3.150 kkal/kg hanya Rp 2,06 per kkal (lebih efisien untuk FCR dan biaya daging/telur). Aktifkan saat harga minyak, jagung, atau asam amino sintetis berfluktuasi dan Anda ingin memaksimalkan efisiensi biaya per unit nutrisi.",
              "Field problem: a Rp 6,200/kg diet at 2,900 kcal/kg ME costs Rp 2.14 per kcal, whereas a Rp 6,500/kg diet at 3,150 kcal/kg costs only Rp 2.06 per kcal (better FCR and cost per kg gain). Enable when energy or amino acid density drives farm profitability.",
            )}
            params={[
              {
                name: pickLang(
                  language,
                  "Least-Cost Standar (Biaya / kg pakan)",
                  "Standard Least-Cost (Cost / kg feed)",
                ),
                desc: pickLang(
                  language,
                  "Mode normal yang meminimalkan total harga campuran per kilogram pakan.",
                  "Default mode minimizing total feed price per kilogram of mix.",
                ),
              },
              {
                name: pickLang(
                  language,
                  "Biaya / Unit Energi atau Asam Amino",
                  "Cost / Energy or Amino Acid Unit",
                ),
                desc: pickLang(
                  language,
                  "Meminimalkan rasio Rp per satuan nutrien terpilih (mis. Biaya / EM Unggas atau Biaya / SID Lys) agar setiap rupiah menghasilkan kepadatan nutrisi tertinggi dalam batas Min/Max.",
                  "Minimizes cost per unit of the chosen nutrient (such as Cost / Poultry ME or Cost / SID Lys) while respecting all Min/Max bounds.",
                ),
              },
            ]}
          />
        </div>

        {/* PR-04: Stochastic SLP */}
        <div
          ref={stochasticRef}
          data-precision-section="stochastic"
          onPointerDown={() => dismissSpotlightIfMatched("stochastic")}
          onKeyDown={() => dismissSpotlightIfMatched("stochastic")}
          className={cn(
            "modal-section-card p-3.5",
            isAntiSlop ? "rounded-xl" : "rounded-2xl",
            focusSection === "stochastic" &&
              (isAntiSlop
                ? "ring-2 ring-[var(--color-primary)]"
                : "feature-spotlight-glow ring-2 ring-[var(--color-accent)]"),
          )}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-[var(--status-warning)]" />
              <h3 className="font-bold text-[var(--text-primary)]">
                {pickLang(
                  language,
                  "Formulasi Stokastik & Margin Keamanan",
                  "Stochastic Formulation & Safety Margins",
                )}
              </h3>
            </div>
            <Switch
              checked={config.enableStochasticSlp === true}
              onCheckedChange={(checked) => onUpdatePrecision({ enableStochasticSlp: checked })}
              label={pickLang(
                language,
                "Aktifkan formulasi stokastik SLP",
                "Enable stochastic SLP formulation",
              )}
            />
          </div>
          <p className="mb-2.5 text-[11px] text-[var(--text-secondary)]">
            {pickLang(
              language,
              "Memperhitungkan simpangan baku nutrien bahan (σ di Detail Bahan) dan varians kebutuhan ternak (di panel Target Nutrien).",
              "Accounts for ingredient nutrient std-dev (σ in Ingredient Detail) and requirement variance (in Nutrient Targets).",
            )}
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="stochastic-max-iter"
                className="mb-1 block text-[11px] font-semibold text-[var(--text-primary)]"
              >
                {pickLang(language, "Maks Iterasi SLP", "Max SLP Iterations")}
              </label>
              <NumericCellInput
                id="stochastic-max-iter"
                ariaLabel={pickLang(language, "Maks Iterasi SLP", "Max SLP Iterations")}
                min={1}
                max={40}
                fractionDigits={0}
                fallbackOnEmpty={config.stochasticMaxIter ?? 12}
                commitOnChange
                value={config.stochasticMaxIter ?? 12}
                disabled={config.enableStochasticSlp !== true}
                onCommit={(val) =>
                  onUpdatePrecision({
                    stochasticMaxIter: Math.max(1, Math.min(40, Math.round(val ?? 12))),
                  })
                }
              />
            </div>
            <div>
              <label
                htmlFor="stochastic-damping"
                className="mb-1 block text-[11px] font-semibold text-[var(--text-primary)]"
              >
                {pickLang(language, "Redaman α (0,1-1,0)", "Damping α (0.1-1.0)")}
              </label>
              <NumericCellInput
                id="stochastic-damping"
                ariaLabel={pickLang(language, "Redaman α (0,1-1,0)", "Damping α (0.1-1.0)")}
                min={0.1}
                max={1}
                fractionDigits={2}
                fallbackOnEmpty={config.stochasticDamping ?? 0.5}
                commitOnChange
                value={config.stochasticDamping ?? 0.5}
                disabled={config.enableStochasticSlp !== true}
                onCommit={(val) =>
                  onUpdatePrecision({
                    stochasticDamping: Math.min(1, Math.max(0.1, val ?? 0.5)),
                  })
                }
              />
            </div>
          </div>
          {config.enableStochasticSlp === true && stochasticIterations !== undefined && (
            <p className="mt-2 text-[11px] font-medium text-[var(--status-success)]">
              {pickLang(
                language,
                `Terakhir konvergen dalam ${stochasticIterations} iterasi SLP.`,
                `Last solved in ${stochasticIterations} SLP iterations.`,
              )}
            </p>
          )}
          <PrecisionPracticalGuide
            language={language}
            isAntiSlop={isAntiSlop}
            moduleTitle={pickLang(
              language,
              "Formulasi Stokastik & Margin Keamanan",
              "Stochastic Formulation & Safety Margins",
            )}
            purpose={pickLang(
              language,
              "Menambahkan cadangan keamanan otomatis terhadap target nutrien berdasarkan variasi alami hasil lab bahan baku agar pakan jadi tetap memenuhi standar di lapangan.",
              "Adds an automatic statistical safety margin around nutrient targets based on raw material lab variability so mixed feed still meets specs in practice.",
            )}
            fieldProblem={pickLang(
              language,
              "Masalah lapangan: kadar PK jagung atau bungkil kedelai antar kiriman bisa naik-turun (mis. rata-rata PK jagung 8,5% dengan simpangan baku σ = 0,6%). Rumus biasa yang pas di garis 21,0% berisiko meleset di 50% batch saat bahan kiriman sedang di bawah rata-rata. Aktifkan saat variabilitas bahan tinggi atau untuk pakan komersial/bibit yang menuntut konsistensi tinggi.",
              "Field problem: corn or SBM protein shifts between shipments (e.g., corn CP mean 8.5% with std dev σ = 0.6%). Deterministic formulas sitting right on 21.0% risk falling short on half the batches. Enable when ingredient variability is high or strict spec compliance is required.",
            )}
            params={[
              {
                name: pickLang(
                  language,
                  "σ (Simpangan Baku) di Detail Bahan",
                  "σ (Std Dev) in Ingredient Detail",
                ),
                desc: pickLang(
                  language,
                  "Diisi per bahan di jendela Detail Bahan untuk mencatat seberapa besar fluktuasi kadar nutrien bahan tersebut.",
                  "Entered per ingredient in Ingredient Detail to record how much its nutrient content fluctuates across batches.",
                ),
              },
              {
                name: pickLang(
                  language,
                  "p (90% / 95% / 99%) + Cantelli di Target Nutrien",
                  "p (90% / 95% / 99%) + Cantelli in Nutrient Targets",
                ),
                desc: pickLang(
                  language,
                  "Tingkat keyakinan batch memenuhi batas target (mis. 95% berarti aman di 19 dari 20 adukan). Centang Cantelli untuk margin lebih konservatif bila sebaran data lab tidak simetris.",
                  "Confidence probability that a batch satisfies the bound (95% targets compliance in 19 of 20 mixes). Enable Cantelli for distribution-free conservative margins on skewed data.",
                ),
              },
              {
                name: pickLang(language, "Maks Iterasi SLP", "Max SLP Iterations"),
                desc: pickLang(
                  language,
                  "Batas jumlah putaran penyesuaian margin (1-40, default 12) hingga rumus stabil.",
                  "Maximum sequential linear adjustment passes (1-40, default 12) until margins stabilize.",
                ),
              },
              {
                name: pickLang(language, "Redaman α (0,1-1,0)", "Damping α (0.1-1.0)"),
                desc: pickLang(
                  language,
                  "Mengatur seberapa halus perubahan antar-iterasi (default 0,50). Nilai lebih kecil membuat konvergensi lebih tenang dan mencegah komposisi melompat bolak-balik.",
                  "Controls step smoothing between iterations (default 0.50). Smaller values keep updates steady and prevent composition oscillation.",
                ),
              },
            ]}
          />
        </div>

        {/* PR-05: Multi-Enzyme Matrix */}
        <div
          ref={enzymeRef}
          data-precision-section="enzyme"
          onPointerDown={() => dismissSpotlightIfMatched("enzyme")}
          onKeyDown={() => dismissSpotlightIfMatched("enzyme")}
          className={cn(
            "modal-section-card p-3.5",
            isAntiSlop ? "rounded-xl" : "rounded-2xl",
            focusSection === "enzyme" &&
              (isAntiSlop
                ? "ring-2 ring-[var(--color-primary)]"
                : "feature-spotlight-glow ring-2 ring-[var(--color-accent)]"),
          )}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-[var(--status-success)]" />
              <h3 className="font-bold text-[var(--text-primary)]">
                {pickLang(
                  language,
                  "Matriks Multi-Enzim Sub-Aditif",
                  "Sub-Additive Multi-Enzyme Matrix",
                )}
              </h3>
            </div>
            <Badge tone={activeEnzymes.length > 0 ? "emerald" : "neutral"}>
              {activeEnzymes.length} {pickLang(language, "enzim aktif", "active")}
            </Badge>
          </div>
          <p className="mb-2.5 text-[11px] text-[var(--text-secondary)]">
            {pickLang(
              language,
              "Menambahkan uplift nutrien sesuai retensi termal peleting dan plafon anti hitung ganda ψ.",
              "Applies nutrient uplift scaled by pelleting thermal retention and anti-double-counting cap ψ.",
            )}
          </p>

          <div className="space-y-2">
            {ENZYME_PRESETS.map((preset) => {
              const active = activeEnzymes.find((e) => e.id === preset.id);
              return (
                <div
                  key={preset.id}
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-2 rounded-xl p-2.5",
                    isAntiSlop
                      ? "border border-[var(--border-subtle)] bg-[var(--bg-sunken)]"
                      : "neu-well",
                  )}
                >
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold text-[var(--text-primary)] md:min-h-0">
                    <input
                      type="checkbox"
                      checked={Boolean(active)}
                      onChange={() => toggleEnzymePreset(preset)}
                      className="h-4 w-4 cursor-pointer rounded border-[var(--border-subtle)] accent-[var(--color-primary)]"
                    />
                    <span>{pickLang(language, preset.labelId, preset.labelEn)}</span>
                  </label>

                  {active && (
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="text-[var(--text-secondary)]">
                        {pickLang(language, "Retensi Termal:", "Thermal Ret.:")}
                      </span>
                      <div className="w-36">
                        <ThemedSelect
                          ariaLabel={`${preset.type} thermal retention`}
                          modalTitle={pickLang(
                            language,
                            "Pilih Retensi Termal Enzim",
                            "Select Enzyme Thermal Retention",
                          )}
                          value={String(active.thermalRetention ?? 0.85)}
                          language={language}
                          popoverMinWidthPx={190}
                          onChange={(val) => updateEnzymeRetention(preset.id, Number(val))}
                          options={[
                            { value: "1", label: "100% (Mash)" },
                            { value: "0.85", label: "85% (Pellet 80°C)" },
                            { value: "0.7", label: "70% (Pellet 90°C)" },
                            { value: "0.5", label: "50% (Extruder)" },
                          ]}
                          className="min-h-11 py-0 text-[11px] md:h-7 md:min-h-7"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
            <span className="text-[11px] font-semibold text-[var(--text-primary)]">
              {pickLang(
                language,
                "Plafon Sub-Aditif Gabungan (ψ)",
                "Combined Sub-Additive Cap (ψ)",
              )}
            </span>
            <div className="w-40">
              <ThemedSelect
                ariaLabel={pickLang(language, "Plafon sub-aditif enzim", "Enzyme sub-additive cap")}
                modalTitle={pickLang(
                  language,
                  "Pilih Plafon Sub-Aditif (ψ)",
                  "Select Sub-Additive Cap (ψ)",
                )}
                value={String(capPsi)}
                language={language}
                popoverMinWidthPx={190}
                onChange={(val) => onUpdatePrecision({ enzymeSubAdditiveCap: Number(val) })}
                options={[
                  { value: "1", label: "1.00 (100% Aditif)" },
                  { value: "0.85", label: "0.85 (85% Cap)" },
                  { value: "0.7", label: "0.70 (70% Cap)" },
                  { value: "0.5", label: "0.50 (50% Cap)" },
                ]}
                className="min-h-11 py-0 text-[11px] md:h-7 md:min-h-7"
              />
            </div>
          </div>
          {hasRumenEvaluation && onJumpToRumenEvaluator && (
            <div className="mt-3 flex justify-end border-t border-[var(--border-subtle)] pt-2.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  onClose();
                  onJumpToRumenEvaluator();
                }}
              >
                <span>{pickLang(language, "Lihat Evaluator Rumen", "View Rumen Evaluator")}</span>
                {!isAntiSlop && <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
              </Button>
            </div>
          )}
          <PrecisionPracticalGuide
            language={language}
            isAntiSlop={isAntiSlop}
            moduleTitle={pickLang(
              language,
              "Matriks Multi-Enzim Sub-Aditif",
              "Sub-Additive Multi-Enzyme Matrix",
            )}
            purpose={pickLang(
              language,
              "Menghitung kontribusi pelepasan nutrien tambahan dari enzim pakan (Fitase, Xilanase, Protease) secara realistis dengan memperhitungkan panas proses dan batas plafon gabungan.",
              "Credits extra nutrient release from feed enzymes (Phytase, Xylanase, Protease) while realistically discounting for processing heat loss and overlapping action.",
            )}
            fieldProblem={pickLang(
              language,
              "Masalah lapangan: memakai Fitase + Xilanase + Protease sekaligus pada pakan pelet dapat menghemat DCP, minyak, dan asam amino, tetapi suhu peleting 80-90°C menurunkan aktivitas enzim dan manfaat 3 enzim tidak boleh dijumlahkan mentah 100% tanpa batas substrat. Aktifkan modul ini saat memakai enzim komersial dalam ransum.",
              "Field problem: combining Phytase + Xylanase + Protease in pelleted feed saves DCP, oil, and amino acids, yet 80-90°C pelleting reduces enzyme activity and multi-enzyme uplifts are not purely additive. Enable when commercial enzymes are included in the ration.",
            )}
            params={[
              {
                name: pickLang(
                  language,
                  "Fitase, Xilanase, Protease",
                  "Phytase, Xylanase, Protease",
                ),
                desc: pickLang(
                  language,
                  "Pilih enzim yang dipakai: Fitase melepas fosfor fitat dan Ca, Xilanase melepas energi (EM/TDN), Protease meningkatkan ketersediaan PK dan asam amino.",
                  "Toggle active enzymes: Phytase releases phytate P and Ca, Xylanase releases energy (ME/TDN), and Protease boosts CP and amino acid digestibility.",
                ),
              },
              {
                name: pickLang(
                  language,
                  "Retensi Termal (Mash / Pellet / Extruder)",
                  "Thermal Retention (Mash / Pellet / Extruder)",
                ),
                desc: pickLang(
                  language,
                  "Persentase daya tahan enzim setelah terkena panas mesin (100% Mash tanpa panas, 85% Pellet 80°C, 70% Pellet 90°C, 50% Extruder suhu tinggi).",
                  "Percentage of enzyme activity surviving heat processing (100% unheated Mash, 85% Pellet 80°C, 70% Pellet 90°C, 50% high-heat Extruder).",
                ),
              },
              {
                name: pickLang(
                  language,
                  "Plafon Sub-Aditif Gabungan (ψ)",
                  "Combined Sub-Additive Cap (ψ)",
                ),
                desc: pickLang(
                  language,
                  "Batas pengaman (mis. 0,85 atau 0,70) agar kredit nutrisi gabungan beberapa enzim tidak dihitung ganda melebihi batas biologis bahan.",
                  "Safety cap (such as 0.85 or 0.70) preventing overlapping enzymes from double-counting nutrient release beyond realistic biological limits.",
                ),
              },
            ]}
          />
        </div>
      </div>
    </SheetDialog>
  );
}
