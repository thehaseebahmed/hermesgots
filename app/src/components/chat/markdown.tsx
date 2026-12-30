import { lazy, memo, Suspense, useId } from "react"

import { useCodeFace } from "@/components/chat/code-face"
import { Diagram } from "@/components/chat/diagram"
import type { Tone } from "@/components/chat/markdown-renderer"
import { holdsHtml } from "@/lib/markdown-html"
import { markdownBlocks } from "@/lib/markdown-blocks"
import { mermaidParts } from "@/lib/mermaid-fences"
import { cn } from "@/lib/utils"

// Off the startup path, but asked for at once, so it's usually in by the time a reply shows; until
// then a reply shows as plain text.
const load = () => import("@/components/chat/markdown-renderer")
void load()
const MarkdownRenderer = lazy(load)
// Asked for only by a block that names a tag `holdsHtml` knows: the HTML parser is 184 kB (51 kB
// gzip), more than the rest of the renderer (157 kB, 47 kB gzip) together, and most replies hold none.
const MarkdownRendererHtml = lazy(() => import("@/components/chat/markdown-renderer-html"))

/** One block, kept while later ones stream in after it. */
const Block = memo(function Block({
  text,
  tone,
  prefix,
}: {
  text: string
  tone: Tone
  prefix: string
}) {
  const Renderer = holdsHtml(text) ? MarkdownRendererHtml : MarkdownRenderer
  return (
    <Renderer tone={tone} prefix={prefix}>
      {text}
    </Renderer>
  )
})

function drawnParts(text: string, tone: Tone, prefix: string) {
  return mermaidParts(text).map((part) =>
    part.kind === "mermaid" ? (
      <Diagram key={`mermaid:${part.at}`} source={part.source} tone={tone} />
    ) : (
      markdownBlocks(part.text).map((block, i) => (
        <Block key={`text:${part.at}:${i}`} text={block} tone={tone} prefix={prefix} />
      ))
    ),
  )
}

export const Markdown = memo(function Markdown({
  children,
  className,
  tone = "page",
}: {
  children: string
  className?: string
  tone?: Tone
}) {
  const face = useCodeFace()
  const prefix = `md${useId().replace(/\W/g, "")}-`
  return (
    <div
      data-slot="markdown"
      data-tone={tone}
      className={cn(
        face,
        // The tones share a colour scheme (`current`) and one spacing scale; what they do differ in is
        // the line break (`remark-breaks`), `whitespace-normal` and the syntax colours below. Block
        // spacing is the wrapper's; what sits inside a list item or a quote spaces itself from the
        // one before it.
        "min-w-0 space-y-3 break-words",
        "[&_blockquote]:border-l-2 [&_blockquote]:border-current/30 [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote_:is(code,kbd,table,details,[data-md-code])]:not-italic [&_blockquote>*+*]:mt-2",
        "[&_:is(h1,h2,h3)]:mt-2 [&_:is(h4,h5,h6)]:font-medium [&_:is(h4,h5,h6)]:text-current/70 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold [&>:first-child]:mt-0",
        "[&_hr]:border-current/25",
        "[&_li]:my-1 [&_li:has(>p)]:my-2 [&_li>*+*]:mt-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5",
        "[&_.contains-task-list]:list-none [&_.contains-task-list]:pl-0 [&_.task-list-item_.contains-task-list]:pl-6",
        "[&_[data-footnotes]]:border-t [&_[data-footnotes]]:border-current/20 [&_[data-footnotes]]:pt-3",
        "[&_mark]:rounded-sm [&_mark]:bg-current/20 [&_mark]:px-0.5 [&_mark]:text-inherit",
        "[&_details]:rounded-xl [&_details]:border [&_details]:border-current/20 [&_details]:px-3 [&_details]:py-1 [&_summary]:min-h-11 [&_summary]:cursor-pointer [&_summary]:py-1.5 [&_summary]:font-medium",
        // The bubble's own class is normal, so what is drawn here must not hand `pre-wrap` down:
        // the newline react-markdown leaves between two blocks would paint (ADR 0083). The fallback
        // below is unparsed text with no breaks yet, so it keeps its own.
        // A bubble's muted marks (a failed image's label) are the words' colour at a lower weight.
        tone === "fill" && "whitespace-normal [&_.text-muted-foreground]:text-current/70",
        className,
      )}
    >
      <Suspense fallback={<p className="whitespace-pre-wrap">{children}</p>}>
        {drawnParts(children, tone, prefix)}
      </Suspense>
    </div>
  )
})
