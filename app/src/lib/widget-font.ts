/**
 * The app's own face for a widget's frame, carried inside it: the frame is an opaque sandbox that
 * can't reach the app's loaded fonts, so a page asking for the theme's sans would otherwise get
 * whatever the device calls `system-ui` — Roboto on one phone, One UI Sans on another, DejaVu on the
 * host that checks it. Carrying Figtree, the face the canvas design names, makes
 * the preview and the home screen widget the same letters wherever they are drawn. The app's
 * widget preview carries the same rule (`app-next/src/lib/widget-font.ts`).
 *
 * An unlayered `--font-sans` outranks the one Tailwind's theme layer writes, so a page that names no
 * face gets Figtree and a page that styles its own still wins.
 */
import figtree from "@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2?inline"

export const WIDGET_FONT_CSS =
  `@font-face{font-family:"Figtree Variable";font-style:normal;font-display:block;font-weight:300 900;src:url(${figtree}) format("woff2")}` +
  `:root{--font-sans:"Figtree Variable",ui-sans-serif,system-ui,sans-serif}`
