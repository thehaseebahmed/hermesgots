/**
 * The pieces of the Research board: a card that waits on you, a mission being read,
 * a finished one in the library, the verdicts, a comparison's scores and a mission's stages.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import {
  ClaimChip,
  KindPill,
  LibraryCard,
  NeedCard,
  ScoreTable,
  VerdictPill,
  WorkCard,
} from "./research-parts"
import { StageList } from "./work-marks"
import {
  CONTENT,
  KIND_ORDER,
  MISSIONS,
  STAGES,
  decision,
  meterOf,
  previewOf,
  stageAt,
  stageFill,
  type Verdict,
} from "./research-data"

const meta = {
  title: "Redesign/Molecules/Research parts",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const by = (id: string) => MISSIONS.find((m) => m.id === id) ?? MISSIONS[0]

export const Kinds: Story = {
  name: "Kinds",
  render: () => (
    <div className="flex flex-wrap gap-2">
      {KIND_ORDER.map((k) => (
        <KindPill key={k} kind={k} />
      ))}
      {KIND_ORDER.map((k) => (
        <KindPill key={`${k}-big`} kind={k} big />
      ))}
    </div>
  ),
}

export const Needs: Story = {
  name: "Needs you",
  render: () => {
    const b = by("n1")
    const s = by("n2")
    const f = by("f1")
    return (
      <div className="grid w-[900px] grid-cols-2 items-start gap-3">
        <NeedCard
          need="brief"
          kind={b.kind}
          title={b.title}
          sub={b.at}
          facts={[
            ["Goal", b.goal ?? ""],
            ["Written as", `${b.format ?? ""} · Overview`],
            ["For", b.aud ?? ""],
          ]}
          acts={[{ t: "Confirm brief", dark: true }, { t: "Edit" }]}
        />
        <NeedCard
          need="scope"
          kind={s.kind}
          title={s.title}
          sub={s.at}
          outline={s.outline}
          looks={["Official docs", "Articles and blogs", "Forums"]}
          acts={[{ t: "Start reading", dark: true }, { t: "Edit" }]}
        />
        <NeedCard
          need="failed"
          kind={f.kind}
          title={f.title}
          sub={f.at}
          error={f.error}
          acts={[{ t: "Try again", dark: true }, { t: "Open" }]}
        />
      </div>
    )
  },
}

export const Working: Story = {
  name: "Being researched",
  render: () => (
    <div className="grid w-[900px] grid-cols-2 gap-2.5">
      {["k1", "k2"].map((id) => {
        const m = by(id)
        const now = stageAt(m)
        return (
          <WorkCard
            key={id}
            kind={m.kind}
            title={m.title}
            sub={m.at}
            meter={meterOf(m)}
            steps={STAGES.map((t, i) => ({ t, fill: stageFill(m), now: i === now, done: i < now }))}
          />
        )
      })}
    </div>
  ),
}

export const Library: Story = {
  name: "Library cards",
  render: () => (
    <div className="grid w-[1000px] grid-cols-3 gap-3">
      {["r1", "r2", "r3", "r4", "r5"].map((id) => {
        const m = by(id)
        const c = CONTENT[id]
        return (
          <LibraryCard
            key={id}
            kind={m.kind}
            title={m.title}
            sum={c.sum}
            line={previewOf(m, c, false)}
            meta={`${m.at} · ${c.nsrc} sources`}
            verdict={m.kind === "verify" ? c.verdict : undefined}
          />
        )
      })}
    </div>
  ),
}

const VERDICTS: Verdict[] = [
  "Supported",
  "Partly supported",
  "Disputed",
  "Thin evidence",
  "Refuted",
  "Not supported",
  "Can’t tell",
]

export const Verdicts: Story = {
  name: "Verdicts",
  render: () => (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {VERDICTS.map((v) => (
          <VerdictPill key={v} verdict={v} />
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {VERDICTS.map((v) => (
          <VerdictPill key={v} verdict={v} big />
        ))}
      </div>
    </div>
  ),
}

export const Scores: Story = {
  name: "Comparison scores",
  render: () => {
    const c = CONTENT.r2
    const d = decision(c)
    return (
      <div className="w-[640px]">
        {c.opts && c.crit && <ScoreTable opts={c.opts} crit={c.crit} best={d?.best ?? 0} />}
      </div>
    )
  },
}

export const Claims: Story = {
  name: "Claim chips",
  render: () => (
    <p className="max-w-[560px] text-[17px] leading-relaxed">
      A transformer reads a whole passage at once.
      <ClaimChip n="1" className="mr-1.5 ml-0.5" />
      Attention lets every word look at every other word.
      <ClaimChip n="2" className="mr-1.5 ml-0.5" />
    </p>
  ),
}

export const Stages: Story = {
  name: "Stages",
  render: () => (
    <div className="grid w-[900px] grid-cols-3 items-start gap-3">
      <StageList
        steps={[...STAGES, "Ready"].map((t, i) => ({
          t,
          done: i < 1,
          now: i === 1,
          tone: i === 1 ? ("you" as const) : undefined,
          sub: i === 1 ? "Waiting for you" : undefined,
        }))}
      />
      <StageList
        steps={[...STAGES, "Ready"].map((t, i) => ({
          t,
          done: i < 2,
          now: i === 2,
          sub: i === 2 ? "9 sources · 23 claims" : undefined,
        }))}
      />
      <StageList
        steps={[...STAGES, "Ready"].map((t, i) => ({
          t,
          done: i < 2,
          now: i === 2,
          tone: i === 2 ? ("stopped" as const) : undefined,
          sub: i === 2 ? "Stopped after 6 sources and 11 claims. They’re kept." : undefined,
        }))}
      />
    </div>
  ),
}
