import { useEffect, useState, type HTMLAttributes, type ReactNode, type Ref } from "react"
import { CheckIcon, CopyIcon } from "lucide-react"

import { useMonoFace } from "@/components/chat/code-face"
import { Button } from "@/components/ui/button"
import { copyText, useCopied } from "@/lib/copied"
import { boundedStore } from "@/lib/bounded-cache"
import { highlightFence } from "@/lib/highlight"
import { cn } from "@/lib/utils"

/**
 * What the words are drawn on, which decides every colour a block of code needs. The page is the
 * app's own background, so a code fill is `bg-muted` and its chrome the muted grey. A bubble is a
 * filled surface of its own — the user's own words on the primary colour, a queued message on the
 * muted one — where `bg-muted` would sit at the fill's own lightness and a muted-foreground label
 * would vanish into it; there the fill and its chrome are a wash and a shade of the very colour the
 * words are drawn in, which reads on any of them (ADR 0083).
 */
export type Tone = "page" | "fill"

export const PAINT: Record<Tone, { fill: string; chrome: string }> = {
  page: { fill: "bg-muted", chrome: "text-muted-foreground" },
  fill: { fill: "bg-current/15", chrome: "text-current/85" },
}

/**
 * The measure a source is read at, wherever it is drawn: the code block's `<pre>`, and the body a
 * frame shows in place of a drawing that has yet to land. One constant, so the two cannot drift.
 */
export const SOURCE_MEASURE =
  "px-4 pt-1 pb-4 text-[13px] leading-relaxed wrap-anywhere whitespace-pre-wrap"

export function CodeFrame({
  language,
  code,
  tone = "page",
  className,
  children,
  ref,
  ...root
}: {
  /** What the body is written in: the fence's own label in a reply, the call's tool in an approval. */
  language?: string
  /** The source the control copies, which is what the body draws. */
  code: string
  tone?: Tone
  /** The frame's own spacing, where it stands in something that already spaces its children. */
  className?: string
  /** The plate itself, for a body that reads the surface it is about to draw on (a diagram). */
  ref?: Ref<HTMLDivElement>
  children: ReactNode
} & Omit<HTMLAttributes<HTMLDivElement>, "className" | "children">) {
  const { copied, noteCopied } = useCopied()

  return (
    <div
      {...root}
      ref={ref}
      className={cn("my-3 overflow-hidden rounded-2xl", PAINT[tone].fill, className)}
    >
      <div
        className={cn(
          "flex items-center justify-between pt-1.5 pr-1.5 pl-4 text-xs",
          PAINT[tone].chrome,
        )}
      >
        <span>{language || "code"}</span>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => void copyText(code, noteCopied)}
          aria-label={copied ? "Copied" : "Copy code"}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      </div>
      {children}
    </div>
  )
}

/** A pause this long in a fence's growth, and it is highlighted: a streaming fence isn't, per flush. */
const HIGHLIGHT_AFTER_MS = 200
/** Past this, the colour isn't worth the time it takes to lay down. */
const HIGHLIGHT_MAX = 20_000

/** What has been coloured, by language and source, so a fence drawn again costs nothing. */
const coloured = boundedStore<string>({ limit: 200 })
const keyOf = (language: string, code: string) => `${language}\0${code}`

/**
 * One fence is coloured per turn of the event loop, so a thread that mounts ten of them never holds
 * a frame for all ten: a job waits behind the ones asked for before it.
 */
const queue: (() => void)[] = []
let draining = false
function drain() {
  const job = queue.shift()
  if (!job) {
    draining = false
    return
  }
  job()
  setTimeout(drain, 0)
}
function enqueue(job: () => void) {
  queue.push(job)
  if (!draining) {
    draining = true
    setTimeout(drain, 0)
  }
}

/** The source as highlighted HTML once its words stop changing; nothing until then. */
function useHighlighted(code: string, language: string | undefined, colour: boolean) {
  const wanted =
    colour && language && code.length <= HIGHLIGHT_MAX ? keyOf(language, code) : undefined
  const [done, setDone] = useState<{ key: string; html: string }>()
  useEffect(() => {
    if (!wanted || !language || coloured.get(wanted)) return
    let live = true
    const timer = setTimeout(() => {
      enqueue(() => {
        highlightFence(code, language)
          .then((html) => {
            if (!html) return
            coloured.set(wanted, html)
            if (live) setDone({ key: wanted, html })
          })
          .catch(() => undefined)
      })
    }, HIGHLIGHT_AFTER_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [wanted, code, language])
  if (!wanted) return undefined
  return coloured.get(wanted) ?? (done?.key === wanted ? done.html : undefined)
}

/**
 * A block of code anywhere the app draws one: a reply's fence, and the command an approval asks
 * about. One piece, so a command reads the same in a card as in the words it came from, and can be
 * taken away with the same press (ADR 0087).
 */
export function CodeBlock({
  language,
  code,
  tone = "page",
  scrolling = false,
  highlight = false,
  className,
}: {
  language?: string
  code: string
  tone?: Tone
  /** A block that would push what follows it off the screen scrolls inside its own box. */
  scrolling?: boolean
  /** Colours what the label names a language of, once the source stops changing: a reply's fence. */
  highlight?: boolean
  /** The block's own spacing, where it stands in something that already spaces its children. */
  className?: string
}) {
  const mono = useMonoFace()
  const html = useHighlighted(code, language, highlight)

  return (
    <CodeFrame data-md-code language={language} code={code} tone={tone} className={className}>
      <pre
        className={cn(
          mono,
          SOURCE_MEASURE,
          scrolling && "max-h-[30dvh] overflow-y-auto overscroll-contain",
        )}
      >
        {html ? <code dangerouslySetInnerHTML={{ __html: html }} /> : <code>{code}</code>}
      </pre>
    </CodeFrame>
  )
}
