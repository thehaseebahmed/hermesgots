/** The host's approval context, as the card words it: where it runs, what it can reach, its effect. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  approvalFacts,
  approvalLines,
  parseBoundary,
  parseEffect,
} from "../src/lib/approval-context.ts"
import { promptFrom, promptOf } from "../src/lib/run-prompt.ts"

const base = { run: "r1", promptId: "p1", generation: 0 }

test("the sheet names the machine that runs a command not on the agent's own", () => {
  assert.deepEqual(approvalFacts({ runsOn: "device" }), [
    { label: "Runs on", value: "Your computer" },
  ])
  assert.deepEqual(approvalFacts({ runsOn: "ssh" }), [
    { label: "Runs on", value: "The agent’s SSH host" },
  ])
  assert.deepEqual(approvalFacts({ runsOn: "docker" }), [
    { label: "Runs on", value: "The agent’s Docker container" },
  ])
  assert.deepEqual(approvalFacts({ runsOn: "daytona" }), [
    { label: "Runs on", value: "The agent’s cloud sandbox" },
  ])
  assert.deepEqual(approvalFacts({ runsOn: "plugin-x" }), [
    { label: "Runs on", value: "The agent’s plugin-x environment" },
  ])
  assert.deepEqual(approvalFacts({ runsOn: "local" }), [], "the agent's own machine draws no row")
  assert.deepEqual(approvalFacts({}), [], "a host that says nothing draws nothing")
})

test("the sheet words what the command can reach from the host's boundary facts", () => {
  const docker = parseBoundary({
    host: "tool_host",
    availability: "configured",
    mounts: {
      scope: "listed",
      source: "configured",
      paths: ["/workspace", "/root", "/root/.hermes (read-only)", "/root/.cache (read-only)"],
      host_access: true,
    },
    network: { policy: "on", source: "configured" },
  })
  assert.deepEqual(approvalFacts({ runsOn: "docker", boundary: docker }), [
    { label: "Runs on", value: "The agent’s Docker container" },
    {
      label: "Files",
      value: "/workspace, /root, /root/.hermes (read-only) +1 more (host access)",
    },
    { label: "Network", value: "On" },
  ])
  assert.deepEqual(
    approvalFacts({
      boundary: parseBoundary({
        host: "device",
        availability: "verified",
        mounts: { scope: "device", source: "configured" },
        network: { policy: "unrestricted", source: "configured" },
      }),
    }),
    [
      { label: "Files", value: "Your computer’s files" },
      { label: "Network", value: "Unrestricted" },
    ],
  )
  assert.deepEqual(
    approvalFacts({
      boundary: parseBoundary({
        host: "tool_host",
        availability: "unknown",
        mounts: { scope: "unknown", source: "unknown" },
        network: { policy: "unknown", source: "unknown" },
      }),
    }),
    [
      { label: "Files", value: "Unknown" },
      { label: "Network", value: "Unknown" },
    ],
    "an unknown fact says unknown rather than drawing nothing",
  )
  assert.deepEqual(
    approvalFacts({
      boundary: parseBoundary({
        host: "tool_host",
        availability: "configured",
        mounts: { scope: "host", source: "configured" },
        network: { policy: "off", source: "configured" },
      }),
    }),
    [
      { label: "Files", value: "The host’s files" },
      { label: "Network", value: "Off" },
    ],
  )
  assert.deepEqual(
    approvalFacts({
      boundary: parseBoundary({
        host: "tool_host",
        availability: "configured",
        mounts: { scope: "listed", source: "configured", paths: [] },
        network: { policy: "on", source: "configured" },
      }),
    }),
    [
      { label: "Files", value: "No folders" },
      { label: "Network", value: "On" },
    ],
  )
})

test("an unreachable machine is said apart from its facts", () => {
  const boundary = parseBoundary({
    host: "device",
    availability: "unavailable",
    mounts: { scope: "device", source: "configured" },
    network: { policy: "unrestricted", source: "configured" },
  })
  assert.deepEqual(approvalLines({ boundary }), {
    unavailable: "That machine is unavailable right now",
  })
  assert.deepEqual(approvalFacts({ runsOn: "device", boundary }), [
    { label: "Runs on", value: "Your computer" },
    { label: "Files", value: "Your computer’s files" },
    { label: "Network", value: "Unrestricted" },
  ])
})

test("the card words what a connector call will do, and never invents what it cannot see", () => {
  assert.deepEqual(
    approvalLines({
      effect: parseEffect({
        action: "send",
        recipients: ["alice@example.com", "Bob <bob@example.com>"],
        account: "work@example.com",
        reversible: false,
        unreadable: [],
      }),
    }),
    {
      effect:
        "Sends to alice@example.com, Bob <bob@example.com> as work@example.com · can’t be undone",
    },
  )
  assert.deepEqual(
    approvalLines({
      effect: parseEffect({
        action: "draft",
        recipients: [],
        account: null,
        reversible: true,
        unreadable: [],
      }),
    }),
    { effect: "Draft for recipients not read · can be undone" },
  )
  assert.deepEqual(
    approvalLines({
      effect: parseEffect({
        action: "delete",
        recipients: ["#ops"],
        account: null,
        reversible: null,
        unreadable: ["two messages"],
      }),
    }),
    { effect: "Deletes in #ops (+1 not read)" },
    "a draft with no account is not given one, and nothing is said about undo when the host cannot tell",
  )
  assert.deepEqual(
    approvalLines({
      effect: parseEffect({ action: "archive", recipients: ["weekly-notes"], reversible: true }),
    }),
    { effect: "archive weekly-notes · can be undone" },
    "an action this build does not know keeps the host's own verb rather than borrowing another",
  )
})

test("a malformed context field parses as absent, not as an error", () => {
  assert.equal(parseBoundary(null), undefined)
  assert.equal(parseBoundary("docker"), undefined)
  assert.equal(parseBoundary({}), undefined)
  assert.equal(parseBoundary({ host: 3, mounts: "no", network: [] }), undefined)
  assert.equal(parseEffect(null), undefined)
  assert.equal(parseEffect({ action: 3 }), undefined)
  assert.deepEqual(parseEffect({ action: "send", recipients: "alice", account: 3 }), {
    action: "send",
  })
})

test("the prompt reader carries the new context off an approval event and leaves it absent otherwise", () => {
  const event = {
    event: "approval.request",
    run_id: "r1",
    prompt_id: "p1",
    execution_generation: 2,
    command: "rm -rf node_modules",
    description: "Delete the packages",
    choices: ["once", "session", "deny"],
    why: "Asked because approvals are set to Manual.",
    runs_on: "device",
    boundary: {
      host: "device",
      availability: "verified",
      mounts: { scope: "device", source: "configured" },
      network: { policy: "unrestricted", source: "configured" },
    },
    effect: {
      action: "send",
      recipients: ["alice@example.com"],
      account: null,
      reversible: true,
      unreadable: [],
    },
  }
  assert.deepEqual(promptFrom(event, "r1"), {
    kind: "approval",
    run: "r1",
    promptId: "p1",
    generation: 2,
    command: "rm -rf node_modules",
    description: "Delete the packages",
    choices: ["once", "session", "deny"],
    why: "Asked because approvals are set to Manual.",
    runsOn: "device",
    boundary: {
      host: "device",
      availability: "verified",
      mounts: { scope: "device" },
      network: { policy: "unrestricted" },
    },
    effect: { action: "send", recipients: ["alice@example.com"], reversible: true },
  })

  // A Hermes v1.0.4 host sends only the old fields, and the prompt is exactly what it was.
  assert.deepEqual(
    promptFrom(
      {
        event: "approval.request",
        run_id: "r1",
        prompt_id: "p1",
        execution_generation: 0,
        command: "rm -rf build",
        choices: ["once", "deny"],
      },
      "r1",
    ),
    { kind: "approval", ...base, command: "rm -rf build", choices: ["once", "deny"] },
  )
})

test("an approval event that names its request only as request_id still raises a card", () => {
  assert.deepEqual(
    promptFrom(
      {
        event: "approval.request",
        run_id: "r1",
        request_id: "req-7",
        command: "rm -rf build",
        choices: ["once", "deny"],
      },
      "r1",
    ),
    {
      kind: "approval",
      ...base,
      promptId: "req-7",
      command: "rm -rf build",
      choices: ["once", "deny"],
    },
    "the older host shape names the request request_id, as the answer route does",
  )
  assert.equal(
    promptFrom(
      { event: "clarify.request", run_id: "r1", request_id: "q-7", question: "Which colour?" },
      "r1",
    ),
    undefined,
    "a question still needs its own prompt id",
  )
  assert.equal(
    promptFrom({ event: "approval.request", run_id: "r1", command: "rm -rf build" }, "r1"),
    undefined,
    "no id of either name is nothing the answer route can reach",
  )
})

test("a run status reads the same context off pending_controls and the legacy approval field", () => {
  const context = {
    why: "Asked because approvals are set to Manual.",
    runs_on: "docker",
    boundary: {
      host: "tool_host",
      availability: "configured",
      mounts: { scope: "listed", paths: ["/workspace"] },
      network: { policy: "on" },
    },
    effect: {
      action: "send",
      recipients: ["alice@example.com"],
      account: "work@example.com",
      reversible: false,
    },
  }
  assert.deepEqual(
    promptOf(
      {
        status: "waiting_for_approval",
        pending_controls: [
          {
            kind: "approval",
            prompt_id: "p9",
            execution_generation: 5,
            command: "rm -rf /workspace/build",
            choices: ["once", "deny"],
            ...context,
          },
        ],
      },
      "r1",
    ),
    {
      kind: "approval",
      run: "r1",
      promptId: "p9",
      generation: 5,
      command: "rm -rf /workspace/build",
      choices: ["once", "deny"],
      why: "Asked because approvals are set to Manual.",
      runsOn: "docker",
      boundary: {
        host: "tool_host",
        availability: "configured",
        mounts: { scope: "listed", paths: ["/workspace"] },
        network: { policy: "on" },
      },
      effect: {
        action: "send",
        recipients: ["alice@example.com"],
        account: "work@example.com",
        reversible: false,
      },
    },
    "a late subscriber reading the status gets the context the event carries",
  )
  assert.deepEqual(
    promptOf(
      {
        status: "waiting_for_approval",
        approval: {
          request_id: "req-2",
          command: "rm -rf dist",
          choices: ["once", "deny"],
          why: "Because.",
        },
      },
      "r1",
    )?.why,
    "Because.",
    "an older host's status approval object reads its why too",
  )
})
