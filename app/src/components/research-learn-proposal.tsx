/**
 * Storybook-only proposal for a Learn mission. The existing research board stays available for
 * comparison. All content is seeded; no host is called. The guide, ledger, quiz and glossary use
 * the shapes the host already supplies. Quiz progress is local to this prototype.
 */
import { CheckIcon } from "lucide-react"
import { useRef, useState } from "react"

import { BOTS } from "./bots"
import { BackButton, PageFrame, PageSheet, PillButton } from "./page-frame"
import { MoreButton, OptionsMenu } from "./options-menu"
import { ResearchReferencesRow } from "./research-references-row"
import { MissionFacts, MissionHeading, SideCard } from "./research-parts"
import { LearnWorkspace } from "./research-learn-workspace"
import { CONTENT, MISSED, type Content } from "./research-data"

export type LearnProposalStart =
  "learn-proposal" | "learn-practice" | "learn-evidence" | "learn-long-title"

const seed = CONTENT.r1!
// Use only a passage that belongs to the claim; a source-level quote is not proof of every claim.
const passages: Record<string, string | undefined> = {
  c4: seed.src.s2?.quote,
  c5: seed.src.s1?.quote,
}
const sample: Content = {
  ...seed,
  src: {
    ...seed.src,
    s1: { ...seed.src.s1!, url: "https://arxiv.org/abs/1706.03762" },
    s2: { ...seed.src.s2!, url: "https://jalammar.github.io/illustrated-transformer/" },
  },
  cl: Object.fromEntries(
    Object.entries(seed.cl).map(([id, [claim, source]]) => [
      id,
      [claim, source, passages[id], !passages[id]],
    ]),
  ),
}
const suggestions = MISSED.r1 ?? []
const proposalContent: Content = {
  ...sample,
  learnSummary: [
    ["Transformers use attention instead of processing tokens sequentially.", "c5"],
    ["Attention lets each token pull in information from the tokens that matter to it.", "c4"],
  ],
  quiz: sample.quiz?.map(([q, opts, answer], i) => [q, opts, answer, ["c4", "c14", "c11"][i]]),
}

export function LearnProposal({
  start,
  onBack,
}: {
  start: LearnProposalStart
  onBack: () => void
}) {
  const title =
    start === "learn-long-title"
      ? "How transformers use attention to understand long sequences, preserve context, and handle the limits of modern language models"
      : "How transformers work"
  const [references, setReferences] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menu = useRef<HTMLElement | null>(null)
  const [chapter, setChapter] = useState(0)
  const [guideKey, setGuideKey] = useState(0)
  const [claim, setClaim] = useState("")
  const [followup, setFollowup] = useState(false)
  const [chosen, setChosen] = useState<string[]>([])
  const [question, setQuestion] = useState("")
  const [request, setRequest] = useState<string[]>([])
  const pickedClaim = sample.cl[claim]
  const pickedSource = pickedClaim && sample.src[pickedClaim[1]]
  const pending = [...new Set([...chosen, question.trim()].filter(Boolean))]
  const openGuide = (i: number) => {
    setChapter(i)
    setGuideKey((k) => k + 1)
  }

  return (
    <PageFrame
      place="research"
      bot={BOTS[0]}
      over={
        pickedClaim ? (
          <PageSheet
            title={`Claim ${claim.slice(1)}`}
            sub={pickedClaim[3] ? "Not checked" : "Checked on its page"}
            onClose={() => setClaim("")}
          >
            <p className="text-lg font-semibold">{pickedClaim[0]}</p>
            <SideCard>
              <p className="font-semibold">{pickedSource?.t}</p>
              <p className="text-sm text-muted-foreground">{pickedSource?.site}</p>
              {pickedClaim[2] ? (
                <blockquote className="border-l-2 border-border pl-3 text-[15px] leading-relaxed">
                  {pickedClaim[2]}
                </blockquote>
              ) : (
                <p className="text-sm text-warning-ink">No checked passage available.</p>
              )}
              {pickedSource?.url && (
                <a
                  href={pickedSource.url}
                  target="_blank"
                  rel="noreferrer"
                  className="self-start text-sm font-semibold underline underline-offset-4"
                >
                  Open source
                </a>
              )}
            </SideCard>
            {sample.secs.flatMap(([title, segs], i) =>
              segs.some(([, id, more]) => id === claim || more?.includes(claim))
                ? [
                    <PillButton
                      key={title}
                      size={44}
                      onClick={() => {
                        openGuide(i)
                        setClaim("")
                      }}
                    >
                      Read {title}
                    </PillButton>,
                  ]
                : [],
            )}
          </PageSheet>
        ) : followup ? (
          <PageSheet
            title="Research further"
            sub="Up to 3 questions, added to a new version"
            onClose={() => setFollowup(false)}
            foot={
              <PillButton
                dark
                wide
                disabled={!pending.length || pending.length > 3}
                onClick={() => {
                  setRequest(pending)
                  setFollowup(false)
                }}
              >
                Preview request
              </PillButton>
            }
          >
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                role="checkbox"
                aria-checked={chosen.includes(s)}
                onClick={() =>
                  setChosen((old) =>
                    old.includes(s)
                      ? old.filter((x) => x !== s)
                      : old.length < 3
                        ? [...old, s]
                        : old,
                  )
                }
                className="flex items-center gap-3 rounded-2xl bg-muted p-3 text-left"
              >
                <span className="flex-1">{s}</span>
                {chosen.includes(s) && <CheckIcon className="size-5 shrink-0" />}
              </button>
            ))}
            <label className="flex flex-col gap-2 text-sm font-medium">
              Your question
              <textarea
                rows={2}
                className="rounded-2xl bg-muted p-3 text-base"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
              />
            </label>
          </PageSheet>
        ) : menuOpen ? (
          <OptionsMenu
            label="Mission options"
            title={title}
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
      <div className="mx-auto flex w-full max-w-[1050px] flex-col gap-5 px-4 py-4 lg:px-7 lg:py-7">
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
          kind="learn"
          title={title}
          learningGoal="Understand attention, layers and where transformers struggle."
          facts={
            <MissionFacts
              botName={BOTS[0].name}
              when="Dec 12"
              depth="Deep"
              evidence={{
                sources: Object.keys(sample.src).length,
                claims: Object.keys(sample.cl).length,
              }}
            />
          }
        />
        <LearnWorkspace
          navigation={guideKey ? { chapter, key: guideKey } : undefined}
          content={proposalContent}
          missionId="storybook"
          initialMode={
            guideKey
              ? "Guide"
              : start === "learn-practice"
                ? "Practice"
                : start === "learn-evidence"
                  ? "Sources"
                  : "Guide"
          }

          made={["Guide", "Quiz", "Glossary"]}
          onMake={() => {}}
          onClaim={setClaim}
          references={references}
          onSource={(source) => {
            if (source.url) window.open(source.url, "_blank", "noopener,noreferrer")
          }}
          onMore={() => setFollowup(true)}
          requestPreview={
            request.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Preview: {request.length} questions to research. No request sent.
              </p>
            )
          }
        />
      </div>
    </PageFrame>
  )
}
