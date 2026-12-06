import type { AppLanguage, CompositionItem, Ingredient } from "../types";
import { isRuminantSpecies } from "./species";

export interface DetectedAnimalOriginFeed {
  readonly ingredientId: string;
  readonly name: string;
  readonly nameEn?: string;
  readonly fraction: number;
  readonly asFedFraction: number;
}

export interface FeedSafetyEstimationNote {
  readonly label: string;
  readonly leadText: string;
  readonly moistureHighlight: string;
  readonly tailText: string;
  readonly fullText: string;
}

export interface FeedSafetyTextNote {
  readonly label: string;
  readonly text: string;
}

export interface RuminantActiveAnimalFeedAlert {
  readonly title: string;
  readonly body: string;
  readonly ingredientNames: readonly string[];
}

export interface FeedSafetyNotesBundle {
  readonly isRuminant: boolean;
  readonly sectionTitle: string;
  readonly pdfNoteBoxTitle: string;
  readonly estimation: FeedSafetyEstimationNote;
  readonly antinutrient: FeedSafetyTextNote;
  readonly ruminantAnimalProteinNote: FeedSafetyTextNote | null;
  readonly detectedAnimalFeeds: readonly DetectedAnimalOriginFeed[];
  readonly ruminantActiveAlert: RuminantActiveAnimalFeedAlert | null;
}

/**
 * Daftar ID bahan baku asal hewan pada katalog bawaan (MOCK_INGREDIENTS & HARTADI_FEEDS)
 * yang harus dihindari pada ransum ruminansia (sumber protein hewani, tepung ikan/udang/kepiting,
 * tepung daging & tulang/MBM, tepung darah, tepung bulu/ikutan unggas, tepung tulang, pupa serangga,
 * bekicot, serta lemak unggas renderan).
 *
 * Produk susu/whey (sapi air susu/skim/whey) dan mineral cangkang kapur (kulit kerang)
 * sengaja tidak dimasukkan karena berbeda dari larangan protein jaringan hewani/BSE.
 */
const KNOWN_ANIMAL_ORIGIN_FEED_IDS: ReadonlySet<string> = new Set([
  "fish-meal-local",
  "hartadi-t12-0001", // Bekicot/keong daging kering
  "hartadi-t12-0003", // Bekicot/keong keseluruhan kering
  "hartadi-t12-0007", // Darah hewan kering (blood meal)
  "hartadi-t12-0009", // Tepung daging (meat meal)
  "hartadi-t12-0011", // Tepung daging dan tulang (MBM)
  "hartadi-t12-0069", // Tepung ikan (fish hydrolyzed)
  "hartadi-t12-0083", // Kepiting kering (blue crab)
  "hartadi-t12-0125", // Tepung ikan sardine
  "hartadi-t12-0175", // Tepung ikan anchovy
  "hartadi-t12-0177", // Konsentrat protein ikan
  "hartadi-t12-0179", // Cairan ikan / fish solubles
  "hartadi-t12-0181", // Tepung ikan kecil campuran
  "hartadi-t12-0183", // Tepung ikan putih
  "hartadi-t12-0343", // Kepala udang dan kulit (shrimp carapaces)
  "hartadi-t12-0345", // Tepung udang keseluruhan
  "hartadi-t12-0383", // Tepung bulu unggas (feather meal)
  "hartadi-t12-0385", // Sisa penetasan unggas (hatchery by-product)
  "hartadi-t12-0387", // Tepung bulu + kepala + jeroan unggas
  "hartadi-t12-0409", // Tepung ikan merah (redfish)
  "hartadi-t12-0455", // Tepung ikan tuna
  "hartadi-t15-005", // Tepung tulang (feeding bone meal)
  "hartadi-t15-007", // Tepung tulang dikukus (steamed bone meal)
  "kearl-t26-silkworm-pupae", // Tepung pupa ulat sutra
  "nrc94-fish-meal-anchovy-65",
  "nrc94-fish-meal-herring-72",
  "nrc94-fish-meal-menhaden-60",
  "nrc94-poultry-byproduct-meal",
  "nrc94-poultry-fat",
]);

/**
 * Frasa nabati/mineral yang mengandung kata mirip jaringan hewan (mis. "daging buah kelapa",
 * "coconut, meats", "kacang bulu", "kulit kerang") sehingga harus dinetralkan sebelum pencocokan pola.
 */
const PLANT_OR_MINERAL_LOOKALIKE_RE =
  /\b(?:daging\s+buah|coconut,\s*meats?|palm,\s*cohune,\s*meats?|kacang\s+bulu|milk\s+stage|kulit\s+kerang|oyster\s*shell)\b/gi;

const ANIMAL_ORIGIN_FEED_PATTERNS: readonly RegExp[] = [
  // Ikan & konsentrat/ekstrak ikan
  /\b(?:tepung\s*,?\s*ikan|konsentrat\s+protein\s+ikan|cairan\s+ikan|calran\s+ikan|fish[\s-]*meal|fish\s+protein|fish\s+solubles|fish,\s*(?:whole|sardine|anchovy|white|redfish|tuna|herring|menhaden)|anchovy|menhaden|herring|krill|tepung\s+cumi|squid\s+meal)\b/i,
  // Daging, tulang, MBM, produk ikutan hewan renderan
  /\b(?:mbm|meat\s*(?:and|&|with)?\s*bone\s*meal|meat[\s-]*meal|animal,\s*meat|tepung\s+daging|sisa\s+daging|bone[\s-]*meal|tepung\s+tulang|rendered\s+animal|animal\s+by-?product|produk\s+ikutan\s+hewan|protein\s+hewani)\b/i,
  // Darah
  /\b(?:blood[\s-]*meal|animal,\s*blood|tepung\s+darah|darah\s+hewan)\b/i,
  // Bulu, hasil ikutan unggas, jeroan, lemak hewani renderan
  /\b(?:feather[\s-]*meal|poultry,\s*feathers|tepung\s*,?\s*bulu|bulu\s+(?:unggas|ayam)|poultry[\s-]+by-?product|hasil\s+ikutan\s+unggas|poultry,\s*(?:hatchery|viscera)|sisa\s+penetasan\s+unggas|pbm|poultry[\s-]+fat|lemak\s+ayam|lemak\s+hewani|tallow|lard)\b/i,
  // Krustasea, moluska, serangga, cacing
  /\b(?:shrimp[\s-]*meal|shrimp,\s*(?:whole|carapaces)|kepala\s+udang|tepung\s+udang|udang,\s*keseluruhan|crab[\s-]*meal|crab,\s*blue|kepiting|bekicot|daging\s+keong|keseluruhan\s+keong|snail,\s*african|silkworm|pupa\s+ulat\s+sutra|tepung\s+pupa|maggot|bsf|black\s+soldier\s+fly|tepung\s+larva|tepung\s+cacing|earthworm[\s-]*meal|insect[\s-]*meal|tepung\s+serangga|tepung\s+jangkrik|cricket[\s-]*meal)\b/i,
];

const DAIRY_EXEMPT_RE =
  /\b(?:air\s+susu|skim\s*milk|skimmilk|whey|buttermilk|milk\s+replacer|cattle,\s*(?:milk|skimmilk|whey))\b/i;

/**
 * Mengembalikan true bila bahan pakan berasal dari jaringan/produk protein atau lemak hewan
 * yang perlu diwaspadai atau dihindari pada ternak ruminansia.
 * Aman terhadap bahan nabati (mis. daging buah kelapa, kacang bulu, bungkil kedelai),
 * mineral anorganik/cangkang (kapur, DCP, premix, kulit kerang), dan produk susu/whey.
 */
export function isAnimalOriginFeed(ingredient: Ingredient): boolean {
  const idLower = ingredient.id.trim().toLowerCase();
  if (KNOWN_ANIMAL_ORIGIN_FEED_IDS.has(idLower)) {
    return true;
  }

  // Hijauan, premix, aditif sintetis, dan enzim tidak dianggap sumber protein jaringan hewani
  if (
    ingredient.category === "forage" ||
    ingredient.category === "premix" ||
    ingredient.category === "additive" ||
    ingredient.category === "enzyme"
  ) {
    return false;
  }

  const rawText = `${ingredient.id} ${ingredient.name} ${ingredient.nameEn ?? ""}`;
  if (DAIRY_EXEMPT_RE.test(rawText)) {
    return false;
  }

  const sanitized = rawText.replace(PLANT_OR_MINERAL_LOOKALIKE_RE, " ");
  return ANIMAL_ORIGIN_FEED_PATTERNS.some((pattern) => pattern.test(sanitized));
}

/**
 * Mendeteksi seluruh bahan pakan asal hewan yang benar-benar terpakai (fraction > 0)
 * di dalam komposisi ransum, diurutkan dari porsi terbesar ke terkecil.
 */
export function detectAnimalOriginFeeds(
  composition: readonly CompositionItem[],
  ingredients: readonly Ingredient[],
): DetectedAnimalOriginFeed[] {
  if (composition.length === 0 || ingredients.length === 0) {
    return [];
  }

  const ingMap = new Map<string, Ingredient>(ingredients.map((item) => [item.id, item]));
  const seen = new Set<string>();
  const detected: DetectedAnimalOriginFeed[] = [];

  for (const item of composition) {
    if (!Number.isFinite(item.fraction) || item.fraction <= 1e-6) {
      continue;
    }
    if (seen.has(item.ingredientId)) {
      continue;
    }
    const ing = ingMap.get(item.ingredientId);
    if (!ing || !isAnimalOriginFeed(ing)) {
      continue;
    }
    seen.add(item.ingredientId);
    detected.push({
      ingredientId: ing.id,
      name: ing.name,
      ...(ing.nameEn ? { nameEn: ing.nameEn } : {}),
      fraction: item.fraction,
      asFedFraction: item.asFedFraction ?? item.fraction,
    });
  }

  detected.sort((a, b) => b.fraction - a.fraction);
  return detected;
}

export interface BuildFeedSafetyNotesInput {
  readonly species: string | undefined;
  readonly composition: readonly CompositionItem[];
  readonly ingredients: readonly Ingredient[];
  readonly language?: AppLanguage | undefined;
}

/**
 * Menyusun catatan lapangan & keamanan pakan yang seragam untuk UI (ResultsPanel)
 * serta seluruh format ekspor (PDF, CSV, XLSX) dalam Bahasa Indonesia dan Inggris.
 */
export function buildFeedSafetyNotes(input: BuildFeedSafetyNotesInput): FeedSafetyNotesBundle {
  const language: AppLanguage = input.language ?? "id";
  const isRuminant = isRuminantSpecies(input.species);
  const detectedAnimalFeeds = detectAnimalOriginFeeds(input.composition, input.ingredients);

  const estimation: FeedSafetyEstimationNote =
    language === "id"
      ? {
          label: "Catatan lapangan",
          leadText:
            "Hasil komposisi ini adalah estimasi berbasis data tabel bahan. Nutrisi aktual di lapangan dapat berbeda bergantung varietas, umur panen, penyimpanan, dan asal bahan; faktor paling berpengaruh adalah ",
          moistureHighlight: "kadar air (Bahan Kering)",
          tailText: " yang sering tidak diukur langsung saat pencampuran.",
          fullText:
            "Hasil komposisi ini adalah estimasi berbasis data tabel bahan. Nutrisi aktual di lapangan dapat berbeda bergantung varietas, umur panen, penyimpanan, dan asal bahan; faktor paling berpengaruh adalah KADAR AIR (Bahan Kering) yang sering tidak diukur langsung saat pencampuran.",
        }
      : {
          label: "Field note",
          leadText:
            "These figures are table-based estimates. Actual field nutrition can vary depending on crop variety, harvest stage, storage, and origin; the largest factor is ",
          moistureHighlight: "moisture content (Dry Matter)",
          tailText: " which is rarely measured directly during farm mixing.",
          fullText:
            "These figures are table-based estimates. Actual field nutrition can vary depending on crop variety, harvest stage, storage, and origin; the largest factor is moisture content (Dry Matter) which is rarely measured directly during farm mixing.",
        };

  const antinutrient: FeedSafetyTextNote =
    language === "id"
      ? {
          label: "Zat antinutrisi",
          text: "Waspadai zat antinutrisi pada bahan pakan (seperti tanin, mimosin pada lamtoro/kaliandra, asam sianida/HCN pada singkong, daun singkong, atau onggok segar, fitat, serta mikotoksin/jamur). Terapkan batas inklusi aman dan pengolahan yang tepat (pelayuan, pengeringan, fermentasi, atau pemanasan) sebelum diberikan ke ternak.",
        }
      : {
          label: "Antinutritional factors",
          text: "Watch for antinutritional factors in feed ingredients (such as tannins, mimosine in leucaena/calliandra, hydrocyanic acid/HCN in fresh cassava roots, leaves, or pomace, phytate, and mycotoxins/mold). Apply safe inclusion limits and proper processing (wilting, drying, fermentation, or heat treatment) before feeding.",
        };

  const ruminantAnimalProteinNote: FeedSafetyTextNote | null = isRuminant
    ? language === "id"
      ? {
          label: "Protein hewani pada ruminansia",
          text: "Untuk ternak ruminansia (sapi, kerbau, kambing, domba), hindari penggunaan bahan sumber protein hewani (seperti tepung daging dan tulang/MBM, tepung darah, tepung bulu, tepung ikan, atau produk ikutan hewan lainnya). Secara fisiologis ruminansia adalah herbivora; pemberian protein hewani melanggar regulasi keamanan pakan serta berisiko memicu BSE (penyakit sapi gila) dan gangguan rumen/metabolik.",
        }
      : {
          label: "Avoid animal-origin protein (ruminants)",
          text: "For ruminant livestock (cattle, buffalo, goats, sheep), avoid animal-origin protein ingredients (such as meat and bone meal/MBM, blood meal, feather meal, fish meal, or other animal by-products). Ruminants are physiological herbivores; feeding animal protein violates feed-safety regulations and risks BSE (mad cow disease) as well as rumen and metabolic disorders.",
        }
    : null;

  let ruminantActiveAlert: RuminantActiveAnimalFeedAlert | null = null;
  if (isRuminant && detectedAnimalFeeds.length > 0) {
    const ingredientNames = detectedAnimalFeeds.map((item) =>
      language === "id" ? item.name : (item.nameEn ?? item.name),
    );
    const joinedNames = ingredientNames.join(", ");
    ruminantActiveAlert =
      language === "id"
        ? {
            title: "PERINGATAN KEAMANAN RUMINANSIA: TERDETEKSI BAHAN ASAL HEWAN",
            body: `Ransum ruminansia ini mengandung bahan asal hewan: ${joinedNames}. Segera keluarkan atau nonaktifkan bahan tersebut dan ganti dengan sumber protein nabati (mis. bungkil kedelai, bungkil kopra, leguminosa) untuk mematuhi regulasi keamanan pakan serta mencegah risiko BSE (penyakit sapi gila) dan gangguan rumen.`,
            ingredientNames,
          }
        : {
            title: "RUMINANT SAFETY WARNING: ANIMAL-ORIGIN FEED DETECTED",
            body: `This ruminant ration includes animal-origin ingredient(s): ${joinedNames}. Remove or deactivate these ingredients and replace them with plant protein sources (e.g., soybean meal, copra meal, legumes) to comply with feed-safety regulations and prevent BSE (mad cow disease) and rumen disorders.`,
            ingredientNames,
          };
  }

  return {
    isRuminant,
    sectionTitle:
      language === "id" ? "CATATAN LAPANGAN DAN KEAMANAN PAKAN" : "FIELD AND FEED SAFETY NOTES",
    pdfNoteBoxTitle:
      language === "id"
        ? "CATATAN LAPANGAN, KADAR AIR & KEAMANAN PAKAN"
        : "FIELD NOTES, MOISTURE (DRY MATTER) & FEED SAFETY",
    estimation,
    antinutrient,
    ruminantAnimalProteinNote,
    detectedAnimalFeeds,
    ruminantActiveAlert,
  };
}
