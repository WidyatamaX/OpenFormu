import type { NutrientConstraint, Requirement } from "../types";
import { convertNutrientValue } from "../utils/basis";
import { isRuminantSpecies } from "../utils/species";

interface LiteratureRangeSpec {
  readonly ee: {
    readonly min: number;
    readonly max: number;
    readonly idealTarget: number;
    readonly citation: string;
  };
  readonly cf: {
    readonly min?: number;
    readonly max: number;
    readonly idealTarget: number;
    readonly citation: string;
  };
}

/**
 * Rentang fisiologis normal Lemak Kasar (EE/LK) dan Serat Kasar (CF/SK) dari literatur nutrisi resmi
 * untuk melengkapi standar primer (seperti Kearl 1982, NRC 1988, dan NRC 1994) yang tidak mencantumkan
 * kolom EE atau CF pada tabel utamanya.
 *
 * Setiap nilai tambahan ditandai `sourceType: "literature_range"` beserta `sourceCitation` eksplisit.
 */
const DEFAULT_LITERATURE_SPEC: LiteratureRangeSpec = {
  ee: {
    min: 2.0,
    max: 7.0,
    idealTarget: 4.0,
    citation: "Rentang panduan umum nutrisi ternak (lemak kasar 2-7%)",
  },
  cf: {
    max: 12.0,
    idealTarget: 6.0,
    citation: "Rentang panduan umum nutrisi ternak (serat kasar <= 12%)",
  },
};

const LITERATURE_EE_CF_BY_SPECIES: Readonly<
  Partial<Record<Requirement["species"], LiteratureRangeSpec>>
> = {
  cattle_dairy: {
    ee: {
      min: 2.0,
      max: 7.0,
      idealTarget: 4.5,
      citation: "NASEM (2021) Dairy Cattle 8th Ed. - rentang normal lemak kasar 2-7% BK",
    },
    cf: {
      min: 15.0,
      max: 28.0,
      idealTarget: 19.0,
      citation: "NRC (1988) & NASEM (2021) Dairy Cattle - rentang normal serat kasar 15-28% BK",
    },
  },
  cattle_beef: {
    ee: {
      min: 2.0,
      max: 6.0,
      idealTarget: 3.5,
      citation: "NASEM (2016) Beef Cattle 8th Ed. - rentang normal lemak kasar 2-6% BK",
    },
    cf: {
      min: 12.0,
      max: 30.0,
      idealTarget: 18.0,
      citation: "NASEM (2016) Beef Cattle & SNI 3148-2:2017 - rentang normal serat kasar 12-30% BK",
    },
  },
  sheep: {
    ee: {
      min: 2.0,
      max: 6.0,
      idealTarget: 3.5,
      citation: "NRC (2007) Small Ruminants - rentang normal lemak kasar 2-6% BK",
    },
    cf: {
      min: 14.0,
      max: 32.0,
      idealTarget: 20.0,
      citation: "NRC (2007) Small Ruminants & SNI 8819:2019 - rentang normal serat kasar 14-32% BK",
    },
  },
  goat: {
    ee: {
      min: 2.0,
      max: 6.0,
      idealTarget: 3.5,
      citation: "NRC (2007) Small Ruminants - rentang normal lemak kasar 2-6% BK",
    },
    cf: {
      min: 14.0,
      max: 32.0,
      idealTarget: 20.0,
      citation: "NRC (2007) Small Ruminants & SNI 8819:2019 - rentang normal serat kasar 14-32% BK",
    },
  },
  broiler: {
    ee: {
      min: 3.0,
      max: 8.0,
      idealTarget: 5.0,
      citation: "SNI 8173:2015 & Leeson & Summers (2005) - rentang normal lemak kasar 3-8% As-Fed",
    },
    cf: {
      max: 5.0,
      idealTarget: 3.5,
      citation: "SNI 8173:2015 & Leeson & Summers (2005) - batas normal serat kasar <= 5% As-Fed",
    },
  },
  layer: {
    ee: {
      min: 2.5,
      max: 7.0,
      idealTarget: 4.5,
      citation:
        "SNI 8290:2016 & Leeson & Summers (2005) - rentang normal lemak kasar 2,5-7% As-Fed",
    },
    cf: {
      max: 7.0,
      idealTarget: 5.0,
      citation: "SNI 8290:2016 & Leeson & Summers (2005) - batas normal serat kasar <= 7% As-Fed",
    },
  },
  duck: {
    ee: {
      min: 3.0,
      max: 7.0,
      idealTarget: 4.5,
      citation:
        "SNI 3908-3910:2017 & Leeson & Summers (2005) - rentang normal lemak kasar 3-7% As-Fed",
    },
    cf: {
      max: 7.0,
      idealTarget: 5.0,
      citation:
        "SNI 3908-3910:2017 & Leeson & Summers (2005) - batas normal serat kasar <= 7% As-Fed",
    },
  },
  swine: {
    ee: {
      min: 2.5,
      max: 7.0,
      idealTarget: 4.5,
      citation:
        "NRC (2012) Nutrient Requirements of Swine 11th Ed. - lemak kasar normal 2,5-7% As-Fed",
    },
    cf: {
      max: 7.0,
      idealTarget: 4.5,
      citation:
        "NRC (2012) Nutrient Requirements of Swine 11th Ed. - serat kasar maksimal 7% As-Fed",
    },
  },
  fish: {
    ee: {
      min: 4.0,
      max: 10.0,
      idealTarget: 6.5,
      citation: "NRC (2011) Nutrient Requirements of Fish and Shrimp - lemak kasar normal 4-10%",
    },
    cf: {
      max: 8.0,
      idealTarget: 5.0,
      citation: "NRC (2011) Fish and Shrimp & SNI Pakan Ikan - serat kasar maksimal 8%",
    },
  },
  buras: {
    ee: {
      min: 3.0,
      max: 7.0,
      idealTarget: 4.5,
      citation:
        "SNI 7783:2013 & Leeson & Summers (2005) - lemak kasar normal ayam buras 3-7% As-Fed",
    },
    cf: {
      max: 7.0,
      idealTarget: 5.0,
      citation: "SNI 7783:2013 - serat kasar maksimal 7% As-Fed",
    },
  },
  quail: {
    ee: {
      min: 2.5,
      max: 7.0,
      idealTarget: 4.5,
      citation: "NRC (1994) & Leeson & Summers (2005) - lemak kasar normal puyuh 2,5-7% As-Fed",
    },
    cf: {
      max: 6.0,
      idealTarget: 4.5,
      citation: "Leeson & Summers (2005) - serat kasar maksimal puyuh 6% As-Fed",
    },
  },
  turkey: {
    ee: {
      min: 3.0,
      max: 8.0,
      idealTarget: 5.0,
      citation: "NRC (1994) & Leeson & Summers (2005) - lemak kasar normal kalkun 3-8% As-Fed",
    },
    cf: {
      max: 6.0,
      idealTarget: 4.0,
      citation: "Leeson & Summers (2005) - serat kasar maksimal kalkun 6% As-Fed",
    },
  },
  goose: {
    ee: {
      min: 2.5,
      max: 7.0,
      idealTarget: 4.5,
      citation: "NRC (1994) & Leeson & Summers (2005) - lemak kasar normal angsa 2,5-7% As-Fed",
    },
    cf: {
      max: 8.0,
      idealTarget: 5.5,
      citation: "Leeson & Summers (2005) - serat kasar maksimal angsa 8% As-Fed",
    },
  },
  buffalo: {
    ee: {
      min: 2.0,
      max: 6.0,
      idealTarget: 3.5,
      citation: "Kearl (1982) & ICAR (2013) Buffaloes - lemak kasar normal 2-6% BK",
    },
    cf: {
      min: 16.0,
      max: 32.0,
      idealTarget: 22.0,
      citation: "ICAR (2013) Nutrient Requirements of Buffaloes - serat kasar normal 16-32% BK",
    },
  },
  goat_sheep: {
    ee: {
      min: 2.0,
      max: 6.0,
      idealTarget: 3.5,
      citation: "NRC (2007) Small Ruminants - rentang normal lemak kasar 2-6% BK",
    },
    cf: {
      min: 14.0,
      max: 32.0,
      idealTarget: 20.0,
      citation: "NRC (2007) Small Ruminants & SNI 8819:2019 - rentang normal serat kasar 14-32% BK",
    },
  },
  custom: DEFAULT_LITERATURE_SPEC,
};

function isConcentrateProfile(req: Requirement): boolean {
  return /konsentrat|concentrate|ksp\d/i.test(`${req.name} ${req.phase} ${req.source}`);
}

function convertLiteraturePercent(
  value: number,
  fromBasis: Requirement["basis"],
  toBasis: Requirement["basis"],
  referenceDm: number,
): number {
  if (fromBasis === toBasis) return value;
  const converted = convertNutrientValue(value, fromBasis, toBasis, referenceDm);
  if (converted === null) return value;
  return Math.round(converted * 10) / 10;
}

/**
 * Melengkapi kendala `ee` (Lemak Kasar) dan `cf` (Serat Kasar) yang kosong pada suatu standar nutrien
 * menggunakan rentang fisiologis normal literatur resmi tanpa menimpa data primer yang sudah ada.
 */
export function enrichRequirementWithLiteratureRanges(req: Requirement): Requirement {
  const hasEe = req.constraints.some((c) => c.nutrientId === "ee");
  const hasCf = req.constraints.some((c) => c.nutrientId === "cf");
  if (hasEe && hasCf) return req;

  const spec = LITERATURE_EE_CF_BY_SPECIES[req.species] ?? DEFAULT_LITERATURE_SPEC;
  const isRuminant = isRuminantSpecies(req.species);
  const concentrate = isConcentrateProfile(req);
  const nativeBasis: Requirement["basis"] = isRuminant ? "dry_matter" : "as_fed";
  const needsBasisConversion = req.basis !== nativeBasis;
  const referenceDm = isRuminant && !concentrate ? 55 : 88;
  const basisNote = needsBasisConversion
    ? ` (dikonversi ke basis ${req.basis === "dry_matter" ? "BK" : "As-Fed"} pada acuan BK ${referenceDm}%)`
    : "";
  const conv = (v: number) => convertLiteraturePercent(v, nativeBasis, req.basis, referenceDm);
  const nextConstraints: NutrientConstraint[] = [...req.constraints];

  // Sisipkan setelah energi (tdn / me_poultry) atau cp agar urutan tabel tetap rapi
  const anchorIdx = nextConstraints.findIndex(
    (c) => c.nutrientId === "tdn" || c.nutrientId === "me_poultry" || c.nutrientId === "cp",
  );
  const insertAt = anchorIdx >= 0 ? anchorIdx + 1 : nextConstraints.length;
  const additions: NutrientConstraint[] = [];

  if (!hasEe) {
    additions.push({
      nutrientId: "ee",
      min: conv(spec.ee.min),
      max: conv(spec.ee.max),
      idealTarget: conv(spec.ee.idealTarget),
      enabled: true,
      tier: "P3",
      sourceType: "literature_range",
      sourceCitation: `${spec.ee.citation}${basisNote}`,
    });
  }

  if (!hasCf) {
    // Konsentrat ruminansia punya batas maksimal serat kasar lebih rendah (<= 14% BK) dibanding ransum komplit (TMR)
    if (concentrate && isRuminant) {
      additions.push({
        nutrientId: "cf",
        max: conv(14.0),
        idealTarget: conv(10.0),
        enabled: true,
        tier: "P3",
        sourceType: "literature_range",
        sourceCitation: `SNI 3148:2017 & SNI 8819:2019 - batas serat kasar konsentrat ruminansia <= 14% BK${basisNote}`,
      });
    } else {
      additions.push({
        nutrientId: "cf",
        ...(spec.cf.min !== undefined ? { min: conv(spec.cf.min) } : {}),
        max: conv(spec.cf.max),
        idealTarget: conv(spec.cf.idealTarget),
        enabled: true,
        tier: "P3",
        sourceType: "literature_range",
        sourceCitation: `${spec.cf.citation}${basisNote}`,
      });
    }
  }

  nextConstraints.splice(insertAt, 0, ...additions);
  return {
    ...req,
    constraints: nextConstraints,
  };
}

export function enrichRequirementsWithLiteratureRanges(
  requirements: readonly Requirement[],
): readonly Requirement[] {
  return requirements.map(enrichRequirementWithLiteratureRanges);
}
