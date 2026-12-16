import { defineConfig, loadEnv } from "vite";
import { verifyReceiptCutoverViteBuild } from "./scripts/check-po-receipt-build-gate.mjs";
import { execSync } from "node:child_process";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { VitePWA } from "vite-plugin-pwa";

/**
 * MKP-006 — resolve the commit this build was produced from.
 * Priority: RENDER_GIT_COMMIT (injected by Render on deploy) > GITHUB_SHA
 * (injected by GitHub Actions) > local git HEAD. "unknown" means no traceable
 * source was available; scripts/check-build-sha.mjs refuses such builds in CI.
 */
function resolveDeploymentSha(): string {
  if (process.env.RENDER_GIT_COMMIT) return process.env.RENDER_GIT_COMMIT;
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execSync("git rev-parse HEAD", { stdio: ["pipe", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "unknown";
  }
}

const deploymentSha = resolveDeploymentSha();

/**
 * Découpage des dépendances (voir manualChunks). Un nom finissant par « - » ou « / »
 * désigne un préfixe (d3-array, @supabase/auth-js…).
 */
const CHUNK_GROUPS: [string, string[]][] = Object.entries({
  vendor: ["react", "react-dom", "react-router-dom", "react-router", "@remix-run/router", "scheduler"],
  // Petits utilitaires partagés : assignés explicitement, sinon Rollup les
  // range avec le premier groupe lourd qui les importe (clsx avec recharts).
  utils: ["clsx", "tailwind-merge", "class-variance-authority"],
  supabase: ["@supabase/"],
  query: ["@tanstack/"],
  charts: ["recharts", "recharts-scale", "react-smooth", "victory-vendor", "d3-", "internmap", "decimal.js-light"],
  pdf: ["jspdf", "fflate", "fast-png", "iobuffer"],
  qrcode: ["qrcode"],
  scanner: ["html5-qrcode"],
  barcode: ["jsbarcode"],
  ui: ["@radix-ui/"],
  cmdk: ["cmdk"],
  forms: ["react-hook-form", "@hookform/resolvers", "zod"],
  state: ["zustand"],
  icons: ["lucide-react"],
  date: ["date-fns", "react-day-picker"],
  motion: ["embla-carousel-react", "vaul"],
});

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  optimizeDeps: {
    entries: ["index.html"],
  },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      // Externalize jspdf optional deps that bloat the bundle unnecessarily.
      // canvg (~150 kB) and dompurify (~28 kB) are only needed for SVG/HTML
      // rendering inside PDFs — our receipt generator uses pure canvas, not SVG.
      external: (id) =>
        id === "html2canvas" || id === "canvg" || id === "dompurify",
      output: {
        // Rollup range dans un groupe les dépendances non assignées de ses
        // paquets : clsx partait avec recharts, l'assistant de préchargement de
        // Vite avec jspdf, et le point d'entrée importait `charts` et `pdf`
        // (~800 ko) dès la page d'accueil. On assigne donc ces modules partagés.
        manualChunks: (id: string) => {
          // Assistants internes (préchargement de Vite, interop CommonJS) : avec
          // le cœur React, sinon Rollup les range dans un groupe lourd.
          if (id.startsWith("\0vite/") || id.startsWith("\0commonjsHelpers")) return "vendor";
          // Dernier node_modules du chemin : une copie imbriquée
          // (x/node_modules/y) appartient à son propre paquet.
          const matches = [...id.matchAll(/[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/g)];
          const match = matches.at(-1);
          if (!match) return undefined;
          const pkg = match[1].replace(/\\/g, "/");
          for (const [chunk, packages] of CHUNK_GROUPS) {
            if (packages.some((name) => (/[-/]$/.test(name) ? pkg.startsWith(name) : pkg === name))) return chunk;
          }
          return undefined;
        },
      },
    },
  },
  plugins: [
    // Protect even direct `vite build` and CI commands that bypass npm scripts.
    // This hook runs only for builds; the normal development server is unaffected.
    {
      name: "po-receipt-cutover-build-gate",
      apply: "build" as const,
      configResolved(config: {mode: string; root: string}) {
        verifyReceiptCutoverViteBuild(config, loadEnv, process.env);
      },
    },
    react(),
    // MKP-006: stamp every production build with the exact commit it was built
    // from, as a <meta name="x-app-commit"> tag in dist/index.html. This makes
    // production alignment externally provable with a plain `curl` on the
    // deployed site — no JS execution, no authenticated endpoint. Runbook:
    // docs/production/MKP006_DEPLOYMENT_ALIGNMENT.md; CI gate:
    // scripts/check-build-sha.mjs.
    {
      name: "inject-deployment-sha",
      apply: "build" as const,
      transformIndexHtml(html: string) {
        if (html.includes('name="x-app-commit"')) return html;
        return html.replace(
          /<head([^>]*)>/i,
          (m) => `${m}\n    <meta name="x-app-commit" content="${deploymentSha}">`
        );
      },
    },
    mode === "development" && componentTagger(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: null,
      filename: "sw.js",
      devOptions: { enabled: false },
      manifest: false,
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/~oauth/, /^\/api\//],
        // PAS de additionalManifestEntries — globPatterns gère tous les HTML
        // (index.html + offline.html) avec des hashes auto uniques.
        // L'ancien additionalManifestEntries pour offline.html causait le conflit
        // "add-to-cache-list-conflicting-entries" (2 entrées pour le même fichier).
        globPatterns: ["**/*.{js,css,html,svg,png,ico,webmanifest,woff2}"],
        runtimeCaching: [
          // HTML navigations — NetworkFirst with offline.html fallback
          // M4 fix: If network is unreachable AND index.html isn't cached,
          // show /offline.html instead of the browser's default error page
          {
            urlPattern: ({ request }) => request.mode === "navigate",
            handler: "NetworkFirst",
            options: {
              cacheName: "html-navigations",
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 * 7 },
              plugins: [
                {
                  handlerDidError: async () => {
                    // When NetworkFirst fails entirely (offline + no cache),
                    // return the precached offline page instead of an error
                    const response = await caches.match("/offline.html");
                    return response || Response.error();
                  },
                },
              ],
            },
          },
          // Static assets — CacheFirst for performance
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && /\.(?:js|css|woff2|png|svg|ico)$/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "static-assets",
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          // Supabase REST API (GET only) — NetworkFirst with cache fallback
          // This caches API responses so the app works offline via IndexedDB fallback
          {
            urlPattern: ({ url }) =>
              url.hostname.includes("supabase.co") &&
              url.pathname.includes("/rest/v1/"),
            handler: "NetworkFirst",
            options: {
              cacheName: "supabase-api",
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          // Supabase Auth — NetworkOnly (never cache auth tokens)
          {
            urlPattern: ({ url }) =>
              url.hostname.includes("supabase.co") &&
              url.pathname.includes("/auth/v1/"),
            handler: "NetworkOnly",
          },
        ],
      },
    }),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
