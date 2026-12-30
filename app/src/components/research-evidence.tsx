/** The evidence behind a mission's words: one source as a row, a claim's sheet and the sources' sheet. */
import type { Content, Kind, Source } from "@/lib/research-plan"
import { cn } from "@/lib/utils"
import { PageSheet, PillButton } from "./page-frame"
import { sourceKind } from "./research-data"

/** One source: its kind's mark, its title, and where it is and what kind it is. */
export function SourceRow({
  s,
  onOpen,
  boxed,
}: {
  s: Content["src"][string]
  onOpen?: () => void
  boxed?: boolean
}) {
  const [name, Icon] = sourceKind(s.kind)
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex gap-2.5 text-left",
        boxed
          ? "min-h-11 rounded-2xl bg-muted/60 px-3.5 py-3 hover:bg-accent"
          : "-mx-2 -my-1 min-h-[52px] rounded-xl px-2 py-1",
      )}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-col gap-px">
        <span className={cn("leading-snug", boxed ? "text-[15px]" : "text-sm")}>{s.t}</span>
        <span className="text-xs text-muted-foreground">
          {s.site} · {name}
        </span>
      </span>
    </button>
  )
}

/** One claim: its words, the page and passage it was checked against, and where it is used. */
export function ClaimSheet({
  kind,
  c,
  claimId,
  onSource,
  onClose,
}: {
  kind: Kind
  c: Content
  claimId: string
  onSource: (s: Source) => void
  onClose: () => void
}) {
  const cl = c.cl[claimId]
  if (!cl) return null
  const src: Source = c.src[cl[1]] ?? {
    t: "A source no longer kept",
    site: "",
    kind: "articles",
    quote: "",
  }
  const quote = cl[2] ?? src.quote
  const used = c.secs
    .filter(([, segs]) => segs.some(([, cid, more]) => cid === claimId || more?.includes(claimId)))
    .map(([t]) => t)
  const paper = c.review?.papers.find((p) => p.id === cl[1])
  const reviewProvenance =
    paper?.level === "full"
      ? "Checked against full text"
      : paper?.level === "abstract"
        ? "Checked against the abstract"
        : paper?.level === "metadata"
          ? "Metadata only"
          : c.review
            ? "Reading depth not recorded"
            : undefined
  const verification = kind === "verify" ? c.verification : undefined
  const countedFor =
    verification?.parts.flatMap((part, i) =>
      part.for.includes(claimId) ? [`Supports part ${i + 1}`] : [],
    ) ?? []
  const countedAgainst =
    verification?.parts.flatMap((part, i) =>
      part.against.includes(claimId) ? [`Refutes part ${i + 1}`] : [],
    ) ?? []
  const counted = [...countedFor, ...countedAgainst]
  return (
    <PageSheet
      title={`Claim ${claimId.replace("c", "")}`}
      sub={
        cl[3]
          ? "Its page couldn’t be read again to check it"
          : (reviewProvenance ?? "Checked on the page it came from")
      }
      onClose={onClose}
    >
      <p className="text-lg leading-normal font-medium">{cl[0]}</p>
      <div className="flex flex-col gap-2 rounded-[18px] bg-muted/60 p-3.5">
        <SourceRow s={src} onOpen={src.url ? () => onSource(src) : undefined} />
        {quote && (
          <blockquote
            className={cn(
              "border-l-[3px] border-primary py-0.5 pl-3 text-[15px] leading-normal text-foreground/85 italic dark:border-success",
            )}
          >
            “{quote}”
          </blockquote>
        )}
      </div>
      <p className="text-[13px] text-muted-foreground">
        {verification
          ? counted.length
            ? counted.join(" · ")
            : "Not counted toward the verdict"
          : used.length
            ? `Used in “${used.join("”, “")}”`
            : (c.gloss ?? []).some(([, , id]) => id === claimId)
              ? "Used in the glossary"
              : c.review
                ? "Extracted from this paper"
                : "Used in the answer"}
      </p>
      {(src.url || !src.site.includes("/")) && src.site && (
        <PillButton
          dark
          size={44}
          onClick={() => onSource(src)}
          className="self-start px-5 text-[15px]"
        >
          Open the page
        </PillButton>
      )}
    </PageSheet>
  )
}

/** Every source a mission read, each opening its page. */
export function SourcesSheet({
  title,
  c,
  onSource,
  onClose,
}: {
  title: string
  c: Content
  onSource: (s: Source) => void
  onClose: () => void
}) {
  return (
    <PageSheet title={`${c.nsrc} sources`} sub={title} onClose={onClose}>
      {Object.values(c.src).map((s, i) => (
        <SourceRow key={i} s={s} boxed onOpen={() => onSource(s)} />
      ))}
    </PageSheet>
  )
}
