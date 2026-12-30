/** Storybook-only proposal; no host writes or new research are simulated. */
import { useRef, useState } from "react"
import { BOTS } from "./bots"
import { BackButton, PageFrame, PageSheet } from "./page-frame"
import { MoreButton, OptionsMenu } from "./options-menu"
import { ResearchReferencesRow } from "./research-references-row"
import { MissionFacts, MissionHeading, SideCard } from "./research-parts"
import { CompareWorkspace } from "./research-compare-workspace"
import { CONTENT } from "./research-data"

export type CompareProposalStart =
  "compare-proposal" | "compare-scorecard" | "compare-what-if" | "compare-sources"
const content = CONTENT.r2!
const memo = content.memo!

export function CompareProposal({
  start,
  onBack,
}: {
  start: CompareProposalStart
  onBack: () => void
}) {
  const [references, setReferences] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [claim, setClaim] = useState("")
  const menu = useRef<HTMLElement | null>(null)
  const picked = content.cl[claim]
  const source = picked && content.src[picked[1]]
  return (
    <PageFrame
      place="research"
      bot={BOTS[0]}
      over={
        picked ? (
          <PageSheet
            title={`Claim ${claim.slice(1)}`}
            sub={picked[3] ? "Not checked" : "Checked on its page"}
            onClose={() => setClaim("")}
          >
            <p className="text-lg font-semibold">{picked[0]}</p>
            <SideCard>
              <p className="font-semibold">{source?.t ?? "Source no longer kept"}</p>
              <p className="text-sm text-muted-foreground">{source?.site}</p>
              {picked[2] ? (
                <blockquote className="border-l-2 border-border pl-3">{picked[2]}</blockquote>
              ) : (
                <p className="text-sm text-warning-ink">No checked passage available.</p>
              )}
            </SideCard>
          </PageSheet>
        ) : menuOpen ? (
          <OptionsMenu
            label="Mission options"
            title="Postgres or Cosmos DB for Gots sync?"
            anchor={menu}
            onClose={() => setMenuOpen(false)}
          >
            <ResearchReferencesRow
              checked={references}
              onToggle={() => {
                setReferences((v) => !v)
                setMenuOpen(false)
              }}
            />
          </OptionsMenu>
        ) : null
      }
    >
      <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-5 p-4 lg:px-7 lg:py-7">
        <header className="flex items-center gap-3">
          <BackButton to="Research" onClick={onBack} />
          <span className="flex-1" aria-hidden />
          <MoreButton
            label="Mission options"
            onOpen={(button) => {
              menu.current = button
              setMenuOpen(true)
            }}
          />
        </header>
        <MissionHeading
          kind="compare"
          title="Postgres or Cosmos DB for Gots sync?"
          facts={
            <MissionFacts
              botName={BOTS[0].name}
              when="Dec 11"
              depth="Deep"
              evidence={{
                sources: Object.keys(content.src).length,
                claims: Object.keys(content.cl).length,
              }}
            />
          }
        />
        <CompareWorkspace
          memo={memo}
          content={content}
          references={references}
          onClaim={setClaim}
          initialMode={
            start === "compare-sources"
              ? "Sources"
              : start === "compare-scorecard" || start === "compare-what-if"
                ? "Scorecard"
                : "Decision"
          }
          initialWeights={start === "compare-what-if" ? [5, 5, 1, 1] : undefined}
        />
      </div>
    </PageFrame>
  )
}
