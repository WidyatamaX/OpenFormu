import type { Basis, Ingredient, NutrientResult, Requirement, RumenEvaluation } from "../types";
import { normalizeIngredientToBasis } from "../utils/basis";
import { resolveNutrientValue } from "../utils/equations";
import { isRuminantSpecies } from "../utils/species";

/** Memeriksa apakah profil kebutuhan atau komposisi aktif relevan untuk evaluator rumen CNCPS/NASEM. */
export function isRumenEvaluationRelevant(
  requirement: Requirement,
  ingredients: readonly Ingredient[],
  fractionsByIngredientId?: ReadonlyMap<string, number>,
): boolean {
  if (isRuminantSpecies(requirement.species)) return true;
  return ingredients.some((ing) => {
    if (ing.category !== "forage") return false;
    if (!fractionsByIngredientId) return true;
    return (fractionsByIngredientId.get(ing.id) ?? 0) > 1e-6;
  });
}

/**
 * PR-05: Evaluator biologis rumen pasca-solve berbasis persamaan aljabar
 * CNCPS v6.5 / NASEM 2021, Seo et al. (2006) / NRC (2001), & teori fill NDF Mertens (1997).
 * Selalu menormalisasi fraksi dan nutrien ke basis Bahan Kering (BK/DM) sebelum evaluasi.
 */
export function evaluateRumenBiology(
  normalizedIngredients: readonly Ingredient[],
  fractionsByIngredientId: ReadonlyMap<string, number>,
  _nutrientResults: readonly NutrientResult[],
  requirement: Requirement,
  activeBasis: Basis = requirement.basis,
): RumenEvaluation | undefined {
  if (!isRumenEvaluationRelevant(requirement, normalizedIngredients, fractionsByIngredientId)) {
    return undefined;
  }

  // Konversi fraksi campuran ke basis BK (DM): x_j^DM = (x_j^AF * BK_j) / Σ(x_k^AF * BK_k)
  const dmFractions = new Map<string, number>();
  if (activeBasis === "as_fed") {
    let totalDmWeight = 0;
    for (const ing of normalizedIngredients) {
      const fracAf = fractionsByIngredientId.get(ing.id) ?? 0;
      if (fracAf <= 1e-9) continue;
      totalDmWeight += fracAf * (ing.dryMatter / 100);
    }
    for (const ing of normalizedIngredients) {
      const fracAf = fractionsByIngredientId.get(ing.id) ?? 0;
      if (fracAf <= 1e-9) continue;
      const fracDm = totalDmWeight > 0 ? (fracAf * (ing.dryMatter / 100)) / totalDmWeight : 0;
      dmFractions.set(ing.id, fracDm);
    }
  } else {
    for (const ing of normalizedIngredients) {
      const frac = fractionsByIngredientId.get(ing.id) ?? 0;
      if (frac > 1e-9) dmFractions.set(ing.id, frac);
    }
  }

  let forageFrac = 0;
  let forageDmWeightedSum = 0;
  let forageNdfWeightedSum = 0;
  let ndfPct = 0;
  let peuNdf240Pct = 0;
  let cpPct = 0;
  let tdnPct = 0;
  let eePct = 0;
  let starchPct = 0;
  let hasAnyTdn = false;
  let hasAnyCp = false;

  for (const ing of normalizedIngredients) {
    const frac = dmFractions.get(ing.id) ?? 0;
    if (frac <= 1e-9) continue;

    const dmIng = ing.basis === "dry_matter" ? ing : normalizeIngredientToBasis(ing, "dry_matter");
    const isForage = dmIng.category === "forage";

    const rawCp = resolveNutrientValue(dmIng, "cp");
    const rawTdn = resolveNutrientValue(dmIng, "tdn");
    if (rawCp !== null && Number.isFinite(rawCp)) hasAnyCp = true;
    if (rawTdn !== null && Number.isFinite(rawTdn)) hasAnyTdn = true;

    const cp = rawCp ?? 0;
    const ee = resolveNutrientValue(dmIng, "ee") ?? 0;
    const cf = resolveNutrientValue(dmIng, "cf") ?? 0;
    const rawNdf = resolveNutrientValue(dmIng, "ndf");
    // Gunakan NDF aktual jika non-null; estimasi SK hijauan tropis mengikuti Hartadi (min(88, 1.95*SK + 4.5)).
    const ndf = rawNdf !== null ? rawNdf : isForage ? Math.min(88, cf * 1.95 + 4.5) : cf * 1.85;
    const tdn = rawTdn ?? 0;
    const starch = resolveNutrientValue(dmIng, "starch") ?? 0;

    if (isForage) {
      forageFrac += frac;
      forageDmWeightedSum += frac * dmIng.dryMatter;
      forageNdfWeightedSum += frac * ndf;
    }

    // Faktor efektivitas fisik (pef) & fraksi uNDF240 (Van Amburgh et al., 2015 CNCPS v6.5)
    const pef = isForage
      ? 0.85
      : dmIng.category === "energy" || dmIng.category === "protein"
        ? 0.25
        : 0;
    const explicitUndf240 = resolveNutrientValue(dmIng, "undf240");
    const undf240 = explicitUndf240 !== null ? explicitUndf240 : ndf * (isForage ? 0.28 : 0.18);

    ndfPct += frac * ndf;
    peuNdf240Pct += frac * undf240 * pef;
    cpPct += frac * cp;
    tdnPct += frac * tdn;
    eePct += frac * ee;
    starchPct += frac * starch;
  }

  // Gunakan akumulasi berbasis BK langsung (tidak ditimpa nilai 0 dari nutrientResults saat ndf: null).
  const finalNdf = ndfPct;
  const finalCp = cpPct;
  const finalTdn = tdnPct;
  const finalEe = eePct;
  const finalStarch = starchPct;

  // Batas pengisian fisik rumen Mertens (1997): DMI (% BW) ≈ 1.2 / (NDF / 100), dijepit [1.4, 4.2]
  const safeNdf = Math.max(15, finalNdf);
  const estimatedDmiPctBw = Math.min(4.2, Math.max(1.4, 1.2 / (safeNdf / 100)));

  // Laju alir Seo et al. (2006) / NRC (2001) berbasis DMI (% BW), % konsentrat, & jenis hijauan basah vs kering
  const foragePct = forageFrac * 100;
  const concPct = 100 - foragePct;
  const forageAvgDmPct = forageFrac > 1e-6 ? forageDmWeightedSum / forageFrac : 88;
  const forageNdfPct = forageFrac > 1e-6 ? forageNdfWeightedSum / forageFrac : finalNdf;

  const rawKpForage =
    forageAvgDmPct < 55
      ? 3.054 + 0.614 * estimatedDmiPctBw
      : 3.362 + 0.479 * estimatedDmiPctBw - 0.007 * concPct - 0.017 * forageNdfPct;
  const kpForagePctPerH = Number(Math.max(1.5, rawKpForage).toFixed(2));
  const kpConcPctPerH = Number(
    Math.max(2.5, 2.904 + 1.375 * estimatedDmiPctBw - 0.02 * concPct).toFixed(2),
  );

  // Sintesis Protein Mikroba Rumen (NASEM 2021): ~130 g MCP / kg TDN tercerna, dibatasi ketersediaan N rumen.
  // Bedakan data null (tidak diketahui) vs nilai aktual 0 agar tidak melonjak ke 75 saat TDN=0 atau melepas plafon N saat CP=0.
  const tdnBasedMcp = hasAnyTdn ? 130 * (Math.max(0, finalTdn) / 100) : 75;
  const cpCeilingMcp = hasAnyCp ? Math.max(0, finalCp) * 10 * 0.68 : tdnBasedMcp;
  const microbialProteinGPerKgDm = Math.max(0, Math.min(tdnBasedMcp, cpCeilingMcp));

  // Estimasi Emisi Metana Enterik ringan (g CH4 / kg DM, Moraes et al. 2014/2015)
  const predictedMethaneGPerKgDm = Math.max(
    8,
    13.5 + 0.24 * finalNdf - 0.85 * Math.max(0, finalEe - 2.5),
  );

  const acidosisRisk: RumenEvaluation["acidosisRisk"] =
    foragePct < 20 || (finalNdf > 0 && finalNdf < 24) || (finalStarch > 32 && peuNdf240Pct < 4)
      ? "high"
      : foragePct < 35 || (finalNdf > 0 && finalNdf < 29)
        ? "moderate"
        : "low";

  return {
    forageFractionPct: Number(foragePct.toFixed(2)),
    ndfPct: Number(finalNdf.toFixed(2)),
    peuNdf240Pct: Number(peuNdf240Pct.toFixed(2)),
    estimatedDmiPctBw: Number(estimatedDmiPctBw.toFixed(2)),
    kpForagePctPerH,
    kpConcPctPerH,
    microbialProteinGPerKgDm: Number(microbialProteinGPerKgDm.toFixed(1)),
    predictedMethaneGPerKgDm: Number(predictedMethaneGPerKgDm.toFixed(1)),
    acidosisRisk,
  };
}
