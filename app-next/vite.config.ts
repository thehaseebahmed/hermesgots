import { execSync } from "node:child_process"
import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { VitePWA } from "vite-plugin-pwa"

import pkg from "./package.json" with { type: "json" }
import {
  MERMAID,
  MERMAID_PACKAGE,
  mermaidChunks,
  type MermaidSplit,
} from "./src/lib/mermaid-chunks.ts"
import { CANVAS_LIBRARIES, canvasLibraryChunk } from "./src/lib/canvas-library-chunks.ts"

/**
 * Names mermaid's chunks with the one rule in `src/lib/mermaid-chunks.ts`: a chunk carrying a module
 * of mermaid's own packages, or reached by the module `import("mermaid")` names, lands under
 * `MERMAID` — outside the precache and behind the one cache-first route. The gate asks the same rule
 * of the built worker, which is what makes the two of them one rule rather than two opinions.
 */
function mermaidChunksPlugin() {
  let split: MermaidSplit | undefined

  const plugin: Plugin = {
    name: "gots:mermaid-chunks",
    buildEnd() {
      const ids = Array.from(this.getModuleIds())
      const reaches = (id: string) => {
        const info = this.getModuleInfo(id)
        return info ? [...info.importedIds, ...info.dynamicallyImportedIds] : []
      }
      // The door is what `import("mermaid")` names: the module of mermaid's packages that a module
      // outside them imports. There is one, and a second would have to be named here.
      const doors = [
        ...new Set(
          ids
            .filter((id) => !MERMAID_PACKAGE.test(id))
            .flatMap((id) => reaches(id).filter((next) => MERMAID_PACKAGE.test(next))),
        ),
      ]
      if (doors.length !== 1)
        this.error(
          `one module imports mermaid, found ${doors.length}: ${doors.join(", ") || "none"}`,
        )
      split = mermaidChunks({
        nodes: ids,
        reaches,
        carries: (id) => MERMAID_PACKAGE.test(id),
        door: doors[0],
        entry: ids.filter((id) => this.getModuleInfo(id)?.isEntry),
      })
    },
  }

  return {
    plugin,
    fileNames: (chunk: { moduleIds: string[] }) => {
      // A chunk is named once the graph is whole, which is what `buildEnd` is for.
      if (!split) throw new Error("mermaid's chunks are named before buildEnd ran")
      return split.names(chunk.moduleIds) ? `${MERMAID}[name]-[hash].js` : "assets/[name]-[hash].js"
    },
  }
}

const CANVAS_CSS = "assets/canvas-css/"
const CANVAS_CSS_MODULE =
  /(?:\/src\/lib\/canvas-tailwind\.ts$|node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?tailwindcss\/)/

function commit() {
  // Netlify exposes the deployed commit; fall back to git locally.
  if (process.env.COMMIT_REF) return process.env.COMMIT_REF.slice(0, 7)
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim()
  } catch {
    return "dev"
  }
}

const version = `${pkg.version} · ${commit()}`

export default defineConfig(({ mode }) => {
  const mermaid = mermaidChunksPlugin()

  return {
    define: {
      __APP_VERSION__: JSON.stringify(version),
      __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    },
    build: {
      rolldownOptions: {
        // Two pages of their own, each only in the build that opens it: the Mac app's hold-to-dictate
        // overlay (the Tauri CLI's build) and the page Android draws a home screen widget in (the
        // native build outside Tauri's, ADR 0315). A second entry splits the shared modules out of
        // the startup chunk into preloads, about 17 kB more gzip, which the site would pay for over
        // the network and these read off the disk.
        input: {
          index: path.resolve(import.meta.dirname, "index.html"),
          ...(process.env.TAURI_ENV_PLATFORM
            ? { hold: path.resolve(import.meta.dirname, "hold.html") }
            : {}),
          ...(mode === "native" && !process.env.TAURI_ENV_PLATFORM
            ? { widget: path.resolve(import.meta.dirname, "widget.html") }
            : {}),
        },
        output: {
          chunkFileNames: (chunk) => {
            const named = mermaid.fileNames(chunk)
            if (named.startsWith(MERMAID)) return named
            if (chunk.moduleIds.some((id) => CANVAS_CSS_MODULE.test(id)))
              return `${CANVAS_CSS}[name]-[hash].js`
            if (canvasLibraryChunk(chunk.moduleIds)) return `${CANVAS_LIBRARIES}[name]-[hash].js`
            return named
          },
        },
      },
    },
    plugins: [
      mermaid.plugin,
      react(),
      tailwindcss(),
      VitePWA({
        // The Android app ships its assets in the APK; a service worker would only serve stale ones.
        disable: mode === "native",
        registerType: "autoUpdate",
        // The same `/sw.js` today's app registers, so on the candidate site this worker replaces
        // today's rather than running beside it.
        filename: "sw.js",
        includeAssets: [
          "favicon.svg",
          "mark.svg",
          "favicon-48.png",
          "favicon-96.png",
          "apple-touch-icon.png",
        ],
        manifest: {
          name: "Gots",
          short_name: "Gots",
          description: "A playful companion app for your Hermes Agent.",
          start_url: "/",
          scope: "/",
          display: "standalone",
          orientation: "any",
          background_color: "#ffffff",
          theme_color: "#ffffff",
          icons: [
            { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
            { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
            {
              src: "maskable-512x512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
          // Android's share sheet (Chrome, once installed) takes any file here; see share-sw.js.
          share_target: {
            action: "/share-target",
            method: "POST",
            enctype: "multipart/form-data",
            params: {
              title: "title",
              text: "text",
              url: "url",
              files: [
                {
                  name: "media",
                  accept: ["image/*", "video/*", "audio/*", "text/*", "application/*"],
                },
              ],
            },
          },
        },
        workbox: {
          // The app shell's main chunk sits just over workbox's 2 MiB default; keep it precached.
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
          // A diagram, a canvas's Tailwind compiler or a canvas's libraries are fetched the first
          // time one opens, and never at install: mermaid's chunks are about 5 MB, canvas-tailwind is
          // ~320 kB and the canvas libraries ~2.4 MB.
          globIgnores: [`${MERMAID}**`, `${CANVAS_CSS}**`, `${CANVAS_LIBRARIES}**`],
          navigateFallback: "/index.html",
          // Netlify Identity, the account functions and the sign-in page must always reach the network.
          navigateFallbackDenylist: [/^\/\.netlify\//, /^\/auth\//],
          // Never let the service worker touch calls to the Hermes server. The routes below are
          // on-demand assets from this origin, so a third party's copy is never answered from cache.
          runtimeCaching: [
            {
              // A RegExp's source escapes its slashes, so the path is escaped as it goes in.
              urlPattern: new RegExp(`\\/${MERMAID.replaceAll("/", "\\/")}[^/]+\\.js$`),
              handler: "CacheFirst",
              options: {
                cacheName: "gots-mermaid",
                expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 30 },
                cacheableResponse: { statuses: [200] },
              },
            },
            {
              // A canvas that drew once draws again offline (ADR 0293): what it asked for stays here,
              // with no age limit, and every library fits at once with room for a release's new
              // copies, so a visited canvas never loses one to another or to the calendar.
              urlPattern: new RegExp(`\\/${CANVAS_LIBRARIES.replaceAll("/", "\\/")}[^/]+\\.js$`),
              handler: "CacheFirst",
              options: {
                cacheName: "gots-canvas-libraries",
                expiration: { maxEntries: 32 },
                cacheableResponse: { statuses: [200] },
              },
            },
            {
              urlPattern: new RegExp(`\\/${CANVAS_CSS.replaceAll("/", "\\/")}[^/]+\\.js$`),
              handler: "CacheFirst",
              options: {
                cacheName: "gots-canvas-css",
                expiration: { maxEntries: 16, maxAgeSeconds: 60 * 60 * 24 * 30 },
                cacheableResponse: { statuses: [200] },
              },
            },
          ],
          // Shows the plugin's pushes and takes shares; see public/push-sw.js and share-sw.js.
          importScripts: ["push-sw.js", "share-sw.js"],
        },
      }),
    ],
    resolve: {
      alias: { "@": path.resolve(import.meta.dirname, "./src") },
    },
  }
})
