import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { getFeedClassLabel } from "../src/data/feed-classes";
import { MOCK_INGREDIENTS, MOCK_NUTRIENTS } from "../src/data/mock-state";
import { resetLiquidScrollProgress } from "../src/hooks/use-liquid-scroll";
import {
  SUPPORTED_LANGUAGES,
  getCategoryLabel,
  getFormulationStatusLabel,
  getLanguageMeta,
  getNextLanguage,
  getNutrientFullName,
  getNutrientShortName,
  getNutrientStatusLabel,
  getSpeciesLabelI18n,
  getTierDescription,
  getTierLabel,
  pickLang,
  translateConflict,
  type ExtraLanguage,
} from "../src/i18n";
import { getLocaleDictionary } from "../src/i18n/locales";
import { buildSpringLinearCurve, engageDynamicWillChange, stepSpring } from "../src/theme";
import type { AppLanguage, ConflictDiagnostic } from "../src/types";
import { buildFeedSafetyNotes } from "../src/utils/feed-safety-notes";
import { getIntlLocaleForLanguage } from "../src/utils/locale-number";
import { validateUserPreferences } from "../src/utils/validators";

const EXTRA_LANGS: readonly ExtraLanguage[] = ["es", "fr", "de", "zh-CN", "ja", "ko"];

function parseQuotedString(src: string, start: number): { value: string; next: number } | null {
  const quote = src[start];
  if (quote !== '"' && quote !== "'" && quote !== "`") return null;
  let i = start + 1;
  let out = "";
  while (i < src.length) {
    const ch = src[i]!;
    if (quote === "`" && ch === "$" && src[i + 1] === "{") {
      return null; // dynamic template literal
    }
    if (ch === "\\") {
      const next = src[i + 1];
      if (next === "n") out += "\n";
      else if (next === "t") out += "\t";
      else if (next !== undefined) out += next;
      i += 2;
      continue;
    }
    if (ch === quote) {
      return { value: out, next: i + 1 };
    }
    out += ch;
    i += 1;
  }
  return null;
}

function skipWsAndComments(src: string, idx: number): number {
  let i = idx;
  while (i < src.length) {
    if (/\s/.test(src[i]!)) {
      i += 1;
    } else if (src[i] === "/" && src[i + 1] === "/") {
      const nl = src.indexOf("\n", i + 2);
      i = nl === -1 ? src.length : nl + 1;
    } else if (src[i] === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end === -1 ? src.length : end + 2;
    } else {
      break;
    }
  }
  return i;
}

function collectStaticPickLangEnKeys(dir: string): Set<string> {
  const keys = new Set<string>();
  const callRe = /\bpickLang\s*\(/g;
  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "locales") continue;
        walk(fullPath);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        const source = fs.readFileSync(fullPath, "utf8");
        callRe.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = callRe.exec(source)) !== null) {
          // Skip arg 0 (language expression) up to first top-level comma
          let i = match.index + match[0].length;
          let depth = 0;
          while (i < source.length) {
            const c = source[i]!;
            if (c === "(" || c === "[" || c === "{") depth += 1;
            else if (c === ")" || c === "]" || c === "}") {
              if (depth === 0) break;
              depth -= 1;
            } else if (c === "," && depth === 0) {
              i += 1;
              break;
            }
            i += 1;
          }
          // Skip arg 1 (idText literal)
          i = skipWsAndComments(source, i);
          const idParsed = parseQuotedString(source, i);
          if (!idParsed) continue;
          i = skipWsAndComments(source, idParsed.next);
          if (source[i] !== ",") continue;
          i = skipWsAndComments(source, i + 1);
          const enParsed = parseQuotedString(source, i);
          if (!enParsed) continue;
          const afterEn = skipWsAndComments(source, enParsed.next);
          if (source[afterEn] === ")" || source[afterEn] === ",") {
            keys.add(enParsed.value);
          }
        }
      }
    }
  };
  walk(dir);
  return keys;
}

describe("8-Language i18n Coverage & Localization", () => {
  it("supports exactly 8 configured languages (id, en, es, fr, de, zh-CN, ja, ko)", () => {
    const codes = SUPPORTED_LANGUAGES.map((l) => l.code);
    expect(codes).toEqual(["id", "en", "es", "fr", "de", "zh-CN", "ja", "ko"]);
    for (const lang of codes) {
      expect(getLanguageMeta(lang).nativeName.length).toBeGreaterThan(0);
      expect(getLanguageMeta(lang).shortCode.length).toBe(2);
      expect(getIntlLocaleForLanguage(lang).length).toBeGreaterThanOrEqual(5);
    }
    expect(getNextLanguage("ko")).toBe("id");
  });

  it("covers 100% of static pickLang English keys across all 6 new locale dictionaries", () => {
    const staticKeys = collectStaticPickLangEnKeys(path.resolve(process.cwd(), "src"));
    expect(staticKeys.size).toBeGreaterThan(600);

    for (const langCode of EXTRA_LANGS) {
      const dict = getLocaleDictionary(langCode);
      const missing: string[] = [];
      for (const key of staticKeys) {
        const value = dict[key];
        if (typeof value !== "string" || value.trim().length === 0) {
          missing.push(key);
        }
      }
      expect(missing, `Missing keys in ${langCode}`).toEqual([]);
    }
  });

  it("translates dynamic pickLang interpolated strings without falling back to English", () => {
    const dynamicSamples = [
      "Fresh Weight (100 kg)",
      "Weight (500 kg)",
      "No feed matches “jagung”.",
      "No option matches “broiler”.",
      "Reset to DB Corn",
      "Edit single target for Crude Protein",
      "Edit Min and Max bounds for Crude Protein",
      "Last solved in 4 SLP iterations.",
      "Nutrient Target Note: 5/6 Met",
      'Recipe "Broiler A" exported to broiler-a.pdf.',
      "6 Palettes × Light / Dark · Glacial Indigo (Light)",
      "Class 4 · Energy Feeds",
      "Target: DM ≠ Model",
      "100% · Exact target",
      "Total batch cost for 100 kg (As-Fed)",
      "Growing/Finishing · BW 350 kg · ADG 1 kg/d",
      "Dry Pregnant · BW 450 kg",
      "Lactation 20 kg · Fat 3.5% (4% FCM: 18.5 kg) · BW 500 kg",
      "Helps raise CP (contains 45.0 %) - widely available in Indonesia.",
      "Helps balance ME to prevent excess over-formulation (3300 kcal/kg) - available via regional suppliers.",
    ];

    const extraLangs: readonly ExtraLanguage[] = ["es", "fr", "de", "zh-CN", "ja", "ko"];
    for (const lang of extraLangs) {
      for (const sample of dynamicSamples) {
        const translated = pickLang(lang, sample, sample);
        expect(translated, `${lang} failed to translate "${sample}"`).not.toBe(sample);
      }
    }
  });

  it("localizes categories, species, nutrients, statuses, tiers, feed classes, conflicts, and safety notes across all 8 languages", () => {
    const sampleConflict: ConflictDiagnostic = {
      code: "NUTRIENT_UNREACHABLE",
      severity: "error",
      targetId: "cp",
      message: "Konflik CP",
      suggestion: "Periksa target",
    };

    for (const meta of SUPPORTED_LANGUAGES) {
      const lang: AppLanguage = meta.code;
      expect(getCategoryLabel(lang, "forage").length).toBeGreaterThan(0);
      expect(getSpeciesLabelI18n(lang, "broiler").length).toBeGreaterThan(0);
      expect(getNutrientFullName(MOCK_NUTRIENTS[0]!, lang).length).toBeGreaterThan(0);
      expect(getNutrientShortName(MOCK_NUTRIENTS[0]!, lang).length).toBeGreaterThan(0);
      expect(getFormulationStatusLabel(lang, "infeasible").length).toBeGreaterThan(0);
      expect(getNutrientStatusLabel(lang, "below_min").length).toBeGreaterThan(0);
      expect(getTierLabel(lang, "P1").length).toBeGreaterThan(0);
      expect(getTierDescription(lang, "P1").length).toBeGreaterThan(10);
      expect(getFeedClassLabel(lang, 4).length).toBeGreaterThan(3);

      const translatedConflict = translateConflict(lang, sampleConflict);
      expect(translatedConflict.message.length).toBeGreaterThan(5);
      expect(translatedConflict.suggestion?.length).toBeGreaterThan(5);

      const safety = buildFeedSafetyNotes({
        species: "cattle_beef",
        composition: [],
        ingredients: MOCK_INGREDIENTS,
        language: lang,
      });
      expect(safety.sectionTitle.length).toBeGreaterThan(5);
      expect(safety.ruminantAnimalProteinNote?.text.length).toBeGreaterThan(20);
    }
  });

  it("validates all 8 languages in validateUserPreferences and rejects unsupported codes", () => {
    for (const meta of SUPPORTED_LANGUAGES) {
      const res = validateUserPreferences({ language: meta.code, theme: "light" });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.language).toBe(meta.code);
      }
    }

    const fallback = validateUserPreferences({ language: "xx-INVALID", theme: "light" });
    expect(fallback.ok).toBe(true);
    if (fallback.ok) {
      expect(fallback.data.language).toBe("id");
    }

    const nonObject = validateUserPreferences("invalid");
    expect(nonObject.ok).toBe(false);
  });
});

describe("Liquid Glass Motion Primitives", () => {
  it("generates a valid CSS linear() damped-spring curve starting at 0 and settling at 1", () => {
    const curve = buildSpringLinearCurve(0.6, 32);
    expect(curve.startsWith("linear(0,")).toBe(true);
    expect(curve.endsWith(", 1)")).toBe(true);
    const numbers = curve
      .slice("linear(".length, -1)
      .split(",")
      .map((s) => Number(s.trim()));
    expect(numbers.length).toBe(33);
    expect(numbers.every((n) => Number.isFinite(n))).toBe(true);
    // Underdamped spring (zeta = 0.6) gently overshoots 1 before settling
    expect(Math.max(...numbers)).toBeGreaterThan(1);
  });

  it("integrates damped spring smoothly to rest within finite steps", () => {
    const state = { x: 0, v: 0 };
    let moving = true;
    let steps = 0;
    while (moving && steps < 300) {
      moving = stepSpring(state, 1, 18, 0.72, 0.016);
      steps += 1;
    }
    expect(moving).toBe(false);
    expect(state.x).toBe(1);
    expect(state.v).toBe(0);
  });

  it("applies and releases dynamic will-change: transform cleanly to prevent VRAM bloat", () => {
    vi.useFakeTimers();
    try {
      const el = document.createElement("div");
      document.body.appendChild(el);
      engageDynamicWillChange(el, 200);
      expect(el.style.willChange).toBe("transform");

      vi.advanceTimersByTime(220);
      expect(el.style.willChange).toBe("");
      el.remove();
    } finally {
      vi.useRealTimers();
    }
  });

  it("resets liquid scroll progress safely without throwing", () => {
    expect(() => resetLiquidScrollProgress(0)).not.toThrow();
  });
});
