import { memo, useMemo } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import remarkBreaks from "remark-breaks"
import remarkGfm from "remark-gfm"

import { CodeBlock } from "@/components/code-block"
import { Diagram } from "@/components/diagram"
import { markdownBlocks } from "@/lib/markdown-blocks"
import { mermaidParts } from "@/lib/mermaid-fences"
import { remarkPicks, type PickNames } from "@/lib/remark-picks"
import { cn } from "@/lib/utils"

/**
 * A bot's reply as it was written: Hermes answers in Markdown (GitHub's flavour, so tables, task
 * lists and strikethrough too), and a reply drawn as plain text shows its asterisks and pipes. Raw
 * HTML in a reply is never drawn, only its text, and every link opens outside the app.
 *
 * Your own message is drawn here too, in its bubble (`tone="bubble"`), so the markdown you typed
 * arrives as what it says rather than its marks.
 *
 * The parts are styled here rather than by a typography plugin, so a reply reads at the chat's own
 * size and spacing; a code block is the design's dark block (the canvas's chat board).
 */

/** Where the words are drawn: a reply on the page, or your own message in its bubble. */
export type MarkdownTone = "page" | "bubble"

const PARTS: Components = {
  p: ({ children }) => <p className="whitespace-pre-wrap">{children}</p>,
  h1: ({ children }) => <h3 className="text-lg font-semibold">{children}</h3>,
  h2: ({ children }) => <h3 className="text-lg font-semibold">{children}</h3>,
  h3: ({ children }) => <h3 className="text-base font-semibold">{children}</h3>,
  h4: ({ children }) => <h4 className="text-base font-semibold">{children}</h4>,
  h5: ({ children }) => <h5 className="text-base font-semibold">{children}</h5>,
  h6: ({ children }) => <h6 className="text-base font-semibold">{children}</h6>,
  ul: ({ children, className }) => (
    <ul
      className={
        className?.includes("contains-task-list")
          ? "flex flex-col gap-1"
          : "flex list-disc flex-col gap-1 pl-5 marker:text-muted-foreground"
      }
    >
      {children}
    </ul>
  ),
  ol: ({ children, start }) => (
    <ol
      start={start}
      className="flex list-decimal flex-col gap-1 pl-5 marker:text-muted-foreground"
    >
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-0.5">{children}</li>,
  input: ({ checked }) => (
    <input type="checkbox" checked={!!checked} disabled readOnly className="mr-2 align-middle" />
  ),
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-primary underline underline-offset-2"
    >
      {children}
    </a>
  ),
  blockquote: ({ children }) => (
    <blockquote className="flex flex-col gap-2 border-l-2 border-border pl-3 text-muted-foreground">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="border-border" />,
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  code: ({ children, className }) => (
    <code className={cn("rounded-md bg-muted px-1 py-0.5 font-code text-[0.875em]", className)}>
      {children}
    </code>
  ),
  table: ({ children }) => (
    <div className="max-w-full overflow-x-auto">
      <table className="w-max border-collapse text-sm">{children}</table>
    </div>
  ),
  th: ({ children, style }) => (
    <th style={style} className="border-b border-border px-2 py-1.5 text-left font-semibold">
      {children}
    </th>
  ),
  td: ({ children, style }) => (
    <td style={style} className="border-b border-border px-2 py-1.5 align-top">
      {children}
    </td>
  ),
  img: ({ alt }) => <span className="text-muted-foreground">{alt || "Picture"}</span>,
}

/**
 * Your own bubble's parts: the page's, except that the words keep no white space of their own — the
 * bubble is a normal-classed box, and `pre-wrap` on top of `remarkBreaks` would draw every typed
 * line twice — and a code span is a chip on the page's colour, since the bubble wears the bot's wash
 * (`--hub-soft`).
 */
const BUBBLE_PARTS: Components = {
  ...PARTS,
  p: ({ children }) => <p>{children}</p>,
  code: ({ children, className }) => (
    <code
      className={cn(
        "rounded-md bg-background px-1 py-0.5 font-code text-[0.875em]",
        className,
      )}
    >
      {children}
    </code>
  ),
}

const PLUGINS = {
  page: [remarkGfm],
  // What someone typed on a new line is a new line, where the words are theirs.
  bubble: [remarkGfm, remarkBreaks],
} satisfies Record<MarkdownTone, unknown[]>

const COMPONENTS: Record<MarkdownTone, Components> = { page: PARTS, bubble: BUBBLE_PARTS }

/** Ends the reply's last part with a mark of its own, inline after its last words. */
const END = "[&>:last-child]:after:ml-0.5 [&>:last-child]:after:inline-block"

/**
 * The caret a reply still being written ends on, or the ellipsis one that stopped ends on. A reply
 * whose last drawn part is a picture rather than words — a file, a diagram — carries it as its own
 * element, since there is no word to hang it on.
 */
export function ReplyEnd({ end }: { end: "caret" | "stopped" }) {
  return (
    <span
      data-slot="reply-end"
      aria-hidden
      className={cn(
        "inline-block self-start",
        end === "caret" && "h-4 w-0.5 translate-y-0.5 bg-foreground motion-safe:animate-pulse",
        end === "stopped" && "text-base leading-relaxed text-muted-foreground after:content-['…']",
      )}
    />
  )
}

const MarkdownBlock = memo(function MarkdownBlock({
  text,
  tone,
  picks,
}: {
  text: string
  tone: MarkdownTone
  /** The names to accent, as `PickNames` in JSON so equal names keep the block memoized. */
  picks?: string
}) {
  const plugins = useMemo(
    () => (picks ? [...PLUGINS[tone], remarkPicks(JSON.parse(picks) as PickNames)] : PLUGINS[tone]),
    [tone, picks],
  )
  return (
    <ReactMarkdown remarkPlugins={plugins} components={COMPONENTS[tone]} skipHtml>
      {text}
    </ReactMarkdown>
  )
})

export const Markdown = memo(function Markdown({
  text,
  end,
  tone = "page",
  picks,
  className,
}: {
  text: string
  /** What follows the last words: the caret while the reply is written, an ellipsis if it stopped. */
  end?: "caret" | "stopped"
  tone?: MarkdownTone
  /** The `/skill` and `@reference` names to accent in the words, as the composer did. */
  picks?: PickNames
  className?: string
}) {
  const named =
    picks && (picks.skills.length || picks.mentions.length) ? JSON.stringify(picks) : undefined
  // A closed ```mermaid fence is drawn where it stood, so the renderer is handed the stretches
  // between them and a picture for each fence (ADR 0146).
  const parts = mermaidParts(text)
  // A reply that ends with a fence still holds the newline after its closer as a text part of its own,
  // and a blank one draws nothing: what the caret hangs on is the last part that draws.
  const drawn = parts.filter((part) => part.kind === "mermaid" || part.text.trim() !== "")
  const endsInDiagram = drawn.at(-1)?.kind === "mermaid"
  return (
    <div
      data-slot="markdown"
      data-tone={tone}
      className={cn(
        "flex flex-col gap-3 break-words",
        end && !endsInDiagram && END,
        end === "caret" &&
          !endsInDiagram &&
          "[&>:last-child]:after:h-4 [&>:last-child]:after:w-0.5 [&>:last-child]:after:translate-y-0.5 [&>:last-child]:after:bg-foreground [&>:last-child]:after:content-[''] motion-safe:[&>:last-child]:after:animate-pulse",
        end === "stopped" && !endsInDiagram && "[&>:last-child]:after:content-['…']",
        className,
      )}
    >
      {parts.map((part) =>
        part.kind === "mermaid" ? (
          <Diagram key={`mermaid:${part.at}`} source={part.source} />
        ) : (
          markdownBlocks(part.text).map((block, index) => (
            <MarkdownBlock
              key={`text:${part.at}:${index}`}
              text={block}
              tone={tone}
              picks={named}
            />
          ))
        ),
      )}
      {endsInDiagram && end ? <ReplyEnd end={end} /> : null}
    </div>
  )
})
