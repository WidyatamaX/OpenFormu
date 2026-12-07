/**
 * Portable Multi-Theme Design System - PWA Dynamic Meta & Manifest Sync
 * Updates <meta name="theme-color">, Apple iOS status bar style, and MS tile nav color
 * cleanly whenever any of the 14 theme variants or AMOLED override changes.
 */

import type { ResolvedThemeMode, ThemeModeSetting, ThemePaletteId } from "../types";
import { normalizePaletteId } from "./palettes";

export type { ResolvedThemeMode, ThemeModeSetting, ThemePaletteId };

export interface PwaThemeSyncOptions {
  readonly paletteId?: ThemePaletteId;
  readonly mode?: ResolvedThemeMode;
  readonly amoledPureBlack?: boolean;
  readonly appName?: string;
  readonly shortName?: string;
}

interface PaletteCanvasPair {
  readonly light: { readonly canvas: string; readonly surface: string; readonly primary: string };
  readonly dark: { readonly canvas: string; readonly surface: string; readonly primary: string };
}

export const PALETTE_FALLBACK_HEX: Readonly<Record<ThemePaletteId, PaletteCanvasPair>> = {
  "template-04": {
    light: { canvas: "#EEF7F8", surface: "#E1EEF0", primary: "#1D2C42" },
    dark: { canvas: "#111824", surface: "#182233", primary: "#C8FF3C" },
  },
  "original-default": {
    light: { canvas: "#F5F4EF", surface: "#E7ECE7", primary: "#142B27" },
    dark: { canvas: "#0E1816", surface: "#162522", primary: "#52CE96" },
  },
  "template-01": {
    light: { canvas: "#F6F6F3", surface: "#EAEAE5", primary: "#111111" },
    dark: { canvas: "#111111", surface: "#1B1B1B", primary: "#F5F378" },
  },
  "terrakota-lempung": {
    light: { canvas: "#F9F4EE", surface: "#EFE6DC", primary: "#8F3B20" },
    dark: { canvas: "#171210", surface: "#221B17", primary: "#F0936E" },
  },
  "kobalt-pesisir": {
    light: { canvas: "#F5F7FA", surface: "#E8EDF4", primary: "#1C4B8F" },
    dark: { canvas: "#0E141E", surface: "#16202F", primary: "#6EA8FE" },
  },
  "bordeaux-arsip": {
    light: { canvas: "#FAF6F6", surface: "#EFE6E8", primary: "#6F1D36" },
    dark: { canvas: "#171014", surface: "#23181E", primary: "#F08AA8" },
  },
};

function isValidPaletteKey(value: string | null | undefined): value is ThemePaletteId {
  return value !== null && value !== undefined && Object.hasOwn(PALETTE_FALLBACK_HEX, value);
}

function upsertMetaTag(name: string, content: string, media?: string): void {
  if (typeof document === "undefined") return;
  const selector = media
    ? `meta[name="${name}"][media="${media}"]`
    : `meta[name="${name}"]:not([media])`;
  let meta = document.head.querySelector<HTMLMetaElement>(selector);
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = name;
    if (media) meta.media = media;
    document.head.appendChild(meta);
  }
  if (meta.content !== content) {
    meta.content = content;
  }
}

export function resolveActiveThemeColors(
  options: PwaThemeSyncOptions & { readonly preferComputed?: boolean | undefined } = {},
): {
  readonly paletteId: ThemePaletteId;
  readonly mode: ResolvedThemeMode;
  readonly canvasHex: string;
  readonly surfaceHex: string;
  readonly primaryHex: string;
} {
  const rootEl = typeof document !== "undefined" ? document.documentElement : null;
  const paletteAttr = options.paletteId ?? rootEl?.getAttribute("data-theme");
  const paletteId: ThemePaletteId = isValidPaletteKey(paletteAttr)
    ? paletteAttr
    : normalizePaletteId(paletteAttr, "original-default");

  const modeAttr = options.mode ?? rootEl?.getAttribute("data-mode");
  const mode: ResolvedThemeMode = modeAttr === "dark" ? "dark" : "light";
  const amoled = options.amoledPureBlack ?? rootEl?.getAttribute("data-amoled") === "true";

  const fallback = PALETTE_FALLBACK_HEX[paletteId][mode];
  let canvasHex = fallback.canvas;
  let surfaceHex = fallback.surface;
  let primaryHex = fallback.primary;

  if (
    options.preferComputed === true &&
    typeof window !== "undefined" &&
    typeof document !== "undefined"
  ) {
    try {
      const computedStyle = window.getComputedStyle(document.documentElement);
      canvasHex = computedStyle.getPropertyValue("--bg-canvas").trim() || canvasHex;
      surfaceHex = computedStyle.getPropertyValue("--bg-surface").trim() || surfaceHex;
      primaryHex = computedStyle.getPropertyValue("--color-primary").trim() || primaryHex;
    } catch {
      // Fall back to static palette table
    }
  }

  if (mode === "dark" && amoled) {
    canvasHex = "#000000";
    surfaceHex = "#09090b";
  }

  return { paletteId, mode, canvasHex, surfaceHex, primaryHex };
}

/**
 * Synchronizes PWA browser chrome & iOS/Android WebView status meta tags with --bg-canvas.
 */
export function syncPwaThemeMeta(options: PwaThemeSyncOptions = {}): {
  readonly canvasHex: string;
  readonly mode: ResolvedThemeMode;
} {
  const { mode, canvasHex } = resolveActiveThemeColors(options);
  if (typeof document === "undefined") {
    return { canvasHex, mode };
  }

  upsertMetaTag("theme-color", canvasHex);
  upsertMetaTag("theme-color", canvasHex, "(prefers-color-scheme: light)");
  upsertMetaTag("theme-color", canvasHex, "(prefers-color-scheme: dark)");

  upsertMetaTag(
    "apple-mobile-web-app-status-bar-style",
    mode === "dark" ? "black-translucent" : "default",
  );
  upsertMetaTag("msapplication-navbutton-color", canvasHex);

  return { canvasHex, mode };
}

let activeBlobManifestUrl: string | null = null;

/**
 * Generates a dynamic Blob URL manifest reflecting the active theme_color
 * and background_color at runtime while resolving icon URLs relative to the active base.
 */
export function updateDynamicManifestLink(options: PwaThemeSyncOptions = {}): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const { canvasHex } = resolveActiveThemeColors(options);
  const manifestLink = document.head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!manifestLink) return;

  const baseHref = typeof window !== "undefined" ? window.location.href : "https://localhost/";
  const resolveAsset = (path: string): string => {
    try {
      return new URL(path, baseHref).toString();
    } catch {
      return path;
    }
  };

  const dynamicManifest = {
    name: options.appName ?? "OpenFormu",
    short_name: options.shortName ?? "OpenFormu",
    start_url: resolveAsset("./?source=pwa"),
    scope: resolveAsset("./"),
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone", "minimal-ui"],
    theme_color: canvasHex,
    background_color: canvasHex,
    icons: [
      {
        src: resolveAsset("pwa-192x192.png"),
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: resolveAsset("pwa-512x512.png"),
        sizes: "512x512",
        type: "image/png",
        purpose: "any maskable",
      },
    ],
  };

  if (activeBlobManifestUrl) {
    URL.revokeObjectURL(activeBlobManifestUrl);
  }
  const blob = new Blob([JSON.stringify(dynamicManifest)], {
    type: "application/manifest+json",
  });
  activeBlobManifestUrl = URL.createObjectURL(blob);
  manifestLink.href = activeBlobManifestUrl;
}
