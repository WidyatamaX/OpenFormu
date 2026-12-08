#!/usr/bin/env node
/**
 * Automated WCAG 2.1 AA / AAA contrast checker for OpenFormu's 6 color palettes
 * across Light, Dark, and AMOLED modes (reads directly from src/theme/themes.css & src/theme/profesional.css).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function parseHex(raw) {
  const hex = String(raw ?? "")
    .trim()
    .replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return null;
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
  ];
}

function relativeLuminance([r, g, b]) {
  const toLin = (v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

export function contrastRatio(hexA, hexB) {
  const a = Array.isArray(hexA) ? hexA : parseHex(hexA);
  const b = Array.isArray(hexB) ? hexB : parseHex(hexB);
  if (!a || !b) return null;
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function mixHexSrgb(fgHex, fgPct, bgHex) {
  const a = parseHex(fgHex);
  const b = parseHex(bgHex);
  if (!a || !b) return null;
  const p = fgPct / 100;
  return [
    Math.round(a[0] * p + b[0] * (1 - p)),
    Math.round(a[1] * p + b[1] * (1 - p)),
    Math.round(a[2] * p + b[2] * (1 - p)),
  ];
}

function firstHexInValue(val) {
  const m = /#[0-9a-fA-F]{6}/.exec(String(val ?? ""));
  return m ? m[0] : null;
}

function parseCssBlocks(cssText) {
  const cleaned = cssText.replace(/\/\*[\s\S]*?\*\//g, "");
  const blocks = [];
  const regex = /([^{}]+)\{([^{}]+)\}/g;
  let m;
  while ((m = regex.exec(cleaned)) !== null) {
    const selector = m[1].trim();
    const body = m[2];
    const vars = {};
    const varRe = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
    let vm;
    while ((vm = varRe.exec(body)) !== null) {
      vars[vm[1].trim()] = vm[2].trim();
    }
    if (Object.keys(vars).length > 0) {
      blocks.push({ selector, vars });
    }
  }
  return blocks;
}

const EXPECTED_PALETTES = [
  "template-04",
  "original-default",
  "template-01",
  "terrakota-lempung",
  "kobalt-pesisir",
  "bordeaux-arsip",
];

function checkFile(cssPath, modeLabel, selectorFn) {
  if (!fs.existsSync(cssPath)) {
    console.error(`Missing CSS file: ${cssPath}`);
    return 1;
  }
  const css = fs.readFileSync(cssPath, "utf8");
  const blocks = parseCssBlocks(css);
  let failures = 0;
  let totalChecks = 0;

  for (const palette of EXPECTED_PALETTES) {
    for (const mode of ["light", "dark"]) {
      const targetSel = selectorFn(palette, mode);
      const merged = {};
      for (const b of blocks) {
        const selectors = b.selector.split(",").map((s) => s.trim());
        if (selectors.includes(targetSel)) {
          Object.assign(merged, b.vars);
        }
      }

      if (Object.keys(merged).length === 0) {
        console.error(`[FAIL] ${modeLabel}: Missing CSS token block for ${targetSel}`);
        failures += 1;
        continue;
      }

      const pairs = [
        ["text-primary / bg-canvas (AAA>=7)", "--text-primary", "--bg-canvas", 7.0],
        ["text-primary / bg-surface (AAA>=7)", "--text-primary", "--bg-surface", 7.0],
        [
          "text-primary / bg-surface-elevated (AAA>=7)",
          "--text-primary",
          "--bg-surface-elevated",
          7.0,
        ],
        ["text-secondary / bg-surface (AA>=4.5)", "--text-secondary", "--bg-surface", 4.5],
        ["text-muted / bg-surface (AA>=4.5)", "--text-muted", "--bg-surface", 4.5],
        [
          "text-muted / bg-surface-elevated (AA>=4.5)",
          "--text-muted",
          "--bg-surface-elevated",
          4.5,
        ],
        ["text-muted / bg-sunken (AA>=4.5)", "--text-muted", "--bg-sunken", 4.5],
        ["text-on-primary / color-primary (AA>=4.5)", "--text-on-primary", "--color-primary", 4.5],
        [
          "color-accent-contrast / color-accent (AA>=4.5)",
          "--color-accent-contrast",
          "--color-accent",
          4.5,
        ],
        ["color-primary / bg-surface (UI>=3.0)", "--color-primary", "--bg-surface", 3.0],
        ["status-success / bg-surface (AA>=4.5)", "--status-success", "--bg-surface", 4.5],
        ["status-warning / bg-surface (AA>=4.5)", "--status-warning", "--bg-surface", 4.5],
        ["status-danger / bg-surface (AA>=4.5)", "--status-danger", "--bg-surface", 4.5],
        ["status-info / bg-surface (AA>=4.5)", "--status-info", "--bg-surface", 4.5],
        [
          "status-success / bg-surface-elevated (AA>=4.5)",
          "--status-success",
          "--bg-surface-elevated",
          4.5,
        ],
        [
          "status-warning / bg-surface-elevated (AA>=4.5)",
          "--status-warning",
          "--bg-surface-elevated",
          4.5,
        ],
        [
          "status-danger / bg-surface-elevated (AA>=4.5)",
          "--status-danger",
          "--bg-surface-elevated",
          4.5,
        ],
        [
          "status-info / bg-surface-elevated (AA>=4.5)",
          "--status-info",
          "--bg-surface-elevated",
          4.5,
        ],
      ];

      // Optional profesional strict border & shell checks
      if (merged["--border-strong"] && parseHex(merged["--border-strong"])) {
        pairs.push([
          "border-strong / bg-surface (UI>=3.0)",
          "--border-strong",
          "--bg-surface",
          3.0,
        ]);
      }
      if (merged["--shell-chrome-fg"] && merged["--shell-chrome-bg"]) {
        pairs.push([
          "shell-chrome-fg / shell-chrome-bg (AAA>=7)",
          "--shell-chrome-fg",
          "--shell-chrome-bg",
          7.0,
        ]);
        pairs.push([
          "shell-chrome-muted / shell-chrome-bg (AA>=4.5)",
          "--shell-chrome-muted",
          "--shell-chrome-bg",
          4.5,
        ]);
        if (merged["--shell-chrome-accent"] && parseHex(merged["--shell-chrome-accent"])) {
          pairs.push([
            "shell-chrome-accent / shell-chrome-bg (AA>=4.5)",
            "--shell-chrome-accent",
            "--shell-chrome-bg",
            4.5,
          ]);
        }
      }

      const resolveToken = (tokenOrVal) => {
        if (typeof tokenOrVal !== "string") return tokenOrVal;
        if (!tokenOrVal.startsWith("var(")) return tokenOrVal;
        const inner = tokenOrVal.slice(4, -1).trim();
        return merged[inner] ?? tokenOrVal;
      };

      const directChecks = [];
      // Verify text-on-danger on status-danger
      const textOnDanger = merged["--text-on-danger"] || (mode === "light" ? "#ffffff" : "#111111");
      directChecks.push([
        "text-on-danger / status-danger (AA>=4.5)",
        textOnDanger,
        merged["--status-danger"],
        4.5,
      ]);

      // Verify derived shell-chrome-accent on shell-chrome-bg in themes.css
      if (!merged["--shell-chrome-bg"]) {
        const chromeBg = mode === "light" ? merged["--color-primary"] : merged["--bg-surface"];
        const chromeAccentRaw =
          merged["--shell-chrome-accent"] ||
          (mode === "dark" &&
          ["template-01", "terrakota-lempung", "kobalt-pesisir", "bordeaux-arsip"].includes(palette)
            ? merged["--color-primary"]
            : merged["--color-accent"]);
        const chromeAccent = resolveToken(chromeAccentRaw);
        directChecks.push([
          "derived shell-chrome-accent / shell-chrome-bg (AA>=4.5)",
          chromeAccent,
          chromeBg,
          4.5,
        ]);
      }

      // Verify Solid Glass elevated surface top stop vs text-muted
      if (merged["--glass-panel-elevated"]) {
        const glassElevTop = firstHexInValue(merged["--glass-panel-elevated"]);
        if (glassElevTop) {
          directChecks.push([
            "text-muted / glass-panel-elevated-top (AA>=4.5)",
            merged["--text-muted"],
            glassElevTop,
            4.5,
          ]);
        }
      }

      // Verify status badge foreground on status-*-soft background (direct hex in profesional.css, sRGB mix in themes.css)
      const softBase = mode === "light" ? merged["--bg-surface-elevated"] : merged["--bg-sunken"];
      const softSpecs = [
        [
          "status-success / status-success-soft (AA>=4.5)",
          "--status-success",
          "--status-success-soft",
          mode === "light" ? 13 : 15,
        ],
        [
          "status-warning / status-warning-soft (AA>=4.5)",
          "--status-warning",
          "--status-warning-soft",
          mode === "light" ? 14 : 16,
        ],
        [
          "status-danger / status-danger-soft (AA>=4.5)",
          "--status-danger",
          "--status-danger-soft",
          mode === "light" ? 13 : 15,
        ],
        [
          "status-info / status-info-soft (AA>=4.5)",
          "--status-info",
          "--status-info-soft",
          mode === "light" ? 13 : 15,
        ],
      ];
      for (const [lbl, fgVar, softVar, pct] of softSpecs) {
        const softBg =
          merged[softVar] && parseHex(merged[softVar])
            ? merged[softVar]
            : mixHexSrgb(merged[fgVar], pct, softBase);
        directChecks.push([lbl, merged[fgVar], softBg, 4.5]);
      }

      for (const [label, fgVar, bgVar, minRatio] of pairs) {
        const fg = merged[fgVar];
        const bg = merged[bgVar];
        const ratio = contrastRatio(fg, bg);
        totalChecks += 1;
        if (ratio === null) {
          console.error(
            `[FAIL] ${modeLabel} ${palette}/${mode} ${label}: non-hex (${fgVar}=${fg}, ${bgVar}=${bg})`,
          );
          failures += 1;
        } else if (ratio < minRatio) {
          console.error(
            `[FAIL] ${modeLabel} ${palette}/${mode} ${label}: ${fg} on ${bg} = ${ratio.toFixed(2)}:1 < ${minRatio}:1`,
          );
          failures += 1;
        }
      }

      for (const [label, fg, bg, minRatio] of directChecks) {
        const ratio = contrastRatio(fg, bg);
        totalChecks += 1;
        if (ratio === null || ratio < minRatio) {
          console.error(
            `[FAIL] ${modeLabel} ${palette}/${mode} ${label}: ${fg} on ${JSON.stringify(bg)} = ${ratio?.toFixed(2) ?? "invalid"}:1 < ${minRatio}:1`,
          );
          failures += 1;
        }
      }

      // Verify Light Mode tonal surfaces: ZERO pure white (#ffffff) and distinct tonal hierarchy
      if (mode === "light") {
        const nonPureWhiteTokens = [
          "--bg-canvas",
          "--bg-surface",
          "--bg-surface-elevated",
          "--bg-sunken",
          "--glass-row-bg",
          "--glass-table-bg",
          "--glass-sticky-bg",
          "--glass-panel-bg",
          "--glass-panel-elevated",
        ];
        for (const tok of nonPureWhiteTokens) {
          const val = merged[tok];
          if (!val) continue;
          totalChecks += 1;
          if (/#ffffff\b/i.test(val)) {
            console.error(
              `[FAIL] ${modeLabel} ${palette}/light ${tok} uses pure #ffffff (${val}) — must use low-glare palette-tinted tonal neutral`,
            );
            failures += 1;
          }
        }
        // Verify tonal steps are distinct (sunken < surface < canvas < elevated in luminance)
        const lumSunken = relativeLuminance(parseHex(merged["--bg-sunken"]) ?? [0, 0, 0]);
        const lumSurface = relativeLuminance(parseHex(merged["--bg-surface"]) ?? [0, 0, 0]);
        const lumCanvas = relativeLuminance(parseHex(merged["--bg-canvas"]) ?? [0, 0, 0]);
        const lumElev = relativeLuminance(parseHex(merged["--bg-surface-elevated"]) ?? [0, 0, 0]);
        totalChecks += 1;
        if (!(lumSunken < lumSurface && lumSurface < lumCanvas && lumCanvas < lumElev)) {
          console.error(
            `[FAIL] ${modeLabel} ${palette}/light tonal hierarchy broken: sunken=${lumSunken.toFixed(3)}, surface=${lumSurface.toFixed(3)}, canvas=${lumCanvas.toFixed(3)}, elev=${lumElev.toFixed(3)}`,
          );
          failures += 1;
        }
      }

      // Also verify AMOLED dark pairing (#000000 canvas, #0B0B0B surface)
      if (mode === "dark") {
        const amoledPairs = [
          ["AMOLED text-primary / #000000", merged["--text-primary"], "#000000", 7.0],
          ["AMOLED text-secondary / #0B0B0B", merged["--text-secondary"], "#0B0B0B", 4.5],
          ["AMOLED text-muted / #0B0B0B", merged["--text-muted"], "#0B0B0B", 4.5],
          ["AMOLED status-success / #0B0B0B", merged["--status-success"], "#0B0B0B", 4.5],
          ["AMOLED status-warning / #0B0B0B", merged["--status-warning"], "#0B0B0B", 4.5],
          ["AMOLED status-danger / #0B0B0B", merged["--status-danger"], "#0B0B0B", 4.5],
          ["AMOLED status-info / #0B0B0B", merged["--status-info"], "#0B0B0B", 4.5],
        ];
        for (const [label, fg, bg, minRatio] of amoledPairs) {
          const ratio = contrastRatio(fg, bg);
          totalChecks += 1;
          if (ratio === null || ratio < minRatio) {
            console.error(
              `[FAIL] ${modeLabel} ${palette}/amoled ${label}: ${fg} on ${bg} = ${ratio?.toFixed(2) ?? "invalid"}:1 < ${minRatio}:1`,
            );
            failures += 1;
          }
        }
      }
    }
  }

  console.log(
    `[contrast-check] ${modeLabel}: ${totalChecks - failures}/${totalChecks} pairs passed (${failures} failures)`,
  );
  return failures;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const themesPath = path.join(rootDir, "src", "theme", "themes.css");
  const profPath = path.join(rootDir, "src", "theme", "profesional.css");
  const antiSlopPath = path.join(rootDir, "src", "theme", "anti-slop.css");
  let fails = 0;
  fails += checkFile(
    themesPath,
    "themes.css (Biasa & Enhance)",
    (p, m) => `[data-theme="${p}"][data-mode="${m}"]`,
  );
  if (fs.existsSync(profPath)) {
    fails += checkFile(
      profPath,
      "profesional.css (Profesional)",
      (p, m) => `[data-ui-mode="profesional"][data-theme="${p}"][data-mode="${m}"]`,
    );
  } else if (fs.existsSync(antiSlopPath)) {
    fails += checkFile(
      antiSlopPath,
      "anti-slop.css (Third Mode)",
      (p, m) => `[data-ui-mode="anti-slop"][data-theme="${p}"][data-mode="${m}"]`,
    );
  }
  if (fails > 0) {
    process.exit(1);
  }
  console.log("[contrast-check] ALL 6 palettes x Light/Dark/AMOLED WCAG AA/AAA checks PASSED.");
}
