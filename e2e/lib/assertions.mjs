import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function parseHexColor(value) {
  let hex = String(value ?? "")
    .trim()
    .replace(/^#/, "");
  if (hex.length === 3) {
    hex = hex
      .split("")
      .map((ch) => ch + ch)
      .join("");
  }
  if (!/^[0-9A-Fa-f]{6}$/.test(hex)) {
    throw new Error(`Expected a hex color like #FFFFFF, got ${JSON.stringify(value)}`);
  }
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
  ];
}

function srgbChannelToLinear(channel) {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function relativeLuminance(rgb) {
  const [r, g, b] = rgb.map(srgbChannelToLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function wcagContrastRatio(fgHex, bgHex) {
  const lumA = relativeLuminance(parseHexColor(fgHex));
  const lumB = relativeLuminance(parseHexColor(bgHex));
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function evaluateContrastJs(fgHex, bgHex) {
  const ratio = wcagContrastRatio(fgHex, bgHex);
  const normalPass = ratio >= 4.5;
  const largePass = ratio >= 3.0;
  const ratioText = `${ratio.toFixed(2)}:1`;
  const raw = [
    `ratio: ${ratioText}`,
    `normal text (4.5:1): ${normalPass ? "PASS" : "FAIL"}`,
    `large text (3.0:1): ${largePass ? "PASS" : "FAIL"}`,
  ].join("\n");
  return { ratio, ratioText, normalPass, largePass, raw };
}

function runBuiltinContrastSelftest() {
  const referencePairs = [
    { fg: "#000000", bg: "#FFFFFF", expectedRatio: 21.0, normal: true, large: true },
    { fg: "#767676", bg: "#FFFFFF", expectedRatio: 4.54, normal: true, large: true },
    { fg: "#777777", bg: "#FFFFFF", expectedRatio: 4.48, normal: false, large: true },
    { fg: "#949494", bg: "#FFFFFF", expectedRatio: 3.03, normal: false, large: true },
    { fg: "#959595", bg: "#FFFFFF", expectedRatio: 3.0, normal: false, large: false },
  ];
  for (const ref of referencePairs) {
    const res = evaluateContrastJs(ref.fg, ref.bg);
    const rounded = Number(res.ratio.toFixed(2));
    if (
      Math.abs(rounded - ref.expectedRatio) > 0.01 ||
      res.normalPass !== ref.normal ||
      res.largePass !== ref.large
    ) {
      throw new Error(
        `Built-in WCAG 2.1 contrast selftest failed for ${ref.fg} on ${ref.bg}: got ${res.ratioText} (normal=${res.normalPass}, large=${res.largePass})`,
      );
    }
  }
  return `OK (built-in JS WCAG 2.1 fallback; ${referencePairs.length}/${referencePairs.length} reference pairs)`;
}

async function execPython(args, cwd) {
  const candidates = process.platform === "win32" ? ["python", "python3"] : ["python3", "python"];
  let lastErr = null;
  for (const cmd of candidates) {
    try {
      return await execFileAsync(cmd, args, {
        cwd,
        timeout: 15000,
        windowsHide: true,
      });
    } catch (err) {
      if (err && err.code === "ENOENT") {
        lastErr = err;
        continue;
      }
      return {
        stdout: err.stdout ?? "",
        stderr: err.stderr ?? "",
        exitCode: typeof err.code === "number" ? err.code : 1,
      };
    }
  }
  throw new Error(`Python executable not found (${lastErr?.message ?? "ENOENT"})`);
}

function contrastScriptPath(rootDir) {
  return path.join(rootDir, ".agents", "skills", "antislop-human", "contrast-check.py");
}

export async function runContrastSelftest(rootDir) {
  const script = contrastScriptPath(rootDir);
  if (!fs.existsSync(script)) {
    return runBuiltinContrastSelftest();
  }
  const res = await execPython([script, "--selftest"], rootDir);
  const exitCode = res.exitCode ?? 0;
  const out = `${res.stdout ?? ""}\n${res.stderr ?? ""}`.trim();
  if (exitCode !== 0 || !/OK/i.test(out)) {
    throw new Error(`contrast-check.py --selftest failed (exit=${exitCode}): ${out}`);
  }
  return out;
}

const contrastCache = new Map();

// Use unrounded WCAG AA checks (4.5:1 normal, 3.0:1 large/UI), using contrast-check.py when present or the built-in JS WCAG 2.1 calculator on clean clones.
export async function checkContrastPair(rootDir, fgHex, bgHex, { minRatio = 4.5 } = {}) {
  const key = `${fgHex.toUpperCase()}|${bgHex.toUpperCase()}`;
  let parsed = contrastCache.get(key);

  if (!parsed) {
    const script = contrastScriptPath(rootDir);
    if (!fs.existsSync(script)) {
      parsed = evaluateContrastJs(fgHex, bgHex);
    } else {
      const res = await execPython([script, fgHex, bgHex], rootDir);
      const exitCode = res.exitCode ?? 0;
      const stdout = String(res.stdout ?? "");
      const stderr = String(res.stderr ?? "");
      if (exitCode === 2) {
        throw new Error(
          `contrast-check.py parse error for ${fgHex} vs ${bgHex}: ${stdout} ${stderr}`,
        );
      }
      const ratioMatch = /ratio:\s*([\d.]+):1/i.exec(stdout);
      const normalPass = /normal text \(4\.5:1\):\s*PASS/i.test(stdout);
      const largePass = /large text\s*\(3\.0:1\):\s*PASS/i.test(stdout);
      parsed = {
        ratioText: ratioMatch ? `${ratioMatch[1]}:1` : "unknown",
        normalPass,
        largePass,
        raw: stdout.trim(),
      };
    }
    contrastCache.set(key, parsed);
  }

  const passed = minRatio >= 4.5 ? parsed.normalPass : parsed.largePass;
  return {
    passed,
    fgHex,
    bgHex,
    minRatio,
    ratioText: parsed.ratioText,
    raw: parsed.raw,
  };
}

export function createAssertions({ rootDir }) {
  return {
    ok(condition, message) {
      if (!condition) {
        throw new Error(message || "Assertion failed");
      }
    },

    equal(actual, expected, message) {
      if (actual !== expected) {
        throw new Error(
          `${message ? `${message}: ` : ""}Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
        );
      }
    },

    noConsoleErrors(consoleResult, context = "") {
      if (consoleResult.errorCount > 0 || consoleResult.lines.length > 0) {
        throw new Error(
          `Browser console/page errors detected${context ? ` (${context})` : ""}:\n${consoleResult.lines.join("\n") || consoleResult.raw}`,
        );
      }
    },

    noHorizontalOverflow(layoutProbe, context = "") {
      if (layoutProbe.hasHorizontalOverflow) {
        throw new Error(
          `Horizontal overflow${context ? ` (${context})` : ""}: scrollWidth=${layoutProbe.scrollWidth} > clientWidth=${layoutProbe.clientWidth}`,
        );
      }
    },

    mobileTouchTargets(touchProbe, context = "") {
      if (touchProbe.violations && touchProbe.violations.length > 0) {
        const detail = touchProbe.violations
          .slice(0, 6)
          .map((v) => `${v.tag}("${v.label}")=${v.width}x${v.height}px`)
          .join(", ");
        throw new Error(`Mobile touch target <44x44px${context ? ` (${context})` : ""}: ${detail}`);
      }
    },

    antiSlopSurface(surfaceProbe, context = "", { checkCursor = true } = {}) {
      if (surfaceProbe.emDashCount > 0) {
        throw new Error(
          `Forbidden em dash (—) in visible UI${context ? ` (${context})` : ""}: ${surfaceProbe.emDashSamples.join(" | ")}`,
        );
      }
      if (surfaceProbe.backdropBlurCount > 2) {
        const list = surfaceProbe.backdropBlurElements
          .map((e) => `${e.tag}.${e.cls}(${e.backdropFilter})`)
          .join(", ");
        throw new Error(
          `Anti-Slop backdrop-filter dose cap (>2) exceeded${context ? ` (${context})` : ""}: count=${surfaceProbe.backdropBlurCount} [${list}]`,
        );
      }
      if (surfaceProbe.infinitePulseCount > 0) {
        const list = surfaceProbe.infinitePulseElements
          .map((e) => `${e.tag}.${e.cls}(${e.animationName})`)
          .join(", ");
        throw new Error(
          `Infinite CSS pulse/glow/float animations active in Anti-Slop${context ? ` (${context})` : ""}: [${list}]`,
        );
      }
      if (checkCursor && surfaceProbe.cursorViolations.length > 0) {
        const list = surfaceProbe.cursorViolations
          .map((e) => `${e.tag}("${e.label}")=${e.cursor}`)
          .join(", ");
        throw new Error(
          `Interactive controls missing cursor:pointer${context ? ` (${context})` : ""}: [${list}]`,
        );
      }
    },

    async checkContrastPairs(pairs, context = "") {
      if (!Array.isArray(pairs) || pairs.length === 0) {
        throw new Error(`No visible contrast pairs sampled${context ? ` (${context})` : ""}`);
      }
      const failures = [];
      for (const pair of pairs) {
        const res = await checkContrastPair(rootDir, pair.fgHex, pair.bgHex, {
          minRatio: pair.minRatio ?? 4.5,
        });
        if (!res.passed) {
          failures.push(
            `${pair.sample}: ${pair.fgHex} on ${pair.bgHex} -> ${res.ratioText} (required >= ${pair.minRatio}:1)`,
          );
        }
      }
      if (failures.length > 0) {
        throw new Error(
          `WCAG AA contrast failures${context ? ` (${context})` : ""} (${failures.length}):\n${failures.slice(0, 8).join("\n")}`,
        );
      }
    },
  };
}
