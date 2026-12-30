import { CheckIcon, CopyIcon } from "lucide-react"
import {
  isValidElement,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react"

import { Button } from "@/components/ui/button"
import { copyText, useCopied } from "@/lib/copied"
import { cn } from "@/lib/utils"

/**
 * The block a fence is drawn in, wherever the app draws one: a reply's code block, and the diagram a
 * closed ```mermaid fence becomes. One piece, so the two share the label, the Copy code control and
 * the measure a source is read at.
 *
 * Two surfaces: a source is the design's dark block, while a diagram is drawn on the page's own card,
 * because mermaid draws in the app's tokens and the app's tokens are the page's colours — dark tokens
 * on the dark block would leave a drawing with no edges to see (ADR 0286).
 */

export type BlockSurface = "code" | "card"

const PAINT: Record<BlockSurface, { plate: string; chrome: string; body: string; button: string }> =
  {
    code: {
      plate: "bg-neutral-900 text-neutral-400",
      chrome: "text-neutral-400",
      body: "text-neutral-200",
      button:
        "relative text-neutral-400 after:absolute after:-inset-1.5 after:content-[''] hover:bg-white/10 hover:text-neutral-100",
    },
    card: {
      plate: "bg-card text-muted-foreground ring-1 ring-border",
      chrome: "text-muted-foreground",
      body: "text-foreground",
      button:
        "relative text-muted-foreground after:absolute after:-inset-1.5 after:content-[''] hover:bg-muted hover:text-foreground",
    },
  }

/** The text inside a React node, so a copied fence carries its source exactly. */
function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(textOf).join("")
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ""
}

function firstElement(
  node: ReactNode,
): ReactElement<{ className?: string; children?: ReactNode }> | undefined {
  if (Array.isArray(node)) {
    for (const one of node) {
      const found = firstElement(one)
      if (found) return found
    }
    return undefined
  }
  return isValidElement(node)
    ? (node as ReactElement<{ className?: string; children?: ReactNode }>)
    : undefined
}

/** The measure a source is read at, wherever it stands: a code block and a diagram's first paint. */
const sourceMeasure = (surface: BlockSurface) =>
  cn(
    "overflow-x-auto px-3 pb-2.5 font-code text-[13px] leading-normal",
    PAINT[surface].body,
    // react-markdown hands a fence's body as a `code` element, which the inline style would tint.
    "[&>code]:bg-transparent [&>code]:p-0 [&>code]:text-inherit",
  )

/** A source in the frame's body: the measure a fence is read at, where a drawing has yet to land. */
export function CodeSource({
  surface = "code",
  children,
}: {
  surface?: BlockSurface
  children: ReactNode
}) {
  return <pre className={sourceMeasure(surface)}>{children}</pre>
}

/**
 * The frame itself: the plate, the label row and the control that copies the source. A body reads
 * the plate it is drawn on through the ref, which is where a diagram's colours come from.
 */
export function CodeFrame({
  language,
  code,
  surface = "code",
  slot = "code-block",
  className,
  children,
  ref,
  ...root
}: {
  /** What the body is written in: the fence's own label, and `mermaid` for a diagram. */
  language?: string
  /** The source the control copies, which is what the body draws. */
  code: string
  surface?: BlockSurface
  /** The name the frame answers to, so a diagram is never counted as a block of code. */
  slot?: string
  className?: string
  children: ReactNode
  /** The plate itself, for a body that reads the surface it is about to draw on (a diagram). */
  ref?: Ref<HTMLDivElement>
} & Omit<HTMLAttributes<HTMLDivElement>, "className" | "children">) {
  const { copied, noteCopied } = useCopied()
  return (
    <div
      {...root}
      ref={ref}
      data-slot={slot}
      className={cn("overflow-hidden rounded-xl", PAINT[surface].plate, className)}
    >
      <div
        className={cn(
          "flex items-center justify-between gap-2 py-1 pr-1 pl-3 text-xs",
          PAINT[surface].chrome,
        )}
      >
        <span>{language || "code"}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className={PAINT[surface].button}
          aria-label={copied ? "Copied" : "Copy code"}
          data-sound="none"
          onClick={() => void copyText(code, noteCopied)}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      </div>
      {children}
    </div>
  )
}

/** A fenced code block with its language and its own Copy, so a code-only reply still offers copy. */
export function CodeBlock({ children }: { children: ReactNode }) {
  const node = firstElement(children)
  const language = /language-([^\s]+)/.exec(node?.props.className ?? "")?.[1]
  const source = textOf(node ? node.props.children : children).replace(/\n$/, "")
  return (
    <CodeFrame language={language} code={source}>
      <pre className={sourceMeasure("code")}>{children}</pre>
    </CodeFrame>
  )
}
