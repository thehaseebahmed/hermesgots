/**
 * The work list beside a thread and in the phone's sheet: every state its pull requests, steps,
 * changes, sub-agents, jobs and made files draw, at the phone, tablet and desktop panel widths.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"
import type { ReactNode } from "react"

import type { PullRequest } from "@/lib/project-board"
import { WorkList } from "./code-parts"

const meta = {
  title: "Redesign/Molecules/Work list",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const pr = (
  number: number,
  state: PullRequest["state"],
  over: Partial<PullRequest> = {},
): PullRequest => ({
  repo: "gotsfather/hermesgots",
  number,
  title: "Smoother drawer",
  state,
  checks: null,
  url: `https://github.com/gotsfather/hermesgots/pull/${number}`,
  ...over,
})

const OPEN = pr(212, "open", { checks: "success" })
const RUNNING = pr(31, "open", {
  repo: "gotsfather/hermesgots-site",
  title: "Document the drawer",
  checks: "pending",
})
const FAILED = pr(211, "open", { title: "Failed checks", checks: "failure" })
const DRAFT = pr(210, "draft", { title: "Draft drawer", url: null })
const CLOSED = pr(209, "closed", { title: "Drawer spring" })
const MERGED = pr(205, "merged", { title: "Old merged" })

const STEPS = [
  { t: "Read the failing test", kind: "done" as const },
  { t: "Find what changed", kind: "done" as const },
  { t: "Run the sync tests", kind: "done" as const },
  { t: "Fix the cause", kind: "done" as const },
  { t: "Write a case", kind: "done" as const },
  { t: "Update the changelog", kind: "doing" as const },
  { t: "Record a demo GIF", kind: "todo" as const },
  { t: "Capture the tablet shot", kind: "todo" as const },
  { t: "Write the release note", kind: "todo" as const },
]

const JOBS = [
  { id: "b1", description: "Run the dev server" },
  { id: "b2", description: "Watch the sync tests and write what fails to the log" },
]

const CHANGES = [
  { path: "app-next/src/components/drawer.tsx", add: 96, rem: 22 },
  { path: "app-next/src/components/drawer.test.tsx", add: 28, rem: 4 },
  { path: "app-next/src/lib/spring.ts", add: 41, rem: 0 },
  { path: "android/app/src/main/MainActivity.kt", add: 9, rem: 11 },
  { path: "app-next/src/index.css", add: 2, rem: 4 },
  { path: "CHANGELOG.md", add: 6, rem: 0 },
]

const PANELS: { label: string; list: ReactNode }[] = [
  {
    label: "One pull request · Checks passed",
    list: <WorkList prs={[OPEN]} />,
  },
  {
    label: "Checks running",
    list: <WorkList prs={[RUNNING]} />,
  },
  {
    label: "Checks failed",
    list: <WorkList prs={[FAILED]} />,
  },
  {
    label: "Draft",
    list: <WorkList prs={[DRAFT]} />,
  },
  {
    label: "Merged",
    list: <WorkList prs={[MERGED]} />,
  },
  {
    label: "Closed",
    list: <WorkList prs={[CLOSED]} />,
  },
  {
    label: "Several · closed or merged folded",
    list: <WorkList prs={[OPEN, RUNNING, DRAFT, FAILED, CLOSED, MERGED]} />,
  },
  {
    label: "Closed and merged alone",
    list: <WorkList prs={[CLOSED, MERGED]} />,
  },
  {
    label: "Steps in progress",
    list: <WorkList steps={STEPS} />,
  },
  {
    label: "All steps done",
    list: (
      <WorkList
        steps={STEPS.map((step) => ({ ...step, kind: "done" as const }))}
      />
    ),
  },
  {
    label: "Background jobs",
    list: <WorkList jobs={JOBS} />,
  },
  {
    label: "Changes, sub-agents and Library",
    list: (
      <WorkList
        changes={CHANGES}
        helpers={[
          { id: "h1", goal: "Check the Android build", state: "running" },
          { id: "h2", goal: "Look for other drawers", state: "done" },
        ]}
        made={[{ name: "plan.md" }, { name: "drawer-before.png" }]}
      />
    ),
  },
]

function EveryState({ width }: { width: number }) {
  return (
    <div className="flex flex-wrap items-start gap-8">
      {PANELS.map((panel) => (
        <div key={panel.label} className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-muted-foreground">
            {panel.label} · {width} px
          </span>
          <div className="rounded-2xl bg-background text-foreground" style={{ width }}>
            {panel.list}
          </div>
        </div>
      ))}
    </div>
  )
}

export const Phone: Story = {
  name: "Every state · 358 px",
  render: () => <EveryState width={358} />,
}

export const Tablet: Story = {
  name: "Every state · 300 px",
  render: () => <EveryState width={300} />,
}

export const Desktop: Story = {
  name: "Every state · 340 px",
  render: () => <EveryState width={340} />,
}

function Session({ width }: { width: number }) {
  return (
    <div className="rounded-2xl bg-background text-foreground" style={{ width }}>
      <WorkList
        prs={[OPEN, RUNNING, FAILED, DRAFT, CLOSED, MERGED]}
        steps={STEPS}
        changes={CHANGES}
        helpers={[
          { id: "h1", goal: "Check the Android build", state: "running" },
          { id: "h2", goal: "Look for other drawers", state: "done" },
        ]}
        jobs={JOBS}
        made={[{ name: "plan.md" }, { name: "drawer-before.png" }]}
      />
    </div>
  )
}

export const SessionPhone: Story = {
  name: "A session · 358 px",
  render: () => <Session width={358} />,
}

export const SessionTablet: Story = {
  name: "A session · 300 px",
  render: () => <Session width={300} />,
}
