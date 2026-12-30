/**
 * Accents the `/skill` and `@reference` words of your own message in its bubble, as the composer's
 * field accented them while it was typed: the same match (`pickMarks`), so a word the composer lit is
 * the word the thread lights. Code and links keep their own look, so a path in backticks or a link's
 * words are never lit.
 */
import { pickMarks } from "@/chat-next/pick-token"

/** The names a message's words are matched against: the bot's skills and the names it mentions. */
export interface PickNames {
  skills: string[]
  mentions: string[]
}

interface Node {
  type: string
  value?: string
  children?: Node[]
  data?: Record<string, unknown>
}

const SKIP = new Set(["link", "linkReference", "inlineCode", "code", "html"])

const lit = (value: string): Node => ({
  type: "pick",
  data: { hName: "span", hProperties: { "data-pick": "", className: ["text-(--hub-fg)"] } },
  children: [{ type: "text", value }],
})

function split(node: Node, names: PickNames): Node[] {
  const text = node.value ?? ""
  const marks = pickMarks(text, names.skills, names.mentions)
  if (!marks.length) return [node]
  const out: Node[] = []
  let at = 0
  for (const mark of marks) {
    if (mark.start > at) out.push({ type: "text", value: text.slice(at, mark.start) })
    out.push(lit(text.slice(mark.start, mark.end)))
    at = mark.end
  }
  if (at < text.length) out.push({ type: "text", value: text.slice(at) })
  return out
}

function walk(node: Node, names: PickNames) {
  if (!node.children || SKIP.has(node.type)) return
  node.children = node.children.flatMap((child) =>
    child.type === "text" ? split(child, names) : (walk(child, names), [child]),
  )
}

/** The remark plugin, for the names a message is matched against. */
export const remarkPicks = (names: PickNames) => () => (tree: Node) => walk(tree, names)
