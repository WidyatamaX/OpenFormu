import type { Basis, Ingredient, NutrientResult, Requirement, RumenEvaluation } from "../types";
import { normalizeIngredientToBasis } from "../utils/basis";
import { resolveNutrientValue } from "../utils/equations";
import { isPoultrySpecies, isRuminantSpecies } from "../utils/species";

const NON_RUMINANT_SPECIES = new Set([
  "swine",
  "pig",
  "hog",
  "fish",
  "catfish",
  "tilapia",
  "shrimp",
  "prawn",
  "rabbit",
  "horse",
  "equine",
  "dog",
  "cat",
  "pet",
  "monogastric",
]);

const NON_RUMINANT_PREFIXES = [
  "swine_",
  "pig_",
  "fish_",
  "poultry_",
  "broiler_",
  "layer_",
  "duck_",
  "rabbit_",
  "horse_",
] as const;

function isKnownNonRuminantSpecies(species: string | undefined): boolean {
  if (!species) return false;
  if (isPoultrySpecies(species)) return true;
  const normalized = species.trim().toLowerCase();
  if (NON_RUMINANT_SPECIES.has(normalized)) return true;
  return NON_RUMINANT_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function isOrganicFeedCategory(category: Ingredient["category"]): boolean {
  return category === "forage" || category === "energy" || category === "protein";
}

/** Memeriksa apakah profil kebutuhan atau komposisi aktif relevan untuk evaluator rumen CNCPS/NASEM. */
export function isRumenEvaluationRelevant(
  requirement: Requirement,
  ingredients: readonly Ingredient[],
  fractionsByIngredientId?: ReadonlyMap<string, number>,
): boolean {
  if (isRuminantSpecies(requirement.species)) return true;
  if (isKnownNonRuminantSpecies(requirement.species)) return false;
  return ingredients.some((ing) => {
    if (ing.category !== "forage") return false;
    if (!fractionsByIngredientId) return true;
    return (fractionsByIngredientId.get(ing.id) ?? 0) > 1e-6;
  });
}

/**
 * PR-05: Evaluator biologis rumen pasca-solve berbasis persamaan aljabar
 * CNCPS v6.5 / NASEM 2021, NRC (2001) Eq 5-1..5-3, & teori fill NDF Mertens (1997).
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
  const forageEntries: Array<{
    readonly frac: number;
    readonly dryMatter: number;
    readonly ndf: number;
  }> = [];
  let ndfPct = 0;
  let peuNdf240Pct = 0;
  let cpPct = 0;
  let tdnPct = 0;
  let eePct = 0;
  let starchPct = 0;
  let hasAnyTdn = false;
  let hasAnyCp = false;
  let hasAnyNdf = false;
  let knownTdnOrganicFrac = 0;
  let knownTdnOrganicWeightedSum = 0;
  let unknownTdnOrganicFrac = 0;
  let knownCpOrganicFrac = 0;
  let knownCpOrganicWeightedSum = 0;
  let unknownCpOrganicFrac = 0;

  for (const ing of normalizedIngredients) {
    const frac = dmFractions.get(ing.id) ?? 0;
    if (frac <= 1e-9) continue;

    const dmIng = ing.basis === "dry_matter" ? ing : normalizeIngredientToBasis(ing, "dry_matter");
    const isForage = dmIng.category === "forage";
    const isOrganic = isOrganicFeedCategory(dmIng.category);

    const rawCp = resolveNutrientValue(dmIng, "cp");
    const rawTdn = resolveNutrientValue(dmIng, "tdn");
    const rawEe = resolveNutrientValue(dmIng, "ee");
    const rawCf = resolveNutrientValue(dmIng, "cf");
    const rawNdf = resolveNutrientValue(dmIng, "ndf");
    const rawAdf = resolveNutrientValue(dmIng, "adf");
    const rawStarch = resolveNutrientValue(dmIng, "starch");
    const rawBetn = resolveNutrientValue(dmIng, "betn");

    const hasFiniteCp = rawCp !== null && Number.isFinite(rawCp);
    const hasFiniteTdn = rawTdn !== null && Number.isFinite(rawTdn);
    const ee = rawEe !== null && Number.isFinite(rawEe) ? Math.max(0, rawEe) : 0;

    // Gunakan NDF aktual jika non-null; estimasi dari SK hanya saat SK finite > 0 (tanpa fabrikasi 4.5% saat cf=null/0).
    let ndf = 0;
    let hasItemNdf = false;
    if (rawNdf !== null && Number.isFinite(rawNdf)) {
      ndf = Math.max(0, Math.min(100, rawNdf));
      hasItemNdf = true;
    } else if (rawCf !== null && Number.isFinite(rawCf)) {
      ndf =
        rawCf <= 0 ? 0 : isForage ? Math.min(88, rawCf * 1.95 + 4.5) : Math.min(95, rawCf * 1.85);
      hasItemNdf = true;
    }
    if (hasItemNdf) hasAnyNdf = true;

    let cpForMix = 0;
    if (hasFiniteCp) {
      hasAnyCp = true;
      cpForMix = Math.max(0, rawCp);
      cpPct += frac * cpForMix;
      if (isOrganic) {
        knownCpOrganicFrac += frac;
        knownCpOrganicWeightedSum += frac * cpForMix;
      }
    } else if (isOrganic) {
      // Bahan organik tanpa data lab CP jangan langsung dianggap 0% agar tidak meruntuhkan plafon N rumen.
      unknownCpOrganicFrac += frac;
    }

    // Bahan organik tanpa data TDN diestimasi dari ADF/NDF (Linn & Martin / NRC) atau direnormalisasi dari bahan organik diketahui,
    // sementara nilai eksplisit tdn=0 tetap dipertahankan sebagai 0%.
    if (hasFiniteTdn) {
      hasAnyTdn = true;
      const safeTdn = Math.max(0, rawTdn);
      tdnPct += frac * safeTdn;
      if (isOrganic) {
        knownTdnOrganicFrac += frac;
        knownTdnOrganicWeightedSum += frac * safeTdn;
      }
    } else if (isOrganic) {
      if (rawAdf !== null && Number.isFinite(rawAdf) && rawAdf > 0) {
        const estTdn = Math.min(82, Math.max(35, 88.9 - 0.779 * rawAdf));
        hasAnyTdn = true;
        tdnPct += frac * estTdn;
        knownTdnOrganicFrac += frac;
        knownTdnOrganicWeightedSum += frac * estTdn;
      } else if (hasItemNdf && ndf > 0) {
        const estTdn = Math.min(82, Math.max(35, 84 - 0.45 * ndf));
        hasAnyTdn = true;
        tdnPct += frac * estTdn;
        knownTdnOrganicFrac += frac;
        knownTdnOrganicWeightedSum += frac * estTdn;
      } else {
        unknownTdnOrganicFrac += frac;
      }
    }

    // Pati / karbohidrat cepat terfermentasi: gunakan data lab `starch` bila ada;
    // bila null pada konsentrat energi/protein tinggi BETN/NFC, estimasi proksi pati agar deteksi SARA tetap hidup.
    let starch = 0;
    if (rawStarch !== null && Number.isFinite(rawStarch)) {
      starch = Math.max(0, rawStarch);
    } else if (dmIng.category === "energy") {
      if (rawBetn !== null && Number.isFinite(rawBetn) && rawBetn > 0) {
        starch = rawBetn * (rawBetn >= 55 ? 0.78 : 0.45);
      } else if (hasItemNdf && hasFiniteCp) {
        const approxNfc = Math.max(0, 100 - cpForMix - ndf - ee - 6);
        starch = approxNfc * 0.7;
      }
    } else if (dmIng.category === "protein") {
      if (rawBetn !== null && Number.isFinite(rawBetn) && rawBetn > 0) {
        starch = rawBetn * 0.15;
      }
    }

    if (isForage) {
      forageFrac += frac;
      forageEntries.push({ frac, dryMatter: dmIng.dryMatter, ndf });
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
    eePct += frac * ee;
    starchPct += frac * starch;
  }

  // Imputasi proporsional untuk fraksi organik tanpa data lab TDN/CP agar campuran parsial-null tidak runtuh mendekati 0.
  if (unknownTdnOrganicFrac > 1e-6 && knownTdnOrganicFrac > 1e-6) {
    tdnPct += unknownTdnOrganicFrac * (knownTdnOrganicWeightedSum / knownTdnOrganicFrac);
  }
  if (unknownCpOrganicFrac > 1e-6 && knownCpOrganicFrac > 1e-6) {
    cpPct += unknownCpOrganicFrac * (knownCpOrganicWeightedSum / knownCpOrganicFrac);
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

  // Laju alir NRC (2001) Eq 5-1..5-3 berbasis DMI (% BW), % konsentrat, & bobot per bahan hijauan basah vs kering
  const foragePct = forageFrac * 100;
  const concPct = 100 - foragePct;

  let rawKpForage: number;
  if (forageFrac > 1e-6 && forageEntries.length > 0) {
    let kpWeightedSum = 0;
    for (const entry of forageEntries) {
      const itemKp =
        entry.dryMatter < 55
          ? 3.054 + 0.614 * estimatedDmiPctBw
          : 3.362 + 0.479 * estimatedDmiPctBw - 0.007 * concPct - 0.017 * entry.ndf;
      kpWeightedSum += entry.frac * itemKp;
    }
    rawKpForage = kpWeightedSum / forageFrac;
  } else {
    rawKpForage = 3.362 + 0.479 * estimatedDmiPctBw - 0.007 * concPct - 0.017 * finalNdf;
  }
  const kpForagePctPerH = Number(Math.max(1.5, rawKpForage).toFixed(2));
  const kpConcPctPerH = Number(
    Math.max(2.5, 2.904 + 1.375 * estimatedDmiPctBw - 0.02 * concPct).toFixed(2),
  );

  // Sintesis Protein Mikroba Rumen (NASEM 2021): ~130 g MCP / kg TDN tercerna, dibatasi ketersediaan N rumen.
  // Bedakan data null (tidak diketahui) vs nilai aktual 0 agar tidak melonjak ke 75 saat TDN=0 atau melepas plafon N saat CP=0.
  const tdnBasedMcp = hasAnyTdn ? 130 * (Math.max(0, finalTdn) / 100) : 75;
  const cpCeilingMcp = hasAnyCp ? Math.max(0, finalCp) * 10 * 0.68 : tdnBasedMcp;
  const microbialProteinGPerKgDm = Math.max(0, Math.min(tdnBasedMcp, cpCeilingMcp));

  // Estimasi Emisi Metana Enterik ringan (g CH4 / kg DM, aproksimasi linear terinspirasi Moraes et al. 2014)
  const predictedMethaneGPerKgDm = Math.max(
    8,
    13.5 + 0.24 * finalNdf - 0.85 * Math.max(0, finalEe - 2.5),
  );

  const acidosisRisk: RumenEvaluation["acidosisRisk"] =
    foragePct < 20 ||
    (hasAnyNdf && finalNdf < 24) ||
    finalStarch > 38 ||
    (finalStarch > 30 && (peuNdf240Pct < 5 || foragePct < 40))
      ? "high"
      : foragePct < 35 ||
          (hasAnyNdf && finalNdf < 29) ||
          finalStarch > 28 ||
          (hasAnyNdf && peuNdf240Pct < 4.5 && finalStarch > 22)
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
