/** The sample automation, tool list and runs the Automations stories draw. */
import type { Automation, Catalogue, Run, RunRow, RunStep, Step } from "@/lib/automation-plan"

const on = (to: string | null) => [{ id: "on", name: "", to }]
const value = (v: unknown) => ({ from: "value" as const, value: v })

export const TRIAGE: Automation = {
  id: "triage",
  name: "Triage new issues",
  on: true,
  when: { kind: "clock", schedule: "0 8 * * 1-5" },
  first: "list",
  needs: {},
  next_at: new Date(2026, 11, 30, 8).getTime(),
  last_run: null,
  updated_at: new Date(2026, 11, 29, 9).getTime(),
  steps: [
    {
      id: "list",
      kind: "tool",
      title: "List open issues",
      bot: "coder",
      source: "mcp",
      server: "github",
      tool: "list_issues",
      required: ["repo"],
      inputs: { repo: value("gotsfather/hermesgots"), state: value("open") },
      paths: on("any"),
    },
    {
      id: "any",
      kind: "if",
      title: "Any open issues?",
      test: { left: { from: "step", step: "list" }, op: "not_empty" },
      paths: [
        { id: "yes", name: "Yes", to: "each" },
        { id: "no", name: "No", to: null },
      ],
    },
    {
      id: "each",
      kind: "each",
      title: "For each issue",
      list: { from: "step", step: "list" },
      paths: [
        { id: "each", name: "Each item", to: "ask" },
        { id: "done", name: "Done", to: "count" },
      ],
    },
    {
      id: "ask",
      kind: "ask",
      title: "Size it up",
      bot: "hermes",
      words: "Say whether this issue is small enough to fix without asking me.",
      inputs: { issue: { from: "item", step: "each" } },
      paths: on("small"),
    },
    {
      id: "small",
      kind: "if",
      title: "Is it small?",
      test: { left: { from: "step", step: "ask" }, op: "contains", right: value("small") },
      paths: [
        { id: "yes", name: "Yes", to: "label" },
        { id: "no", name: "No", to: "each" },
      ],
    },
    {
      id: "label",
      kind: "tool",
      title: "Label it ready",
      bot: "coder",
      source: "mcp",
      server: "github",
      tool: "add_label",
      required: ["number", "label"],
      inputs: {
        number: { from: "item", step: "each", field: "number" },
        label: value("ready"),
      },
      paths: on("each"),
    },
    {
      id: "count",
      kind: "code",
      title: "Count the answers",
      code: "return { answers: inputs.answers.length }",
      inputs: { answers: { from: "step", step: "each" } },
      paths: on("repeat"),
    },
    {
      id: "repeat",
      kind: "repeat",
      title: "Wait for CI",
      test: {
        left: { from: "step", step: "ci", field: "output" },
        op: "contains",
        right: value("completed"),
      },
      times: 5,
      paths: [
        { id: "again", name: "Repeat", to: "ci" },
        { id: "done", name: "Done", to: null },
      ],
    },
    {
      id: "ci",
      kind: "tool",
      title: "Look at CI",
      bot: "homelab",
      source: "builtin",
      tool: "terminal",
      required: ["command"],
      inputs: { command: value("gh run list --limit 1") },
      paths: on("repeat"),
    },
  ],
}

export const BLANK: Automation = {
  ...TRIAGE,
  id: "new",
  name: "New automation",
  on: false,
  when: { kind: "hand" },
  first: "",
  steps: [],
  next_at: null,
}

/** The sample with a tool step that has not been told its title. */
export const UNFINISHED: Automation = {
  ...TRIAGE,
  on: false,
  next_at: null,
  steps: [
    ...TRIAGE.steps.map((s): Step =>
      s.id === "any" ? { ...s, paths: [s.paths[0], { id: "no", name: "No", to: "report" }] } : s,
    ),
    {
      id: "report",
      kind: "tool",
      title: "Open an issue",
      bot: "coder",
      source: "mcp",
      server: "github",
      tool: "create_issue",
      required: ["repo", "title"],
      inputs: { repo: value("gotsfather/hermesgots") },
      paths: on(null),
    },
  ],
}

const text = { type: "string" }
const object = (properties: object, required: string[] = []) => ({
  type: "object",
  properties,
  required,
})
const repo = { type: "string", description: "The repository, as owner/name" }

export const CATALOGUE: Catalogue = {
  object: "list",
  code: true,
  bots: [
    {
      bot: "coder",
      name: "Coder",
      groups: [
        {
          source: "mcp",
          server: "github",
          label: "github",
          state: "ready",
          tools: [
            {
              name: "list_issues",
              description: "List a repository's issues",
              schema: object({ repo, state: { type: "string", enum: ["open", "closed", "all"] } }, [
                "repo",
              ]),
            },
            {
              name: "add_label",
              description: "Put a label on an issue",
              schema: object({ number: { type: "integer" }, label: text }, ["number", "label"]),
            },
            {
              name: "create_issue",
              description: "Open a new issue",
              schema: object(
                {
                  repo,
                  title: text,
                  body: text,
                  priority: { type: "integer" },
                  draft: { type: "boolean" },
                  extra: { type: "object" },
                },
                ["repo", "title"],
              ),
            },
          ],
        },
        {
          source: "mcp",
          server: "linear",
          label: "linear",
          state: "not_read",
          tools: [],
        },
        {
          source: "mcp",
          server: "sentry",
          label: "sentry",
          state: "failed",
          reason: "Connection refused",
          tools: [],
        },
        {
          source: "builtin",
          label: "Built-in",
          state: "ready",
          tools: [
            {
              name: "read_file",
              description: "Read a file on the host",
              schema: object({ path: text }, ["path"]),
            },
          ],
        },
      ],
    },
    {
      bot: "homelab",
      name: "Homelab",
      groups: [
        {
          source: "builtin",
          label: "Built-in",
          state: "ready",
          tools: [
            {
              name: "terminal",
              description: "Run a shell command",
              schema: object({ command: text }, ["command"]),
            },
          ],
        },
      ],
    },
    { bot: "hermes", name: "Hermes", groups: [] },
  ],
}

const START = new Date(2026, 11, 29, 9, 12).getTime()

const row = (
  id: string,
  state: RunRow["state"],
  seconds: number | null,
  more: Partial<RunRow> = {},
): RunRow => ({
  id,
  automation_id: TRIAGE.id,
  set_off: "clock",
  state,
  started_at: START,
  ended_at: seconds === null ? null : START + seconds * 1000,
  ...more,
})

const ran = (
  step_id: string,
  result: unknown,
  seconds: number,
  more: Partial<RunStep> = {},
): RunStep => ({
  seq: 1,
  step_id,
  round: 1,
  state: "done",
  result,
  ...(Array.isArray(result) && { count: result.length }),
  cut: false,
  went: "on",
  started_at: START,
  ended_at: START + seconds * 1000,
  ...more,
})

const ISSUES = [
  { number: 41, title: "Dates are cut off on small phones" },
  { number: 44, title: "Search misses chats" },
]
const [first, second] = ISSUES

const LISTED = [ran("list", ISSUES, 2), ran("any", null, 0, { went: "yes" })]
const SORTED = [
  ran("each", null, 0, { went: "each" }),
  ran("ask", "It is small: one line of CSS.", 35, { item: first }),
  ran("small", null, 0, { item: first, went: "yes" }),
  ran("label", { ok: true }, 1, { item: first }),
  ran("ask", "Not clear which search it means.", 48, { item: second, round: 2 }),
  ran("small", null, 0, { item: second, round: 2, went: "no" }),
  ran("each", ["It is small: one line of CSS.", "Not clear which search it means."], 90, {
    round: 2,
    went: "done",
  }),
  ran("count", { answers: 2 }, 1),
]
const ci = (round: number, status: string, more: Partial<RunStep> = {}) =>
  ran("ci", { output: `${status}  fix/dates  CI`, exit_code: 0, error: null }, 4, {
    round,
    ...more,
  })

const run = (head: RunRow, steps: RunStep[]): Run => ({ ...head, steps, automation: TRIAGE })

export const RUNS = {
  going: run(row("r4", "running", null, { set_off: "hand" }), [
    ...LISTED,
    ...SORTED,
    ci(1, "in_progress"),
    ran("ci", null, 0, { round: 2, state: "running", went: undefined, ended_at: null }),
  ]),
  failed: run(row("r3", "failed", 12, { error: "HTTP 404: Not Found" }), [
    ran("list", null, 12, {
      state: "failed",
      error: "HTTP 404: Not Found",
      went: undefined,
    }),
  ]),
  done: run(row("r2", "done", 240), [
    { ...LISTED[0], cut: true },
    LISTED[1],
    ...SORTED,
    ci(1, "completed"),
    ran("repeat", null, 0, { went: "done" }),
  ]),
}

export const PAST: RunRow[] = [RUNS.going, RUNS.failed, RUNS.done]
