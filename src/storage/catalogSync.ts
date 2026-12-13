import type { Basis, FeedClassCode, Ingredient, IngredientCategory } from "../types";

export interface CatalogManifest {
  readonly version: string;
  readonly updatedAt: string;
  readonly feedCount: number;
  readonly catalogUrl: string;
  readonly supportUrl?: string;
  readonly notes?: string;
}

export interface CatalogMergeSummary {
  readonly merged: readonly Ingredient[];
  readonly addedCount: number;
  readonly updatedCount: number;
  readonly preservedCustomCount: number;
}

export type CatalogSyncOutcome =
  | {
      readonly status: "updated";
      readonly version: string;
      readonly updatedAt: string;
      readonly addedCount: number;
      readonly updatedCount: number;
      readonly preservedCustomCount: number;
      readonly merged: readonly Ingredient[];
    }
  | {
      readonly status: "up_to_date";
      readonly version: string;
      readonly updatedAt: string;
      readonly preservedCustomCount: number;
    }
  | {
      readonly status: "offline";
      readonly message: string;
    }
  | {
      readonly status: "error";
      readonly message: string;
    };

export const GITHUB_PAGES_MANIFEST_URL =
  "https://widyatamax.github.io/OpenFormu/catalog/manifest.json";
export const GITHUB_RAW_MANIFEST_URL =
  "https://raw.githubusercontent.com/WidyatamaX/OpenFormu/main/public/catalog/manifest.json";
export const GITHUB_PAGES_CATALOG_URL =
  "https://widyatamax.github.io/OpenFormu/catalog/feeds-catalog.json";
export const GITHUB_RAW_CATALOG_URL =
  "https://raw.githubusercontent.com/WidyatamaX/OpenFormu/main/public/catalog/feeds-catalog.json";

export const DEFAULT_SUPPORT_REDIRECT_URL = "https://trakteer.id/reza_widyatamax";
export const TRAKTEER_FALLBACK_URL = "https://trakteer.id/reza_widyatamax";

const STORAGE_CATALOG_VERSION_KEY = "openformu-catalog-version";
const STORAGE_SUPPORT_URL_KEY = "openformu-support-url";

const VALID_CATEGORIES = new Set<IngredientCategory>([
  "energy",
  "protein",
  "mineral",
  "premix",
  "forage",
  "additive",
  "enzyme",
]);

const VALID_BASES = new Set<Basis>(["as_fed", "dry_matter"]);

/** Menentukan apakah bahan adalah bahan custom buatan pengguna (dilindungi dari hapus/timpa saat update). */
export function isCustomIngredient(ingredient: Ingredient): boolean {
  return ingredient.isCustom === true || ingredient.id.startsWith("custom-");
}

function isSafeHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function getCachedCatalogVersion(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(STORAGE_CATALOG_VERSION_KEY);
  } catch {
    return null;
  }
}

export function saveCachedCatalogVersion(version: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_CATALOG_VERSION_KEY, version);
  } catch {
    // Ignore storage quota errors in restricted webviews.
  }
}

export function getEffectiveSupportUrl(): string {
  if (typeof window !== "undefined") {
    try {
      const cached = window.localStorage.getItem(STORAGE_SUPPORT_URL_KEY);
      if (
        isSafeHttpsUrl(cached) &&
        !cached.includes("reza_widya_utama") &&
        !cached.endsWith("/OpenFormu/support.html")
      ) {
        return cached;
      }
    } catch {
      // Fallback to official Trakteer support URL.
    }
  }
  return DEFAULT_SUPPORT_REDIRECT_URL;
}

export function saveCachedSupportUrl(url: string): void {
  if (typeof window === "undefined" || !isSafeHttpsUrl(url)) return;
  try {
    window.localStorage.setItem(STORAGE_SUPPORT_URL_KEY, url);
  } catch {
    // Ignore storage errors.
  }
}

export function validateCatalogManifest(raw: unknown): CatalogManifest | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj["version"] !== "string" ||
    obj["version"].trim().length === 0 ||
    typeof obj["updatedAt"] !== "string" ||
    typeof obj["feedCount"] !== "number" ||
    !Number.isFinite(obj["feedCount"]) ||
    typeof obj["catalogUrl"] !== "string"
  ) {
    return null;
  }

  return {
    version: obj["version"].trim(),
    updatedAt: obj["updatedAt"].trim(),
    feedCount: obj["feedCount"],
    catalogUrl: obj["catalogUrl"].trim(),
    ...(isSafeHttpsUrl(obj["supportUrl"]) ? { supportUrl: obj["supportUrl"] } : {}),
    ...(typeof obj["notes"] === "string" ? { notes: obj["notes"] } : {}),
  };
}

export function validateCatalogIngredients(raw: unknown): readonly Ingredient[] {
  const list = Array.isArray(raw)
    ? raw
    : raw &&
        typeof raw === "object" &&
        Array.isArray((raw as Record<string, unknown>)["ingredients"])
      ? ((raw as Record<string, unknown>)["ingredients"] as unknown[])
      : null;

  if (!list) return [];

  const valid: Ingredient[] = [];
  const seenIds = new Set<string>();

  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj["id"] === "string" ? obj["id"].trim() : "";
    const name = typeof obj["name"] === "string" ? obj["name"].trim() : "";
    const category = obj["category"] as IngredientCategory;
    const basis = obj["basis"] as Basis;
    const pricePerKg = obj["pricePerKg"];
    const dryMatter = obj["dryMatter"];
    const source = typeof obj["source"] === "string" ? obj["source"].trim() : "";
    const nutrientsRaw = obj["nutrients"];

    if (
      !id ||
      seenIds.has(id) ||
      !name ||
      !VALID_CATEGORIES.has(category) ||
      !VALID_BASES.has(basis) ||
      typeof pricePerKg !== "number" ||
      !Number.isFinite(pricePerKg) ||
      pricePerKg < 0 ||
      typeof dryMatter !== "number" ||
      !Number.isFinite(dryMatter) ||
      dryMatter <= 0 ||
      dryMatter > 100 ||
      !source ||
      !nutrientsRaw ||
      typeof nutrientsRaw !== "object"
    ) {
      continue;
    }

    const cleanNutrients: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(nutrientsRaw as Record<string, unknown>)) {
      if (v === null) {
        cleanNutrients[k] = null;
      } else if (typeof v === "number" && Number.isFinite(v)) {
        cleanNutrients[k] = v;
      }
    }

    const rawClass = obj["feedClass"];
    const feedClass =
      typeof rawClass === "number" && rawClass >= 1 && rawClass <= 8
        ? (rawClass as FeedClassCode)
        : undefined;

    seenIds.add(id);
    valid.push({
      id,
      name,
      ...(typeof obj["nameEn"] === "string" && obj["nameEn"].trim()
        ? { nameEn: obj["nameEn"].trim() }
        : {}),
      category,
      ...(feedClass !== undefined ? { feedClass } : {}),
      pricePerKg,
      dryMatter,
      basis,
      isActive: obj["isActive"] === true,
      nutrients: cleanNutrients,
      ...(obj["inclusion"] && typeof obj["inclusion"] === "object"
        ? { inclusion: obj["inclusion"] }
        : {}),
      ...(typeof obj["phytateP"] === "number" && Number.isFinite(obj["phytateP"])
        ? { phytateP: obj["phytateP"] }
        : {}),
      isCustom: false,
      source,
    });
  }

  return valid;
}

/**
 * Menggabungkan katalog resmi dari GitHub ke database lokal secara non-destruktif:
 * - Seluruh bahan custom (`isCustom` / id `custom-*`) TIDAK pernah dihapus atau ditimpa.
 * - Preferensi pengguna (harga override, status aktif, batas inklusi) pada bahan yang sudah ada tetap dijaga.
 * - Bahan baru dari katalog resmi otomatis ditambahkan dengan `isActive: false` agar tidak mengubah formula aktif secara diam-diam.
 */
export function mergeCatalogIngredients(
  localIngredients: readonly Ingredient[],
  remoteCatalog: readonly Ingredient[],
): CatalogMergeSummary {
  const localById = new Map(localIngredients.map((ing) => [ing.id, ing]));
  const remoteById = new Map(remoteCatalog.map((ing) => [ing.id, ing]));
  const merged: Ingredient[] = [];
  const handledIds = new Set<string>();

  let addedCount = 0;
  let updatedCount = 0;
  let preservedCustomCount = 0;

  for (const local of localIngredients) {
    handledIds.add(local.id);
    if (isCustomIngredient(local)) {
      preservedCustomCount += 1;
      merged.push(local.isCustom === true ? local : { ...local, isCustom: true });
      continue;
    }

    const remote = remoteById.get(local.id);
    if (!remote) {
      // Tetap pertahankan bahan lokal lama agar resep tersimpan pengguna tidak putus referensi.
      merged.push(local);
      continue;
    }

    const nutrientsChanged =
      JSON.stringify(local.nutrients) !== JSON.stringify(remote.nutrients) ||
      local.dryMatter !== remote.dryMatter ||
      local.name !== remote.name ||
      local.source !== remote.source;

    if (nutrientsChanged) {
      updatedCount += 1;
    }

    merged.push({
      ...remote,
      // Hormati preferensi & pengaturan lokal pengguna
      ...(local.priceOverride !== undefined ? { priceOverride: local.priceOverride } : {}),
      ...(local.isActive !== undefined ? { isActive: local.isActive } : {}),
      ...(local.inclusion !== undefined ? { inclusion: local.inclusion } : {}),
      ...(local.zeroInclusionRule !== undefined
        ? { zeroInclusionRule: local.zeroInclusionRule }
        : {}),
      isCustom: false,
    });
  }

  for (const remote of remoteCatalog) {
    if (handledIds.has(remote.id) || localById.has(remote.id)) continue;
    addedCount += 1;
    merged.push({
      ...remote,
      isActive: false,
      isCustom: false,
    });
  }

  return {
    merged,
    addedCount,
    updatedCount,
    preservedCustomCount,
  };
}

async function fetchJsonWithFallback(
  urls: readonly string[],
  fetchFn: typeof fetch,
): Promise<unknown> {
  let lastError: unknown = null;
  for (const url of urls) {
    try {
      const bustUrl = `${url}${url.includes("?") ? "&" : "?"}t=${Date.now()}`;
      const res = await fetchFn(bustUrl, { cache: "no-store" });
      if (!res.ok) {
        lastError = new Error(`HTTP ${res.status}`);
        continue;
      }
      return (await res.json()) as unknown;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Network request failed");
}

export async function fetchRemoteCatalogUpdate(
  localIngredients: readonly Ingredient[],
  fetchFn: typeof fetch = fetch,
): Promise<CatalogSyncOutcome> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      status: "offline",
      message:
        "Perangkat sedang offline. Database lokal & bahan custom Anda tetap aman digunakan tanpa internet.",
    };
  }

  try {
    const rawManifest = await fetchJsonWithFallback(
      [GITHUB_PAGES_MANIFEST_URL, GITHUB_RAW_MANIFEST_URL],
      fetchFn,
    );
    const manifest = validateCatalogManifest(rawManifest);
    if (!manifest) {
      return {
        status: "error",
        message: "Format manifest katalog GitHub tidak valid.",
      };
    }

    if (manifest.supportUrl) {
      saveCachedSupportUrl(manifest.supportUrl);
    }

    const catalogUrls = isSafeHttpsUrl(manifest.catalogUrl)
      ? [manifest.catalogUrl, GITHUB_PAGES_CATALOG_URL, GITHUB_RAW_CATALOG_URL]
      : [GITHUB_PAGES_CATALOG_URL, GITHUB_RAW_CATALOG_URL];

    const rawCatalog = await fetchJsonWithFallback(catalogUrls, fetchFn);
    const remoteIngredients = validateCatalogIngredients(rawCatalog);
    if (remoteIngredients.length === 0) {
      return {
        status: "error",
        message: "Data katalog GitHub kosong atau tidak lolos validasi skema.",
      };
    }

    const summary = mergeCatalogIngredients(localIngredients, remoteIngredients);
    saveCachedCatalogVersion(manifest.version);

    if (summary.addedCount === 0 && summary.updatedCount === 0) {
      return {
        status: "up_to_date",
        version: manifest.version,
        updatedAt: manifest.updatedAt,
        preservedCustomCount: summary.preservedCustomCount,
      };
    }

    return {
      status: "updated",
      version: manifest.version,
      updatedAt: manifest.updatedAt,
      addedCount: summary.addedCount,
      updatedCount: summary.updatedCount,
      preservedCustomCount: summary.preservedCustomCount,
      merged: summary.merged,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal menghubungi repositori GitHub.";
    return {
      status: "error",
      message: `Gagal memeriksa pembaruan database (${msg}). Pastikan koneksi internet aktif.`,
    };
  }
}
