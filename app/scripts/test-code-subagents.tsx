/**
 * A coding session's sub-agents: the chat's cards and the work panel's rows both open a child's
 * transcript, and the work panel keeps a sub-agent after it has finished or stopped.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Conversation, type Profile } from "@/lib/db"
import { BotHubScreen } from "@/screens/bot-hub"
import { absent, click, find, mount, settle, until } from "./component-kit"

const HOST = "https://subagents.invalid"
const T = Date.now()

const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: `${HOST}/v1`,
  apiKey: "test-key",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const session: Conversation = {
  id: "c1",
  profileId: "p1",
  hermesSessionId: "s-subagents",
  title: "Check the PR",
  projectId: "gots",
  createdAt: T - 60_000,
  updatedAt: T - 1_000,
  changedAt: T - 1_000,
}

const RUNNING_GOAL = "Review the diff origin/main..HEAD as a code reviewer"
const DONE_GOAL = "Run the lgtm skill on PR #414"
const STOPPED_GOAL = "Read the notes"
const FAILED_GOAL = "Ask the reviewer for a verdict"
const MODEL = "opencode-go/deepseek-v4.1-flash"

type Status = "running" | "done" | "stopped"

const agent = (id: string, goal: string, status: Status, started_at: number) => ({
  id,
  goal,
  model: MODEL,
  started_at,
  ended_at: status === "running" ? null : started_at + 5,
  end_reason: status === "running" ? null : "agent_close",
  tool_calls: 2,
  status,
})

const PARENT_ROWS = [
  { id: 1, role: "user", content: "go", timestamp: 1 },
  {
    id: 2,
    role: "assistant",
    content: "",
    finish_reason: "tool_calls",
    tool_calls: [
      {
        id: "c1",
        function: {
          name: "delegate_task",
          arguments: JSON.stringify({
            tasks: [{ goal: RUNNING_GOAL }, { goal: DONE_GOAL }],
          }),
        },
      },
    ],
    timestamp: 2,
  },
  {
    id: 3,
    role: "tool",
    tool_call_id: "c1",
    tool_name: "delegate_task",
    content: '{"status":"dispatched","mode":"background","count":2}',
    timestamp: 3,
  },
  { id: 4, role: "assistant", content: "Delegated.", finish_reason: "stop", timestamp: 4 },
]

const CHILDREN: Record<string, { id: number; role: string; content: string; finish_reason?: string; timestamp: number; tool_calls?: unknown[]; tool_call_id?: string; tool_name?: string }[]> = {
  "child-run": [
    { id: 10, role: "user", content: RUNNING_GOAL, timestamp: 5 },
    { id: 11, role: "assistant", content: "Found two issues.", finish_reason: "stop", timestamp: 6 },
  ],
  "child-done": [
    { id: 20, role: "user", content: DONE_GOAL, timestamp: 20 },
    {
      id: 21,
      role: "assistant",
      content: "",
      finish_reason: "tool_calls",
      tool_calls: [
        {
          id: "cc1",
          function: {
            name: "terminal",
            arguments: JSON.stringify({ command: "gh pr checks 414" }),
          },
        },
      ],
      timestamp: 21,
    },
    {
      id: 22,
      role: "tool",
      tool_call_id: "cc1",
      tool_name: "terminal",
      content: "All checks passed",
      timestamp: 22,
    },
    { id: 23, role: "assistant", content: "All gates passed.", finish_reason: "stop", timestamp: 23 },
  ],
  "child-stopped": [
    { id: 30, role: "user", content: STOPPED_GOAL, timestamp: 5 },
    { id: 31, role: "assistant", content: "Stopped partway.", finish_reason: "stop", timestamp: 6 },
  ],
  "child-failed": [
    { id: 40, role: "user", content: FAILED_GOAL, timestamp: 5 },
    { id: 41, role: "assistant", content: "Provider timed out.", finish_reason: "error", timestamp: 6 },
  ],
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

/** A host with one coding session whose children are the given agents. */
function host(agents: ReturnType<typeof agent>[], jobs: { id: string; description: string }[] = []) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (url.endsWith("/health")) return json({ status: "ok" })
    if (url.endsWith("/info")) return json({ features: ["projects"], dictation: { ready: true } })
    if (url.endsWith("/runs/live")) return json({ sessions: {}, run_ids: {}, jobs: { "s-subagents": jobs } })
    if (url.endsWith("/projects")) return json({ projects: [] })
    if (url.endsWith("/agents")) return json({ agents })
    if (url.includes("/queue")) return json({ items: [] })
    if (url.includes("/prs")) return json({ prs: {} })
    if (url.endsWith("/library")) return json({ folders: [] })
    if (url.includes("/context")) return json({ compactions: [] })
    const job = /\/sessions\/([^/]+)\/jobs\/([^/?]+)/.exec(url)
    if (job) {
      const found = jobs.find((one) => one.id === job[2])
      return found
        ? json({
            object: "gots.job",
            session_id: job[1],
            id: found.id,
            description: found.description,
            status: "running",
            output: "server ready on :3000\n",
            total_bytes: 22,
            truncated: true,
          })
        : json({ error: { message: "Job not found.", code: "job_not_found" } }, 404)
    }
    const child = /\/sessions\/([^/]+)\/messages/.exec(url)
    if (child) {
      const rows = CHILDREN[child[1]] ?? (child[1] === "s-subagents" ? PARENT_ROWS : [])
      return json({ data: rows })
    }
    if (method === "POST") return json({})
    return json({}, 404)
  }) as typeof fetch
}

async function withHost(
  agents: ReturnType<typeof agent>[],
  body: (restore: () => void) => Promise<void>,
  jobs?: { id: string; description: string }[],
) {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(agents, jobs)
  await db.conversations.clear()
  await db.profiles.clear()
  await db.profiles.put(profile)
  await db.conversations.put(session)
  const restore = () => {
    globalThis.fetch = realFetch
  }
  try {
    await body(restore)
  } finally {
    restore()
    await db.conversations.clear()
    await db.profiles.clear()
  }
}

/** Stands the device up as a desktop so the work panel sits beside the thread. */
async function onDesktop(body: () => Promise<void>) {
  const was = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({
      width: 1400,
      height: 900,
      top: 0,
      left: 0,
      right: 1400,
      bottom: 900,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect
  try {
    await body()
  } finally {
    HTMLElement.prototype.getBoundingClientRect = was
  }
}

const mountAt = (path: string, body: () => Promise<void>) =>
  mount(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    body,
  )

const dialogWith = (words: string) =>
  [...document.querySelectorAll('[role="dialog"]')].find((one) =>
    (one.textContent ?? "").includes(words),
  )

const TWO = [
  agent("child-done", DONE_GOAL, "done", 10),
  agent("child-run", RUNNING_GOAL, "running", 11),
]

test("a chat sub-agent card opens its child's chat in the work panel", async () => {
  await withHost(TWO, async () =>
    onDesktop(async () => {
      await mountAt("/bot/p1/threads/c1", async () => {
        await settle()
        await until(
          () =>
            Boolean(
              [...(find('[role="log"]')?.querySelectorAll("button") ?? [])].find((b) =>
                (b.textContent ?? "").includes(DONE_GOAL),
              ),
            ),
          "the sub-agent cards draw in the chat",
        )
        const cards = [...(find('[role="log"]')?.querySelectorAll("button") ?? [])].filter((b) => {
          const words = b.textContent ?? ""
          return words.includes(RUNNING_GOAL) || words.includes(DONE_GOAL)
        })
        assert.deepEqual(
          cards.map((b) => b.textContent),
          [`${RUNNING_GOAL}${MODEL} - Running`, `${DONE_GOAL}${MODEL} - Done`],
          "each card names its goal and state",
        )
        assert.ok(
          cards.every((b) => !(b as HTMLButtonElement).disabled),
          "cards matched to a child are tappable",
        )
        await click(cards[1] ?? null)
        await until(() => Boolean(dialogWith("All gates passed.")), "the child's chat opens")
        const dialog = dialogWith("All gates passed.")
        assert.ok(dialog?.textContent?.includes(DONE_GOAL), "the pane is titled with the goal")
        assert.ok(dialog?.textContent?.includes(`${MODEL} - Done`), "and says where it stands")
        assert.ok(
          dialog?.querySelector('header button[aria-label="Close"]'),
          "the pane header closes with a cross on the right",
        )
        absent('button[aria-label="Back to the work"]', "the pane header has no back arrow")
        assert.ok(
          !dialog?.querySelector("header > span[aria-hidden]"),
          "the header carries no icon tile before the cross",
        )
        assert.equal(
          dialog?.closest('aside[aria-label="The work"]') !== null,
          true,
          "the child's chat opens in the work panel, not a sheet over the chat",
        )
        const work = [...(dialog?.querySelectorAll("button") ?? [])].find((b) =>
          /\bstep\b/.test(b.textContent ?? ""),
        )
        assert.ok(work, "the transcript draws the child's work block like a chat")
        await click(work ?? null)
        await until(
          () => Boolean(dialogWith("gh pr checks 414")),
          "opening the work block shows the command the child ran",
        )
        await click(find('[role="dialog"] button[aria-label="Close"]'))
        await until(
          () => Boolean(find('aside[aria-label="The work"] section[aria-label="Sub-agents"]')),
          "the close cross brings the list back",
        )
      })
    }),
  )
})

test("a finished sub-agent row opens the sub-agent chat in the work pane", async () => {
  await withHost(TWO, async () =>
    onDesktop(async () => {
      await mountAt("/bot/p1/threads/c1", async () => {
        await settle()
        await until(
          () => Boolean(find('aside[aria-label="The work"] section[aria-label="Sub-agents"]')),
          "the Sub-agents section is beside the thread",
        )
        const section = find('aside[aria-label="The work"] section[aria-label="Sub-agents"]')!
        assert.equal(section.querySelector("h3")?.textContent, "Sub-agents1 working")
        const rows = [...section.querySelectorAll("li")].map((li) => li.textContent?.trim() ?? "")
        assert.deepEqual(
          rows,
          [`${RUNNING_GOAL}Running`, `${DONE_GOAL}Done`],
          "working rows come first and finished rows stay listed",
        )
        const buttons = [...section.querySelectorAll("button")]
        assert.equal(buttons.length, 2, "each sub-agent row is a button")
        await click(buttons[1] ?? null)
        await until(() => Boolean(dialogWith("All gates passed.")), "the finished row opens its chat")
        const dialog = dialogWith("All gates passed.")
        assert.ok(dialog?.textContent?.includes(DONE_GOAL))
        assert.ok(dialog?.textContent?.includes(`${MODEL} - Done`))
        assert.ok(
          dialog?.closest('aside[aria-label="The work"]') !== null,
          "the chat swaps into the work pane",
        )
        absent(
          'aside[aria-label="The work"] section[aria-label="Sub-agents"]',
          "the list is replaced while the chat is open",
        )
        await click(find('[role="dialog"] button[aria-label="Close"]'))
        await until(
          () => Boolean(find('aside[aria-label="The work"] section[aria-label="Sub-agents"]')),
          "the close cross returns to the list",
        )
        const rowsAgain = [...(find('aside[aria-label="The work"] section[aria-label="Sub-agents"]')?.querySelectorAll("button") ?? [])]
        await click(rowsAgain[0] ?? null)
        await until(() => Boolean(dialogWith("Found two issues.")), "the working row opens its chat")
        assert.ok(dialogWith("Found two issues.")?.textContent?.includes(`${MODEL} - Running`))
      })
    }),
  )
})

test("a session whose sub-agents finished keeps them in the work panel", async () => {
  const finished = [
    agent("child-failed", FAILED_GOAL, "failed", 8),
    agent("child-stopped", STOPPED_GOAL, "stopped", 9),
    agent("child-done", DONE_GOAL, "done", 10),
  ]
  await withHost(finished, async () =>
    onDesktop(async () => {
      await mountAt("/bot/p1/threads/c1", async () => {
        await settle()
        await until(
          () => Boolean(find('aside[aria-label="The work"] section[aria-label="Sub-agents"]')),
          "the Sub-agents section stays when every sub-agent ended",
        )
        const section = find('aside[aria-label="The work"] section[aria-label="Sub-agents"]')!
        assert.equal(
          section.querySelector("h3")?.textContent,
          "Sub-agents",
          "a section with no working sub-agent says no working count",
        )
        const rows = [...section.querySelectorAll("li")].map((li) => li.textContent?.trim() ?? "")
        assert.deepEqual(rows, [`${FAILED_GOAL}Failed`, `${STOPPED_GOAL}Idle`, `${DONE_GOAL}Done`])
        const buttons = [...section.querySelectorAll("button")]
        await click(buttons[0] ?? null)
        await until(() => Boolean(dialogWith("Provider timed out.")), "a failed row opens its chat")
        assert.ok(dialogWith("Provider timed out.")?.textContent?.includes(`${MODEL} - Failed`))
        await click(find('[role="dialog"] button[aria-label="Close"]'))
        await until(
          () => Boolean(find('aside[aria-label="The work"] section[aria-label="Sub-agents"]')),
          "the close cross returns to the list",
        )
        const again = [
          ...(find('aside[aria-label="The work"] section[aria-label="Sub-agents"]')?.querySelectorAll("button") ??
            []),
        ]
        await click(again[1] ?? null)
        await until(() => Boolean(dialogWith("Stopped partway.")), "an idle row opens its chat")
        assert.ok(dialogWith("Stopped partway.")?.textContent?.includes(`${MODEL} - Idle`))
      })
    }),
  )
})

test("a phone's work sheet swaps to a sub-agent's chat", async () => {
  await withHost(TWO, async () => {
    await mountAt("/bot/p1/threads/c1", async () => {
      await settle()
      await until(
        () => Boolean(find('[data-thread-head] button[aria-label*="Open the work"]')),
        "the header pill opens the work sheet on a phone",
      )
      await click(find('[data-thread-head] button[aria-label*="Open the work"]'))
      const sheet = find('[role="dialog"][aria-label="The work"]')
      assert.ok(sheet, "the work sheet opens")
      const section = sheet?.querySelector('section[aria-label="Sub-agents"]')
      assert.ok(section, "the sheet lists the sub-agents")
      const buttons = [...(section?.querySelectorAll("button") ?? [])]
      assert.equal(buttons.length, 2)
      await click(buttons[1] ?? null)
      await until(() => Boolean(dialogWith("All gates passed.")), "the row opens the sub-agent chat")
      const childChat = dialogWith("All gates passed.")
      assert.ok(childChat?.textContent?.includes(DONE_GOAL), "the work sheet names the child")
      assert.ok(childChat?.textContent?.includes(`${MODEL} - Done`), "and says where it stands")
      assert.equal(
        document.querySelectorAll('[role="dialog"]').length,
        1,
        "the work sheet swaps its list for the chat, with no second sheet",
      )
      absent(
        '[role="dialog"] button[aria-label="Back to the work"]',
        "no Back to the work link sits under the sheet's header",
      )
      await click(find('[role="dialog"] button[aria-label="Close"]'))
      await until(
        () => !find('[role="dialog"][aria-label="Run the lgtm skill on PR #414"]'),
        "closing the work sheet returns to the chat",
      )
      await click(find('[data-thread-head] button[aria-label*="Open the work"]'))
      await until(
        () => Boolean(
          find('[role="dialog"][aria-label="The work"]')?.textContent?.includes("Sub-agents"),
        ),
        "reopening the work sheet shows the list again",
      )
      assert.ok(!dialogWith("All gates passed."), "the child's chat is gone from the sheet")
    })
  })
})

test("the chat card regression holds with no sub-agents", async () => {
  await withHost([], async () =>
    onDesktop(async () => {
      await mountAt("/bot/p1/threads/c1", async () => {
        await settle()
        await until(() => Boolean(find('[role="log"]')), "the chat draws")
        absent('aside[aria-label="The work"]', "no work panel without work")
      })
    }),
  )
})

test("the work panel names each background job, with no sub-agent or step to draw it beside", async () => {
  const jobs = [
    { id: "b1", description: "Run the dev server" },
    { id: "b2", description: "Watch the tests" },
  ]
  await withHost(
    [],
    async () =>
      onDesktop(async () => {
        await mountAt("/bot/p1/threads/c1", async () => {
          await until(() => Boolean(find('section[aria-label="Jobs"]')), "the jobs draw")
          const section = find('section[aria-label="Jobs"]')
          assert.deepEqual(
            [...(section?.querySelectorAll("li") ?? [])].map((row) => row.textContent),
            jobs.map((job) => job.description),
          )
          assert.ok(section?.textContent?.includes("2 running"))
        })
      }),
    jobs,
  )
})

test("a background job row opens its output tail in the work pane", async () => {
  const jobs = [{ id: "b1", description: "Run the dev server" }]
  await withHost(
    [],
    async () =>
      onDesktop(async () => {
        await mountAt("/bot/p1/threads/c1", async () => {
          await until(() => Boolean(find('section[aria-label="Jobs"]')), "the jobs draw")
          const row = find('aside[aria-label="The work"] section[aria-label="Jobs"] button')
          assert.ok(row, "the job row is a button")
          await click(row)
          await until(
            () => Boolean(dialogWith("server ready on :3000")),
            "the job's output opens",
          )
          const dialog = dialogWith("server ready on :3000")!
          assert.ok(dialog.textContent?.includes("Run the dev server"))
          assert.ok(dialog.textContent?.includes("Running"))
          assert.ok(
            dialog.querySelector('[role="separator"][aria-label="Earlier output is cut"]'),
            "the cut output is marked between separator lines",
          )
          assert.ok(
            dialog.closest('aside[aria-label="The work"]') !== null,
            "the job view swaps into the work pane",
          )
          absent(
            'aside[aria-label="The work"] section[aria-label="Jobs"]',
            "the work list is replaced while the job view is open",
          )
          await click(find('[role="dialog"] button[aria-label="Close"]'))
          await until(
            () => Boolean(find('aside[aria-label="The work"] section[aria-label="Jobs"]')),
            "the close cross brings the list back",
          )
        })
      }),
    jobs,
  )
})

test("a phone's work sheet opens a background job's output", async () => {
  const jobs = [{ id: "b1", description: "Run the dev server" }]
  await withHost(
    [],
    async () =>
      mountAt("/bot/p1/threads/c1", async () => {
        await settle()
        await until(
          () => Boolean(find('[data-thread-head] button[aria-label*="Open the work"]')),
          "the header pill opens the work sheet on a phone",
        )
        await click(find('[data-thread-head] button[aria-label*="Open the work"]'))
        const sheet = find('[role="dialog"][aria-label="The work"]')
        assert.ok(sheet, "the work sheet opens")
        const row = sheet?.querySelector('section[aria-label="Jobs"] button')
        assert.ok(row, "the job row is a button")
        await click(row)
        await until(
          () => Boolean(dialogWith("server ready on :3000")),
          "the job's output opens in the work sheet",
        )
        const opened = dialogWith("server ready on :3000")!
        assert.ok(opened.textContent?.includes("Run the dev server"))
        assert.equal(document.querySelectorAll('[role="dialog"]').length, 1)
        await click(find('[role="dialog"] button[aria-label="Close"]'))
        await until(
          () => !dialogWith("server ready on :3000"),
          "closing the job view closes the sheet",
        )
      }),
    jobs,
  )
})
