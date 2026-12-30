/** Render the actual delivered mission and its sheets over a local Storybook ledger. */
import { useRef, useState } from "react"
import type { Content } from "@/lib/research-plan"
import type { Mission } from "./research-data"
import { BOTS } from "./bots"
import { HubScope } from "./hub-scope"
import { PageFrame } from "./page-frame"
import { MissionPage, Sheets, type Sheet, type MissionView } from "./research-pages"
import { useDevice } from "./responsive"
import { Toast } from "./hub"

export function DeliveredResearchStory({
  mission,
  content,
  mode,
  onBack,
}: {
  mission: Mission
  content: Content
  mode: Pick<MissionView, "verifyWorkspace" | "verifyMode" | "visitMode">
  onBack: () => void
}) {
  const phone = useDevice() === "phone"
  const [sheet, setSheet] = useState<Sheet>("")
  const [claim, setClaim] = useState("")
  const [toast, setToast] = useState("")
  const menu = useRef<HTMLElement | null>(null)
  const page = (
    <MissionPage
      m={mission}
      c={content}
      coin={BOTS[0]}
      view={{
        tab: mission.kind === "visit" ? "Visit guide" : "Verdict",
        revs: [],
        made: [mission.kind === "visit" ? "Visit guide" : "Verdict"],
        making: "",
        picked: {},
        missed: false,
        ...mode,
      }}
      act={{
        onTab: () => {},
        onPick: () => {},
        onMake: () => {},
        onBack,
        onRetry: () => {},
        onSource: () => setToast("Illustrative source"),
        onExternalLink: () => setToast("Opens a map or search in the app"),
        onSheet: setSheet,
        onMenu: (button) => {
          menu.current = button
          setSheet("menu")
        },
        onClaim: (id) => {
          setClaim(id)
          setSheet("claim")
        },
      }}
    />
  )
  const over = (
    <>
      <Sheets
        m={mission}
        c={content}
        sheet={sheet}
        claimId={claim}
        share={{ days: 7, incl: false, include: "", links: [], change: () => {}, copy: () => {} }}
        missed={{ on: false, sugg: [], room: 0, picks: {}, text: "", change: () => {} }}
        rewrite={false}
        act={{
          menu,
          onSheet: setSheet,
          onMore: () => {},
          onCopy: () => {
            setSheet("")
            setToast("Example mission")
          },
          onSource: () => setToast("Illustrative source"),
          onDelete: () => setSheet(""),
        }}
      />
      {toast && <Toast>{toast}</Toast>}
    </>
  )
  return phone ? (
    <HubScope bot={BOTS[0]} className="relative size-full bg-background text-foreground">
      <div className="size-full overflow-y-auto">{page}</div>
      {over}
    </HubScope>
  ) : (
    <PageFrame place="research" bot={BOTS[0]} over={over}>
      {page}
    </PageFrame>
  )
}
