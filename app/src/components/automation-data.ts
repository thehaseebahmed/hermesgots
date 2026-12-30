/**
 * What the Automations screens draw: an automation is a routine with more than one step. Something
 * starts it, a bot, a script or you does each step, and each step can end in the ways its owner
 * named. A way it can end is a path: on to another step, back to an earlier one, or the end.
 *
 * There is no "if" step and nothing to write a condition in. The step that did the work says how it
 * went, and its path says what comes next.
 */
import type { Bot } from "./bots"
import type { Preset } from "./routines-data"

/** Who or what does a step. */
export type StepKind = "bot" | "script" | "you" | "send"

export interface Path {
  id: string
  /** What the step ends with to take this path; empty where there is only one way on. */
  name: string
  /** The step it goes to, or null for the end. */
  to: string | null
  /** For a path back to an earlier step: how many times it may go round before it stops and asks. */
  times?: number
}

export interface Step {
  id: string
  kind: StepKind
  title: string
  /** The bot that does it, or the chat it is sent to. */
  who?: string
  /** What the bot is told, the command that runs, the question you are asked, or what is sent. */
  words: string
  /** For something sent on to a service: its web address. */
  to?: string
  paths: Path[]
}

export type WhenKind = "event" | "clock" | "after" | "hand"

export interface When {
  kind: WhenKind
  title: string
  sub: string
  /** For a schedule: the routine form's own choice, and its field. */
  preset?: Preset
  at?: string
  /** For something that happens: what has to be true of it. */
  only?: string
}

export interface Automation {
  id: string
  name: string
  /** The host it runs on: every bot in it lives there. */
  host: string
  when: When
  first: string
  steps: Step[]
}

export const FIXES: Automation = {
  id: "fixes",
  name: "Fix small issues",
  host: "Home server",
  when: {
    kind: "event",
    title: "Issue labelled “ready”",
    sub: "From GitHub",
    only: "label.name = ready",
  },
  first: "read",
  steps: [
    {
      id: "read",
      kind: "bot",
      title: "Read the issue",
      who: "hermes",
      words:
        "Read the issue and the code it is about. Say whether it is small and clear enough to build without asking me anything.",
      paths: [
        { id: "clear", name: "Clear", to: "build" },
        { id: "unclear", name: "Not clear", to: "ask" },
      ],
    },
    {
      id: "ask",
      kind: "you",
      title: "Say what you meant",
      words: "What should this issue do when it’s done?",
      paths: [{ id: "said", name: "", to: "build" }],
    },
    {
      id: "build",
      kind: "bot",
      title: "Build it",
      who: "coder",
      words:
        "Fix the issue in a branch of its own. Keep the change as small as you can and add a test that fails without it.",
      paths: [{ id: "built", name: "", to: "test" }],
    },
    {
      id: "test",
      kind: "script",
      title: "Run the tests",
      words: "pnpm lint && pnpm test",
      paths: [
        { id: "pass", name: "Passed", to: "review" },
        { id: "fail", name: "Failed", to: "build", times: 3 },
      ],
    },
    {
      id: "review",
      kind: "bot",
      title: "Review the change",
      who: "sentry",
      words:
        "Read the change as a stranger would. Look for what the tests can’t see, and say what has to be different.",
      paths: [
        { id: "good", name: "Looks good", to: "tell" },
        { id: "work", name: "Needs work", to: "build", times: 2 },
      ],
    },
    {
      id: "tell",
      kind: "send",
      title: "Tell me it’s ready",
      who: "hermes",
      words: "The pull request, and what changed in two lines.",
      paths: [{ id: "end", name: "", to: null }],
    },
  ],
}

/** Two shorter ones to start from, neither about code. */
export const NOTES: Automation = {
  id: "notes",
  name: "Weekly update",
  host: "Home server",
  when: {
    kind: "clock",
    title: "Fridays at 16:00",
    sub: "On a schedule",
    preset: "custom",
    at: "0 16 * * 5",
  },
  first: "gather",
  steps: [
    {
      id: "gather",
      kind: "bot",
      title: "Gather the week",
      who: "hermes",
      words: "List what we finished this week and what is still open.",
      paths: [{ id: "a", name: "", to: "write" }],
    },
    {
      id: "write",
      kind: "bot",
      title: "Write it up",
      who: "scribe",
      words: "Write it as a short update for people who weren’t there.",
      paths: [{ id: "a", name: "", to: "ok" }],
    },
    {
      id: "ok",
      kind: "you",
      title: "Read it first",
      words: "Is this good to send?",
      paths: [
        { id: "yes", name: "Send it", to: "send" },
        { id: "no", name: "Change it", to: "write", times: 3 },
      ],
    },
    {
      id: "send",
      kind: "send",
      title: "Send it on",
      to: "hooks.example.com/update",
      words: "The update",
      paths: [{ id: "a", name: "", to: null }],
    },
  ],
}

export const DISK: Automation = {
  id: "disk",
  name: "Watch the disk",
  host: "Home server",
  when: { kind: "clock", title: "Every hour", sub: "On a schedule", preset: "hours", at: "1" },
  first: "check",
  steps: [
    {
      id: "check",
      kind: "script",
      title: "Check the disk",
      words: "df -h /",
      paths: [
        { id: "ok", name: "Fine", to: null },
        { id: "full", name: "Nearly full", to: "clean" },
      ],
    },
    {
      id: "clean",
      kind: "bot",
      title: "Find what to clear",
      who: "homelab",
      words: "Find what takes the most room and what is safe to delete.",
      paths: [{ id: "a", name: "", to: null }],
    },
  ],
}

export const EXAMPLES = [FIXES, NOTES, DISK]

export const stepById = (a: Automation, id: string | null) => a.steps.find((s) => s.id === id)

/** The words under a step's title: who does it. */
export function whoLine(s: Step, bots: Bot[]): string {
  const name = (id?: string) => bots.find((b) => b.id === id)?.name ?? id
  if (s.kind === "bot") return name(s.who) ?? ""
  if (s.kind === "script") return "Script"
  if (s.kind === "you") return "You"
  return s.who ? `Sent to ${name(s.who)}’s chat` : "Sent to a web address"
}

/** What a step still needs before the automation can run, or nothing. */
export function needOf(s: Step): string | undefined {
  if (s.kind === "send" && !s.who && !s.to?.trim()) return "Needs a web address"
  if (s.words.trim()) return undefined
  if (s.kind === "bot") return "Say what it does"
  if (s.kind === "script") return "Needs a command"
  if (s.kind === "you") return "Needs a question"
  return "Say what to send"
}

const onward = (s: Step) => s.paths.find((p) => !p.times)

/** A line of steps: from one, always by its first way on, until the end or a step already on a line. */
export function lineFrom(a: Automation, id: string | null, known: string[] = []): Step[] {
  const line: Step[] = []
  let at = stepById(a, id)
  while (at && !known.includes(at.id) && !line.includes(at)) {
    line.push(at)
    at = stepById(a, onward(at)?.to ?? null)
  }
  return line
}

/** The main line, from the first step. */
export const spineOf = (a: Automation) => lineFrom(a, a.first)

/** Steps nothing leads to, which a run would never reach. */
export function looseOf(a: Automation): Step[] {
  return a.steps.filter((s) => s.id !== a.first && !leadsTo(a, a.first, s.id))
}

/** Whether one step comes before another on the way forward, so a path from the second to it goes back. */
export function leadsTo(a: Automation, from: string, to: string, seen: string[] = []): boolean {
  if (seen.includes(from)) return false
  return Boolean(
    stepById(a, from)?.paths.some(
      (p) => p.to && !p.times && (p.to === to || leadsTo(a, p.to, to, [...seen, from])),
    ),
  )
}

/** Points a way out at a step. One that goes back to an earlier step gets a number of times. */
export function pointed(a: Automation, from: string, path: Path, to: string | null): Path {
  const back = to !== null && (to === from || leadsTo(a, to, from))
  return { ...path, to, times: back ? (path.times ?? 3) : undefined }
}

/** Puts a new step into a path, between the step it leaves and the one it went to. */
export function insertStep(
  a: Automation,
  from: string,
  pathId: string | null,
  made: Omit<Step, "id" | "paths">,
): { automation: Automation; id: string } {
  let n = a.steps.length + 1
  while (stepById(a, `s${n}`)) n += 1
  const id = `s${n}`
  const at = a.steps.findIndex((s) => s.id === from)
  const to = at < 0 ? a.first || null : (a.steps[at].paths.find((p) => p.id === pathId)?.to ?? null)
  const steps = a.steps.map((s) =>
    s.id === from
      ? { ...s, paths: s.paths.map((p) => (p.id === pathId ? { ...p, to: id } : p)) }
      : s,
  )
  steps.splice(at + 1, 0, { ...made, id, paths: [{ id: "on", name: "", to }] })
  return { automation: { ...a, first: at < 0 ? id : a.first, steps }, id }
}

/** Takes a step out; whatever led to it goes on to where it went. */
export function removeStep(a: Automation, id: string): Automation {
  const gone = stepById(a, id)
  const next = (gone && onward(gone)?.to) ?? null
  return {
    ...a,
    first: a.first === id ? (next ?? "") : a.first,
    steps: a.steps
      .filter((s) => s.id !== id)
      .map((s) => ({ ...s, paths: s.paths.map((p) => (p.to === id ? { ...p, to: next } : p)) })),
  }
}

/** What a step is doing in a run. A step not in the run yet has no entry. */
export interface StepRun {
  is: "done" | "now" | "failed" | "waits"
  /** What it said, or what it is on. */
  said?: string
  took?: string
  /** The path it took. */
  went?: string
  /** Which time round this is, from the second on. */
  round?: number
}

export interface Run {
  /** What set it off. */
  about: string
  line: string
  steps: Record<string, StepRun>
}

export const RUNS = {
  done: {
    about: "The save button stays grey",
    line: "Finished in 38 min",
    steps: {
      read: {
        is: "done",
        said: "The form never hears the last field.",
        took: "35s",
        went: "clear",
      },
      build: { is: "done", said: "Changed 3 files, added a test", took: "24 min", went: "built" },
      test: { is: "done", said: "215 passed", took: "3 min", went: "pass" },
      review: {
        is: "done",
        said: "Small, and the new test fails without the fix. Nothing to change.",
        took: "10 min",
        went: "good",
      },
      tell: { is: "done", said: "Pull request 212 is ready for you.", took: "2s", went: "end" },
    },
  },
  going: {
    about: "Dates are cut off on small phones",
    line: "Running for 14 min",
    steps: {
      read: {
        is: "done",
        said: "One line of CSS, and the screenshot shows it.",
        took: "40s",
        went: "clear",
      },
      build: {
        is: "now",
        said: "Fixing the width test the script tripped on",
        round: 2,
      },
      test: { is: "done", said: "1 of 214 failed", took: "3 min", went: "fail" },
    },
  },
  failed: {
    about: "Dates are cut off on small phones",
    line: "Stopped after 31 min",
    steps: {
      read: {
        is: "done",
        said: "One line of CSS, and the screenshot shows it.",
        took: "40s",
        went: "clear",
      },
      build: { is: "done", said: "Changed 2 files", took: "6 min", went: "built", round: 4 },
      test: {
        is: "failed",
        said: "✗ calendar › keeps the year at 320 px\n  expected “Dec 29, 2026”, got “Dec 29,”",
        took: "3 min",
        round: 4,
      },
    },
  },
  waits: {
    about: "Make search better",
    line: "Waiting on you",
    steps: {
      read: {
        is: "done",
        said: "It doesn’t say which search, or what is wrong with it.",
        took: "50s",
        went: "unclear",
      },
      ask: { is: "waits" },
    },
  },
} satisfies Record<string, Run>

/** The runs an automation keeps, newest first, with when each began. */
export const PAST: { run: Run; at: string }[] = [
  { run: RUNS.going, at: "Today, 09:12" },
  { run: RUNS.waits, at: "Today, 08:40" },
  { run: RUNS.failed, at: "Yesterday, 17:05" },
  { run: RUNS.done, at: "Yesterday, 11:30" },
]

/** The step a run stands at: at work, stopped, or waiting on you. */
export const standsAt = (a: Automation, run: Run) =>
  a.steps.find((s) => run.steps[s.id] && run.steps[s.id].is !== "done")

/** A run begun by hand, at its first step. */
export const tried = (a: Automation): Run => ({
  about: a.name,
  line: "Just started",
  steps: { [a.first]: { is: "now", said: "Just started" } },
})

/** The run once a step has ended one way: the next one is at work, or the run is over. */
export function ended(run: Run, step: Step, path: Path, said: string): Run {
  const steps: Run["steps"] = { ...run.steps, [step.id]: { is: "done", said, went: path.id } }
  if (path.to) steps[path.to] = { is: "now", said: "Just started" }
  return { ...run, line: path.to ? "Running" : "Finished", steps }
}

/** The run with its stopped step at work again. */
export const again = (run: Run, step: Step): Run => ({
  ...run,
  line: "Running again",
  steps: { ...run.steps, [step.id]: { is: "now", said: "Trying once more" } },
})

/** Where each step stands on the map: rows by how far in it is, a column to the side off the main line. */
export function placesOf(a: Automation): Record<string, { row: number; col: number }> {
  const row: Record<string, number> = {}
  const walk = (id: string | null, depth: number, seen: string[]) => {
    const s = stepById(a, id)
    if (!s || seen.includes(s.id)) return
    row[s.id] = Math.max(row[s.id] ?? 0, depth)
    for (const p of s.paths) if (!p.times) walk(p.to, row[s.id] + 1, [...seen, s.id])
  }
  walk(a.first, 1, [])
  const spine = spineOf(a)
  const taken = new Set<string>()
  let foot = Math.max(...Object.values(row), 0)
  const places: Record<string, { row: number; col: number }> = {}
  for (const s of [...spine, ...a.steps.filter((x) => !spine.includes(x))]) {
    // A step nothing leads to stands at the foot, so it is seen and can be linked.
    const loose = row[s.id] === undefined
    if (loose) foot += 1
    const r = loose ? foot : row[s.id]
    let col = loose || spine.includes(s) ? 0 : 1
    while (taken.has(`${r}:${col}`)) col += 1
    taken.add(`${r}:${col}`)
    places[s.id] = { row: r, col }
  }
  return places
}
