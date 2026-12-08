import { pickLang } from "../i18n";
import type { AppLanguage, ThemePaletteId } from "../types";

export interface PaletteDescriptor {
  readonly id: ThemePaletteId;
  readonly labelId: string;
  readonly labelEn: string;
  readonly subtitleId: string;
  readonly subtitleEn: string;
  /** Warna aksen utama untuk pratinjau & indikator mode Enhance */
  readonly enhancerAccentHex: string;
  readonly enhancerGlowLabelId: string;
  readonly enhancerGlowLabelEn: string;
  /** 4 preview dots: [canvas, primary, secondary, accent] */
  readonly swatches: readonly [string, string, string, string];
  /** Dark-mode swatches override when previewing in dark mode */
  readonly darkSwatches: readonly [string, string, string, string];
}

export const DEFAULT_THEME_PALETTE_ID: ThemePaletteId = "template-04";

/**
 * Pemetaan migrasi palet lama (yang dihapus pada perombakan 6 palet)
 * ke palet aktif terdekat agar localStorage pengguna lama tidak rusak.
 */
export const LEGACY_PALETTE_MIGRATION_MAP: Readonly<Record<string, ThemePaletteId>> = {
  "template-03": "terrakota-lempung",
  "template-05": "original-default",
  "prd-custom": "template-04",
};

export const OPENFORMU_PALETTE_CATALOG: readonly PaletteDescriptor[] = [
  {
    id: "template-04",
    labelId: "Indigo Glasial",
    labelEn: "Glacial Indigo",
    subtitleId: "Biru glasial sejuk, navy maritim, dan aksen analitik modern",
    subtitleEn: "Cool glacial cyan-slate, maritime navy, and crisp analytics accents",
    enhancerAccentHex: "#4A43D8",
    enhancerGlowLabelId: "Kaca Glasial & Bias Indigo",
    enhancerGlowLabelEn: "Glacial Solid Glass & Indigo Accent",
    swatches: ["#DFECEF", "#1A2B44", "#433CD0", "#115E3E"],
    darkSwatches: ["#111824", "#C8FF3C", "#8E88FF", "#4ADE80"],
  },
  {
    id: "original-default",
    labelId: "Botani Emas",
    labelEn: "Botanical Gold",
    subtitleId: "Zamrud agraria, kertas linen hangat, dan aksen emas antik",
    subtitleEn: "Deep agrarian emerald, warm linen paper, and antique gold accents",
    enhancerAccentHex: "#1B6E4A",
    enhancerGlowLabelId: "Kaca Zamrud & Aksen Emas Hangat",
    enhancerGlowLabelEn: "Emerald Solid Glass & Warm Gold Accent",
    swatches: ["#E5EBE2", "#132A25", "#22463B", "#D5A45C"],
    darkSwatches: ["#0E1816", "#52CE96", "#2B5A4C", "#D5A45C"],
  },
  {
    id: "template-01",
    labelId: "Karbon Sitrus",
    labelEn: "Carbon Citrus",
    subtitleId: "Kontras tinggi tinta karbon, koral tegas, dan kuning sitrus",
    subtitleEn: "High-contrast carbon ink, crisp coral, and citrus highlights",
    enhancerAccentHex: "#C74B27",
    enhancerGlowLabelId: "Kaca Karbon & Aksen Sitrus",
    enhancerGlowLabelEn: "Carbon Solid Glass & Citrus Accent",
    swatches: ["#EAE8DE", "#141412", "#BA4320", "#F5F378"],
    darkSwatches: ["#111111", "#F5F378", "#F0805E", "#D9BEFF"],
  },
  {
    id: "terrakota-lempung",
    labelId: "Terrakota Lempung",
    labelEn: "Ochre Terracotta",
    subtitleId: "Lempung bakar hangat, batu pasir, dan hijau zaitun alami",
    subtitleEn: "Kiln-fired terracotta, sandstone parchment, and olive-sage cues",
    enhancerAccentHex: "#8F3B20",
    enhancerGlowLabelId: "Kaca Batu Pasir & Terrakota",
    enhancerGlowLabelEn: "Sandstone Solid Glass & Terracotta Accent",
    swatches: ["#EFE4D6", "#86341A", "#534031", "#C67A2B"],
    darkSwatches: ["#171210", "#F0936E", "#C69A72", "#E5A956"],
  },
  {
    id: "kobalt-pesisir",
    labelId: "Kobalt Pesisir",
    labelEn: "Coastal Cobalt",
    subtitleId: "Biru kobalt mineral, alabaster bersih, dan kuningan teknis",
    subtitleEn: "Architectural mineral cobalt, crisp alabaster, and weathered brass",
    enhancerAccentHex: "#1C4B8F",
    enhancerGlowLabelId: "Kaca Alabaster & Kobalt Mineral",
    enhancerGlowLabelEn: "Alabaster Solid Glass & Mineral Cobalt",
    swatches: ["#E2EAF4", "#184484", "#255359", "#B87D28"],
    darkSwatches: ["#0E141E", "#6EA8FE", "#5EBCC4", "#E2AF53"],
  },
  {
    id: "bordeaux-arsip",
    labelId: "Bordeaux Arsip",
    labelEn: "Archival Bordeaux",
    subtitleId: "Merah anggur arsip, gading tenang, dan teal sabak presisi",
    subtitleEn: "Archival oxblood bordeaux, calm ivory, and precision slate-teal",
    enhancerAccentHex: "#6F1D36",
    enhancerGlowLabelId: "Kaca Gading & Aksen Bordeaux",
    enhancerGlowLabelEn: "Ivory Solid Glass & Archival Bordeaux",
    swatches: ["#EFE3E6", "#691932", "#1F5358", "#C9813A"],
    darkSwatches: ["#171014", "#F08AA8", "#5EC2C8", "#E4A863"],
  },
];

const PALETTE_ID_SET = new Set<string>(OPENFORMU_PALETTE_CATALOG.map((p) => p.id));

export function isThemePaletteId(value: unknown): value is ThemePaletteId {
  return typeof value === "string" && PALETTE_ID_SET.has(value);
}

/**
 * Menormalkan ID palet dari localStorage atau impor preferensi:
 * - Palet aktif dipertahankan
 * - Palet lama yang dihapus dimigrasikan ke pengganti terdekat
 * - Nilai rusak/asing jatuh aman ke fallback (default: template-04)
 */
export function normalizePaletteId(
  value: unknown,
  fallback: ThemePaletteId = DEFAULT_THEME_PALETTE_ID,
): ThemePaletteId {
  if (isThemePaletteId(value)) {
    return value;
  }
  if (typeof value === "string" && Object.hasOwn(LEGACY_PALETTE_MIGRATION_MAP, value)) {
    return LEGACY_PALETTE_MIGRATION_MAP[value]!;
  }
  return fallback;
}

export function getPaletteLabel(palette: PaletteDescriptor, language: AppLanguage): string {
  return pickLang(language, palette.labelId, palette.labelEn);
}

export function getPaletteSubtitle(palette: PaletteDescriptor, language: AppLanguage): string {
  return pickLang(language, palette.subtitleId, palette.subtitleEn);
}
