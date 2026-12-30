/** Delivered Learn & understand workspace. The host owns research and every saved format. */
import { BookOpenIcon, CheckIcon, ChevronRightIcon, CircleHelpIcon, ListIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import type { Content, Seg, Source } from "@/lib/research-plan"
import { cn } from "@/lib/utils"
import { PillButton } from "./page-frame"
import { ClaimChip, ResearchSegments, SideCard } from "./research-parts"
import { useDevice } from "./responsive"

const modes = ["Guide", "Practice", "Sources"] as const
type Mode = (typeof modes)[number]

function MakeFormat({
  name,
  busy,
  making,
  onMake,
}: {
  name: string
  busy: boolean
  making: boolean
  onMake: () => void
}) {
  return (
    <SideCard>
      <h2 className="font-semibold">
        {making ? `Making ${name.toLowerCase()}…` : `Make a ${name.toLowerCase()}`}
      </h2>
      <PillButton dark size={44} disabled={busy} onClick={onMake}>
        Make {name.toLowerCase()}
      </PillButton>
    </SideCard>
  )
}

export function LearnWorkspace({
  content: sample,
  missionId,
  initialMode = "Guide",
  made,
  making,
  pending,
  makingRequest,
  revision,
  references = false,
  navigation,
  onMake,
  onClaim,
  onSource,
  onMore,
  onStats,
  requestPreview,
}: {
  content: Content
  missionId: string
  initialMode?: Mode
  made: string[]
  making?: string
  pending?: string
  makingRequest?: boolean
  revision?: number
  references?: boolean
  navigation?: { chapter: number; key: number }
  /** Asks the host for another format; none on a shared page, which offers only what it holds. */
  onMake?: (format: string) => void
  onClaim: (id: string) => void
  onSource?: (source: Source) => void
  onMore?: () => void
  onStats?: () => void
  requestPreview?: ReactNode
}) {
  const [selectedMode, setMode] = useState<Mode>(initialMode)
  const device = useDevice()
  const phone = device === "phone"
  // A phone can be rotated with Sources open. The guide and sidebar then replace that tab.
  const mode = !phone && selectedMode === "Sources" ? "Guide" : selectedMode
  const offered = (item: Mode) =>
    item === "Sources"
      ? phone
      : Boolean(onMake) ||
        (item === "Practice"
          ? made.includes("Quiz")
          : made.includes("Guide") || made.includes("Glossary"))
  const [chapterIndex, setChapter] = useState(0)
  const chapter = Math.min(chapterIndex, Math.max(0, sample.secs.length - 1))
  const [seenNavigation, setSeenNavigation] = useState<number | undefined>()
  if (navigation && seenNavigation !== navigation.key) {
    setSeenNavigation(navigation.key)
    setChapter(navigation.chapter)
    setMode("Guide")
  }
  const [contents, setContents] = useState(false)
  const [glossary, setGlossary] = useState(made.includes("Glossary") && !made.includes("Guide"))
  const questions = sample.quiz ?? []
  // A new delivery can replace the questions at the same indices. Never carry old picks onto it.
  const quizKey = JSON.stringify([missionId, revision, questions])
  const [attempt, setAttempt] = useState<{ key: string; picks: Record<number, number> }>({
    key: quizKey,
    picks: {},
  })
  const answers = attempt.key === quizKey ? attempt.picks : {}
  const answered = Object.keys(answers).length
  const score = questions.filter((q, i) => answers[i] === q[2]).length
  const cite = (id: string) => <ClaimChip n={id.replace(/^c/, "")} onClick={() => onClaim(id)} />
  const words = (segs: Seg[]) => (
    <ResearchSegments segs={segs} claims={sample.cl} references={references} onClaim={onClaim} />
  )
  const current = sample.secs[chapter]
  const openGuide = (i: number) => {
    setChapter(i)
    setMode("Guide")
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div
        role="tablist"
        aria-label="Learning workspace"
        className={cn("flex gap-1 rounded-full bg-muted p-1", phone ? "w-full" : "self-start")}
      >
        {modes.filter(offered).map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={mode === item}
            onClick={() => setMode(item)}
            className={cn(
              "h-11 rounded-full px-4 text-sm font-semibold whitespace-nowrap",
              phone && "min-w-0 flex-1",
              mode === item
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:bg-accent",
            )}
          >
            {item}
          </button>
        ))}
      </div>
      {pending && (
        <p role="status" className="text-sm text-muted-foreground">
          {pending}
        </p>
      )}
      <div className={cn("grid items-start gap-5", !phone && "grid-cols-[minmax(0,1fr)_250px]")}>
        <div className="min-w-0">
          {mode === "Guide" && (
            <article className="flex min-w-0 flex-col gap-5">
              {!made.includes("Guide") ? (
                onMake && (
                  <MakeFormat
                    name="Guide"
                    busy={Boolean(making || pending || makingRequest)}
                    making={making === "Guide"}
                    onMake={() => onMake("Guide")}
                  />
                )
              ) : (
                <>
                  {sample.learnSummary?.length ? (
                    <SideCard>
                      <h2 className="text-base font-semibold">TL;DR</h2>
                      <p className="text-lg leading-relaxed">{words(sample.learnSummary)}</p>
                    </SideCard>
                  ) : null}
                  {sample.secs.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        aria-expanded={contents}
                        onClick={() => setContents((was) => !was)}
                        className="flex min-h-11 items-center gap-2 text-left text-sm font-semibold"
                      >
                        <ListIcon className="size-4" aria-hidden />{" "}
                        <span className="flex-1">
                          Contents · {chapter + 1} of {sample.secs.length}
                        </span>
                        <ChevronRightIcon
                          aria-hidden
                          className={cn("size-4", contents && "rotate-90")}
                        />
                      </button>
                      {contents && (
                        <div className="grid gap-1 sm:grid-cols-2">
                          {sample.secs.map(([title], i) => (
                            <button
                              key={title}
                              type="button"
                              aria-current={chapter === i ? "step" : undefined}
                              onClick={() => setChapter(i)}
                              className={cn(
                                "flex items-center gap-2 rounded-xl px-3 py-2.5 text-left",
                                chapter === i ? "bg-muted font-semibold" : "hover:bg-muted",
                              )}
                            >
                              <span className="font-mono text-xs text-muted-foreground">
                                {i + 1}
                              </span>
                              <span className="flex-1">{title}</span>
                              <ChevronRightIcon aria-hidden className="size-4 shrink-0" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {!sample.secs.length && (
                    <p className="text-sm text-muted-foreground">
                      No guide sections were returned.
                    </p>
                  )}
                  {current && (
                    <section
                      aria-label="Current chapter"
                      className="flex flex-col gap-3 border-t border-border pt-5"
                    >
                      <p className="text-sm text-muted-foreground">
                        Section {chapter + 1} of {sample.secs.length}
                      </p>
                      {sample.guide?.[chapter]?.[2] && (
                        <p className="font-medium wrap-anywhere text-muted-foreground">
                          {sample.guide[chapter][2]}
                        </p>
                      )}
                      <h2 className="text-2xl font-semibold tracking-tight">{current[0]}</h2>
                      {(sample.guide?.[chapter]?.[1] ?? [current[1]]).map((paragraph, i) => (
                        <p key={i} className="text-[17px] leading-relaxed">
                          {words(paragraph)}
                        </p>
                      ))}
                      <div className="flex flex-wrap gap-2">
                        <PillButton
                          size={44}
                          disabled={chapter === 0}
                          onClick={() => setChapter(chapter - 1)}
                        >
                          Previous
                        </PillButton>
                        {(chapter + 1 < sample.secs.length || offered("Practice")) && (
                          <PillButton
                            dark
                            size={44}
                            onClick={() =>
                              chapter + 1 < sample.secs.length
                                ? setChapter(chapter + 1)
                                : setMode("Practice")
                            }
                          >
                            {chapter + 1 < sample.secs.length ? "Next section" : "Test yourself"}
                          </PillButton>
                        )}
                      </div>
                    </section>
                  )}
                </>
              )}
              {(onMake || made.includes("Glossary")) && (
                <button
                  type="button"
                  onClick={() => setGlossary((v) => !v)}
                  aria-expanded={glossary}
                  className="flex min-h-11 items-center gap-2 self-start text-sm font-semibold underline underline-offset-4"
                >
                  <BookOpenIcon className="size-4" aria-hidden />{" "}
                  {glossary ? "Hide glossary" : "Key terms"}
                </button>
              )}
              {glossary && onMake && !made.includes("Glossary") && (
                <MakeFormat
                  name="Glossary"
                  busy={Boolean(making || pending || makingRequest)}
                  making={making === "Glossary"}
                  onMake={() => onMake("Glossary")}
                />
              )}
              {glossary && made.includes("Glossary") && (
                <dl className="flex flex-col gap-3">
                  {(sample.gloss ?? []).map(([term, definition, id]) => (
                    <div key={term}>
                      <dt className="font-semibold">{term}</dt>
                      <dd className="text-[15px]">
                        {definition} {references && sample.cl[id] && cite(id)}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </article>
          )}
          {mode === "Practice" && (
            <section aria-label="Practice questions" className="flex max-w-[672px] flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xl font-semibold">Test your understanding</h2>
                  <p className="text-sm text-muted-foreground">
                    {answered} of {questions.length} answered · {score} correct
                  </p>
                </div>
                <PillButton
                  size={44}
                  disabled={!answered}
                  onClick={() => setAttempt({ key: quizKey, picks: {} })}
                >
                  Try again
                </PillButton>
              </div>
              {onMake && !made.includes("Quiz") && (
                <MakeFormat
                  name="Quiz"
                  busy={Boolean(making || pending || makingRequest)}
                  making={making === "Quiz"}
                  onMake={() => onMake("Quiz")}
                />
              )}
              {made.includes("Quiz") &&
                questions.map(([q, opts, correct, id], i) => {
                  const selected = answers[i]
                  const supporting = id ? sample.cl[id] : undefined
                  const section = id
                    ? sample.secs.findIndex(([, segs]) =>
                        segs.some(([, c, more]) => c === id || more?.includes(id)),
                      )
                    : -1
                  return (
                    <SideCard key={q}>
                      <h3 className="text-base font-semibold">
                        {i + 1}. {q}
                      </h3>
                      <div className="flex flex-col gap-2">
                        {opts.map((option, j) => (
                          <button
                            key={option}
                            type="button"
                            disabled={selected !== undefined}
                            onClick={() =>
                              setAttempt({ key: quizKey, picks: { ...answers, [i]: j } })
                            }
                            className={cn(
                              "flex items-center gap-2 rounded-xl px-3 py-3 text-left",
                              selected !== undefined && j === correct
                                ? "bg-success/12 ring-1 ring-success"
                                : selected === j
                                  ? "bg-destructive/8 ring-1 ring-destructive/50"
                                  : "bg-muted",
                            )}
                          >
                            <span className="flex-1">{option}</span>
                            {selected !== undefined && j === correct && (
                              <CheckIcon aria-hidden className="size-5 shrink-0 text-success-ink" />
                            )}
                          </button>
                        ))}
                      </div>
                      {selected !== undefined && (
                        <div className="flex flex-col gap-2">
                          <p
                            className={cn(
                              "text-sm font-semibold",
                              selected === correct ? "text-success-ink" : "text-destructive-ink",
                            )}
                          >
                            {selected === correct ? "Correct" : "Not quite"}
                          </p>
                          {supporting && id ? (
                            <>
                              <p className="text-[15px] leading-relaxed">
                                {supporting[0]} {references && cite(id)}
                              </p>
                              <div className="flex flex-wrap gap-2">
                                <PillButton size={44} onClick={() => onClaim(id)}>
                                  View evidence
                                </PillButton>
                                {section >= 0 && (
                                  <PillButton size={44} onClick={() => openGuide(section)}>
                                    Review section
                                  </PillButton>
                                )}
                              </div>
                            </>
                          ) : (
                            <p className="text-sm text-muted-foreground">
                              No supporting claim was supplied.
                            </p>
                          )}
                        </div>
                      )}
                    </SideCard>
                  )
                })}
            </section>
          )}
          {mode === "Sources" && (
            <EvidenceLedger
              sample={sample}
              onClaim={onClaim}
              onSource={onSource}
              onMore={onMore}
              busy={Boolean(pending || makingRequest)}
            />
          )}
        </div>
        {(!phone || mode === "Guide") && (
          <aside className="flex min-w-0 flex-col gap-3">
            {(onMore || pending) && (
              <SideCard>
                <h2 className="font-semibold">Go deeper</h2>
                <p className="text-sm text-muted-foreground">Ask what the guide missed.</p>
                <PillButton
                  size={44}
                  disabled={!onMore || Boolean(pending || makingRequest)}
                  onClick={onMore}
                >
                  Research further
                </PillButton>
                {requestPreview}
              </SideCard>
            )}
            {!phone && (
              <EvidenceLedger
                sample={sample}
                onClaim={onClaim}
                onSource={onSource}
                compact
                expandFirst={initialMode === "Sources"}
              />
            )}
            {sample.revs.length > 0 && (
              <SideCard>
                <h2 className="font-semibold">Versions</h2>
                {sample.revs.map(([what, when], i) => (
                  <p key={i} className="text-sm">
                    {what} · {when}
                  </p>
                ))}
              </SideCard>
            )}
            {onStats && (
              <PillButton size={44} onClick={onStats}>
                Reading stats
              </PillButton>
            )}
          </aside>
        )}
      </div>
    </div>
  )
}

/** Desktop shows a compact source list with on-demand claims; the phone tab shows the full ledger. */
function EvidenceLedger({
  sample,
  onClaim,
  onSource,
  compact = false,
  expandFirst = false,
  onMore,
  busy,
}: {
  sample: Content
  onClaim: (id: string) => void
  onSource?: (source: Source) => void
  compact?: boolean
  expandFirst?: boolean
  onMore?: () => void
  busy?: boolean
}) {
  const sources = Object.entries(sample.src)
  const [showAll, setShowAll] = useState(false)
  const shown = compact && !showAll ? sources.slice(0, 4) : sources
  const claimsFor = (id: string) => Object.entries(sample.cl).filter(([, claim]) => claim[1] === id)
  const claims = (id: string) =>
    claimsFor(id).map(([cid, c]) => (
      <button
        type="button"
        key={cid}
        onClick={() => onClaim(cid)}
        className="flex min-h-11 items-start gap-2 border-t border-border py-3 text-left"
      >
        <span className="mt-1 font-mono text-xs text-muted-foreground">{cid.slice(1)}</span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={cn("wrap-break-word", compact && "text-sm")}>{c[0]}</span>
          <span className={cn("text-xs", c[3] ? "text-warning-ink" : "text-success-ink")}>
            {c[3] ? "Not checked" : "Checked on its page"}
          </span>
        </span>
        <ChevronRightIcon className="mt-1 size-4 shrink-0" aria-hidden />
      </button>
    ))
  if (compact)
    return (
      <SideCard>
        <section aria-label="Sources sidebar" className="flex min-w-0 flex-col gap-2">
          <h2 className="font-semibold">Sources</h2>
          {!sources.length && (
            <p className="text-sm text-muted-foreground">No sources were returned.</p>
          )}
          {shown.map(([id, source], i) => (
            <details key={id} open={expandFirst && i === 0} className="group min-w-0">
              <summary className="flex min-h-11 cursor-pointer list-none items-start gap-2 py-2 text-left [&::-webkit-details-marker]:hidden">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-sm leading-snug wrap-break-word">{source.t}</span>
                  <span className="text-xs wrap-break-word text-muted-foreground">
                    {source.site} · {claimsFor(id).length}{" "}
                    {claimsFor(id).length === 1 ? "claim" : "claims"}
                  </span>
                </span>
                <ChevronRightIcon
                  className="mt-0.5 size-4 shrink-0 group-open:rotate-90"
                  aria-hidden
                />
              </summary>
              {onSource && source.url && (
                <PillButton size={44} className="self-start" onClick={() => onSource(source)}>
                  Open source
                </PillButton>
              )}
              {claimsFor(id).length ? (
                claims(id)
              ) : (
                <p className="text-sm text-muted-foreground">No claims linked to this source.</p>
              )}
            </details>
          ))}
          {sources.length > 4 && (
            <PillButton size={44} onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Show fewer" : "See all"}
            </PillButton>
          )}
        </section>
      </SideCard>
    )
  return (
    <section aria-label="Evidence ledger" className="flex max-w-[672px] flex-col gap-4">
      <h2 className="text-xl font-semibold">Evidence ledger</h2>
      {onMore && (
        <PillButton size={44} className="self-start" onClick={onMore} disabled={busy}>
          <CircleHelpIcon className="size-4" aria-hidden /> Research further
        </PillButton>
      )}
      {!sources.length && (
        <p className="text-sm text-muted-foreground">No sources were returned.</p>
      )}
      {shown.map(([id, source]) => (
        <SideCard key={id}>
          <p className="font-semibold wrap-break-word">{source.t}</p>
          <p className="text-sm wrap-break-word text-muted-foreground">{source.site}</p>
          {onSource && source.url && (
            <PillButton size={44} className="self-start" onClick={() => onSource(source)}>
              Open source
            </PillButton>
          )}
          {claims(id)}
        </SideCard>
      ))}
    </section>
  )
}
