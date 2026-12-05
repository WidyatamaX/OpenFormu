import type {
  ConstraintTier,
  Nutrient,
  NutrientConstraint,
  NutrientRubberBandProfile,
  RubberBandStrength,
} from "../types";
import { isDerivedNutrient } from "../utils/equations";
import { isPoultrySpecies, isRuminantSpecies } from "../utils/species";

const EPS = 1e-9;

/** Kekuatan bawaan yang aman dan natural untuk mencegah deviasi ekstrem tanpa memicu lonjakan biaya. */
export const DEFAULT_RUBBER_BAND_STRENGTH: RubberBandStrength = "balanced";

/** Pengali global berdasarkan preset kekuatan tarikan rubber band. */
export const RUBBER_BAND_STRENGTH_MULTIPLIERS: Readonly<Record<RubberBandStrength, number>> = {
  off: 0,
  gentle: 0.5,
  balanced: 1.0,
};

/**
 * Parameter kurva penalti piecewise-linear konveks 2-tahap (100% linear di LP HiGHS):
 * - Tahap 1 (zona tarikan awal): kemiringan halus `STAGE1_BASE_SLOPE` sepanjang lebar relatif `STAGE1_*_SPAN`.
 * - Tahap 2 (zona melenceng jauh): kemiringan lebih kuat `STAGE2_BASE_SLOPE` (> Tahap 1, tak terbatas di atas)
 *   sehingga efeknya menyerupai karet — makin jauh melenceng makin kuat tarikannya, namun tak pernah infeasible.
 */
export const RUBBER_BAND_STAGE1_SLOPE = 0.35;
export const RUBBER_BAND_STAGE2_SLOPE = 1.1;
export const RUBBER_BAND_STAGE1_OVER_SPAN = 0.15;
export const RUBBER_BAND_STAGE1_UNDER_SPAN = 0.2;
/** Redaman tarikan saat nutrien sudah memiliki batas hard `min` sekaligus `max`. */
export const RUBBER_BAND_BOUNDED_RANGE_DAMPING = 0.5;
/** Redaman tarikan saat Goal Programming (`useGoals`, Mode 2–4) sudah aktif agar tidak mendominasi bobot `wDev`. */
export const RUBBER_BAND_GOAL_MODE_DAMPING = 0.35;
/** Skala lantai minimum untuk nutrien bertanda (`deb`/`dcad`, mEq/kg) agar normalisasi bebas pembagian nol. */
const SIGNED_REFERENCE_FLOOR = 50;

const NO_RUBBER_BAND_PROFILE: NutrientRubberBandProfile = {
  penalizeOver: false,
  overBufferRatio: 0,
  overWeightMultiplier: 0,
  penalizeUnder: false,
  underFloorRatio: 0,
  underWeightMultiplier: 0,
};

const PROTEIN_PROFILE: NutrientRubberBandProfile = {
  penalizeOver: true,
  overBufferRatio: 0.1,
  overWeightMultiplier: 1.0,
  penalizeUnder: false,
  underFloorRatio: 0,
  underWeightMultiplier: 0,
};

const AMINO_ACID_PROFILE: NutrientRubberBandProfile = {
  penalizeOver: true,
  overBufferRatio: 0.12,
  overWeightMultiplier: 1.0,
  penalizeUnder: false,
  underFloorRatio: 0,
  underWeightMultiplier: 0,
};

const ENERGY_PROFILE: NutrientRubberBandProfile = {
  penalizeOver: true,
  overBufferRatio: 0.04,
  overWeightMultiplier: 1.25,
  penalizeUnder: false,
  underFloorRatio: 0,
  underWeightMultiplier: 0,
};

const CALCIUM_MINERAL_PROFILE: NutrientRubberBandProfile = {
  penalizeOver: true,
  overBufferRatio: 0.08,
  overWeightMultiplier: 1.45,
  penalizeUnder: false,
  underFloorRatio: 0,
  underWeightMultiplier: 0,
};

const MACRO_MINERAL_PROFILE: NutrientRubberBandProfile = {
  penalizeOver: true,
  overBufferRatio: 0.1,
  overWeightMultiplier: 1.45,
  penalizeUnder: false,
  underFloorRatio: 0,
  underWeightMultiplier: 0,
};

const ELECTROLYTE_MINERAL_PROFILE: NutrientRubberBandProfile = {
  penalizeOver: true,
  overBufferRatio: 0.15,
  overWeightMultiplier: 1.15,
  penalizeUnder: false,
  underFloorRatio: 0,
  underWeightMultiplier: 0,
};

const ELECTROLYTE_BALANCE_PROFILE: NutrientRubberBandProfile = {
  penalizeOver: true,
  overBufferRatio: 0.15,
  overWeightMultiplier: 1.0,
  penalizeUnder: false,
  underFloorRatio: 0,
  underWeightMultiplier: 0,
};

const FIBER_RUMINANT_PROFILE: NutrientRubberBandProfile = {
  penalizeOver: true,
  overBufferRatio: 0.12,
  overWeightMultiplier: 1.0,
  penalizeUnder: true,
  underFloorRatio: 0.75,
  underWeightMultiplier: 1.15,
};

const FIBER_BROILER_PROFILE: NutrientRubberBandProfile = {
  penalizeOver: true,
  overBufferRatio: 0.12,
  overWeightMultiplier: 1.0,
  // Broiler starter/finisher jagung-SBM optimal secara fisiologis pada SK rendah (~2.5-3.1%);
  // jangan memaksa masuknya bahan pengisi berserat untuk menaikkan SK.
  penalizeUnder: false,
  underFloorRatio: 0,
  underWeightMultiplier: 0,
};

const FIBER_POULTRY_PROFILE: NutrientRubberBandProfile = {
  penalizeOver: true,
  overBufferRatio: 0.12,
  overWeightMultiplier: 1.0,
  penalizeUnder: true,
  underFloorRatio: 0.55,
  underWeightMultiplier: 0.55,
};

const FIBER_GENERAL_PROFILE: NutrientRubberBandProfile = {
  penalizeOver: true,
  overBufferRatio: 0.12,
  overWeightMultiplier: 1.0,
  penalizeUnder: true,
  underFloorRatio: 0.7,
  underWeightMultiplier: 0.85,
};

const FAT_PROFILE: NutrientRubberBandProfile = {
  penalizeOver: true,
  overBufferRatio: 0.15,
  overWeightMultiplier: 0.9,
  penalizeUnder: false,
  underFloorRatio: 0,
  underWeightMultiplier: 0,
};

const CARB_PROFILE: NutrientRubberBandProfile = {
  penalizeOver: true,
  overBufferRatio: 0.15,
  overWeightMultiplier: 0.8,
  penalizeUnder: false,
  underFloorRatio: 0,
  underWeightMultiplier: 0,
};

/** Fallback aman untuk nutrien kustom atau nutrien baru di luar pemetaan standar. */
export const DEFAULT_CUSTOM_RUBBER_BAND_PROFILE: NutrientRubberBandProfile = {
  penalizeOver: true,
  overBufferRatio: 0.15,
  overWeightMultiplier: 0.85,
  penalizeUnder: false,
  underFloorRatio: 0,
  underWeightMultiplier: 0,
};

const NO_PENALTY_NUTRIENT_IDS: ReadonlySet<string> = new Set([
  "moisture",
  "water",
  "kadar_air",
  "ash",
  "abu",
  "tannin",
  "liquid_fat",
  "aflatoxin",
  "gossypol",
  "saponin",
  "mimosine",
  "phytate",
  "hcn",
  "mycotoxin",
  "nitrate",
  "oxalate",
]);

const NO_PENALTY_NAME_RE =
  /\b(kadar\s*air|moisture|water|abu|ash|tanin|tannin|anti[-\s]?nutri|mikotoksin|mycotoxin|aflatoksin|aflatoxin|gossypol|saponin|mimosin|hcn|lemak\s*cair|liquid\s*fat)\b/i;

const AMINO_ACID_IDS: ReadonlySet<string> = new Set([
  "lys",
  "sid_lys",
  "met",
  "metcys",
  "thr",
  "trp",
  "val",
  "arg",
  "ile",
  "leu",
  "his",
  "phe",
]);

const ENERGY_IDS: ReadonlySet<string> = new Set([
  "me_poultry",
  "me",
  "me_swine",
  "me_ruminant",
  "tdn",
  "de",
  "nem",
  "neg",
  "nel",
]);

const MACRO_MINERAL_IDS: ReadonlySet<string> = new Set(["ca", "p", "avp"]);
const ELECTROLYTE_MINERAL_IDS: ReadonlySet<string> = new Set(["na", "k", "cl", "s"]);
const FIBER_IDS: ReadonlySet<string> = new Set(["cf", "ndf", "adf"]);
const CARB_IDS: ReadonlySet<string> = new Set(["starch", "betn"]);

function clampNonNegative(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function clampUnitRatio(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(0.99, Math.max(0, value));
}

/**
 * Mengembalikan profil perilaku rubber band sadar domain untuk setiap nutrien
 * (termasuk pembedaan sensitivitas serat ruminansia vs unggas dan fallback aman nutrien kustom).
 */
export function resolveNutrientRubberBandProfile(
  nutrientId: string,
  species: string | undefined,
  customNutrient?: Nutrient,
  override?: Partial<NutrientRubberBandProfile>,
): NutrientRubberBandProfile {
  const idLower = nutrientId.trim().toLowerCase();
  let base: NutrientRubberBandProfile;

  if (
    NO_PENALTY_NUTRIENT_IDS.has(idLower) ||
    customNutrient?.tier === "anf_physical" ||
    NO_PENALTY_NAME_RE.test(idLower) ||
    (customNutrient?.name !== undefined && NO_PENALTY_NAME_RE.test(customNutrient.name)) ||
    (customNutrient?.nameEn !== undefined && NO_PENALTY_NAME_RE.test(customNutrient.nameEn))
  ) {
    base = NO_RUBBER_BAND_PROFILE;
  } else if (idLower === "cp") {
    base = PROTEIN_PROFILE;
  } else if (AMINO_ACID_IDS.has(idLower) || customNutrient?.tier === "amino_acid") {
    base = AMINO_ACID_PROFILE;
  } else if (ENERGY_IDS.has(idLower)) {
    base = ENERGY_PROFILE;
  } else if (idLower === "ca") {
    base = CALCIUM_MINERAL_PROFILE;
  } else if (MACRO_MINERAL_IDS.has(idLower)) {
    base = MACRO_MINERAL_PROFILE;
  } else if (isDerivedNutrient(idLower)) {
    base = ELECTROLYTE_BALANCE_PROFILE;
  } else if (
    ELECTROLYTE_MINERAL_IDS.has(idLower) ||
    customNutrient?.tier === "mineral_electrolyte"
  ) {
    base = ELECTROLYTE_MINERAL_PROFILE;
  } else if (FIBER_IDS.has(idLower)) {
    const speciesLower = (species ?? "").trim().toLowerCase();
    const isBroiler = speciesLower.includes("broiler") || speciesLower === "poultry_meat";
    base = isRuminantSpecies(species)
      ? FIBER_RUMINANT_PROFILE
      : isBroiler
        ? FIBER_BROILER_PROFILE
        : isPoultrySpecies(species)
          ? FIBER_POULTRY_PROFILE
          : FIBER_GENERAL_PROFILE;
  } else if (idLower === "ee") {
    base = FAT_PROFILE;
  } else if (CARB_IDS.has(idLower)) {
    base = CARB_PROFILE;
  } else {
    base = DEFAULT_CUSTOM_RUBBER_BAND_PROFILE;
  }

  if (!override) return base;

  return {
    penalizeOver: override.penalizeOver ?? base.penalizeOver,
    overBufferRatio: clampNonNegative(override.overBufferRatio, base.overBufferRatio),
    overWeightMultiplier: clampNonNegative(
      override.overWeightMultiplier,
      base.overWeightMultiplier,
    ),
    penalizeUnder: override.penalizeUnder ?? base.penalizeUnder,
    underFloorRatio: clampUnitRatio(override.underFloorRatio, base.underFloorRatio),
    underWeightMultiplier: clampNonNegative(
      override.underWeightMultiplier,
      base.underWeightMultiplier,
    ),
  };
}

export interface RubberBandSideSpec {
  /** Nilai batas lunak (`soft_max` untuk sisi over, `soft_min` untuk sisi under). */
  readonly threshold: number;
  /** Nilai acuan normalisasi satuan (agar +10% EM, +10% PK, dan +10% P setara). */
  readonly referenceValue: number;
  /** Batas atas variabel deviasi Tahap 1 (`0 <= d1 <= stage1Cap`). */
  readonly stage1Cap: number;
  /** Koefisien objektif variabel deviasi Tahap 1 (sudah dinormalisasi & diskalakan ke harga pakan). */
  readonly stage1ObjCoeff: number;
  /** Koefisien objektif variabel deviasi Tahap 2 (lebih kuat dari Tahap 1, unbounded di atas). */
  readonly stage2ObjCoeff: number;
}

export interface ResolvedConstraintRubberBand {
  readonly over?: RubberBandSideSpec;
  readonly under?: RubberBandSideSpec;
}

export interface ComputeConstraintRubberBandInput {
  readonly constraint: NutrientConstraint;
  readonly effMin?: number;
  readonly effMax?: number;
  /** Pergeseran batas minimum akibat margin peluang SLP stokastik (bila aktif). */
  readonly stochasticMinShift?: number;
  /** Target Goal Programming aktif pada kendala ini (Mode 2–4), agar `soft_max` tidak pernah melawan `goalTarget`. */
  readonly goalTarget?: number;
  /** Faktor redaman tambahan saat Goal Programming (`useGoals`) aktif di Mode 2–4 (default 1.0). */
  readonly goalModeDamping?: number;
  /** Pengali prioritas ternormalisasi (P1–P5) untuk skala kekuatan tarikan rubber band (default 1.0). */
  readonly priorityMultiplier?: number | undefined;
  /** Skala prioritas batas (P1–P5) untuk mengencangkan buffer & mengaktifkan tarikan bawah pada batas maksimal berprioritas tinggi (default P3). */
  readonly tier?: ConstraintTier | undefined;
  readonly profile: NutrientRubberBandProfile;
  /** Skala harga bahan pakan tertimbang kapasitas (pada basis model aktif). */
  readonly priceAnchor: number;
  /** Faktor biaya objektif aktif (`1` pada Mode 1; `wCost / costScale` pada Mode 2–4). */
  readonly costObjFactor: number;
  readonly strength: RubberBandStrength;
}

/**
 * Menghitung spesifikasi baris & bobot rubber band linear 2-tahap (over dan/atau under)
 * untuk satu kendala nutrien aktif. Mengembalikan objek kosong bila tidak ada sisi yang relevan.
 */
export function computeConstraintRubberBand(
  input: ComputeConstraintRubberBandInput,
): ResolvedConstraintRubberBand {
  const strengthMult = RUBBER_BAND_STRENGTH_MULTIPLIERS[input.strength];
  if (strengthMult <= 0 || input.costObjFactor <= 0 || input.priceAnchor <= 0) {
    return {};
  }

  const { constraint, effMin, effMax, profile } = input;
  const isSigned = isDerivedNutrient(constraint.nutrientId);

  // Kendala kesetaraan ketat (min === max) sudah terkunci tepat, tidak memerlukan tarikan lunak.
  if (effMin !== undefined && effMax !== undefined && Math.abs(effMax - effMin) <= EPS) {
    return {};
  }

  const goalDamping =
    input.goalModeDamping !== undefined &&
    Number.isFinite(input.goalModeDamping) &&
    input.goalModeDamping > 0
      ? input.goalModeDamping
      : 1.0;
  const prioMult =
    input.priorityMultiplier !== undefined &&
    Number.isFinite(input.priorityMultiplier) &&
    input.priorityMultiplier > 0
      ? input.priorityMultiplier
      : 1.0;
  const tier: ConstraintTier = input.tier ?? "P3";
  const overBufferScale =
    tier === "P1" ? 0.1 : tier === "P2" ? 0.45 : tier === "P4" ? 1.35 : tier === "P5" ? 1.75 : 1.0;
  const baseMonetaryScale =
    input.priceAnchor * input.costObjFactor * strengthMult * goalDamping * prioMult;
  let over: RubberBandSideSpec | undefined;
  let under: RubberBandSideSpec | undefined;

  // 1. Sisi Over (d_over >= actual - soft_max): aktif bila ada `min` efektif dan `penalizeOver`.
  // Untuk nutrien bertanda negatif (mis. DCAD close-up [-150, -50]), jangan menarik ke batas bawah negatif ekstrem (-150).
  const hasEffectiveMin = effMin !== undefined && (isSigned ? effMin >= -EPS : effMin > EPS);
  if (hasEffectiveMin && profile.penalizeOver && profile.overWeightMultiplier > EPS) {
    const minAnchor = effMin + Math.max(0, input.stochasticMinShift ?? 0);
    const referenceValue = isSigned
      ? Math.max(Math.abs(minAnchor), SIGNED_REFERENCE_FLOOR)
      : Math.max(Math.abs(minAnchor), 1e-3);

    const effectiveOverBufferRatio = profile.overBufferRatio * overBufferScale;
    const rawSoftMax = minAnchor + referenceValue * effectiveOverBufferRatio;
    const idealAnchor =
      constraint.idealTarget !== undefined &&
      Number.isFinite(constraint.idealTarget) &&
      constraint.idealTarget > minAnchor + EPS &&
      (effMax === undefined || constraint.idealTarget < effMax - EPS)
        ? constraint.idealTarget
        : undefined;
    const goalAnchor =
      input.goalTarget !== undefined &&
      Number.isFinite(input.goalTarget) &&
      input.goalTarget > minAnchor + EPS &&
      (effMax === undefined || input.goalTarget < effMax - EPS)
        ? input.goalTarget
        : undefined;

    let candidateSoftMax = rawSoftMax;
    if (idealAnchor !== undefined) {
      candidateSoftMax = Math.max(candidateSoftMax, idealAnchor);
    }
    if (goalAnchor !== undefined) {
      candidateSoftMax = Math.max(candidateSoftMax, goalAnchor);
    }

    // Bila `max` keras sudah lebih ketat atau berimpit dengan `soft_max`, batas keras sudah mencukupi.
    const marginBeforeHardMax =
      effMax !== undefined ? effMax - candidateSoftMax : Number.POSITIVE_INFINITY;
    const minMeaningfulGap = Math.max(EPS, referenceValue * 0.01);

    if (marginBeforeHardMax > minMeaningfulGap) {
      const rangeDamping =
        effMax !== undefined
          ? tier === "P1"
            ? 1.0
            : tier === "P2"
              ? 0.75
              : RUBBER_BAND_BOUNDED_RANGE_DAMPING
          : 1.0;
      const sideScale = baseMonetaryScale * rangeDamping * profile.overWeightMultiplier;
      const stage1Cap = Math.min(
        RUBBER_BAND_STAGE1_OVER_SPAN * referenceValue,
        effMax !== undefined ? Math.max(EPS, marginBeforeHardMax) : Number.POSITIVE_INFINITY,
      );
      over = {
        threshold: candidateSoftMax,
        referenceValue,
        stage1Cap,
        stage1ObjCoeff: (sideScale * RUBBER_BAND_STAGE1_SLOPE) / referenceValue,
        stage2ObjCoeff: (sideScale * RUBBER_BAND_STAGE2_SLOPE) / referenceValue,
      };
    }
  }

  // 2. Sisi Under (d_under >= soft_min - actual): aktif untuk nutrien max-only non-ANF (mis. SK/NDF)
  // saat batas `min` tidak ditetapkan (atau bernilai 0 sebagai placeholder).
  // Pada P1/P2, pengguna secara eksplisit meminta nutrien batas maksimal (termasuk SK broiler) mendekati target maksnya.
  const isEffectivelyMaxOnly =
    effMax !== undefined && effMax > EPS && (effMin === undefined || (!isSigned && effMin <= EPS));
  const isHighPriorityMaxPull = profile.penalizeOver && (tier === "P1" || tier === "P2");
  const effectivePenalizeUnder = profile.penalizeUnder || isHighPriorityMaxPull;
  const effectiveUnderFloorRatio =
    tier === "P1" && profile.penalizeOver
      ? Math.max(profile.underFloorRatio, 0.96)
      : tier === "P2" && profile.penalizeOver
        ? Math.max(profile.underFloorRatio, 0.85)
        : tier === "P4"
          ? profile.underFloorRatio * 0.85
          : tier === "P5"
            ? profile.underFloorRatio * 0.7
            : profile.underFloorRatio;
  const effectiveUnderWeight =
    tier === "P1" && profile.penalizeOver
      ? Math.max(profile.underWeightMultiplier, 1.8)
      : tier === "P2" && profile.penalizeOver
        ? Math.max(profile.underWeightMultiplier, 1.0)
        : profile.underWeightMultiplier;

  if (
    isEffectivelyMaxOnly &&
    effectivePenalizeUnder &&
    effectiveUnderFloorRatio > EPS &&
    effectiveUnderWeight > EPS
  ) {
    const referenceValue = Math.max(Math.abs(effMax), 1e-3);
    const softMin = effMax * effectiveUnderFloorRatio;
    if (softMin > EPS && softMin < effMax - EPS) {
      const sideScale = baseMonetaryScale * effectiveUnderWeight;
      const stage1Cap = Math.min(softMin, RUBBER_BAND_STAGE1_UNDER_SPAN * referenceValue);
      under = {
        threshold: softMin,
        referenceValue,
        stage1Cap,
        stage1ObjCoeff: (sideScale * RUBBER_BAND_STAGE1_SLOPE) / referenceValue,
        stage2ObjCoeff: (sideScale * RUBBER_BAND_STAGE2_SLOPE) / referenceValue,
      };
    }
  }

  return {
    ...(over !== undefined ? { over } : {}),
    ...(under !== undefined ? { under } : {}),
  };
}
