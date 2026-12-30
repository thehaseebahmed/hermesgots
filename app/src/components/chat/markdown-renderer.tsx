import { type ComponentProps, type MouseEvent, type ReactNode } from "react"
import { CheckIcon } from "lucide-react"
import ReactMarkdown, { defaultUrlTransform } from "react-markdown"
import remarkBreaks from "remark-breaks"
import remarkGfm from "remark-gfm"

import { CodeBlock, PAINT, type Tone } from "@/components/chat/code-block"
import { useMonoFace } from "@/components/chat/code-face"
import { MediaImage } from "@/components/chat/media-image"
import { cn } from "@/lib/utils"

export type { Tone }

/** The chip a code span and a key wear, so one change to its padding moves both. */
const CHIP = "rounded-md px-1.5 py-0.5 text-[0.85em]"

function InlineCode({ children, tone }: { children: ReactNode; tone: Tone }) {
  const mono = useMonoFace()
  return (
    <code data-md-code className={cn(mono, CHIP, PAINT[tone].fill)}>
      {children}
    </code>
  )
}

/**
 * Scrolls a link into the message — a footnote's number or its way back — to its target, looked for
 * in the message alone. Nothing happens, and the browser follows the link, where no such id is
 * there; a fragment that cannot be decoded (`#100%`) is read as written.
 */
function jump(event: MouseEvent<HTMLAnchorElement>, href: string) {
  let id = href.slice(1)
  try {
    id = decodeURIComponent(id)
  } catch {
    // A malformed escape finds nothing, which is the same as not scrolling.
  }
  const root = event.currentTarget.closest("[data-slot=markdown]")
  const target = [...(root?.querySelectorAll("[id]") ?? [])].find((one) => one.id === id)
  if (!target) return
  event.preventDefault()
  target.scrollIntoView({ block: "center" })
}

function Kbd({ children }: { children: ReactNode }) {
  const mono = useMonoFace()
  return (
    <kbd className={cn(mono, CHIP, "border border-current/30 whitespace-nowrap")}>{children}</kbd>
  )
}

function CheckBox({ checked }: { checked: boolean }) {
  return (
    <span
      role="checkbox"
      aria-checked={checked}
      aria-disabled
      className="mr-2 inline-flex size-4 translate-y-[3px] items-center justify-center rounded-[5px] border border-current/60"
    >
      {checked && <CheckIcon className="size-3" strokeWidth={3} />}
    </span>
  )
}

/** The renderer's components, built once per tone so a block's identity does not change per render. */
const componentsFor = (tone: Tone): ComponentProps<typeof ReactMarkdown>["components"] => ({
  pre: ({ children }) => <>{children}</>,
  img: ({ src, alt }) => <MediaImage src={typeof src === "string" ? src : ""} alt={alt} />,
  code({ className, children }) {
    const match = /language-([\w-]+)/.exec(className ?? "")
    const text = String(children ?? "")
    if (match || text.includes("\n")) {
      return (
        <CodeBlock
          language={match?.[1]}
          code={text.replace(/\n$/, "")}
          tone={tone}
          highlight={tone === "page"}
        />
      )
    }
    return <InlineCode tone={tone}>{children}</InlineCode>
  },
  a: ({ children, href }) => {
    const inside = href?.startsWith("#")
    return (
      <a
        href={href}
        {...(inside
          ? { onClick: (event: MouseEvent<HTMLAnchorElement>) => jump(event, href!) }
          : { target: "_blank", rel: "noreferrer" })}
        className="underline underline-offset-4"
      >
        {children}
      </a>
    )
  },
  input: ({ type, checked }) =>
    type === "checkbox" ? <CheckBox checked={!!checked} /> : <input type={type} disabled />,
  kbd: ({ children }) => <Kbd>{children}</Kbd>,
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto">
      <table className="w-max min-w-full text-left text-sm">{children}</table>
    </div>
  ),
  th: ({ children, style }) => (
    <th
      style={style}
      className="border-b border-current/20 px-2 py-1 font-medium whitespace-nowrap"
    >
      {children}
    </th>
  ),
  td: ({ children, style }) => (
    <td style={style} className="max-w-xs border-b border-current/20 px-2 py-1 align-top">
      {children}
    </td>
  ),
})

const COMPONENTS: Record<Tone, ComponentProps<typeof ReactMarkdown>["components"]> = {
  page: componentsFor("page"),
  fill: componentsFor("fill"),
}

// The default transform drops data: URLs, the shape Hermes's chat-completions routes leave an
// agent's image in.
const urlTransform = (url: string) =>
  url.startsWith("data:image/") ? url : defaultUrlTransform(url)

/** What someone typed on a new line is a new line, where the words are theirs. */
const PLUGINS: Record<Tone, ComponentProps<typeof ReactMarkdown>["remarkPlugins"]> = {
  page: [remarkGfm],
  fill: [remarkGfm, remarkBreaks],
}

/** The markdown renderer, loaded on its own so the app starts without it. */
export default function MarkdownRenderer({
  children,
  tone,
  prefix,
  rehype,
}: {
  children: string
  tone: Tone
  /** What this message's footnote ids start with, so two messages never share one. */
  prefix: string
  /** What reads raw HTML, for a block that names a tag: `markdown-renderer-html.tsx` supplies it. */
  rehype?: ComponentProps<typeof ReactMarkdown>["rehypePlugins"]
}) {
  return (
    <ReactMarkdown
      remarkPlugins={PLUGINS[tone]}
      rehypePlugins={rehype}
      remarkRehypeOptions={{ clobberPrefix: prefix }}
      components={COMPONENTS[tone]}
      urlTransform={urlTransform}
    >
      {children}
    </ReactMarkdown>
  )
}
