import type { AppLanguage } from "../../types";

export type ExtraLanguage = Exclude<AppLanguage, "id" | "en">;

export type LocaleDictionary = Readonly<Record<string, string>>;

export interface LanguageOptionMeta {
  readonly code: AppLanguage;
  readonly nativeName: string;
  readonly shortCode: string;
  readonly englishName: string;
}

export const SUPPORTED_LANGUAGES: readonly LanguageOptionMeta[] = [
  { code: "id", nativeName: "Bahasa Indonesia", shortCode: "ID", englishName: "Indonesian" },
  { code: "en", nativeName: "English", shortCode: "EN", englishName: "English" },
  { code: "es", nativeName: "Español", shortCode: "ES", englishName: "Spanish" },
  { code: "fr", nativeName: "Français", shortCode: "FR", englishName: "French" },
  { code: "de", nativeName: "Deutsch", shortCode: "DE", englishName: "German" },
  { code: "zh-CN", nativeName: "简体中文", shortCode: "ZH", englishName: "Simplified Chinese" },
  { code: "ja", nativeName: "日本語", shortCode: "JA", englishName: "Japanese" },
  { code: "ko", nativeName: "한국어", shortCode: "KO", englishName: "Korean" },
];
