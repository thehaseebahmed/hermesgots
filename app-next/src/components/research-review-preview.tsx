/** The live MissionPage and Sheets, with a fictional, host-shaped review for Storybook. */
import { useRef, useState } from "react"
import { cardOf, contentOf, missionOf } from "@/lib/research-plan"
import { BOTS } from "./bots"
import { HubScope } from "./hub-scope"
import { PageFrame } from "./page-frame"
import { MissionPage, Sheets, type Sheet } from "./research-pages"
import { useDevice } from "./responsive"
import { REVIEW_EXAMPLE } from "./research-review-example"
import { Toast } from "./hub"

export type ReviewStart = "review" | "review-papers" | "review-method"
const host = missionOf(REVIEW_EXAMPLE)!
const mission = cardOf(host, BOTS[0].id, REVIEW_EXAMPLE.updated_at)
const content = contentOf(host, REVIEW_EXAMPLE.updated_at)
// Fictional papers: keep their bibliographic metadata, not a misleading external link.
for (const source of Object.values(content.src)) delete source.url

export function ReviewPreview({ start, onBack }: { start: ReviewStart; onBack: () => void }) {
  const phone = useDevice() === "phone"
  const [sheet, setSheet] = useState<Sheet>("")
  const [claim, setClaim] = useState("")
  const [toast, setToast] = useState("")
  const menu = useRef<HTMLElement | null>(null)
  const [tab, setTab] = useState(
    start === "review-papers" ? "Papers" : start === "review-method" ? "Method" : "Findings",
  )
  const page = (
    <MissionPage
      m={mission}
      c={content}
      coin={BOTS[0]}
      view={{ tab, revs: [], made: ["Narrative review"], making: "", picked: {}, missed: false }}
      act={{
        onTab: setTab,
        onBack,
        onClaim: (id) => {
          setClaim(id)
          setSheet("claim")
        },
        onSheet: setSheet,
        onMenu: (button) => {
          menu.current = button
          setSheet("menu")
        },
        onPick: () => {},
        onMake: () => {},
        onRetry: () => {},
        onSource: () => setToast("Illustrative paper"),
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
            setToast("Example review")
          },
          onSource: () => setToast("Illustrative paper"),
          onDelete: () => setSheet(""),
        }}
      />
      {toast && <Toast>{toast}</Toast>}
    </>
  )
  // The actual mobile detail route has no places dock.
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
