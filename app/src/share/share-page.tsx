import { Component, useEffect, useState, type ReactNode } from "react"
import { RotateCwIcon } from "lucide-react"

import { PillButton } from "@/components/page-frame"
import { CompareWorkspace } from "@/components/research-compare-workspace"
import { ClaimSheet, SourcesSheet } from "@/components/research-evidence"
import { LearnWorkspace } from "@/components/research-learn-workspace"
import { MissionFacts, MissionHeading, ResearchSegments } from "@/components/research-parts"
import { ReviewWorkspace, type ReviewMode } from "@/components/research-review-workspace"
import { VerifyWorkspace } from "@/components/research-verify-workspace"
import { VisitWorkspace } from "@/components/research-visit-workspace"
import { Responsive, useDevice } from "@/components/responsive"
import { Spinner } from "@/components/ui/spinner"
import { dateWords } from "@/lib/format"
import { openLink } from "@/lib/open-link"
import {
  contentOf,
  formatName,
  kindOf,
  type Content,
  type HostMission,
  type Source,
} from "@/lib/research-plan"
import { learnFormats, type SharedMission } from "@/lib/share-format"
import { cn } from "@/lib/utils"
import { loadShare, type Loaded } from "./load"

export const SITE_URL = "https://hermesgots.dev"

/** A share that reads but won't draw is a damaged share, not a blank page. */
class DrawBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <Damaged /> : this.props.children
  }
}

function Damaged() {
  return (
    <p role="alert" className="rounded-2xl bg-destructive/8 p-4 text-destructive-ink">
      Part of this share is damaged and can’t be shown.
    </p>
  )
}

/** The mission in the shapes the workspaces draw, or undefined for one that can't be put in them. */
function readable(mission: HostMission, sharedAt: number) {
  try {
    return contentOf(mission, sharedAt)
  } catch {
    return undefined
  }
}

const day = (at: number) =>
  dateWords(new Date(at), undefined, { day: "numeric", month: "short", year: "numeric" })

/** Opens a source's page. One whose address wasn't a web page's has none to open. */
const openSource = (source: Source | undefined) => {
  if (source?.url) openLink(source.url)
}

/** The mission in its kind's own workspace, or its words section by section where it has none. */
function Delivered({
  mission,
  content,
  onClaim,
}: {
  mission: HostMission
  content: Content
  onClaim: (id: string) => void
}) {
  const [review, setReview] = useState<ReviewMode>("Findings")
  const shared = {
    content,
    references: true,
    onClaim,
    onSource: (id: string) => openSource(content.src[id]),
  }
  if (mission.type === "learn") {
    const made = learnFormats(mission).map(formatName)
    return (
      <LearnWorkspace
        content={content}
        missionId={mission.id}
        made={made}
        initialMode={made.some((name) => name !== "Quiz") ? "Guide" : "Practice"}
        references
        onClaim={onClaim}
        onSource={openSource}
      />
    )
  }
  if (content.memo && content.memo.opts.length > 1 && content.memo.rows.length > 0)
    return <CompareWorkspace {...shared} memo={content.memo} />
  if (content.verification && content.verdict)
    return (
      <VerifyWorkspace {...shared} verification={content.verification} verdict={content.verdict} />
    )
  if (content.review)
    return <ReviewWorkspace {...shared} review={content.review} mode={review} onMode={setReview} />
  if (content.visitGuide)
    return <VisitWorkspace {...shared} guide={content.visitGuide} maps={false} />
  return (
    <div className="flex flex-col gap-5 text-[17px] leading-relaxed">
      <p>{content.sum}</p>
      {content.secs.map(([title, segs], i) => (
        <section key={i} className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
          <p>
            <ResearchSegments segs={segs} claims={content.cl} references onClaim={onClaim} />
          </p>
        </section>
      ))}
    </div>
  )
}

function MadeWithGots() {
  return (
    <aside
      data-cta
      className="flex flex-col items-start gap-3 rounded-[26px] bg-muted/50 p-[22px] sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex flex-col gap-0.5">
        <p className="font-semibold">Made with Gots</p>
        <p className="text-sm text-muted-foreground">Research that cites every claim.</p>
      </div>
      <a
        href={SITE_URL}
        rel="noopener"
        className="inline-flex h-11 shrink-0 items-center rounded-full bg-foreground px-5 text-[15px] font-semibold text-background"
      >
        Try Gots
      </a>
    </aside>
  )
}

/** The page's own frame: it fills the window and lays itself out for the device that is. */
function Frame({ children, centred }: { children: ReactNode; centred?: boolean }) {
  return (
    <Responsive className="min-h-dvh w-full bg-background text-foreground">
      <Column centred={centred}>{children}</Column>
    </Responsive>
  )
}

function Column({ children, centred }: { children: ReactNode; centred?: boolean }) {
  const phone = useDevice() === "phone"
  return (
    <main
      className={cn(
        "mx-auto flex min-h-dvh w-full max-w-[1120px] flex-col gap-[18px] pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]",
        phone ? "px-4" : "px-7",
        centred && "max-w-[560px] justify-center",
      )}
    >
      {children}
    </main>
  )
}

export function SharedView({ shared, expiresAt }: { shared: SharedMission; expiresAt?: number }) {
  const { mission, sharedAt } = shared
  const [content] = useState(() => readable(mission, sharedAt))
  const [claim, setClaim] = useState("")
  const [sources, setSources] = useState(false)
  const kind = kindOf(mission.type)
  const dates = [
    sharedAt > 0 && `Shared ${day(sharedAt)}`,
    expiresAt && `Link works until ${day(expiresAt)}`,
  ].filter(Boolean)
  return (
    <Frame>
      <MissionHeading
        kind={kind}
        title={mission.title}
        shared
        learningGoal={
          mission.type === "verify"
            ? mission.restatement
            : mission.goal !== mission.title
              ? mission.goal
              : undefined
        }
        facts={
          <div data-dates>
            <MissionFacts
              when={dates.join(" · ")}
              evidence={
                content && {
                  sources: content.nsrc,
                  claims: content.nclaims,
                  unit: mission.type === "literature" ? "paper" : "source",
                  onSources: () => setSources(true),
                }
              }
            />
          </div>
        }
      />
      {content ? (
        <DrawBoundary>
          <Delivered mission={mission} content={content} onClaim={setClaim} />
        </DrawBoundary>
      ) : (
        <Damaged />
      )}
      <MadeWithGots />
      <DrawBoundary>
        {content && claim && (
          <ClaimSheet
            kind={kind}
            c={content}
            claimId={claim}
            onSource={openSource}
            onClose={() => setClaim("")}
          />
        )}
        {content && sources && (
          <SourcesSheet
            title={mission.title}
            c={content}
            onSource={openSource}
            onClose={() => setSources(false)}
          />
        )}
      </DrawBoundary>
    </Frame>
  )
}

/** The page at `share.hermesgots.dev/r/<type>/<id>#<key>`: one shared mission, or why it can't be shown. */
export function SharePage({ load = loadShare }: { load?: typeof loadShare }) {
  const [loaded, setLoaded] = useState<Loaded>()
  useEffect(() => {
    let live = true
    void load(location.pathname, location.hash).then((answer) => live && setLoaded(answer))
    return () => {
      live = false
    }
  }, [load])

  useEffect(() => {
    if (loaded?.kind === "ready") document.title = `${loaded.shared.mission.title} · Gots`
  }, [loaded])

  if (!loaded)
    return (
      <div
        role="status"
        aria-label="Opening the share"
        className="flex min-h-dvh items-center justify-center bg-background"
      >
        <Spinner className="size-6 text-muted-foreground" />
      </div>
    )
  if (loaded.kind === "failed")
    return (
      <Frame centred>
        <h1 className="text-[26px]/[1.16] font-semibold tracking-tight">
          This share can’t be shown
        </h1>
        <p data-reason className="text-muted-foreground">
          {loaded.reason}
        </p>
        {loaded.retry && (
          <PillButton size={44} className="self-start" onClick={() => location.reload()}>
            <RotateCwIcon aria-hidden className="size-4" />
            Try again
          </PillButton>
        )}
        <MadeWithGots />
      </Frame>
    )
  return <SharedView shared={loaded.shared} expiresAt={loaded.expiresAt} />
}
