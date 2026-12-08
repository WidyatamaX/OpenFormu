import type {
  AppLanguage,
  ConflictDiagnostic,
  ConstraintTier,
  FormulationStatus,
  IisItem,
  IngredientCategory,
  LegacyConstraintTier,
  Nutrient,
  NutrientStatus,
} from "../types";
import { normalizeConstraintTier } from "../utils/priorityTier";
import { translateDynamicText } from "./dynamic-patterns";
import { getLocaleDictionary } from "./locales";
import { SUPPORTED_LANGUAGES, type ExtraLanguage, type LanguageOptionMeta } from "./locales/types";

export { SUPPORTED_LANGUAGES, type ExtraLanguage, type LanguageOptionMeta };

/** Returns metadata (native name, short code, English name) for an AppLanguage. */
export function getLanguageMeta(language: AppLanguage): LanguageOptionMeta {
  return SUPPORTED_LANGUAGES.find((item) => item.code === language) ?? SUPPORTED_LANGUAGES[0]!;
}

/** Cycles to the next supported language in catalog order. */
export function getNextLanguage(language: AppLanguage): AppLanguage {
  const idx = SUPPORTED_LANGUAGES.findIndex((item) => item.code === language);
  const nextIdx = idx < 0 ? 0 : (idx + 1) % SUPPORTED_LANGUAGES.length;
  return SUPPORTED_LANGUAGES[nextIdx]!.code;
}

/**
 * Selects a localized UI string across all 8 supported languages (`id`, `en`, `es`, `fr`, `de`, `zh-CN`, `ja`, `ko`).
 * Uses synchronous O(1) dictionary lookup + dynamic template translation with zero async waterfall.
 */
export function pickLang(language: AppLanguage, idText: string, enText: string): string {
  if (language === "id") return idText;
  if (language === "en") return enText;
  const dict = getLocaleDictionary(language);
  const exact = dict[enText];
  if (exact !== undefined) return exact;
  return translateDynamicText(language, enText);
}

const CATEGORY_LABELS: Record<IngredientCategory, Readonly<Record<AppLanguage, string>>> = {
  energy: {
    id: "Energi",
    en: "Energy",
    es: "Energía",
    fr: "Énergie",
    de: "Energie",
    "zh-CN": "能量",
    ja: "エネルギー",
    ko: "에너지",
  },
  protein: {
    id: "Protein",
    en: "Protein",
    es: "Proteína",
    fr: "Protéine",
    de: "Protein",
    "zh-CN": "蛋白",
    ja: "蛋白質",
    ko: "단백질",
  },
  forage: {
    id: "Hijauan",
    en: "Forage",
    es: "Forraje",
    fr: "Fourrage",
    de: "Grundfutter",
    "zh-CN": "粗饲料",
    ja: "粗飼料",
    ko: "조사료",
  },
  mineral: {
    id: "Mineral",
    en: "Mineral",
    es: "Mineral",
    fr: "Minéral",
    de: "Mineral",
    "zh-CN": "矿物质",
    ja: "ミネラル",
    ko: "광물질",
  },
  premix: {
    id: "Premix",
    en: "Premix",
    es: "Premezcla",
    fr: "Prémélange",
    de: "Vormischung",
    "zh-CN": "预混料",
    ja: "プレミックス",
    ko: "프리믹스",
  },
  additive: {
    id: "Aditif",
    en: "Additive",
    es: "Aditivo",
    fr: "Additif",
    de: "Zusatzstoff",
    "zh-CN": "添加剂",
    ja: "添加物",
    ko: "첨가제",
  },
  enzyme: {
    id: "Enzim",
    en: "Enzyme",
    es: "Enzima",
    fr: "Enzyme",
    de: "Enzym",
    "zh-CN": "酶制剂",
    ja: "酵素",
    ko: "효소",
  },
};

export function getCategoryLabel(language: AppLanguage, category: IngredientCategory): string {
  return CATEGORY_LABELS[category][language];
}

const SPECIES_LABELS: Record<string, Readonly<Record<AppLanguage, string>>> = {
  broiler: {
    id: "Ayam Broiler",
    en: "Broiler Chicken",
    es: "Pollo de engorde",
    fr: "Poulet de chair",
    de: "Masthähnchen",
    "zh-CN": "肉鸡",
    ja: "ブロイラー",
    ko: "육계",
  },
  layer: {
    id: "Ayam Layer",
    en: "Layer Chicken",
    es: "Gallina ponedora",
    fr: "Poule pondeuse",
    de: "Legehenne",
    "zh-CN": "蛋鸡",
    ja: "採卵鶏",
    ko: "산란계",
  },
  buras: {
    id: "Ayam Buras / Kampung",
    en: "Native Chicken",
    es: "Pollo criollo",
    fr: "Poulet fermier",
    de: "Landhuhn",
    "zh-CN": "土鸡",
    ja: "地鶏",
    ko: "토종닭",
  },
  duck: {
    id: "Itik / Bebek",
    en: "Duck",
    es: "Pato",
    fr: "Canard",
    de: "Ente",
    "zh-CN": "鸭",
    ja: "アヒル",
    ko: "오리",
  },
  quail: {
    id: "Burung Puyuh",
    en: "Japanese Quail",
    es: "Codorniz japonesa",
    fr: "Caille japonaise",
    de: "Japanwachtel",
    "zh-CN": "鹌鹑",
    ja: "ウズラ",
    ko: "메추리",
  },
  turkey: {
    id: "Kalkun",
    en: "Turkey",
    es: "Pavo",
    fr: "Dinde",
    de: "Pute",
    "zh-CN": "火鸡",
    ja: "七面鳥",
    ko: "칠면조",
  },
  goose: {
    id: "Angsa",
    en: "Goose",
    es: "Ganso",
    fr: "Oie",
    de: "Gans",
    "zh-CN": "鹅",
    ja: "ガチョウ",
    ko: "거위",
  },
  cattle_beef: {
    id: "Sapi Potong",
    en: "Beef Cattle",
    es: "Ganado de carne",
    fr: "Bovin allaitant",
    de: "Mastrind",
    "zh-CN": "肉牛",
    ja: "肉用牛",
    ko: "한우/육우",
  },
  cattle_dairy: {
    id: "Sapi Perah",
    en: "Dairy Cattle",
    es: "Ganado lechero",
    fr: "Vache laitière",
    de: "Milchkuh",
    "zh-CN": "奶牛",
    ja: "乳牛",
    ko: "젖소",
  },
  buffalo: {
    id: "Kerbau",
    en: "Domestic Buffalo",
    es: "Búfalo doméstico",
    fr: "Buffle domestique",
    de: "Wasserbüffel",
    "zh-CN": "水牛",
    ja: "水牛",
    ko: "물소",
  },
  sheep: {
    id: "Domba",
    en: "Sheep",
    es: "Ovino",
    fr: "Mouton",
    de: "Schaf",
    "zh-CN": "绵羊",
    ja: "ヒツジ",
    ko: "면양",
  },
  goat: {
    id: "Kambing",
    en: "Goat",
    es: "Caprino",
    fr: "Chèvre",
    de: "Ziege",
    "zh-CN": "山羊",
    ja: "ヤギ",
    ko: "염소",
  },
  goat_sheep: {
    id: "Kambing / Domba",
    en: "Goat / Sheep",
    es: "Caprino / Ovino",
    fr: "Chèvre / Mouton",
    de: "Ziege / Schaf",
    "zh-CN": "山羊 / 绵羊",
    ja: "ヤギ / ヒツジ",
    ko: "염소 / 면양",
  },
};

const NUTRIENT_SHORT_LABELS: Record<string, Readonly<Record<AppLanguage, string>>> = {
  cp: {
    id: "PK",
    en: "CP",
    es: "PB",
    fr: "MAT",
    de: "XP",
    "zh-CN": "粗蛋白",
    ja: "CP",
    ko: "조단백",
  },
  me_poultry: {
    id: "EM",
    en: "ME",
    es: "EM",
    fr: "EM",
    de: "ME",
    "zh-CN": "代谢能",
    ja: "ME",
    ko: "ME",
  },
  tdn: {
    id: "TDN",
    en: "TDN",
    es: "NDT",
    fr: "TDN",
    de: "TDN",
    "zh-CN": "TDN",
    ja: "TDN",
    ko: "TDN",
  },
  ee: {
    id: "LK",
    en: "EE",
    es: "EE",
    fr: "MG",
    de: "XL",
    "zh-CN": "粗脂肪",
    ja: "EE",
    ko: "조지방",
  },
  cf: {
    id: "SK",
    en: "CF",
    es: "FB",
    fr: "CB",
    de: "XF",
    "zh-CN": "粗纤维",
    ja: "CF",
    ko: "조섬유",
  },
  ca: { id: "Ca", en: "Ca", es: "Ca", fr: "Ca", de: "Ca", "zh-CN": "钙", ja: "Ca", ko: "Ca" },
  p: { id: "P", en: "P", es: "P", fr: "P", de: "P", "zh-CN": "磷", ja: "P", ko: "P" },
  lys: {
    id: "Lys",
    en: "Lys",
    es: "Lys",
    fr: "Lys",
    de: "Lys",
    "zh-CN": "赖氨酸",
    ja: "Lys",
    ko: "Lys",
  },
  met: {
    id: "Met",
    en: "Met",
    es: "Met",
    fr: "Met",
    de: "Met",
    "zh-CN": "蛋氨酸",
    ja: "Met",
    ko: "Met",
  },
  metcys: {
    id: "M+S",
    en: "M+C",
    es: "M+C",
    fr: "M+C",
    de: "M+C",
    "zh-CN": "蛋+胱",
    ja: "M+C",
    ko: "M+C",
  },
  thr: {
    id: "Thr",
    en: "Thr",
    es: "Thr",
    fr: "Thr",
    de: "Thr",
    "zh-CN": "苏氨酸",
    ja: "Thr",
    ko: "Thr",
  },
  trp: {
    id: "Trp",
    en: "Trp",
    es: "Trp",
    fr: "Trp",
    de: "Trp",
    "zh-CN": "色氨酸",
    ja: "Trp",
    ko: "Trp",
  },
  val: {
    id: "Val",
    en: "Val",
    es: "Val",
    fr: "Val",
    de: "Val",
    "zh-CN": "缬氨酸",
    ja: "Val",
    ko: "Val",
  },
  sid_lys: {
    id: "SID Lys",
    en: "SID Lys",
    es: "SID Lys",
    fr: "SID Lys",
    de: "SID Lys",
    "zh-CN": "可消化赖",
    ja: "SID Lys",
    ko: "SID Lys",
  },
  avp: {
    id: "AvP",
    en: "AvP",
    es: "P disp.",
    fr: "P disp.",
    de: "vP",
    "zh-CN": "有效磷",
    ja: "AvP",
    ko: "유효인",
  },
  na: { id: "Na", en: "Na", es: "Na", fr: "Na", de: "Na", "zh-CN": "钠", ja: "Na", ko: "Na" },
  k: { id: "K", en: "K", es: "K", fr: "K", de: "K", "zh-CN": "钾", ja: "K", ko: "K" },
  cl: { id: "Cl", en: "Cl", es: "Cl", fr: "Cl", de: "Cl", "zh-CN": "氯", ja: "Cl", ko: "Cl" },
  s: { id: "S", en: "S", es: "S", fr: "S", de: "S", "zh-CN": "硫", ja: "S", ko: "S" },
  deb: {
    id: "dEB",
    en: "dEB",
    es: "dEB",
    fr: "dEB",
    de: "dEB",
    "zh-CN": "dEB",
    ja: "dEB",
    ko: "dEB",
  },
  dcad: {
    id: "DCAD",
    en: "DCAD",
    es: "DCAD",
    fr: "DCAD",
    de: "DCAD",
    "zh-CN": "DCAD",
    ja: "DCAD",
    ko: "DCAD",
  },
  ndf: {
    id: "NDF",
    en: "NDF",
    es: "FDN",
    fr: "NDF",
    de: "NDF",
    "zh-CN": "NDF",
    ja: "NDF",
    ko: "NDF",
  },
  adf: {
    id: "ADF",
    en: "ADF",
    es: "FDA",
    fr: "ADF",
    de: "ADF",
    "zh-CN": "ADF",
    ja: "ADF",
    ko: "ADF",
  },
  starch: {
    id: "Pati",
    en: "Starch",
    es: "Almidón",
    fr: "Amidon",
    de: "Stärke",
    "zh-CN": "淀粉",
    ja: "デンプン",
    ko: "전분",
  },
  betn: {
    id: "BETN",
    en: "NFE",
    es: "ELN",
    fr: "ENA",
    de: "NfE",
    "zh-CN": "无氮浸出物",
    ja: "NFE",
    ko: "NFE",
  },
  tannin: {
    id: "Tanin",
    en: "Tannin",
    es: "Tanino",
    fr: "Tanin",
    de: "Tannin",
    "zh-CN": "单宁",
    ja: "タンニン",
    ko: "탄닌",
  },
  liquid_fat: {
    id: "Lmk Cair",
    en: "Liq Fat",
    es: "Grasa líq.",
    fr: "Gr. liq.",
    de: "Fl. Fett",
    "zh-CN": "液体脂肪",
    ja: "液状脂",
    ko: "액상지방",
  },
};

const NUTRIENT_FULL_LABELS: Record<string, Readonly<Record<ExtraLanguage, string>>> = {
  cp: {
    es: "Proteína bruta",
    fr: "Protéine brute",
    de: "Rohprotein",
    "zh-CN": "粗蛋白",
    ja: "粗蛋白質",
    ko: "조단백질",
  },
  me_poultry: {
    es: "EM avícola",
    fr: "EM volaille",
    de: "Umsetzbare Energie (Geflügel)",
    "zh-CN": "家禽代谢能",
    ja: "家禽代謝エネルギー",
    ko: "가금 대사에너지",
  },
  tdn: {
    es: "Nutrientes digestibles totales (NDT)",
    fr: "Nutriments digestibles totaux (TDN)",
    de: "TDN (Wiederkäuer)",
    "zh-CN": "总消化养分 (TDN)",
    ja: "可消化養分総量 (TDN)",
    ko: "가소화양분총량 (TDN)",
  },
  ee: {
    es: "Extracto etéreo (Grasa)",
    fr: "Matière grasse brute",
    de: "Rohfett",
    "zh-CN": "粗脂肪",
    ja: "粗脂肪",
    ko: "조지방",
  },
  cf: {
    es: "Fibra bruta",
    fr: "Cellulose brute",
    de: "Rohfaser",
    "zh-CN": "粗纤维",
    ja: "粗繊維",
    ko: "조섬유",
  },
  ca: { es: "Calcio", fr: "Calcium", de: "Calcium", "zh-CN": "钙", ja: "カルシウム", ko: "칼슘" },
  p: {
    es: "Fósforo total",
    fr: "Phosphore total",
    de: "Gesamtphosphor",
    "zh-CN": "总磷",
    ja: "総リン",
    ko: "총인",
  },
  lys: { es: "Lisina", fr: "Lysine", de: "Lysin", "zh-CN": "赖氨酸", ja: "リジン", ko: "라이신" },
  met: {
    es: "Metionina",
    fr: "Méthionine",
    de: "Methionin",
    "zh-CN": "蛋氨酸",
    ja: "メチオニン",
    ko: "메티오닌",
  },
  metcys: {
    es: "Metionina + Cistina",
    fr: "Méthionine + Cystine",
    de: "Methionin + Cystin",
    "zh-CN": "蛋氨酸 + 胱氨酸",
    ja: "メチオニン＋シスチン",
    ko: "메티오닌 + 시스틴",
  },
  thr: {
    es: "Treonina",
    fr: "Thréonine",
    de: "Threonin",
    "zh-CN": "苏氨酸",
    ja: "スレオニン",
    ko: "트레오닌",
  },
  trp: {
    es: "Triptófano",
    fr: "Tryptophane",
    de: "Tryptophan",
    "zh-CN": "色氨酸",
    ja: "トリプトファン",
    ko: "트립토판",
  },
  val: { es: "Valina", fr: "Valine", de: "Valin", "zh-CN": "缬氨酸", ja: "バリン", ko: "발린" },
  sid_lys: {
    es: "Lisina SID",
    fr: "Lysine SID",
    de: "SID Lysin",
    "zh-CN": "标准回肠可消化赖氨酸",
    ja: "SID リジン",
    ko: "SID 라이신",
  },
  avp: {
    es: "Fósforo disponible (AvP)",
    fr: "Phosphore disponible (AvP)",
    de: "Verfügbarer Phosphor (AvP)",
    "zh-CN": "有效磷 (AvP)",
    ja: "有効リン (AvP)",
    ko: "유효인 (AvP)",
  },
  na: {
    es: "Sodio (Na)",
    fr: "Sodium (Na)",
    de: "Natrium (Na)",
    "zh-CN": "钠 (Na)",
    ja: "ナトリウム (Na)",
    ko: "나트륨 (Na)",
  },
  k: {
    es: "Potasio (K)",
    fr: "Potassium (K)",
    de: "Kalium (K)",
    "zh-CN": "钾 (K)",
    ja: "カリウム (K)",
    ko: "칼륨 (K)",
  },
  cl: {
    es: "Cloruro (Cl)",
    fr: "Chlorure (Cl)",
    de: "Chlorid (Cl)",
    "zh-CN": "氯 (Cl)",
    ja: "塩素 (Cl)",
    ko: "염소 (Cl)",
  },
  s: {
    es: "Azufre (S)",
    fr: "Soufre (S)",
    de: "Schwefel (S)",
    "zh-CN": "硫 (S)",
    ja: "硫黄 (S)",
    ko: "황 (S)",
  },
  deb: {
    es: "dEB (Balance electrolítico)",
    fr: "dEB (Équilibre électrolytique)",
    de: "dEB (Elektrolytbilanz)",
    "zh-CN": "日粮电解质平衡 (dEB)",
    ja: "電解質バランス (dEB)",
    ko: "전해질 균형 (dEB)",
  },
  dcad: {
    es: "DCAD (Diferencia catión-anión)",
    fr: "DCAD (Bilan alimentaire cations-anions)",
    de: "DCAD (Kationen-Anionen-Bilanz)",
    "zh-CN": "阴阳离子差 (DCAD)",
    ja: "陽陰イオン差 (DCAD)",
    ko: "양이온-음이온 차 (DCAD)",
  },
  ndf: {
    es: "Fibra detergente neutra (FDN)",
    fr: "Fibre détergente neutre (NDF)",
    de: "Neutral-Detergenzien-Faser (NDF)",
    "zh-CN": "中性洗涤纤维 (NDF)",
    ja: "中性デタージェント繊維 (NDF)",
    ko: "중성세제불용섬유 (NDF)",
  },
  adf: {
    es: "Fibra detergente ácida (FDA)",
    fr: "Fibre détergente acide (ADF)",
    de: "Säure-Detergenzien-Faser (ADF)",
    "zh-CN": "酸性洗涤纤维 (ADF)",
    ja: "酸性デタージェント繊維 (ADF)",
    ko: "산성세제불용섬유 (ADF)",
  },
  starch: {
    es: "Almidón",
    fr: "Amidon",
    de: "Stärke",
    "zh-CN": "淀粉",
    ja: "デンプン",
    ko: "전분",
  },
  betn: {
    es: "Extracto libre de nitrógeno (ELN)",
    fr: "Extractif non azoté (ENA)",
    de: "Stickstofffreie Extraktstoffe (NfE)",
    "zh-CN": "无氮浸出物 (NFE)",
    ja: "可溶無窒素物 (NFE)",
    ko: "가용무질소물 (NFE)",
  },
  tannin: { es: "Tanino", fr: "Tanin", de: "Tannin", "zh-CN": "单宁", ja: "タンニン", ko: "탄닌" },
  liquid_fat: {
    es: "Grasa líquida en mezcladora",
    fr: "Matière grasse liquide",
    de: "Flüssigfett im Mischer",
    "zh-CN": "混合机液体脂肪",
    ja: "ミキサー液状油脂",
    ko: "배합기 액상 지방",
  },
};

/** Nama lengkap nutrien sesuai bahasa aktif. */
export function getNutrientFullName(nutrient: Nutrient, language: AppLanguage): string {
  if (language === "id") return nutrient.name;
  if (language === "en") return nutrient.nameEn ?? nutrient.name;
  return NUTRIENT_FULL_LABELS[nutrient.id]?.[language] ?? nutrient.nameEn ?? nutrient.name;
}

/** Singkatan nutrien standar (mis. Protein Kasar -> PK, Energi Metabolis -> EM). */
export function getNutrientShortName(nutrient: Nutrient, language: AppLanguage): string {
  const short = NUTRIENT_SHORT_LABELS[nutrient.id];
  if (short) {
    return short[language];
  }
  return getNutrientFullName(nutrient, language);
}

/** Mengembalikan singkatan saat Mode Simpel aktif, atau nama lengkap saat Mode Lanjutan aktif. */
export function getNutrientDisplayName(
  nutrient: Nutrient,
  language: AppLanguage,
  simpleMode: boolean,
): string {
  return simpleMode
    ? getNutrientShortName(nutrient, language)
    : getNutrientFullName(nutrient, language);
}

export function getSpeciesLabelI18n(language: AppLanguage, species: string): string {
  const entry = SPECIES_LABELS[species];
  if (!entry) return species;
  return entry[language];
}

const FORMULATION_STATUS_LABELS: Readonly<
  Record<FormulationStatus, Readonly<Record<AppLanguage, string>>>
> = {
  optimal: {
    id: "Optimal",
    en: "Optimal",
    es: "Óptimo",
    fr: "Optimal",
    de: "Optimal",
    "zh-CN": "最优",
    ja: "最適",
    ko: "최적",
  },
  near_feasible: {
    id: "Mendekati Target",
    en: "Closest Fit",
    es: "Aproximado",
    fr: "Approché",
    de: "Annäherung",
    "zh-CN": "接近目标",
    ja: "目標近似",
    ko: "목표 근접",
  },
  infeasible: {
    id: "Formula Tidak Ditemukan",
    en: "Infeasible",
    es: "Inviable",
    fr: "Irréalisable",
    de: "Unlösbar",
    "zh-CN": "无可行解",
    ja: "解なし",
    ko: "배합 불가",
  },
  error: {
    id: "Kesalahan Solver",
    en: "Solver Error",
    es: "Error del solver",
    fr: "Erreur solveur",
    de: "Solver-Fehler",
    "zh-CN": "求解器错误",
    ja: "ソルバーエラー",
    ko: "솔버 오류",
  },
};

export function getFormulationStatusLabel(
  language: AppLanguage,
  status: FormulationStatus,
): string {
  return FORMULATION_STATUS_LABELS[status][language];
}

const NUTRIENT_STATUS_LABELS: Readonly<
  Record<NutrientStatus, Readonly<Record<AppLanguage, string>>>
> = {
  met: {
    id: "Terpenuhi",
    en: "Met",
    es: "Cumplido",
    fr: "Atteint",
    de: "Erfüllt",
    "zh-CN": "达标",
    ja: "充足",
    ko: "충족",
  },
  below_min: {
    id: "Kurang",
    en: "Below Min",
    es: "Bajo mín.",
    fr: "Sous min",
    de: "Unter Min.",
    "zh-CN": "偏低",
    ja: "不足",
    ko: "부족",
  },
  above_max: {
    id: "Lebih",
    en: "Above Max",
    es: "Sobre máx.",
    fr: "Sur max",
    de: "Über Max.",
    "zh-CN": "偏高",
    ja: "超過",
    ko: "초과",
  },
  unconstrained: {
    id: "Bebas",
    en: "Free",
    es: "Libre",
    fr: "Libre",
    de: "Frei",
    "zh-CN": "不限",
    ja: "制限なし",
    ko: "자유",
  },
};

export function getNutrientStatusLabel(language: AppLanguage, status: NutrientStatus): string {
  return NUTRIENT_STATUS_LABELS[status][language];
}

const TIER_LABELS: Readonly<Record<ConstraintTier, Readonly<Record<AppLanguage, string>>>> = {
  P1: {
    id: "P1 · Mutlak",
    en: "P1 · Mandatory",
    es: "P1 · Obligatorio",
    fr: "P1 · Obligatoire",
    de: "P1 · Zwingend",
    "zh-CN": "P1 · 绝对必须",
    ja: "P1 · 必須",
    ko: "P1 · 필수",
  },
  P2: {
    id: "P2 · Tinggi",
    en: "P2 · High",
    es: "P2 · Alta",
    fr: "P2 · Haute",
    de: "P2 · Hoch",
    "zh-CN": "P2 · 高优先级",
    ja: "P2 · 高",
    ko: "P2 · 높음",
  },
  P3: {
    id: "P3 · Standar",
    en: "P3 · Standard",
    es: "P3 · Estándar",
    fr: "P3 · Standard",
    de: "P3 · Standard",
    "zh-CN": "P3 · 标准",
    ja: "P3 · 標準",
    ko: "P3 · 표준",
  },
  P4: {
    id: "P4 · Fleksibel",
    en: "P4 · Flexible",
    es: "P4 · Flexible",
    fr: "P4 · Flexible",
    de: "P4 · Flexibel",
    "zh-CN": "P4 · 弹性",
    ja: "P4 · 柔軟",
    ko: "P4 · 유연",
  },
  P5: {
    id: "P5 · Minimal",
    en: "P5 · Minimal",
    es: "P5 · Mínima",
    fr: "P5 · Minimale",
    de: "P5 · Minimal",
    "zh-CN": "P5 · 最低",
    ja: "P5 · 最小",
    ko: "P5 · 최소",
  },
};

const TIER_DESCRIPTIONS: Readonly<Record<ConstraintTier, Readonly<Record<AppLanguage, string>>>> = {
  P1: {
    id: "Batas wajib prioritas tertinggi (batas minimal tidak dilonggarkan; batas maksimal mengikuti plafon +2,5% saat Mode Toleransi Target aktif atau 0% saat ketat).",
    en: "Highest-priority mandatory bound (min is never relaxed; max follows the +2.5% cap when Flexible Bounds is active or 0% in strict mode).",
    es: "Límite obligatorio de máxima prioridad (el mínimo nunca se relaja; el máximo sigue +2,5% con límites flexibles o 0% en modo estricto).",
    fr: "Borne obligatoire prioritaire (le min n'est jamais relâché ; le max suit +2,5 % en mode flexible ou 0 % en mode strict).",
    de: "Höchste Pflichtpriorität (Min. wird nie gelockert; Max. folgt +2,5 % bei flexiblen Grenzen bzw. 0 % im strengen Modus).",
    "zh-CN": "最高优先级硬性约束（下限永不放宽；上限在弹性容差下最多 +2.5%，严格模式下为 0%）。",
    ja: "最優先の必須制約（下限は緩和せず、上限は柔軟モードで +2.5%、厳格モードで 0%）。",
    ko: "최우선 필수 제약(최소값은 완화하지 않으며, 최대값은 유연 모드 +2.5% 또는 엄격 모드 0%).",
  },
  P2: {
    id: "Prioritas tinggi; dipertahankan sangat ketat dan menjadi pilihan terakhir saat relaksasi.",
    en: "High priority; tightly preserved and among the last bounds to relax.",
    es: "Prioridad alta; se preserva estrictamente y es de los últimos límites en relajarse.",
    fr: "Haute priorité ; préservée strictement et parmi les dernières bornes relâchées.",
    de: "Hohe Priorität; streng geschützt und erst ganz zuletzt gelockert.",
    "zh-CN": "高优先级；严格保留，仅在最后阶段才放宽。",
    ja: "高優先度；厳密に維持され、緩和対象としては最後になります。",
    ko: "높은 우선순위; 엄격히 유지되며 완화 시 가장 마지막에 조정됩니다.",
  },
  P3: {
    id: "Prioritas standar seimbang antara ketepatan nutrisi dan efisiensi biaya ransum.",
    en: "Standard balanced priority between nutritional accuracy and ration cost.",
    es: "Prioridad estándar equilibrada entre precisión nutricional y costo de ración.",
    fr: "Priorité standard équilibrée entre précision nutritionnelle et coût de ration.",
    de: "Ausgewogene Standardpriorität zwischen Nährstoffgenauigkeit und Rationskosten.",
    "zh-CN": "标准优先级，在营养精度与日粮成本之间保持平衡。",
    ja: "栄養精度と配合コストのバランスを取る標準優先度。",
    ko: "영양 정확도와 배합 비용 사이의 균형을 맞추는 표준 우선순위.",
  },
  P4: {
    id: "Prioritas fleksibel; memberi ruang lebih longgar saat harga atau ketersediaan bahan ketat.",
    en: "Flexible priority; allows wider tolerance when feed costs or supply are tight.",
    es: "Prioridad flexible; permite mayor margen cuando el costo o la oferta de ingredientes son ajustados.",
    fr: "Priorité flexible ; tolérance élargie lorsque les coûts ou disponibilités sont tendus.",
    de: "Flexible Priorität; größerer Spielraum bei knapper Verfügbarkeit oder hohen Preisen.",
    "zh-CN": "弹性优先级；在原料价格或供应紧张时提供更大容差空间。",
    ja: "柔軟優先度；原料価格や供給が厳しい際により広い許容幅を確保します。",
    ko: "유연 우선순위; 원료 가격이나 수급이 빠듯할 때 더 넓은 허용 폭을 제공합니다.",
  },
  P5: {
    id: "Prioritas minimal; paling mudah dilonggarkan terlebih dahulu demi menjaga kelayakan formula.",
    en: "Minimal priority; relaxed first when needed to keep the formula feasible.",
    es: "Prioridad mínima; se relaja primero si es necesario para mantener viable la fórmula.",
    fr: "Priorité minimale ; relâchée en premier pour préserver la faisabilité de la formule.",
    de: "Minimale Priorität; wird zuerst gelockert, um die Rezeptur lösbar zu halten.",
    "zh-CN": "最低优先级；为保证配方可行时最先放宽。",
    ja: "最小優先度；配合の実行可能性を保つため最初に緩和されます。",
    ko: "최소 우선순위; 배합 가능성을 유지하기 위해 가장 먼저 완화됩니다.",
  },
};

export function getTierShortLabel(
  tier: ConstraintTier | LegacyConstraintTier | (string & {}) | undefined,
): ConstraintTier {
  return normalizeConstraintTier(tier);
}

export function getTierLabel(
  language: AppLanguage,
  tier: ConstraintTier | LegacyConstraintTier | (string & {}) | undefined,
): string {
  const canonical = normalizeConstraintTier(tier);
  return TIER_LABELS[canonical][language];
}

export function getTierDescription(
  language: AppLanguage,
  tier: ConstraintTier | LegacyConstraintTier | (string & {}) | undefined,
): string {
  const canonical = normalizeConstraintTier(tier);
  return TIER_DESCRIPTIONS[canonical][language];
}

export function formatIisBound(language: AppLanguage, bound: IisItem["bound"]): string {
  switch (bound) {
    case "min":
      return "≥ min";
    case "max":
      return language === "id" ? "≤ maks" : "≤ max";
    case "eq":
      return "= target";
    case "sum":
      return "Σ";
  }
}

export function translateConflict(
  language: AppLanguage,
  conflict: ConflictDiagnostic,
): { readonly message: string; readonly suggestion?: string } {
  if (language === "id") {
    return {
      message: conflict.message,
      ...(conflict.suggestion !== undefined ? { suggestion: conflict.suggestion } : {}),
    };
  }

  const target = conflict.targetId ? ` (${conflict.targetId})` : "";
  const t = (en: string, map: Readonly<Record<ExtraLanguage, string>>): string =>
    language === "en" ? en : map[language];

  switch (conflict.code) {
    case "MIN_GT_MAX":
      return {
        message: t(`Minimum bound exceeds maximum bound${target}.`, {
          es: `El límite mínimo supera al máximo${target}.`,
          fr: `La borne minimale dépasse la borne maximale${target}.`,
          de: `Untergrenze überschreitet Obergrenze${target}.`,
          "zh-CN": `下限高于上限${target}。`,
          ja: `下限値が上限値を超えています${target}。`,
          ko: `최소 한도가 최대 한도를 초과했습니다${target}.`,
        }),
        suggestion: t("Adjust Min and Max bounds so Min <= Max.", {
          es: "Ajuste Mín. y Máx. para que Mín. <= Máx.",
          fr: "Ajustez les bornes Min et Max pour que Min <= Max.",
          de: "Passen Sie Min. und Max. so an, dass Min. <= Max.",
          "zh-CN": "请调整上下限使下限 ≤ 上限。",
          ja: "最小値 ≦ 最大値 になるよう調整してください。",
          ko: "최소값 <= 최대값이 되도록 조정하세요.",
        }),
      };
    case "INCLUSION_SUM_EXCEEDS_100":
      return {
        message: t("Sum of minimum ingredient inclusions exceeds 100%.", {
          es: "La suma de inclusiones mínimas supera el 100%.",
          fr: "La somme des inclusions minimales dépasse 100 %.",
          de: "Die Summe der Mindesteinsatzmengen überschreitet 100 %.",
          "zh-CN": "原料最低配比总和超过 100%。",
          ja: "原料の最小配合率合計が 100% を超えています。",
          ko: "원료 최소 배합률 합계가 100%를 초과합니다.",
        }),
        suggestion: t("Lower Min % limits on active ingredients or disable global Anti-Zero.", {
          es: "Reduzca los límites Mín. % de ingredientes activos o desactive Anti-Cero global.",
          fr: "Réduisez les limites Min % ou désactivez l'anti-zéro global.",
          de: "Senken Sie Min.-%-Grenzen aktiver Futtermittel oder deaktivieren Sie globales Anti-Null.",
          "zh-CN": "请降低启用原料的下限 % 或关闭全局防归零。",
          ja: "有効原料の最小 % を下げるか全体ゼロ防止をオフにしてください。",
          ko: "활성 원료의 최소 %를 낮추거나 전역 0% 방지를 끄세요.",
        }),
      };
    case "INCLUSION_MAX_UNDER_100":
      return {
        message: t("Sum of maximum ingredient inclusions is under 100%.", {
          es: "La suma de inclusiones máximas es inferior al 100%.",
          fr: "La somme des inclusions maximales est inférieure à 100 %.",
          de: "Die Summe der Maximaleinsatzmengen liegt unter 100 %.",
          "zh-CN": "原料最高配比总和不足 100%。",
          ja: "原料の最大配合率合計が 100% 未満です。",
          ko: "원료 최대 배합률 합계가 100% 미만입니다.",
        }),
        suggestion: t("Raise Max % limits or activate additional ingredients.", {
          es: "Aumente los límites Máx. % o active ingredientes adicionales.",
          fr: "Augmentez les limites Max % ou activez davantage d'ingrédients.",
          de: "Erhöhen Sie Max.-%-Grenzen oder aktivieren Sie weitere Futtermittel.",
          "zh-CN": "请提高上限 % 或启用更多原料。",
          ja: "最大 % を上げるか追加原料を有効にしてください。",
          ko: "최대 % 한도를 높이거나 추가 원료를 활성화하세요.",
        }),
      };
    case "NUTRIENT_UNREACHABLE":
      return {
        message: t(`Nutrient constraint${target} cannot be satisfied by active ingredients.`, {
          es: `La restricción nutricional${target} no puede cumplirse con los ingredientes activos.`,
          fr: `La contrainte nutritionnelle${target} ne peut être satisfaite par les ingrédients actifs.`,
          de: `Die Nährstoffvorgabe${target} ist mit den aktiven Futtermitteln nicht erreichbar.`,
          "zh-CN": `当前启用原料无法满足营养约束${target}。`,
          ja: `有効原料では栄養制約${target}を満たせません。`,
          ko: `활성 원료로는 영양 제약${target}을(를) 충족할 수 없습니다.`,
        }),
        suggestion: t("Enable Flexible Bounds, adjust target bounds, or add richer ingredients.", {
          es: "Active límites flexibles, ajuste las metas o añada ingredientes más ricos.",
          fr: "Activez la tolérance flexible, ajustez les cibles ou ajoutez des ingrédients plus riches.",
          de: "Aktivieren Sie flexible Grenzen, passen Sie Ziele an oder fügen Sie reichere Futtermittel hinzu.",
          "zh-CN": "请启用弹性容差、调整目标上下限或添加高含量原料。",
          ja: "柔軟な許容範囲を有効にするか、目標値調整・高濃度原料の追加を行ってください。",
          ko: "유연 허용 모드를 켜거나 목표 한도를 조정하거나 고함량 원료를 추가하세요.",
        }),
      };
    case "ANTI_NOL_CONFLICT":
      return {
        message: t("Global Anti-Zero rule reserves more than 50% of ration capacity.", {
          es: "La regla Anti-Cero global reserva más del 50% de la ración.",
          fr: "La règle anti-zéro globale réserve plus de 50 % de la ration.",
          de: "Globales Anti-Null belegt mehr als 50 % der Rationskapazität.",
          "zh-CN": "全局防归零规则已锁定超过 50% 的日粮配比空间。",
          ja: "全体ゼロ防止ルールが配合枠の 50% 超を占有しています。",
          ko: "전역 0% 방지 규칙이 배합 용량의 50% 이상을 점유하고 있습니다.",
        }),
        suggestion: t("Use per-ingredient Anti-Zero settings for greater solver flexibility.", {
          es: "Use Anti-Cero por ingrediente para mayor flexibilidad del solver.",
          fr: "Utilisez l'anti-zéro par ingrédient pour plus de souplesse.",
          de: "Nutzen Sie Anti-Null je Futtermittel für mehr Solver-Spielraum.",
          "zh-CN": "建议改为按单个原料设置防归零，以提升求解灵活性。",
          ja: "ソルバーの自由度を高めるため原料別のゼロ防止設定をご利用ください。",
          ko: "솔버 유연성을 높이려면 원료별 0% 방지 설정을 사용하세요.",
        }),
      };
    case "ADVANCE_NULL_DATA":
      return {
        message: t(
          "Some active ingredients have N/A (missing) lab values for active Advance constraints.",
          {
            es: "Algunos ingredientes activos tienen valores N/A en restricciones avanzadas activas.",
            fr: "Certains ingrédients actifs ont des valeurs N/A pour des contraintes avancées actives.",
            de: "Einige aktive Futtermittel enthalten N/A-Werte für aktive erweiterte Vorgaben.",
            "zh-CN": "部分启用原料在当前高级约束下缺少实验室数据（N/A）。",
            ja: "一部の有効原料で高度な制約項目の分析値が欠損（N/A）しています。",
            ko: "일부 활성 원료에 활성 고급 제약의 분석값(N/A)이 누락되어 있습니다.",
          },
        ),
        suggestion: t("Fill lab values or verify N/A is intentionally treated as 0.", {
          es: "Complete los valores de laboratorio o confirme que N/A se trate como 0.",
          fr: "Renseignez les valeurs labo ou confirmez que N/A vaut volontairement 0.",
          de: "Laborwerte ergänzen oder bestätigen, dass N/A bewusst als 0 zählt.",
          "zh-CN": "请补齐化验值，或确认有意将 N/A 按 0 处理。",
          ja: "分析値を入力するか、N/A を 0 扱いとする意図を確認してください。",
          ko: "분석값을 입력하거나 N/A가 의도적으로 0 처리되는지 확인하세요.",
        }),
      };
    case "FRACTIONAL_DENOMINATOR_ZERO":
      return {
        message: t(
          `Fractional objective denominator${target} is zero across all active ingredients.`,
          {
            es: `El denominador objetivo fraccional${target} es cero en todos los ingredientes activos.`,
            fr: `Le dénominateur fractionnaire${target} est nul pour tous les ingrédients actifs.`,
            de: `Der Nenner des Quotienten-Ziels${target} ist bei allen aktiven Futtermitteln null.`,
            "zh-CN": `所有启用原料中分式目标分母${target}均为零。`,
            ja: `全有効原料で分数目的関数の分母${target}がゼロです。`,
            ko: `모든 활성 원료에서 분수 목적 함수 분모${target}이(가) 0입니다.`,
          },
        ),
        suggestion: t("Activate ingredients containing this nutrient or switch objective target.", {
          es: "Active ingredientes con este nutriente o cambie el objetivo.",
          fr: "Activez des ingrédients contenant ce nutriment ou changez de cible.",
          de: "Aktivieren Sie Futtermittel mit diesem Nährstoff oder wechseln Sie das Ziel.",
          "zh-CN": "请启用含有该营养素的原料或切换目标项。",
          ja: "この栄養素を含む原料を有効にするか目的対象を変更してください。",
          ko: "해당 영양소가 포함된 원료를 활성화하거나 목적 대상을 변경하세요.",
        }),
      };
    case "STOCHASTIC_UNSTABLE":
      return {
        message: t("Stochastic SLP did not fully converge within the maximum iterations.", {
          es: "El SLP estocástico no convergió por completo en el máximo de iteraciones.",
          fr: "Le SLP stochastique n'a pas totalement convergé dans le nombre max d'itérations.",
          de: "Stochastisches SLP konvergierte innerhalb der Maximaliterationen nicht vollständig.",
          "zh-CN": "随机规划 SLP 在最大迭代次数内未完全收敛。",
          ja: "確率的 SLP が最大反復回数内に完全収束しませんでした。",
          ko: "확률적 SLP가 최대 반복 횟수 내에 완전히 수렴하지 않았습니다.",
        }),
        suggestion: t("Increase SLP max iterations or reduce damping factor alpha.", {
          es: "Aumente las iteraciones máximas de SLP o reduzca el factor alfa.",
          fr: "Augmentez les itérations max SLP ou réduisez le facteur d'amortissement alpha.",
          de: "Erhöhen Sie die SLP-Iterationen oder verringern Sie den Dämpfungsfaktor Alpha.",
          "zh-CN": "请增加 SLP 最大迭代次数或调低阻尼系数 α。",
          ja: "SLP 最大反復回数を増やすか減衰係数 α を下げてください。",
          ko: "SLP 최대 반복 횟수를 늘리거나 감쇠 계수 alpha를 줄이세요.",
        }),
      };
    case "BASIS_MISMATCH":
      return {
        message: t("Active formulation basis differs from the requirement standard basis.", {
          es: "La base activa de formulación difiere de la base del estándar de requisitos.",
          fr: "La base de formulation active diffère de celle de la norme.",
          de: "Die aktive Rationsbasis weicht von der Basis der Bedarfsnorm ab.",
          "zh-CN": "当前配方基准与营养需求标准基准不一致。",
          ja: "現在の配合基準が要求量標準の基準と異なっています。",
          ko: "현재 배합 기준이 요구량 표준 기준과 다릅니다.",
        }),
        suggestion: t(
          "Convert targets to the active basis or switch basis back to match the standard.",
          {
            es: "Convierta las metas a la base activa o vuelva a la base del estándar.",
            fr: "Convertissez les cibles vers la base active ou revenez à celle de la norme.",
            de: "Rechnen Sie die Ziele auf die aktive Basis um oder wechseln Sie die Basis zurück.",
            "zh-CN": "请将目标换算至当前基准，或将基准切换回与标准一致。",
            ja: "目標値を現在の基準へ換算するか、標準に合わせて基準を切り替えてください。",
            ko: "목표를 현재 기준으로 변환하거나 표준에 맞게 기준을 되돌리세요.",
          },
        ),
      };
    case "SOLVER_INFEASIBLE":
      return {
        message: t("No feasible solution found under current hard constraints.", {
          es: "No se encontró solución viable bajo las restricciones estrictas actuales.",
          fr: "Aucune solution réalisable trouvée avec les contraintes strictes actuelles.",
          de: "Keine zulässige Lösung unter den aktuellen harten Vorgaben gefunden.",
          "zh-CN": "在当前硬性约束下未找到可行解。",
          ja: "現在の厳格な制約では実行可能解が見つかりません。",
          ko: "현재 엄격 제약 조건에서 실행 가능한 해를 찾을 수 없습니다.",
        }),
        suggestion: t("Enable Flexible Bounds or relax conflicting bounds listed in IIS.", {
          es: "Active límites flexibles o relaje las restricciones en conflicto del IIS.",
          fr: "Activez la tolérance flexible ou assouplissez les bornes en conflit (IIS).",
          de: "Aktivieren Sie flexible Grenzen oder lockern Sie die im IIS gelisteten Konflikte.",
          "zh-CN": "请启用弹性容差或放宽 IIS 列表中的冲突约束。",
          ja: "柔軟な許容範囲を有効にするか、IIS に示された競合制約を緩和してください。",
          ko: "유연 허용 모드를 켜거나 IIS에 표시된 충돌 제약을 완화하세요.",
        }),
      };
  }
}
