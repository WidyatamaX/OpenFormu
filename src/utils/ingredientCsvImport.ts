import { MOCK_NUTRIENTS } from "../data/mock-state";
import type { Basis, Ingredient, IngredientCategory, Nutrient } from "../types";
import { escapeCsvCell } from "../storage/exportCsvXlsx";
import { normalizeIngredientToBasis } from "./basis";
import { isThousandGroupedNutrient, parseLocaleDecimal } from "./locale-number";
import { isNutrientValueWithinBounds } from "./tsvPaste";
import { sanitizeText } from "./validators";

export interface CsvImportRowError {
  readonly row: number;
  readonly message: string;
}

export interface CsvIngredientImportResult {
  readonly ingredients: readonly Ingredient[];
  readonly updatedCount: number;
  readonly addedCount: number;
  readonly errors: readonly CsvImportRowError[];
  readonly warnings: readonly string[];
}

const KNOWN_NUTRIENT_IDS = new Set<string>(MOCK_NUTRIENTS.map((n) => n.id));
const CANONICAL_NUTRIENT_UNITS = new Map<string, string>(MOCK_NUTRIENTS.map((n) => [n.id, n.unit]));

const KNOWN_META_FIELDS = new Set<string>([
  "id",
  "name",
  "nameEn",
  "category",
  "pricePerKg",
  "dryMatter",
  "basis",
  "isActive",
  "inclusionMin",
  "inclusionMax",
  "source",
]);

const HEADER_ALIASES: Record<string, string> = {
  id: "id",
  idbahan: "id",
  kode: "id",
  nama: "name",
  name: "name",
  namabahan: "name",
  namaen: "nameEn",
  nameen: "nameEn",
  englishname: "nameEn",
  kategori: "category",
  kategoribahan: "category",
  category: "category",
  harga: "pricePerKg",
  hargakg: "pricePerKg",
  hargaperkg: "pricePerKg",
  hargarpkg: "pricePerKg",
  price: "pricePerKg",
  pricekg: "pricePerKg",
  priceperkg: "pricePerKg",
  bk: "dryMatter",
  dm: "dryMatter",
  drymatter: "dryMatter",
  bahankering: "dryMatter",
  basis: "basis",
  aktif: "isActive",
  isactive: "isActive",
  min: "inclusionMin",
  mininklusi: "inclusionMin",
  inclusionmin: "inclusionMin",
  max: "inclusionMax",
  maks: "inclusionMax",
  maxinklusi: "inclusionMax",
  inclusionmax: "inclusionMax",
  sumber: "source",
  source: "source",
  pk: "nutrient:cp",
  cp: "nutrient:cp",
  proteinkasar: "nutrient:cp",
  crudeprotein: "nutrient:cp",
  me: "nutrient:me_poultry",
  mepoultry: "nutrient:me_poultry",
  meunggas: "nutrient:me_poultry",
  meayam: "nutrient:me_poultry",
  poultryme: "nutrient:me_poultry",
  metabolizableenergy: "nutrient:me_poultry",
  em: "nutrient:me_poultry",
  emunggas: "nutrient:me_poultry",
  emayam: "nutrient:me_poultry",
  energimetabolisunggas: "nutrient:me_poultry",
  tdn: "nutrient:tdn",
  tdnruminansia: "nutrient:tdn",
  lk: "nutrient:ee",
  ee: "nutrient:ee",
  lemakkasar: "nutrient:ee",
  etherextract: "nutrient:ee",
  sk: "nutrient:cf",
  cf: "nutrient:cf",
  seratkasar: "nutrient:cf",
  crudefiber: "nutrient:cf",
  ca: "nutrient:ca",
  kalsium: "nutrient:ca",
  calcium: "nutrient:ca",
  p: "nutrient:p",
  fosfor: "nutrient:p",
  fosfortotal: "nutrient:p",
  totalphosphorus: "nutrient:p",
  ptotal: "nutrient:p",
  lys: "nutrient:lys",
  lisin: "nutrient:lys",
  lysine: "nutrient:lys",
  met: "nutrient:met",
  metionin: "nutrient:met",
  methionine: "nutrient:met",
  metcys: "nutrient:metcys",
  metioninsistin: "nutrient:metcys",
  methioninecystine: "nutrient:metcys",
  thr: "nutrient:thr",
  treonin: "nutrient:thr",
  threonine: "nutrient:thr",
  trp: "nutrient:trp",
  triptofan: "nutrient:trp",
  tryptophan: "nutrient:trp",
  val: "nutrient:val",
  valin: "nutrient:val",
  valine: "nutrient:val",
  sidlys: "nutrient:sid_lys",
  sidlisin: "nutrient:sid_lys",
  sidlysine: "nutrient:sid_lys",
  avp: "nutrient:avp",
  pavail: "nutrient:avp",
  fosfortersedia: "nutrient:avp",
  fosfortersediaavp: "nutrient:avp",
  availablephosphorus: "nutrient:avp",
  na: "nutrient:na",
  natrium: "nutrient:na",
  sodium: "nutrient:na",
  k: "nutrient:k",
  kalium: "nutrient:k",
  potassium: "nutrient:k",
  cl: "nutrient:cl",
  klorida: "nutrient:cl",
  chloride: "nutrient:cl",
  s: "nutrient:s",
  sulfur: "nutrient:s",
  belerang: "nutrient:s",
  deb: "nutrient:deb",
  dcad: "nutrient:dcad",
  ndf: "nutrient:ndf",
  neutraldetergentfiber: "nutrient:ndf",
  adf: "nutrient:adf",
  aciddetergentfiber: "nutrient:adf",
  starch: "nutrient:starch",
  pati: "nutrient:starch",
  betn: "nutrient:betn",
  nfe: "nutrient:betn",
  ekstraktanpanitrogen: "nutrient:betn",
  tannin: "nutrient:tannin",
  tanin: "nutrient:tannin",
  liquidfat: "nutrient:liquid_fat",
  lemakcair: "nutrient:liquid_fat",
  lemakcairmixer: "nutrient:liquid_fat",
  mixerliquidfat: "nutrient:liquid_fat",
};

type RecognizedCsvUnit =
  "%" | "g/kg" | "mg/kg" | "kcal/kg" | "MJ/kg" | "Mcal/kg" | "mEq/kg" | "mEq/100g" | "IU/kg";

const NON_UNIT_PARENTHETICALS = new Set<string>([
  "na",
  "k",
  "cl",
  "s",
  "ca",
  "p",
  "avp",
  "cp",
  "pk",
  "ee",
  "lk",
  "cf",
  "sk",
  "me",
  "em",
  "tdn",
  "ruminansia",
  "ekstrak tanpa nitrogen",
  "nitrogen-free extract",
  "nfe",
  "na+k-cl",
  "na+k-cl-s",
  "dietary electrolyte balance",
  "cation-anion difference",
  "bk",
  "dm",
  "dry matter",
  "bahan kering",
  "as-fed",
  "as fed",
  "asfed",
  "af",
  "rp",
  "rp/kg",
  "rp/kg as-fed",
  "idr",
  "idr/kg",
]);

function normalizeUnitToken(rawToken: string): RecognizedCsvUnit | null {
  const cleaned = rawToken
    .trim()
    .toLowerCase()
    .replace(/\s+(bk|dm|af|as-?fed)$/i, "")
    .replace(/\s+/g, "");
  switch (cleaned) {
    case "%":
    case "pct":
    case "persen":
    case "g/100g":
      return "%";
    case "g/kg":
    case "gr/kg":
      return "g/kg";
    case "mg/kg":
    case "ppm":
      return "mg/kg";
    case "kcal/kg":
    case "kkal/kg":
      return "kcal/kg";
    case "mj/kg":
      return "MJ/kg";
    case "mcal/kg":
      return "Mcal/kg";
    case "meq/kg":
      return "mEq/kg";
    case "meq/100g":
      return "mEq/100g";
    case "iu/kg":
      return "IU/kg";
    default:
      return null;
  }
}

function resolveUnitConversionFactor(
  sourceUnit: RecognizedCsvUnit,
  targetUnit: string,
): number | null {
  if (sourceUnit === targetUnit) return 1;
  switch (targetUnit) {
    case "%":
      if (sourceUnit === "g/kg") return 0.1;
      if (sourceUnit === "mg/kg") return 0.0001;
      return null;
    case "mg/kg":
      if (sourceUnit === "%") return 10_000;
      if (sourceUnit === "g/kg") return 1_000;
      return null;
    case "kcal/kg":
      if (sourceUnit === "MJ/kg") return 1000 / 4.184;
      if (sourceUnit === "Mcal/kg") return 1_000;
      return null;
    case "MJ/kg":
      if (sourceUnit === "kcal/kg") return 4.184 / 1000;
      if (sourceUnit === "Mcal/kg") return 4.184;
      return null;
    case "mEq/kg":
      if (sourceUnit === "mEq/100g") return 10;
      return null;
    case "IU/kg":
      return null;
    default:
      return null;
  }
}

interface ParsedHeaderColumn {
  readonly rawHeader: string;
  readonly key: string;
  readonly nutrientId?: string;
  readonly sourceUnit?: RecognizedCsvUnit;
  readonly targetUnit?: string;
  readonly conversionFactor: number;
  readonly unitError?: string;
}

function extractParenthesizedUnit(rawHeader: string): {
  readonly recognizedUnit?: RecognizedCsvUnit;
  readonly unknownUnitToken?: string;
} {
  const matches = [...rawHeader.matchAll(/\(([^)]+)\)/g)];
  if (matches.length === 0) return {};

  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const inner = (matches[i]?.[1] ?? "").trim();
    if (!inner) continue;
    const unit = normalizeUnitToken(inner);
    if (unit !== null) {
      return { recognizedUnit: unit };
    }
    const lowerInner = inner.toLowerCase().replace(/\s+/g, " ");
    if (!NON_UNIT_PARENTHETICALS.has(lowerInner)) {
      return { unknownUnitToken: inner };
    }
  }
  return {};
}

function normalizeHeaderKey(
  rawHeader: string,
  customLookup: ReadonlyMap<string, string> = new Map(),
  knownNutrientIds: ReadonlySet<string> = KNOWN_NUTRIENT_IDS,
): string {
  const withoutUnits = rawHeader
    .replace(/\([^)]*\)/g, " ")
    .trim()
    .toLowerCase();
  if (knownNutrientIds.has(withoutUnits)) {
    return `nutrient:${withoutUnits}`;
  }
  const customDirect = customLookup.get(withoutUnits);
  if (customDirect) {
    return `nutrient:${customDirect}`;
  }
  const compact = withoutUnits.replace(/[^a-z0-9]/g, "");
  const aliasHit = HEADER_ALIASES[compact];
  if (aliasHit) {
    return aliasHit;
  }
  const customCompact = customLookup.get(compact);
  if (customCompact) {
    return `nutrient:${customCompact}`;
  }
  return knownNutrientIds.has(compact) ? `nutrient:${compact}` : compact;
}

function parseHeaderColumn(
  rawHeader: string,
  customLookup: ReadonlyMap<string, string>,
  knownNutrientIds: ReadonlySet<string>,
  unitMap: ReadonlyMap<string, string>,
): ParsedHeaderColumn {
  const key = normalizeHeaderKey(rawHeader, customLookup, knownNutrientIds);
  if (!key.startsWith("nutrient:")) {
    return { rawHeader, key, conversionFactor: 1 };
  }
  const nutrientId = key.slice("nutrient:".length);
  const targetUnit = unitMap.get(nutrientId);
  const extracted = extractParenthesizedUnit(rawHeader);

  if (extracted.unknownUnitToken !== undefined) {
    return {
      rawHeader,
      key,
      nutrientId,
      ...(targetUnit !== undefined ? { targetUnit } : {}),
      conversionFactor: 1,
      unitError: `Kolom '${rawHeader}' memiliki satuan '${extracted.unknownUnitToken}' yang tidak dikenali untuk ${nutrientId}${targetUnit ? ` (standar: ${targetUnit})` : ""}.`,
    };
  }

  if (extracted.recognizedUnit !== undefined && targetUnit !== undefined) {
    const factor = resolveUnitConversionFactor(extracted.recognizedUnit, targetUnit);
    if (factor === null) {
      return {
        rawHeader,
        key,
        nutrientId,
        sourceUnit: extracted.recognizedUnit,
        targetUnit,
        conversionFactor: 1,
        unitError: `Kolom '${rawHeader}' memakai satuan '${extracted.recognizedUnit}' yang tidak kompatibel dengan satuan standar ${nutrientId} (${targetUnit}).`,
      };
    }
    return {
      rawHeader,
      key,
      nutrientId,
      sourceUnit: extracted.recognizedUnit,
      targetUnit,
      conversionFactor: factor,
    };
  }

  return {
    rawHeader,
    key,
    nutrientId,
    ...(extracted.recognizedUnit !== undefined ? { sourceUnit: extracted.recognizedUnit } : {}),
    ...(targetUnit !== undefined ? { targetUnit } : {}),
    conversionFactor: 1,
  };
}

function detectDelimiterFromText(cleanCsv: string): "," | ";" {
  let commaCount = 0;
  let semiCount = 0;
  let inQuote = false;
  for (let i = 0; i < cleanCsv.length; i += 1) {
    const ch = cleanCsv[i]!;
    if (inQuote) {
      if (ch === '"') {
        if (cleanCsv[i + 1] === '"') {
          i += 1;
        } else {
          inQuote = false;
        }
      }
    } else if (ch === '"') {
      inQuote = true;
    } else if (ch === "\r" || ch === "\n") {
      if (commaCount > 0 || semiCount > 0) {
        break;
      }
    } else if (ch === ",") {
      commaCount += 1;
    } else if (ch === ";") {
      semiCount += 1;
    }
  }
  return semiCount > commaCount ? ";" : ",";
}

export function parseCsvRows(csvText: string): { headers: string[]; rows: string[][] } {
  const clean = csvText.replace(/^\uFEFF/, "");
  if (clean.trim().length === 0) return { headers: [], rows: [] };

  const delimiter = detectDelimiterFromText(clean);
  const allRows: string[][] = [];
  let row: string[] = [];
  let current = "";
  let inQuote = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i]!;
    if (inQuote) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuote = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuote = true;
    } else if (ch === delimiter) {
      row.push(current.trim());
      current = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && clean[i + 1] === "\n") {
        i += 1;
      }
      row.push(current.trim());
      if (row.some((cell) => cell.length > 0)) {
        allRows.push(row);
      }
      row = [];
      current = "";
    } else {
      current += ch;
    }
  }

  row.push(current.trim());
  if (row.some((cell) => cell.length > 0)) {
    allRows.push(row);
  }

  if (allRows.length === 0) return { headers: [], rows: [] };
  return { headers: allRows[0] ?? [], rows: allRows.slice(1) };
}

function parseCategoryValue(raw: string): IngredientCategory | null {
  const v = raw.trim().toLowerCase();
  const map: Record<string, IngredientCategory> = {
    energy: "energy",
    energi: "energy",
    protein: "protein",
    mineral: "mineral",
    premix: "premix",
    forage: "forage",
    hijauan: "forage",
    additive: "additive",
    aditif: "additive",
    enzyme: "enzyme",
    enzim: "enzyme",
  };
  return map[v] ?? null;
}

function parseBasisValue(raw: string): Basis | null {
  const v = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  if (v === "asfed" || v === "af") return "as_fed";
  if (v === "drymatter" || v === "dm" || v === "bk") return "dry_matter";
  return null;
}

function parseBoolFlag(raw: string): boolean | null {
  const v = raw.trim().toLowerCase();
  if (["true", "1", "ya", "yes", "aktif"].includes(v)) return true;
  if (["false", "0", "tidak", "no", "nonaktif"].includes(v)) return false;
  return null;
}

function makeSlugId(name: string, existingIds: Set<string>): string {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "bahan-csv";
  let candidate = base;
  let seq = 2;
  while (existingIds.has(candidate)) {
    candidate = `${base}-${seq}`;
    seq += 1;
  }
  return candidate;
}

export function parseAndMergeIngredientsCsv(
  csvText: string,
  existingIngredients: readonly Ingredient[],
  customNutrients: readonly Nutrient[] = [],
): CsvIngredientImportResult {
  const { headers, rows } = parseCsvRows(csvText);
  if (headers.length === 0 || rows.length === 0) {
    return {
      ingredients: existingIngredients,
      updatedCount: 0,
      addedCount: 0,
      errors: [{ row: 1, message: "Berkas CSV kosong atau hanya berisi header." }],
      warnings: [],
    };
  }

  const knownNutrientIds = new Set<string>([
    ...KNOWN_NUTRIENT_IDS,
    ...customNutrients.map((n) => n.id),
  ]);
  const nutrientUnitMap = new Map<string, string>(CANONICAL_NUTRIENT_UNITS);
  const customLookup = new Map<string, string>();
  for (const n of customNutrients) {
    nutrientUnitMap.set(n.id, n.unit);
    customLookup.set(n.id.toLowerCase(), n.id);
    customLookup.set(n.id.toLowerCase().replace(/[^a-z0-9]/g, ""), n.id);
    const nm = n.name.trim().toLowerCase();
    if (nm) {
      customLookup.set(nm, n.id);
      customLookup.set(nm.replace(/[^a-z0-9]/g, ""), n.id);
    }
    if (n.nameEn) {
      const nme = n.nameEn.trim().toLowerCase();
      customLookup.set(nme, n.id);
      customLookup.set(nme.replace(/[^a-z0-9]/g, ""), n.id);
    }
  }

  const parsedCols = headers.map((h) =>
    parseHeaderColumn(h, customLookup, knownNutrientIds, nutrientUnitMap),
  );
  const errors: CsvImportRowError[] = [];
  const warnings: string[] = [];
  const unknownHeaders: string[] = [];
  const colSpecByKey = new Map<string, ParsedHeaderColumn>();

  for (const col of parsedCols) {
    if (!col.rawHeader.trim()) continue;
    if (col.unitError) {
      errors.push({ row: 1, message: col.unitError });
      warnings.push(col.unitError);
      continue;
    }
    if (KNOWN_META_FIELDS.has(col.key) || col.key.startsWith("nutrient:")) {
      colSpecByKey.set(col.key, col);
    } else {
      unknownHeaders.push(col.rawHeader.trim());
    }
  }

  if (unknownHeaders.length > 0) {
    warnings.push(`Kolom tidak dikenali dan diabaikan: ${unknownHeaders.join(", ")}.`);
  }

  const working = [...existingIngredients];
  const byId = new Map<string, number>();
  const byName = new Map<string, number>();
  const allIds = new Set<string>();

  working.forEach((item, idx) => {
    byId.set(item.id.toLowerCase(), idx);
    byName.set(item.name.trim().toLowerCase(), idx);
    allIds.add(item.id);
  });

  let updatedCount = 0;
  let addedCount = 0;

  const parseNutrientCellValue = (
    colSpec: ParsedHeaderColumn,
    val: string,
    rowNumber: number,
  ): { readonly ok: true; readonly value: number | null } | { readonly ok: false } => {
    const nutrientId = colSpec.nutrientId ?? colSpec.key.slice("nutrient:".length);
    if (/^(n\/a|na|null)$/i.test(val)) {
      return { ok: true, value: null };
    }
    const sourceOrTargetUnit = colSpec.sourceUnit ?? colSpec.targetUnit;
    const parsedVal = parseLocaleDecimal(val, {
      treatSingleThousandDot: isThousandGroupedNutrient(nutrientId, sourceOrTargetUnit),
    });
    if (parsedVal === null) {
      errors.push({ row: rowNumber, message: `Nilai ${nutrientId} '${val}' tidak valid.` });
      return { ok: false };
    }
    const convertedVal =
      colSpec.conversionFactor === 1
        ? parsedVal
        : Number((parsedVal * colSpec.conversionFactor).toFixed(4));
    if (!isNutrientValueWithinBounds(nutrientId, convertedVal, colSpec.targetUnit)) {
      errors.push({
        row: rowNumber,
        message: `Nilai ${nutrientId} '${val}' berada di luar rentang fisik yang valid.`,
      });
      return { ok: false };
    }
    return { ok: true, value: convertedVal };
  };

  rows.forEach((cells, rIdx) => {
    const rowNumber = rIdx + 2;
    const rawMap = new Map<string, string>();
    parsedCols.forEach((col, cIdx) => {
      if (!col.key || col.unitError) return;
      if (!KNOWN_META_FIELDS.has(col.key) && !col.key.startsWith("nutrient:")) return;
      const cell = cells[cIdx];
      if (cell !== undefined) {
        rawMap.set(col.key, cell.trim());
      }
    });

    const idCell = sanitizeText((rawMap.get("id") ?? "").replace(/\r\n|\r|\n/g, " "), {
      maxLength: 100,
    });
    const nameCell = sanitizeText((rawMap.get("name") ?? "").replace(/\r\n|\r|\n/g, " "), {
      maxLength: 160,
    });

    let matchedIdx = idCell ? byId.get(idCell.toLowerCase()) : undefined;
    if (matchedIdx === undefined && nameCell) {
      matchedIdx = byName.get(nameCell.toLowerCase());
    }

    if (matchedIdx !== undefined) {
      // Partial merge pada bahan eksisting: hanya kolom yang diisi yang menimpa nilai lama
      const base = working[matchedIdx]!;
      let rowHasError = false;

      let nextName = base.name;
      if (nameCell) nextName = nameCell;

      const nameEnCell = sanitizeText((rawMap.get("nameEn") ?? "").replace(/\r\n|\r|\n/g, " "), {
        maxLength: 160,
      });
      const nextNameEn = nameEnCell || base.nameEn;

      let nextCategory = base.category;
      const catRaw = rawMap.get("category");
      if (catRaw) {
        const parsedCat = parseCategoryValue(catRaw);
        if (!parsedCat) {
          errors.push({ row: rowNumber, message: `Kategori '${catRaw}' tidak dikenali.` });
          rowHasError = true;
        } else {
          nextCategory = parsedCat;
        }
      }

      let nextPrice = base.pricePerKg;
      const priceRaw = rawMap.get("pricePerKg");
      const hasPriceUpdate = Boolean(priceRaw);
      if (priceRaw) {
        const cleanedPrice = priceRaw.replace(/^rp\.?\s*/i, "").trim();
        const parsedPrice = parseLocaleDecimal(cleanedPrice, { treatSingleThousandDot: true });
        if (parsedPrice === null || parsedPrice < 0) {
          errors.push({ row: rowNumber, message: `Harga '${priceRaw}' tidak valid.` });
          rowHasError = true;
        } else {
          nextPrice = Math.round(parsedPrice);
        }
      }

      let nextDm = base.dryMatter;
      const dmRaw = rawMap.get("dryMatter");
      if (dmRaw) {
        const parsedDm = parseLocaleDecimal(dmRaw, { treatSingleThousandDot: false });
        if (parsedDm === null || parsedDm <= 0 || parsedDm > 100) {
          errors.push({
            row: rowNumber,
            message: `Bahan Kering '${dmRaw}' harus pada rentang (0-100].`,
          });
          rowHasError = true;
        } else {
          nextDm = parsedDm;
        }
      }

      let nextBasis = base.basis;
      const basisRaw = rawMap.get("basis");
      if (basisRaw) {
        const parsedBasis = parseBasisValue(basisRaw);
        if (!parsedBasis) {
          errors.push({ row: rowNumber, message: `Basis '${basisRaw}' harus As-Fed atau BK/DM.` });
          rowHasError = true;
        } else {
          nextBasis = parsedBasis;
        }
      }

      // Konversi nutrien eksisting ke nextBasis terlebih dulu sebelum merge kolom parsial.
      // Saat basis berubah dry_matter -> as_fed bersamaan dengan pembaruan BK, gunakan nextDm
      // agar komposisi BK yang tidak ditimpa tetap konsisten (0% drift saat dinormalkan kembali).
      const conversionSource =
        base.basis === "dry_matter" && nextBasis === "as_fed"
          ? { ...base, dryMatter: nextDm }
          : base;
      const convertedBase =
        base.basis !== nextBasis ? normalizeIngredientToBasis(conversionSource, nextBasis) : base;
      const nextNutrients: Record<string, number | null> = { ...convertedBase.nutrients };

      let nextActive = base.isActive;
      const activeRaw = rawMap.get("isActive");
      if (activeRaw) {
        const parsedBool = parseBoolFlag(activeRaw);
        if (parsedBool !== null) nextActive = parsedBool;
      }

      let minInc = base.inclusion?.min;
      let maxInc = base.inclusion?.max;
      const minRaw = rawMap.get("inclusionMin");
      if (minRaw) {
        const parsedMin = parseLocaleDecimal(minRaw, { treatSingleThousandDot: false });
        if (parsedMin === null || parsedMin < 0 || parsedMin > 100) {
          errors.push({ row: rowNumber, message: `Batas Min '${minRaw}' harus 0-100.` });
          rowHasError = true;
        } else {
          minInc = parsedMin;
        }
      }
      const maxRaw = rawMap.get("inclusionMax");
      if (maxRaw) {
        const parsedMax = parseLocaleDecimal(maxRaw, { treatSingleThousandDot: false });
        if (parsedMax === null || parsedMax < 0 || parsedMax > 100) {
          errors.push({ row: rowNumber, message: `Batas Max '${maxRaw}' harus 0-100.` });
          rowHasError = true;
        } else {
          maxInc = parsedMax;
        }
      }
      if (minInc !== undefined && maxInc !== undefined && minInc > maxInc) {
        errors.push({ row: rowNumber, message: `Min (${minInc}%) melebihi Max (${maxInc}%).` });
        rowHasError = true;
      }

      for (const [colKey, val] of rawMap.entries()) {
        if (!colKey.startsWith("nutrient:") || val === "" || val === "-") continue;
        const colSpec = colSpecByKey.get(colKey);
        if (!colSpec) continue;
        const nutrientId = colSpec.nutrientId ?? colKey.slice("nutrient:".length);
        const parsed = parseNutrientCellValue(colSpec, val, rowNumber);
        if (!parsed.ok) {
          rowHasError = true;
        } else {
          nextNutrients[nutrientId] = parsed.value;
        }
      }

      if (rowHasError) return;

      const sourceRaw = sanitizeText((rawMap.get("source") ?? "").replace(/\r\n|\r|\n/g, " "), {
        maxLength: 400,
      });
      const { priceOverride: existingOverride, ...baseWithoutOverride } = convertedBase;

      const merged: Ingredient = {
        ...baseWithoutOverride,
        name: nextName,
        category: nextCategory,
        pricePerKg: nextPrice,
        ...(!hasPriceUpdate && existingOverride !== undefined
          ? { priceOverride: existingOverride }
          : {}),
        dryMatter: nextDm,
        basis: nextBasis,
        nutrients: nextNutrients,
        source: sourceRaw || base.source,
        ...(nextNameEn ? { nameEn: nextNameEn } : {}),
        ...(nextActive !== undefined ? { isActive: nextActive } : {}),
        ...(minInc !== undefined || maxInc !== undefined
          ? {
              inclusion: {
                ...(minInc !== undefined ? { min: minInc } : {}),
                ...(maxInc !== undefined ? { max: maxInc } : {}),
              },
            }
          : {}),
      };

      working[matchedIdx] = merged;
      byName.set(merged.name.trim().toLowerCase(), matchedIdx);
      updatedCount += 1;
      return;
    }

    // Bahan baru: nama wajib ada
    if (!nameCell) {
      errors.push({ row: rowNumber, message: "Baris bahan baru wajib mengisi kolom nama." });
      return;
    }

    let rowHasError = false;
    const categoryRaw = rawMap.get("category");
    const category = categoryRaw ? parseCategoryValue(categoryRaw) : "energy";
    if (!category) {
      errors.push({ row: rowNumber, message: `Kategori '${categoryRaw ?? ""}' tidak dikenali.` });
      rowHasError = true;
    }

    let pricePerKg = 0;
    const priceRaw = rawMap.get("pricePerKg");
    if (priceRaw) {
      const parsedPrice = parseLocaleDecimal(priceRaw.replace(/^rp\.?\s*/i, "").trim(), {
        treatSingleThousandDot: true,
      });
      if (parsedPrice === null || parsedPrice < 0) {
        errors.push({ row: rowNumber, message: `Harga '${priceRaw}' tidak valid.` });
        rowHasError = true;
      } else {
        pricePerKg = Math.round(parsedPrice);
      }
    }

    let dryMatter = 88;
    const dmRaw = rawMap.get("dryMatter");
    if (dmRaw) {
      const parsedDm = parseLocaleDecimal(dmRaw, { treatSingleThousandDot: false });
      if (parsedDm === null || parsedDm <= 0 || parsedDm > 100) {
        errors.push({ row: rowNumber, message: `BK '${dmRaw}' harus pada rentang (0-100].` });
        rowHasError = true;
      } else {
        dryMatter = parsedDm;
      }
    }

    const basisRaw = rawMap.get("basis");
    const basis = basisRaw ? parseBasisValue(basisRaw) : "as_fed";
    if (!basis) {
      errors.push({ row: rowNumber, message: `Basis '${basisRaw ?? ""}' harus As-Fed atau BK.` });
      rowHasError = true;
    }

    const nutrients: Record<string, number | null> = {};
    for (const id of knownNutrientIds) {
      nutrients[id] = null;
    }

    for (const [colKey, val] of rawMap.entries()) {
      if (!colKey.startsWith("nutrient:") || val === "" || val === "-") continue;
      const colSpec = colSpecByKey.get(colKey);
      if (!colSpec) continue;
      const nutrientId = colSpec.nutrientId ?? colKey.slice("nutrient:".length);
      const parsed = parseNutrientCellValue(colSpec, val, rowNumber);
      if (!parsed.ok) {
        rowHasError = true;
      } else {
        nutrients[nutrientId] = parsed.value;
      }
    }

    let minInc = 0;
    let maxInc = 100;
    const minRaw = rawMap.get("inclusionMin");
    if (minRaw) {
      const parsed = parseLocaleDecimal(minRaw, { treatSingleThousandDot: false });
      if (parsed === null || parsed < 0 || parsed > 100) {
        errors.push({ row: rowNumber, message: `Min inklusi '${minRaw}' tidak valid.` });
        rowHasError = true;
      } else minInc = parsed;
    }
    const maxRaw = rawMap.get("inclusionMax");
    if (maxRaw) {
      const parsed = parseLocaleDecimal(maxRaw, { treatSingleThousandDot: false });
      if (parsed === null || parsed < 0 || parsed > 100) {
        errors.push({ row: rowNumber, message: `Max inklusi '${maxRaw}' tidak valid.` });
        rowHasError = true;
      } else maxInc = parsed;
    }
    if (minInc > maxInc) {
      errors.push({ row: rowNumber, message: `Min (${minInc}%) melebihi Max (${maxInc}%).` });
      rowHasError = true;
    }

    if (rowHasError || !category || !basis) return;

    const newId = idCell && !allIds.has(idCell) ? idCell : makeSlugId(nameCell, allIds);
    allIds.add(newId);
    const activeParsed = rawMap.get("isActive") ? parseBoolFlag(rawMap.get("isActive")!) : true;
    const nameEnCell = sanitizeText((rawMap.get("nameEn") ?? "").replace(/\r\n|\r|\n/g, " "), {
      maxLength: 160,
    });
    const sourceCell =
      sanitizeText((rawMap.get("source") ?? "").replace(/\r\n|\r|\n/g, " "), { maxLength: 400 }) ||
      "Impor CSV Pengguna";

    const added: Ingredient = {
      id: newId,
      name: nameCell,
      category,
      pricePerKg,
      dryMatter,
      basis,
      isActive: activeParsed ?? true,
      inclusion: { min: minInc, max: maxInc },
      nutrients,
      source: sourceCell,
      ...(nameEnCell ? { nameEn: nameEnCell } : {}),
    };

    const nextIdx = working.length;
    working.push(added);
    byId.set(newId.toLowerCase(), nextIdx);
    byName.set(nameCell.toLowerCase(), nextIdx);
    addedCount += 1;
  });

  if (errors.length > 0 && updatedCount + addedCount > 0) {
    warnings.push(`${errors.length} baris dilewati karena nilai tidak valid.`);
  }

  return {
    ingredients: working,
    updatedCount,
    addedCount,
    errors,
    warnings,
  };
}

/** Mengekspor daftar bahan pakan ke CSV termasuk kolom nutrien kustom pengguna. */
export function exportIngredientsToCsv(
  ingredients: readonly Ingredient[],
  customNutrients: readonly Nutrient[] = [],
): string {
  const nutrientCols = [...MOCK_NUTRIENTS, ...customNutrients];
  const header = [
    "id",
    "name",
    "nameEn",
    "category",
    "pricePerKg",
    "dryMatter",
    "basis",
    "isActive",
    "inclusionMin",
    "inclusionMax",
    "source",
    ...nutrientCols.map((n) => `${n.id} (${n.unit})`),
  ];
  const rows = ingredients.map((ing) => [
    ing.id,
    ing.name,
    ing.nameEn ?? "",
    ing.category,
    ing.priceOverride ?? ing.pricePerKg,
    ing.dryMatter,
    ing.basis,
    ing.isActive !== false ? "true" : "false",
    ing.inclusion?.min ?? 0,
    ing.inclusion?.max ?? 100,
    ing.source,
    ...nutrientCols.map((n) => ing.nutrients[n.id] ?? ""),
  ]);
  return "\uFEFF" + [header, ...rows].map((r) => r.map(escapeCsvCell).join(",")).join("\r\n");
}
