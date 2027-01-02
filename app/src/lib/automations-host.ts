/**
 * Automations' routes on a host (`plugin/automations.py`). The host answers them only to its main
 * profile's key. An error or a way taken that it has none of arrives as null, and is read here as absent.
 */
import type { Automation, Catalogue, Run, RunRow, RunStep, ToolGroup } from "@/lib/automation-plan"
import { MCP_TOOLS_MS, READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { goneIsDone, listRoutes, mustBe, pluginCall, type HostConnection } from "@/lib/plugin-info"

export const AUTOMATIONS_FEATURE = "automations"

export type AutomationBody = Pick<Automation, "name" | "when" | "first" | "steps">

const route = listRoutes("automations")
const runRoute = (id: string, more = "") => `/automations/runs/${encodeURIComponent(id)}${more}`

type Wire<T> = { [K in keyof T]: T[K] | null }

const rowOf = ({ error, ...row }: Wire<RunRow>) => ({ ...row, ...(error && { error }) }) as RunRow

const automationOf = (wire: Automation): Automation => ({
  ...wire,
  needs: wire.needs ?? {},
  last_run: wire.last_run && rowOf(wire.last_run),
})

// `item` is left as it came: the key is there only inside a For each, where null is a real item.
const stepOf = ({ error, went, count, ...step }: Wire<RunStep>) =>
  ({
    ...step,
    ...(typeof count === "number" && { count }),
    ...(error && { error }),
    ...(went && { went }),
  }) as RunStep

/** A run carries the automation as it ran: its steps, without how it stands now. */
function runOf(wire: Run): Run {
  const { steps, automation } = mustBe(wire)
  return {
    ...rowOf(wire),
    steps: steps.map(stepOf),
    automation: {
      ...automation,
      on: false,
      needs: {},
      next_at: null,
      last_run: null,
      updated_at: 0,
    },
  }
}

async function send<T>(
  host: HostConnection,
  path: string,
  body: unknown,
  { timeout = WRITE_TIMEOUT_MS, keepalive }: { timeout?: number; keepalive?: boolean } = {},
) {
  return pluginCall<T>(host, path, { body, keepalive, signal: AbortSignal.timeout(timeout) })
}

const one = (answer: { automation?: Automation }) => automationOf(mustBe(answer.automation))

export async function listAutomations(host: HostConnection, signal?: AbortSignal) {
  const { automations } = await pluginCall<{ automations?: Automation[] }>(host, route(), {
    signal,
  })
  return mustBe(automations).map(automationOf)
}

export async function readAutomation(host: HostConnection, id: string, signal?: AbortSignal) {
  return one(await pluginCall(host, route(id), { signal }))
}

const bodyOf = ({ name, when, first, steps }: AutomationBody) => ({ name, when, first, steps })

export async function createAutomation(host: HostConnection, body: AutomationBody) {
  return one(await send(host, route(), bodyOf(body)))
}

/** `base` is the `updated_at` of the copy the write was made from: the host refuses an older one. */
export async function updateAutomation(
  host: HostConnection,
  id: string,
  body: AutomationBody,
  base: number,
  keepalive?: boolean,
) {
  return one(await send(host, route(id), { ...bodyOf(body), base }, { keepalive }))
}

export async function turnAutomation(host: HostConnection, id: string, on: boolean, base: number) {
  return one(await send(host, route(id, "/on"), { on, base }))
}

export async function runAutomation(host: HostConnection, id: string) {
  return runOf((await send<{ run: Run }>(host, route(id, "/run"), {})).run)
}

export async function stopRun(host: HostConnection, runId: string) {
  return runOf((await send<{ run: Run }>(host, runRoute(runId, "/stop"), {})).run)
}

/** Takes one away with its runs. One already gone counts as done. */
export async function removeAutomation(host: HostConnection, id: string) {
  await goneIsDone(() => send(host, route(id, "/remove"), {}))
}

export async function listRuns(host: HostConnection, id: string, signal?: AbortSignal) {
  const { runs } = await pluginCall<{ runs?: RunRow[] }>(host, route(id, "/runs"), { signal })
  return mustBe(runs).map(rowOf)
}

export async function readRun(host: HostConnection, runId: string, signal?: AbortSignal) {
  return runOf((await pluginCall<{ run: Run }>(host, runRoute(runId), { signal })).run)
}

/** One step of a run with its whole result, where the run came with only the start of it. */
export async function readRunStep(host: HostConnection, runId: string, seq: number) {
  const { step } = await pluginCall<{ step?: RunStep }>(host, runRoute(runId, `/steps/${seq}`), {
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  return stepOf(mustBe(step))
}

export async function readTools(host: HostConnection): Promise<Catalogue> {
  const catalogue = await pluginCall<Catalogue>(host, "/automations/tools", {
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  mustBe(catalogue.bots)
  return catalogue
}

/** Has the host connect one server, and answers its tools. */
export async function readServerTools(host: HostConnection, bot: string, server: string) {
  const answer = await send<{ group?: ToolGroup }>(
    host,
    "/automations/tools/read",
    { bot, server },
    { timeout: MCP_TOOLS_MS },
  )
  return mustBe(answer.group)
}
