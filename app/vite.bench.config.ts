import base from "./vite.config"

/** Which bench page to build: `motion` (the default) or `perf`, each `bench/<name>.html`. */
const BENCH = process.env.GOTS_BENCH ?? "motion"

// Build only one bench fixture. `--mode native` keeps the PWA service worker out, so a run
// measures the current build rather than a worker serving a previous one. Vite 8 bundles with
// Rolldown, so the page goes in `rolldownOptions.input`: a `rollupOptions.input` is ignored and
// the build would be the app's own `index.html`.
export default async (env: { mode: string; command: string }) => {
  const cfg = typeof base === "function" ? await base(env as never) : base
  return {
    ...cfg,
    build: {
      ...cfg.build,
      outDir: `bench/${BENCH}/dist`,
      emptyOutDir: true,
      rolldownOptions: {
        ...cfg.build?.rolldownOptions,
        input: { [BENCH]: `bench/${BENCH}.html` },
      },
    },
  }
}
