import type { Basis, EnzymeConfig, Ingredient, NutrientId } from "../types";
import { convertNutrientValue } from "../utils/basis";
import { resolveNutrientValue } from "../utils/equations";

/**
 * PR-05: uplift nutrien efektif per kg ransum dari multi-enzim, dengan retensi termal
 * dan plafon sub-aditif gabungan per nutrien (anti double-counting substrat).
 *
 * θ_e: thermalRetention (0-1). Σ_e uplift_e,i = inclusion_e · θ_e · matrix_{e,i}.
 * Jika enzymeSubAdditiveCap ψ < 1 diberikan dan ada >= 2 enzim pada nutrien yang sama,
 * total uplift dibatasi ke ψ · Σ_e |uplift_e,i| (skala proporsional).
 */
function applySubAdditiveCap(contributions: readonly number[], subAdditiveCap?: number): number {
  if (contributions.length === 0) return 0;
  const raw = contributions.reduce((s, v) => s + v, 0);
  if (contributions.length <= 1) return raw;

  const psi = subAdditiveCap;
  if (psi === undefined || !Number.isFinite(psi) || psi >= 1) return raw;

  const individual = contributions.reduce((s, v) => s + Math.abs(v), 0);
  const cap = Math.max(0, psi) * individual;
  if (Math.abs(raw) <= cap) return raw;
  return Math.sign(raw) * cap;
}

function normalizeSubstrateKey(substrateId: string): string {
  const lower = substrateId.toLowerCase();
  return lower === "phytatep" ? "phytate_p" : lower;
}

function resolveEnzymeSubstratePool(ingredient: Ingredient, substrateId: string): number | null {
  if (normalizeSubstrateKey(substrateId) === "phytate_p") {
    if (typeof ingredient.phytateP === "number" && Number.isFinite(ingredient.phytateP)) {
      return Math.max(0, ingredient.phytateP);
    }
  }
  const val = resolveNutrientValue(ingredient, substrateId);
  return val !== null && Number.isFinite(val) ? Math.max(0, val) : null;
}

/**
 * True hanya bila nutrien yang dilepaskan dan substratnya berbagi pool massa/satuan yang sama
 * (mis. `avp` dilepaskan langsung dari `phytate_p`, bukan `me_poultry` kcal/kg dari `% ndf`).
 */
function sharesDirectMassPool(nutrientId: string, substrateId: string): boolean {
  const nut = nutrientId.toLowerCase();
  const sub = substrateId.toLowerCase();
  if (nut === sub) return true;
  if (
    (nut === "avp" || nut === "p_avail" || nut === "p") &&
    (sub === "phytate_p" || sub === "phytatep")
  ) {
    return true;
  }
  if ((nut === "sid_lys" || nut === "lys") && sub === "lys") {
    return true;
  }
  return false;
}

/** Pool massa maksimum yang dapat dilepas secara stoikiometri untuk pasangan direct-pool. */
function resolveEffectiveDirectPoolCap(
  ingredient: Ingredient,
  nutrientId: string,
  substratePool: number,
): number {
  const nut = nutrientId.toLowerCase();
  if (nut === "avp" || nut === "p_avail") {
    const totalP = resolveNutrientValue(ingredient, "p");
    if (totalP !== null && Number.isFinite(totalP)) {
      const existingAvp = resolveNutrientValue(ingredient, nutrientId) ?? 0;
      return Math.min(substratePool, Math.max(0, totalP - existingAvp));
    }
  }
  if (nut === "sid_lys") {
    const totalLys = resolveNutrientValue(ingredient, "lys");
    if (totalLys !== null && Number.isFinite(totalLys)) {
      const existingSid = resolveNutrientValue(ingredient, "sid_lys") ?? 0;
      return Math.min(substratePool, Math.max(0, totalLys - existingSid));
    }
  }
  return substratePool;
}

/** Ambang referensi substrat (dikonversi ke basis bahan) untuk penskalaan nutrien sekunder. */
function resolveSecondaryReferencePool(substrateId: string, ingredient: Ingredient): number {
  const sub = substrateId.toLowerCase();
  const refAsFed =
    sub === "phytate_p" || sub === "phytatep"
      ? 0.2
      : sub === "ndf"
        ? 10.0
        : sub === "cf"
          ? 4.0
          : sub === "cp"
            ? 10.0
            : 1.0;
  return (
    convertNutrientValue(refAsFed, "as_fed", ingredient.basis, ingredient.dryMatter) ?? refAsFed
  );
}

export function computeEnzymeUplift(
  nutrientId: NutrientId,
  enzymes: readonly EnzymeConfig[] | undefined,
  subAdditiveCap?: number,
): number {
  if (!enzymes || enzymes.length === 0) return 0;

  const contributions = enzymes
    .map((e) => {
      const base = e.matrix[nutrientId] ?? 0;
      if (!Number.isFinite(base) || base === 0) return 0;
      const inclusion = Number.isFinite(e.inclusionFraction ?? 1)
        ? Math.max(0, e.inclusionFraction ?? 1)
        : 1;
      const retention = Number.isFinite(e.thermalRetention ?? 1) ? (e.thermalRetention ?? 1) : 1;
      return base * inclusion * Math.max(0, Math.min(1, retention));
    })
    .filter((v) => v !== 0);

  return applySubAdditiveCap(contributions, subAdditiveCap);
}

/**
 * Menghitung uplift multi-enzim spesifik per bahan pakan (konsisten linear pada LP)
 * dengan memperhitungkan basis matriks enzim (`e.basis ?? "as_fed"`), batas substrat bahan
 * (`substrateNutrientId` / `ingredient.phytateP`), serta pemisahan pool massa langsung vs sekunder
 * agar bahan bebas substrat / tanpa data substrat tidak mendapat pelepasan enzim semu.
 */
export function computeIngredientEnzymeUplift(
  ingredient: Ingredient,
  nutrientId: NutrientId,
  enzymes: readonly EnzymeConfig[] | undefined,
  subAdditiveCap?: number,
): number {
  if (!enzymes || enzymes.length === 0) return 0;

  const contributions: number[] = [];
  const byDirectSubstrate = new Map<string, { readonly cap: number; readonly values: number[] }>();

  for (const e of enzymes) {
    const base = e.matrix[nutrientId] ?? 0;
    if (!Number.isFinite(base) || base === 0) continue;

    const enzymeBasis: Basis = e.basis ?? "as_fed";
    const basisAdjustedBase =
      enzymeBasis === ingredient.basis
        ? base
        : (convertNutrientValue(base, enzymeBasis, ingredient.basis, ingredient.dryMatter) ?? base);

    const inclusion = Number.isFinite(e.inclusionFraction ?? 1)
      ? Math.max(0, e.inclusionFraction ?? 1)
      : 1;
    const retention = Number.isFinite(e.thermalRetention ?? 1) ? (e.thermalRetention ?? 1) : 1;
    const rawUplift = basisAdjustedBase * inclusion * Math.max(0, Math.min(1, retention));
    if (rawUplift === 0) continue;

    if (e.substrateNutrientId) {
      const pool = resolveEnzymeSubstratePool(ingredient, e.substrateNutrientId);
      // Jika substrat tidak tersedia (null) atau 0, tidak ada pelepasan nutrien.
      if (pool === null || pool <= 0) {
        continue;
      }

      if (sharesDirectMassPool(nutrientId, e.substrateNutrientId)) {
        const directCap = resolveEffectiveDirectPoolCap(ingredient, nutrientId, pool);
        const capped = Math.sign(rawUplift) * Math.min(Math.abs(rawUplift), directCap);
        if (capped === 0) continue;
        const subKey = normalizeSubstrateKey(e.substrateNutrientId);
        const entry = byDirectSubstrate.get(subKey);
        if (entry) {
          entry.values.push(capped);
        } else {
          byDirectSubstrate.set(subKey, { cap: directCap, values: [capped] });
        }
        continue;
      }

      // Nutrien sekunder berbeda satuan/pool (mis. ME kcal/kg vs % NDF, Ca % vs % fitat-P):
      // skalakan proporsional terhadap ketersediaan substrat tanpa memotong kcal/kg ke %.
      const refPool = resolveSecondaryReferencePool(e.substrateNutrientId, ingredient);
      const availScale = refPool > 0 ? Math.min(1, pool / refPool) : 1;
      const scaled = rawUplift * availScale;
      if (scaled !== 0) {
        contributions.push(scaled);
      }
      continue;
    }

    contributions.push(rawUplift);
  }

  // Plafon gabungan per substrat agar kombinasi enzim tidak melebihi pool massa substrat yang sama.
  for (const { cap, values } of byDirectSubstrate.values()) {
    const sumSub = values.reduce((s, v) => s + v, 0);
    if (Math.abs(sumSub) > cap && Math.abs(sumSub) > 0) {
      const scale = cap / Math.abs(sumSub);
      for (const v of values) contributions.push(v * scale);
    } else {
      contributions.push(...values);
    }
  }

  return applySubAdditiveCap(contributions, subAdditiveCap);
}
