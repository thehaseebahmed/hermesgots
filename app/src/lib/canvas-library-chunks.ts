/**
 * Where the build puts what only a canvas asks for: the libraries a page can name
 * (`canvas-library-sources.ts`, each a `?raw` import of its own) and the whole lucide icon set a
 * canvas's home-screen shortcut draws its mark from (`canvas-shortcut.ts`). About 2.4 MB together,
 * so they are fetched the first time a canvas asks and kept from then on, never at install: a
 * phone that never opens a canvas never downloads them.
 *
 * The path and the rule ride together because four places read them: the namer in
 * `vite.config.ts`, the worker's precache ignore and its route, and the gate
 * (`scripts/check-canvas-library-chunks.mjs`), which holds the built worker to the same rule.
 */
export const CANVAS_LIBRARIES = "assets/canvas-libraries/"

/** A library's source as a page receives it: a module read as text. */
const RAW = /\?raw$/
/** The lucide package itself, wherever the package manager put it; `lucide-react` is the app's own. */
const LUCIDE = /node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?lucide\//

/**
 * Whether a chunk belongs under `CANVAS_LIBRARIES`: every module in it is one of these. A chunk
 * that also holds any of the app's own code stays where the app's chunks are.
 */
export function canvasLibraryChunk(moduleIds: readonly string[]) {
  return moduleIds.length > 0 && moduleIds.every((id) => RAW.test(id) || LUCIDE.test(id))
}
