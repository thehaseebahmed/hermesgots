/**
 * The thinking orb's look at the end of chat, read from what the thread is doing: a running tool
 * call's kind first, then thinking, words, a compaction seam, sub-agents, or the host counting work
 * this page has not joined. Pure, so `scripts/test-chat-loader.mjs` drives every mapped state.
 */
import type { OrbLook } from "../components/ui/thinking-orbs"
import { kindOf } from "../lib/tools.ts"

import { goalsOf, type Agent } from "./agents.ts"
import type { ToolCall, Turn } from "./fold.ts"

export interface LoaderInput {
  /** The snapshot counts the bot at work: a run, a sub-agent or an owed wake. */
  working: boolean
  /** A run is being followed or started, rather than only counted by the host. */
  busy: boolean
  turns: readonly Turn[]
  /** The children the host last listed for the session. */
  agents?: readonly Agent[]
}

const BASE: OrbLook = { state: "base" }
const WORKING: OrbLook = { state: "working" }
const WORKING_GYRO: OrbLook = { state: "working", variant: "gyro" }
const REASONING: OrbLook = { state: "reasoning" }
const REASONING_TWINS: OrbLook = { state: "reasoning", variant: "twins" }
const SEARCHING: OrbLook = { state: "searching" }
const SEARCHING_LIGHTHOUSE: OrbLook = { state: "searching", variant: "lighthouse" }
const COMPACTING: OrbLook = { state: "compacting" }
const WAITING: OrbLook = { state: "waiting" }

const background = (many: boolean): OrbLook =>
  many ? { state: "background", variant: "spiral" } : { state: "background" }
const retrying = (again: boolean): OrbLook =>
  again ? { state: "retrying", variant: "surge" } : { state: "retrying" }

/** One tool call as the kind classifier reads a live call. */
const liveCall = (call: ToolCall) =>
  kindOf({
    toolCallId: call.id,
    tool: call.name,
    label: call.label ?? call.name,
    status: "running",
    startedAt: call.startedAt ?? 0,
  })

function lookForCall(call: ToolCall, helpers: number): OrbLook {
  const kind = liveCall(call)
  if (kind.id === "subagent") {
    // A delegate call's own goals are known before the host lists its children.
    return background(Math.max(goalsOf(call).length, helpers) > 1)
  }
  if (kind.id === "web" || kind.id === "browsed") return SEARCHING_LIGHTHOUSE
  if (kind.id === "learned" || kind.id === "read" || kind.id === "code") return SEARCHING
  return WORKING_GYRO
}

const runningHelpers = (agents: readonly Agent[] | undefined) =>
  agents?.filter((agent) => agent.status === "running").length ?? 0

export function loaderLook({ working, busy, turns, agents }: LoaderInput): OrbLook {
  if (!working) return BASE
  const helpers = runningHelpers(agents)
  const last = turns.at(-1)
  // A transcript can end on an unfinished turn with no run followed here (a user row waiting for its
  // reply), which is not live work this page is watching.
  const live = busy && last && !last.done ? last : undefined
  if (!live) {
    if (helpers > 0) return background(helpers > 1)
    // The host says the session is at work, but this page has not joined a run: it waits on the
    // host for the run, a sub-agent or a wake.
    return busy ? WORKING : WAITING
  }
  if (live.retry && live.parts.length === 0) return retrying(Boolean(turns.at(-2)?.retry))
  // The last running call is the one the work row's subtitle names, so the orb follows it.
  const running = live.parts
    .flatMap((part) => (part.kind === "tools" ? part.calls : []))
    .filter((call) => call.result === undefined)
    .at(-1)
  if (running) return lookForCall(running, helpers)
  if (live.pendingThought?.trim()) return helpers > 1 ? REASONING_TWINS : REASONING
  const lastPart = live.parts.at(-1)
  if (lastPart?.kind === "text" && lastPart.text.length > 0) return WORKING
  if (lastPart?.kind === "compaction") return COMPACTING
  if (helpers > 0) return background(helpers > 1)
  return WORKING
}
