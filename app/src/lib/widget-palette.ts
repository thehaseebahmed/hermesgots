/**
 * The reader's theme tokens for one mode, read off the app's own stylesheet rather than the page's
 * computed style, so a widget can be drawn dark on a light screen. The preview's frame draws with
 * them, and the Android launcher hands the same values to the host that draws its picture
 * (`syncCanvasWidgetTheme`), so the home screen widget wears the theme the app does.
 */
import rawTheme from "@/index.css?raw"

import { themeTokens, type CanvasMode } from "@/lib/canvas-document"

function block(pattern: RegExp) {
  return rawTheme.match(pattern)?.[1] ?? ""
}

export function widgetPalette(mode: CanvasMode): Record<string, string> {
  const amoled = window.document.documentElement.dataset.theme === "amoled"
  const extra = amoled
    ? mode === "dark"
      ? block(/\.dark\[data-theme="amoled"\]\s*\{([^}]*)\}/)
      : block(/\[data-theme="amoled"\]\s*\{([^}]*)\}/)
    : ""
  const all =
    block(/:root\s*\{([^}]*)\}/) + (mode === "dark" ? block(/\.dark\s*\{([^}]*)\}/) : "") + extra
  return themeTokens(
    (name) => Array.from(all.matchAll(new RegExp(`${name}:\\s*([^;]+);`, "g"))).at(-1)?.[1] ?? "",
  )
}
