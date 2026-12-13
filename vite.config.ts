import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

function normalizeBasePath(rawBase: string | undefined): string {
  const trimmed = rawBase?.trim() ?? "";
  if (!trimmed || trimmed === "/") {
    return "/";
  }
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const isNativeShell = mode === "native" || env["VITE_NATIVE_SHELL"] === "true";
  const basePath = isNativeShell ? "/" : normalizeBasePath(env["VITE_BASE_PATH"]);

  return {
    base: basePath,
    plugins: [
      react(),
      tailwindcss(),
      ...(!isNativeShell
        ? [
            VitePWA({
              registerType: "autoUpdate",
              injectRegister: "auto",
              includeAssets: [
                "logo.png",
                "apple-touch-icon.png",
                "pwa-192x192.png",
                "pwa-512x512.png",
              ],
              manifest: {
                id: "./",
                name: "OpenFormu",
                short_name: "OpenFormu",
                description:
                  "Aplikasi PWA offline-first lintas platform (Desktop & Mobile) untuk formulasi pakan ternak presisi berbasis Linear Programming (HiGHS WASM).",
                theme_color: "#F5F4EF",
                background_color: "#F5F4EF",
                display: "standalone",
                display_override: ["window-controls-overlay", "standalone", "minimal-ui"],
                orientation: "any",
                categories: ["productivity", "utilities", "education"],
                lang: "id",
                start_url: "./",
                scope: "./",
                icons: [
                  {
                    src: "pwa-192x192.png",
                    sizes: "192x192",
                    type: "image/png",
                  },
                  {
                    src: "pwa-512x512.png",
                    sizes: "512x512",
                    type: "image/png",
                  },
                  {
                    src: "pwa-512x512.png",
                    sizes: "512x512",
                    type: "image/png",
                    purpose: "any maskable",
                  },
                ],
              },
              workbox: {
                maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
                globPatterns: ["**/*.{js,css,html,ico,png,jpg,svg,wasm,woff2}"],
                navigateFallback: "index.html",
              },
            }),
          ]
        : []),
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalized = id.replace(/\\/g, "/");
            if (normalized.includes("/node_modules/")) {
              if (
                normalized.includes("/react/") ||
                normalized.includes("/react-dom/") ||
                normalized.includes("/scheduler/")
              ) {
                return "vendor-react";
              }
              if (
                normalized.includes("/motion/") ||
                normalized.includes("/framer-motion/") ||
                normalized.includes("/motion-dom/") ||
                normalized.includes("/motion-utils/")
              ) {
                return "vendor-motion";
              }
              if (normalized.includes("/lucide-react/")) {
                return "vendor-icons";
              }
              if (normalized.includes("/@tanstack/")) {
                return "vendor-virtual";
              }
              if (normalized.includes("/idb/")) {
                return "vendor-storage";
              }
              return undefined;
            }
            if (normalized.includes("i18n/locales/")) {
              return "i18n-locales";
            }
            if (normalized.includes("/src/data/hartadi-feeds")) {
              return "data-hartadi";
            }
            if (
              normalized.includes("/src/data/kearl-requirements") ||
              normalized.includes("/src/data/sni-requirements")
            ) {
              return "data-requirements";
            }
            // Export modules (exportPdf / exportCsvXlsx / pdfLogoAsset) are reached only via
            // dynamic import(), so natural code-splitting keeps them in a lazy chunk. A manual
            // group here would also capture shared app utilities and get modulepreloaded.
            return undefined;
          },
        },
      },
    },
    worker: {
      format: "es",
    },
  };
});
