/**
 * A Code row drawn over the device's own database: which colour its round icon wears, which glyph
 * says why, and the unread dot, as the mark CodeList threads from this device's read marks decides
 * — the components' own answers, with the session's claim computed from faked host facts the way
 * CodeList computes it. Geometry (where the dot sits) is the browser flow's (`e2e/code-list.mjs`),
 * since a DOM without layout has no boxes; the pure rules behind all of this are unit tests
 * (`test-session-work.mjs`).
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter } from "react-router"

import { forgetRead, markRead } from "@/lib/read-marks"
import type { Conversation } from "@/lib/db"
import { db, updateConversation } from "@/lib/db"
import type { HermesProject } from "@/lib/hermes"
import { SessionItem } from "@/components/session-row"
import { sessionGroup, type LiveTurn, type LocalTurn } from "@/lib/session-work"
import type { WaitingReason } from "@/lib/waiting"
import { missing, mount, seedSettings } from "./component-kit.tsx"
import { pr } from "./fixtures/pr.ts"

const conversation = (id: string, patch: Partial<Conversation> = {}): Conversation => ({
  id,
  profileId: "bot-1",
  title: `Session ${id}`,
  hermesSessionId: `${id}-hermes`,
  createdAt: 100,
  updatedAt: 200,
  changedAt: 200,
  ...patch,
})

/** Draws one row the way CodeList does: host facts in, the claim computed, the row over the db. */
async function drawRow(
  c: Conversation,
  {
    live,
    local,
    subagents,
    waiting,
    readPoint,
    project,
    body,
  }: {
    live?: LiveTurn
    local?: LocalTurn
    subagents?: number
    /** Why the server says the session waits on the user, if it does. */
    waiting?: WaitingReason
    readPoint?: number
    /** The project the row names, as its line reads it. */
    project?: HermesProject
    body: () => Promise<void>
  },
) {
  await seedSettings()
  await db.conversations.clear()
  await db.conversations.put(c)
  const claim = sessionGroup(c, live, local, subagents)
  await mount(
    <MemoryRouter>
      <SessionItem
        row={{ c, state: claim.state, prTick: claim.prTick, key: c.id, project }}
        showProject={false}
        now={1_000}
        waiting={waiting}
        readPoint={readPoint}
      />
    </MemoryRouter>,
    body,
  )
}

/** The round icon: its span (the tone lives in its classes) and the glyph drawn inside it. */
function icon() {
  const circle = document.querySelector("span.size-10")
  assert.ok(circle, "the row's round icon is drawn")
  const glyph = circle.querySelector("svg")
  return {
    circle: circle as HTMLElement,
    glyphClass: glyph?.getAttribute("class") ?? "",
    loading: glyph?.getAttribute("aria-label") === "Loading",
    tone: [...circle.classList],
  }
}

const dot = () => document.querySelector("[data-unread]")

const toneHas = (tone: string[], token: string) =>
  assert.ok(tone.includes(token), `the icon wears ${token}, wears ${tone.join(" ")}`)
const glyphIs = (glyphClass: string, name: string) =>
  assert.ok(glyphClass.includes(name), `the glyph is ${name}, is ${glyphClass || "(none)"}`)

test("the round icon is yellow for a wait, green for done or healthy, grey at rest", async () => {
  const cases: {
    id: string
    patch?: Partial<Conversation>
    live?: LiveTurn
    local?: LocalTurn
    subagents?: number
    tone: string
  }[] = [
    { id: "human", local: { waiting: true }, tone: "bg-warning/15" },
    { id: "checks-run", patch: { prs: [pr("open", "pending")] }, tone: "bg-muted" },
    { id: "checks-fail", patch: { prs: [pr("open", "failure")] }, tone: "bg-warning/15" },
    { id: "draft-question", patch: { prs: [pr("draft", "success")] }, local: { waiting: true }, tone: "bg-warning/15" },
    { id: "merge-waits", patch: { prs: [pr("open", "success")] }, tone: "bg-primary/10" },
    { id: "no-checks", patch: { prs: [pr("open", null)] }, tone: "bg-primary/10" },
    { id: "draft-fails", patch: { prs: [pr("draft", "failure")] }, tone: "bg-muted" },
    { id: "resolved", patch: { resolvedAt: 300, prs: [pr("open", "pending")] }, tone: "bg-primary/10" },
    { id: "archived", patch: { archived: true, prs: [pr("open", "success")] }, tone: "bg-muted" },
    { id: "draft-rest", patch: { prs: [pr("draft", "success")] }, tone: "bg-muted" },
    { id: "working", local: { streaming: true }, tone: "bg-muted" },
    { id: "subagents", subagents: 1, tone: "bg-muted" },
    { id: "idle", tone: "bg-muted" },
  ]
  for (const one of cases) {
    await drawRow(conversation(one.id, one.patch), {
      live: one.live,
      local: one.local,
      subagents: one.subagents,
      body: async () => {
        toneHas(icon().tone, one.tone)
      },
    })
  }
})

test("the glyph says why: alert, pull request arrow, spinner, code, check, archive", async () => {
  const cases: {
    id: string
    patch?: Partial<Conversation>
    local?: LocalTurn
    subagents?: number
    glyph: string
    loading?: boolean
  }[] = [
    { id: "g-human", local: { waiting: true }, glyph: "lucide-circle-alert" },
    { id: "g-checks", patch: { prs: [pr("open", "pending")] }, glyph: "lucide-git-pull-request-arrow" },
    { id: "g-merge", patch: { prs: [pr("open", "success")] }, glyph: "lucide-git-pull-request-arrow" },
    { id: "g-draft", patch: { prs: [pr("draft", "success")] }, glyph: "lucide-git-pull-request-arrow" },
    { id: "g-working", local: { streaming: true }, glyph: "lucide", loading: true },
    { id: "g-subagents", subagents: 1, glyph: "lucide", loading: true },
    { id: "g-idle", glyph: "lucide-code-xml" },
    { id: "g-resolved", patch: { resolvedAt: 300 }, glyph: "lucide-check" },
    { id: "g-archived", patch: { archived: true }, glyph: "lucide-archive" },
    { id: "g-legacy", patch: { discardedAt: 300 }, glyph: "lucide-archive" },
  ]
  for (const one of cases) {
    await drawRow(conversation(one.id, one.patch), {
      local: one.local,
      subagents: one.subagents,
      body: async () => {
        const drawn = icon()
        if (one.loading) assert.ok(drawn.loading, `${one.id}: the spinner keeps its status`)
        else glyphIs(drawn.glyphClass, one.glyph)
      },
    })
  }
})

test("the second line says the wait's reason the row carries", async () => {
  // Which rows are handed a reason is the composer's rule (`useSessionRows`, held by
  // `test-code-list.tsx`); the row says what it is given.
  const plan: WaitingReason = { kind: "plan" }
  await drawRow(conversation("wait-plan", { planPending: true }), {
    waiting: plan,
    body: async () => {
      assert.match(
        document.body.textContent ?? "",
        /Plan ready for review/,
        "nothing runs, so the plan is what waits",
      )
    },
  })
})

test("a dot needs a read mark to measure against, and a read mark clears it", async () => {
  await drawRow(conversation("never-opened"), {
    body: async () => {
      assert.ok(
        missing("[data-unread]"),
        "never opened here: no reference of when it was last read",
      )
    },
  })
  await drawRow(conversation("read"), {
    readPoint: Date.now(),
    body: async () => {
      assert.ok(missing("[data-unread]"), "read: the dot is gone")
      const time = document.querySelector('[data-slot="row-when"]')
      assert.ok(time, "and the time stands at the row's end")
      assert.ok(time.classList.contains("text-muted-foreground"), "in the muted grey a time wears")
    },
  })
  await drawRow(conversation("older", { updatedAt: Date.now() }), {
    readPoint: Date.now() - 60_000,
    body: async () => {
      const drawn = dot()
      assert.ok(drawn, "activity landed since the mark")
      const end = document.querySelector('[data-slot="row-unread"]')
      assert.ok(end, "the dot stands in the row's end slot")
      assert.ok(end.contains(drawn), "the dot is that slot's own")
      const time = document.querySelector('[data-slot="row-when"]')
      assert.ok(time, "and the time still says how long ago")
      assert.ok(time.classList.contains("text-info"), "wearing the dot's own blue")
      assert.ok([...(drawn as HTMLElement).classList].includes("bg-info"), "the dot is the blue one")
      assert.match(document.body.textContent ?? "", /New activity/, "the dot is said in words too")
    },
  })
})

test("a resolved or archived session is never dotted, whatever landed since the mark", async () => {
  for (const patch of [{ resolvedAt: 300 }, { archived: true }, { discardedAt: 300 }])
    await drawRow(conversation("closed-read", patch), {
      readPoint: 250,
      body: async () => {
        assert.ok(missing("[data-unread]"), `${Object.keys(patch)[0]} after the mark: no dot`)
      },
    })
})

test("the line counts the pull requests and files the row's session left", async () => {
  const line = () => document.querySelector('[data-slot="row-line"]')?.textContent ?? ""
  const branch = { branch: "feature-branch", repos: [], instructions: "" }
  // Nothing left behind: the branch, which is what the line has always said.
  await drawRow(conversation("line-branch", { worktree: branch }), {
    body: async () => assert.match(line(), /feature-branch/, "the branch is the line"),
  })
  // One pull request and its outputs: the number a reader looks up, then what was filed beside it.
  await drawRow(
    conversation("line-one", {
      worktree: branch,
      prs: [pr("open", "success")],
      library: { count: 3, at: 5 },
    }),
    {
      body: async () => {
        assert.equal(line(), "PR #7 · 3 outputs", "the number, then the count")
        assert.doesNotMatch(line(), /feature-branch/, "and the branch steps aside")
        assert.doesNotMatch(line(), /\b(Open|Draft|Merged|Closed)\b/, "with no state word")
      },
    },
  )
  // More than one is a count, since no single number would speak for the rest.
  await drawRow(
    conversation("line-many", {
      prs: [pr(), { ...pr(), number: 8 }],
      library: { count: 5, at: 5 },
    }),
    {
      body: async () => assert.equal(line(), "2 PRs · 5 outputs", "two pull requests, five outputs"),
    },
  )
  // A wait on the reader is what the line says first: it is their move, and a count is not.
  await drawRow(conversation("line-wait", { planPending: true, prs: [pr()] }), {
    waiting: { kind: "plan" },
    body: async () => assert.match(line(), /Plan ready for review/, "the wait outranks the count"),
  })
})

test("a pinned row wears the pin at its end, under the time, and the dot outranks it", async () => {
  const pinMark = () => document.querySelector('svg[aria-label="Pinned"]')
  const marks = () => document.querySelector('[data-slot="row-marks"]')
  await drawRow(
    conversation("pinned", {
      pinned: true,
      worktree: { branch: "a-branch", repos: [], instructions: "" },
    }),
    {
      body: async () => {
        const mark = pinMark()
        assert.ok(mark, "a pinned session's row says so")
        assert.ok(marks()?.contains(mark), "at the row's end")
        assert.match(
          document.querySelector('[data-slot="row-line"]')?.textContent ?? "",
          /a-branch/,
          "and never on the line, which says the row's detail",
        )
      },
    },
  )
  // News outranks the pin: the row says the loudest thing it has there.
  await drawRow(conversation("pinned-news", { pinned: true, updatedAt: Date.now() }), {
    readPoint: Date.now() - 60_000,
    body: async () => {
      assert.ok(document.querySelector('[data-slot="row-unread"]'), "the dot stands")
      assert.equal(pinMark(), null, "and the pin waits until it is read")
    },
  })
  await drawRow(conversation("unpinned"), {
    body: async () => {
      assert.equal(pinMark(), null, "a session that is not pinned carries nothing")
    },
  })
})

test("a muted row wears the bell at its end, before the pin", async () => {
  await drawRow(
    conversation("muted-pinned", { pinned: true, muted: true, updatedAt: 200 }),
    {
      readPoint: Date.now(),
      body: async () => {
        const end = document.querySelector('[data-slot="row-marks"]')
        assert.ok(end, "the row's marks")
        const drawn = [...end.children].map((one) => one.getAttribute("data-slot"))
        assert.deepEqual(drawn, ["row-muted", "row-pinned"], "the bell, then the pin")
      },
    },
  )
})

test("a pin write moves the sync clock and leaves the row's time alone", async () => {
  await seedSettings()
  await db.conversations.clear()
  await db.conversations.put(conversation("clocked", { updatedAt: 200 }))
  await updateConversation("clocked", { pinned: true })
  const pinnedRow = await db.conversations.get("clocked")
  assert.equal(pinnedRow?.pinned, true, "the pin is written")
  assert.equal(pinnedRow?.updatedAt, 200, "the row's own time does not move with it")
  await updateConversation("clocked", { pinned: undefined })
  assert.equal((await db.conversations.get("clocked"))?.pinned, undefined, "and unpinning clears it")
})

test("a folder labelled apart from its path is not a repo the session lost", async () => {
  const project: HermesProject = {
    id: "p_labelled",
    name: "Maze",
    description: null,
    createdAt: 1,
    status: "ready",
    archived: false,
    folders: [
      {
        path: "/hermes/projects/p_labelled/maze-worktree",
        label: "maze",
        git: true,
        repo: null,
        branch: null,
      },
    ],
  }
  await drawRow(
    conversation("labelled-folder", {
      worktree: {
        branch: "a-branch",
        repos: [{ name: "maze", branch: "a-branch" }],
        instructions: "",
      },
    }),
    {
      project,
      body: async () => {
        const said = document.body.textContent ?? ""
        assert.doesNotMatch(
          said,
          /maze removed/,
          "the folder's label is the repo's name, so nothing was removed from the project",
        )
        assert.match(said, /a-branch/, "and the row reads the branch it works on")
      },
    },
  )
})

test("a mark never moves back, and the oldest drop once the store is full", () => {
  const store = () =>
    JSON.parse(localStorage.getItem("gots:read-marks") ?? "{}") as Record<string, number>
  markRead("mono", 100)
  markRead("mono", 50)
  assert.equal(store()["mono"], 100, "an older moment never moves a mark back")
  markRead("not-a-moment", 0)
  assert.equal(store()["not-a-moment"], undefined, "a moment that is not one writes no mark at all")
  for (let i = 0; i < 500; i++) markRead(`bulk-${i}`, 1_000 + i)
  assert.equal(Object.keys(store()).length, 500, "the store holds only its cap")
  assert.equal(store()["mono"], undefined, "the oldest mark drops once it is full")
  assert.ok(store()["bulk-499"], "the newest survive")

  forgetRead("bulk-499")
  assert.equal(store()["bulk-499"], undefined, "a deleted session takes its mark with it")
  forgetRead("never-marked")
  assert.equal(Object.keys(store()).length, 499, "forgetting nothing leaves the rest alone")
})
