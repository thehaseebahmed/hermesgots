/**
 * Lights words in a page that is already drawn, whatever drew it: the browser paints the ranges
 * (`::highlight(found)` in `src/index.css`), so a reply's Markdown is left as it is. `now` holds the
 * ones stood on. Answers what puts them out; a browser without highlights lights nothing.
 */
import { litRanges } from "@/lib/search"

export function lightWords(page: Element, words: readonly string[], now?: Element | null) {
  if (typeof Highlight === "undefined" || !CSS.highlights) return undefined
  const all = new Highlight()
  const here = new Highlight()
  here.priority = 1
  const walk = document.createTreeWalker(page, NodeFilter.SHOW_TEXT)
  for (let node = walk.nextNode(); node; node = walk.nextNode())
    for (const [from, to] of litRanges(node.nodeValue ?? "", words)) {
      const range = document.createRange()
      range.setStart(node, from)
      range.setEnd(node, to)
      ;(now?.contains(node) ? here : all).add(range)
    }
  CSS.highlights.set("found", all)
  CSS.highlights.set("found-now", here)
  return () => {
    CSS.highlights.delete("found")
    CSS.highlights.delete("found-now")
  }
}
