import { Component, useEffect, useState, type ReactNode } from "react"
import { BookMarkedIcon, RotateCwIcon } from "lucide-react"

import { Banner } from "@/components/banner"
import { Popup, PopupContent, PopupHeader, PopupTitle } from "@/components/popup"
import {
  Evidence,
  GlossaryCanvas,
  GuideCanvas,
  LedgerProvider,
  QuizCanvas,
} from "@/components/research-view/common"
import { MemoCanvas } from "@/components/research-view/memo"
import { ReviewCanvas } from "@/components/research-view/review"
import { VerdictCanvas } from "@/components/research-view/verdict"
import { VisitCanvas } from "@/components/research-view/visit"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { formatDate } from "@/lib/format"
import { PAGE_BODY } from "@/lib/layout"
import { MISSION_TYPES, sourcesOf, type Mission } from "@/lib/research-model"
import { sharedFormat, type SharedMission } from "@/lib/share-format"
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
    if (this.state.failed)
      return <Banner tone="error">Part of this share is damaged and can't be shown.</Banner>
    return this.props.children
  }
}

function Canvas({ mission, onCite }: { mission: Mission; onCite: (id: string) => void }) {
  const outputs = mission.outputs ?? {}
  switch (sharedFormat(mission)) {
    case "memo":
      return <MemoCanvas mission={mission} onCite={onCite} />
    case "verdict":
      return <VerdictCanvas mission={mission} onCite={onCite} />
    case "review":
      return <ReviewCanvas mission={mission} onCite={onCite} />
    case "visit":
      return <VisitCanvas mission={mission} onCite={onCite} />
    case "quiz":
      return <QuizCanvas questions={outputs.quiz ?? []} onCite={onCite} />
    case "glossary":
      return <GlossaryCanvas terms={outputs.glossary ?? []} onCite={onCite} />
    default:
      return <GuideCanvas mission={mission} onCite={onCite} />
  }
}

function MadeWithGots() {
  return (
    <aside
      data-cta
      className="flex flex-col items-start gap-3 rounded-3xl bg-muted px-5 py-5 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex flex-col gap-0.5">
        <p className="font-semibold">Made with Gots</p>
        <p className="text-sm text-muted-foreground">Research that cites every claim.</p>
      </div>
      <Button
        nativeButton={false}
        render={<a href={SITE_URL} rel="noopener" />}
        className="h-11 rounded-full px-5"
      >
        Try Gots
      </Button>
    </aside>
  )
}

export function SharedView({ shared, expiresAt }: { shared: SharedMission; expiresAt?: number }) {
  const { mission, sharedAt } = shared
  const [cited, setCited] = useState<string>()
  const [open, setOpen] = useState(false)
  const type = MISSION_TYPES.find((t) => t.id === mission.type)
  const cite = (id: string) => {
    setCited(id)
    setOpen(true)
  }
  const sources = sourcesOf(mission.ledger).length

  return (
    <LedgerProvider ledger={mission.ledger}>
      <main
        className={cn(
          PAGE_BODY,
          "flex flex-col gap-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]",
        )}
      >
        <header className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">{type?.name ?? "Research"}</p>
            {sources > 0 && (
              <Button
                variant="outline"
                size="sm"
                className="h-11 rounded-full"
                onClick={() => {
                  setCited(undefined)
                  setOpen(true)
                }}
              >
                <BookMarkedIcon data-icon="inline-start" />
                {sources} sources
              </Button>
            )}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{mission.title}</h1>
          <p data-dates className="text-sm text-muted-foreground">
            {[
              sharedAt > 0 && `Shared ${formatDate(sharedAt)}`,
              expiresAt && `Link works until ${formatDate(expiresAt)}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </header>
        <DrawBoundary>
          <Canvas mission={mission} onCite={cite} />
        </DrawBoundary>
        <MadeWithGots />
      </main>
      <Popup open={open} onOpenChange={setOpen}>
        <PopupContent initialFocus={false}>
          <PopupHeader>
            <PopupTitle>Sources</PopupTitle>
          </PopupHeader>
          <div className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <DrawBoundary>
              <Evidence ledger={mission.ledger} active={cited} />
            </DrawBoundary>
          </div>
        </PopupContent>
      </Popup>
    </LedgerProvider>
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
      <div className="flex min-h-dvh items-center justify-center" aria-label="Opening the share">
        <Spinner className="size-6 text-muted-foreground" />
      </div>
    )
  if (loaded.kind === "failed")
    return (
      <main
        className={cn(
          PAGE_BODY,
          "flex min-h-dvh flex-col justify-center gap-6 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]",
        )}
      >
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">This share can't be shown</h1>
          <p data-reason className="text-muted-foreground">
            {loaded.reason}
          </p>
        </div>
        {loaded.retry && (
          <Button
            variant="outline"
            className="h-11 self-start rounded-full"
            onClick={() => location.reload()}
          >
            <RotateCwIcon data-icon="inline-start" />
            Try again
          </Button>
        )}
        <MadeWithGots />
      </main>
    )
  return <SharedView shared={loaded.shared} expiresAt={loaded.expiresAt} />
}
