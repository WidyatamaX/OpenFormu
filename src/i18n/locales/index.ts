import deRaw from "./de.json?raw";
import esRaw from "./es.json?raw";
import frRaw from "./fr.json?raw";
import jaRaw from "./ja.json?raw";
import koRaw from "./ko.json?raw";
import type { ExtraLanguage, LocaleDictionary } from "./types";
import zhCnRaw from "./zh-CN.json?raw";

const RAW_DICTIONARIES: Readonly<Record<ExtraLanguage, string>> = {
  es: esRaw,
  fr: frRaw,
  de: deRaw,
  "zh-CN": zhCnRaw,
  ja: jaRaw,
  ko: koRaw,
};

const parsedCache: Partial<Record<ExtraLanguage, LocaleDictionary>> = {};

/**
 * Lazily parses and caches a locale dictionary via native JSON.parse on first access.
 * Avoids parsing ~300 KB of unused JS object AST during cold start when ID/EN is active.
 */
export function getLocaleDictionary(language: ExtraLanguage): LocaleDictionary {
  const cached = parsedCache[language];
  if (cached !== undefined) return cached;
  const parsed = JSON.parse(RAW_DICTIONARIES[language]) as LocaleDictionary;
  parsedCache[language] = parsed;
  return parsed;
}
