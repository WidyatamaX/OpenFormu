#!/usr/bin/env node
/**
 * Generator katalog statis OpenFormu untuk ekosistem Update Database via GitHub (tanpa backend).
 *
 * Cara pakai:
 *   node scripts/build-catalog.mjs
 *
 * Sumber data:
 *   1. Katalog primer `src/data/hartadi-feeds.ts` (344 bahan terkalibrasi)
 *   2. Tambahan praktis dari `catalog-source/additions.csv` (edit langsung di GitHub Web UI)
 *
 * Keluaran:
 *   - `public/catalog/feeds-catalog.json`
 *   - `public/catalog/manifest.json`
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HARTADI_FEEDS } from "../src/data/hartadi-feeds.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const PKG_PATH = path.join(ROOT, "package.json");
const ADDITIONS_CSV_PATH = path.join(ROOT, "catalog-source", "additions.csv");
const OUT_DIR = path.join(ROOT, "public", "catalog");
const OUT_CATALOG_PATH = path.join(OUT_DIR, "feeds-catalog.json");
const OUT_MANIFEST_PATH = path.join(OUT_DIR, "manifest.json");

const SUPPORT_URL = "https://trakteer.id/reza_widya_utama/tip?open=true";
const PAGES_CATALOG_URL = "https://widyatama-pro.github.io/OpenFormu/catalog/feeds-catalog.json";

function parseCsvLine(line) {
  const result = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function toOptNum(val) {
  if (val === undefined || val === null || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function parseAdditionsCsv(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8");
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));
  if (lines.length <= 1) return [];

  const headers = parseCsvLine(lines[0]);
  const rows = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const rec = {};
    headers.forEach((h, idx) => {
      rec[h] = cols[idx] ?? "";
    });
    if (!rec.id || !rec.name || !rec.source) continue;

    const price = Number(rec.pricePerKg);
    const dm = Number(rec.dryMatter);
    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(dm) || dm <= 0 || dm > 100) {
      throw new Error(
        `Baris CSV #${i + 1} (${rec.id}) memiliki pricePerKg atau dryMatter tidak valid.`,
      );
    }

    const feedClassNum = Number(rec.feedClass);
    rows.push({
      id: rec.id,
      name: rec.name,
      ...(rec.nameEn ? { nameEn: rec.nameEn } : {}),
      category: rec.category || "energy",
      ...(feedClassNum >= 1 && feedClassNum <= 8 ? { feedClass: feedClassNum } : {}),
      basis: rec.basis === "dry_matter" ? "dry_matter" : "as_fed",
      pricePerKg: price,
      dryMatter: dm,
      isActive: false,
      isCustom: false,
      inclusion: { min: 0, max: 100 },
      nutrients: {
        cp: toOptNum(rec.cp),
        me_poultry: toOptNum(rec.me_poultry),
        tdn: toOptNum(rec.tdn),
        ee: toOptNum(rec.ee),
        cf: toOptNum(rec.cf),
        ca: toOptNum(rec.ca),
        p: toOptNum(rec.p),
        ndf: toOptNum(rec.ndf),
        adf: toOptNum(rec.adf),
        lys: toOptNum(rec.lys),
        met: toOptNum(rec.met),
      },
      source: rec.source,
    });
  }

  return rows;
}

function main() {
  const pkg = JSON.parse(fs.readFileSync(PKG_PATH, "utf8"));
  const baseFeeds = HARTADI_FEEDS;
  const extraFeeds = parseAdditionsCsv(ADDITIONS_CSV_PATH);

  const byId = new Map();
  for (const item of baseFeeds) {
    byId.set(item.id, { ...item, isActive: false, isCustom: false });
  }
  for (const extra of extraFeeds) {
    byId.set(extra.id, extra);
  }

  const allFeeds = Array.from(byId.values());
  const nowIso = new Date().toISOString();
  const version = `${pkg.version}-${nowIso.slice(0, 10).replace(/-/g, "")}`;

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(
    OUT_CATALOG_PATH,
    `${JSON.stringify({ version, updatedAt: nowIso, ingredients: allFeeds }, null, 2)}\n`,
    "utf8",
  );

  const manifest = {
    version,
    updatedAt: nowIso,
    feedCount: allFeeds.length,
    catalogUrl: PAGES_CATALOG_URL,
    supportUrl: SUPPORT_URL,
    notes: "Katalog resmi OpenFormu (Hartadi 1980, Kearl 1982, NRC 1994 + tambahan komunitas).",
  };
  fs.writeFileSync(OUT_MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  console.log(
    `[build-catalog] Generated ${allFeeds.length} feeds (base=${baseFeeds.length}, csv=${extraFeeds.length}) -> version ${version}`,
  );
}

main();
