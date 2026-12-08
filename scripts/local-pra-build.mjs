#!/usr/bin/env node
/**
 * Local Pre-Release Build Packager for OpenFormu UI/UX Overhaul.
 * Creates versioned local test bundles in `.local-builds/v1.3.1-pra-ui-ux.X/` (gitignored).
 * NEVER publishes, NEVER deploys, and refuses to run if current git branch is `main`.
 *
 * Usage:
 *   node scripts/local-pra-build.mjs --step=1
 *   node scripts/local-pra-build.mjs --step=2
 *   node scripts/local-pra-build.mjs --step=3
 */
import crypto from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function parseStep(argv) {
  for (const arg of argv) {
    if (arg.startsWith("--step=")) {
      const n = Number.parseInt(arg.slice("--step=".length), 10);
      if (Number.isInteger(n) && n >= 1) return n;
    }
  }
  return 1;
}

function runCmd(cmd, args, opts = {}) {
  const isWin = process.platform === "win32";
  const actualCmd = isWin ? "cmd.exe" : cmd;
  const actualArgs = isWin ? ["/d", "/s", "/c", cmd, ...args] : args;
  const res = spawnSync(actualCmd, actualArgs, {
    cwd: rootDir,
    stdio: "inherit",
    env: { ...process.env, NO_UPDATE_NOTIFIER: "1" },
    ...opts,
  });
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(" ")}`);
  }
}

function checkCmdAvailable(cmd, args = ["--version"]) {
  try {
    const out = execFileSync(cmd, args, { stdio: "pipe", windowsHide: true });
    return { available: true, output: out.toString().trim().split(/\r?\n/)[0] || "ok" };
  } catch {
    return { available: false, output: null };
  }
}

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function collectBundleStats(dir) {
  let totalBytes = 0;
  let fileCount = 0;
  const assets = [];

  function walk(cur) {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        const stat = fs.statSync(full);
        totalBytes += stat.size;
        fileCount += 1;
        const rel = path.relative(dir, full).replace(/\\/g, "/");
        if (
          rel.endsWith(".js") ||
          rel.endsWith(".css") ||
          rel.endsWith(".html") ||
          rel.endsWith(".wasm")
        ) {
          const sha256 = crypto
            .createHash("sha256")
            .update(fs.readFileSync(full))
            .digest("hex")
            .slice(0, 16);
          assets.push({ file: rel, bytes: stat.size, sha256Prefix: sha256 });
        }
      }
    }
  }

  walk(dir);
  assets.sort((a, b) => b.bytes - a.bytes);
  return { fileCount, totalBytes, topAssets: assets.slice(0, 12) };
}

function main() {
  const step = parseStep(process.argv.slice(2));
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
  const baseVersion = pkg.version || "1.3.1";
  const versionTag = `v${baseVersion}-pra-ui-ux.${step}`;

  const branch = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
    cwd: rootDir,
    encoding: "utf8",
  }).trim();

  if (branch === "main" || branch === "master") {
    throw new Error(
      `Safety guard: refusing to run local pra-ui-ux build on protected branch "${branch}".`,
    );
  }

  const commitSha = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
    cwd: rootDir,
    encoding: "utf8",
  }).trim();

  const outBase = path.join(rootDir, ".local-builds", versionTag);
  fs.rmSync(outBase, { recursive: true, force: true });
  fs.mkdirSync(outBase, { recursive: true });

  console.log(`\n=============================================================`);
  console.log(`[local-pra-build] Version : ${versionTag}`);
  console.log(`[local-pra-build] Branch  : ${branch} (${commitSha})`);
  console.log(`[local-pra-build] Output  : ${outBase}`);
  console.log(`=============================================================\n`);

  // 1. Build PWA Web production bundle
  console.log("[local-pra-build] 1/3 Building Web PWA bundle (npm run build)...");
  runCmd("npm", ["run", "build"]);
  const webDest = path.join(outBase, "dist-web");
  copyDirSync(path.join(rootDir, "dist"), webDest);
  const webStats = collectBundleStats(webDest);

  // 2. Build Native (Capacitor / Tauri) webview bundle
  console.log("[local-pra-build] 2/3 Building Native WebView bundle (npm run build:native)...");
  runCmd("npm", ["run", "build:native"]);
  const nativeDest = path.join(outBase, "dist-native");
  copyDirSync(path.join(rootDir, "dist"), nativeDest);
  const nativeStats = collectBundleStats(nativeDest);

  // Restore web dist in ./dist for preview/e2e convenience
  fs.rmSync(path.join(rootDir, "dist"), { recursive: true, force: true });
  copyDirSync(webDest, path.join(rootDir, "dist"));

  // 3. Check native compiler toolchains (Android APK / Tauri EXE)
  console.log("[local-pra-build] 3/3 Probing native binary toolchains...");
  const javaCheck = checkCmdAvailable("java", ["-version"]);
  const rustCheck = checkCmdAvailable("rustc", ["--version"]);
  const cargoCheck = checkCmdAvailable("cargo", ["--version"]);
  const androidSdkPresent = Boolean(
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    fs.existsSync(path.join(process.env.LOCALAPPDATA || "", "Android", "Sdk")),
  );

  const nativeOutputs = {
    androidApk: {
      built: false,
      reason:
        javaCheck.available && androidSdkPresent
          ? "Ready (not auto-signed without keystore)"
          : "Skipped: JDK (java) and Android SDK are not installed on this machine.",
    },
    tauriDesktopExe: {
      built: false,
      reason:
        rustCheck.available && cargoCheck.available
          ? "Ready"
          : "Skipped: Rust (rustc/cargo) toolchain is not installed on this machine.",
    },
  };

  const manifest = {
    version: versionTag,
    baseVersion,
    step,
    branch,
    commitSha,
    builtAt: new Date().toISOString(),
    outputDir: outBase,
    bundles: {
      webPwa: {
        path: webDest,
        ...webStats,
      },
      nativeWebView: {
        path: nativeDest,
        ...nativeStats,
      },
    },
    toolchains: {
      node: process.version,
      java: javaCheck,
      androidSdkPresent,
      rustc: rustCheck,
      cargo: cargoCheck,
    },
    nativeOutputs,
  };

  const manifestPath = path.join(outBase, "build-manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

  console.log(`\n[local-pra-build] SUCCESS: ${versionTag}`);
  console.log(
    `  - Web PWA bundle    : ${webDest} (${webStats.fileCount} files, ${(webStats.totalBytes / 1024).toFixed(1)} KB)`,
  );
  console.log(
    `  - Native bundle     : ${nativeDest} (${nativeStats.fileCount} files, ${(nativeStats.totalBytes / 1024).toFixed(1)} KB)`,
  );
  console.log(`  - Manifest          : ${manifestPath}`);
  console.log(`  - Android APK       : ${nativeOutputs.androidApk.reason}`);
  console.log(`  - Desktop Tauri EXE : ${nativeOutputs.tauriDesktopExe.reason}\n`);
}

try {
  main();
} catch (err) {
  console.error("[local-pra-build] ERROR:", err.message);
  process.exit(1);
}
