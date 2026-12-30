/**
 * A bot's research missions on its host: the plugin's `research` routes (`plugin/research.py`). The
 * host runs every step with the app closed; the app starts a mission, answers its brief and its
 * outline, and reads it back. Every answer is read by `lib/research-plan.ts`.
 */
import { WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { readAnswer } from "@/lib/host-answers"
import {
  missionsOf,
  oneMission,
  type Choice,
  type Format,
  type HostType,
} from "@/lib/research-plan"
import { goneIsDone, listRoutes, mustBe, pluginCall, type HostConnection } from "@/lib/plugin-info"

/** The features each part of Research needs from the host's `/info`. */
export const RESEARCH_FEATURES = {
  research: "research",
  /** Missed something? on a Learn mission. */
  followup: "research_followup",
  /** Rewrite with another model. */
  rewrite: "research_rewrite",
} as const

const path = listRoutes("research")

export async function listMissions(host: HostConnection, signal?: AbortSignal) {
  const { value } = await readAnswer(host.baseUrl, "research", "list", async () =>
    missionsOf(await pluginCall(host, path(), { signal })),
  )
  return value
}

/** One mission with its ledger, its answer in every format made, and its versions. */
export async function readMission(host: HostConnection, id: string, signal?: AbortSignal) {
  const { value } = await readAnswer(host.baseUrl, "research", id, async () =>
    mustBe(oneMission(await pluginCall(host, path(id), { signal }))),
  )
  return value
}

/** Starts a mission from what the person asked; the host drafts its brief. */
export async function startMission(host: HostConnection, input: string, type: HostType) {
  return mustBe(
    oneMission(
      await pluginCall(host, path(), {
        body: { input, type },
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      }),
    ),
  )
}

export type Action =
  "brief" | "edit" | "start" | "formats" | "followup" | "rewrite" | "retry" | "remove" | "points"

/** One step on a mission, with the body its route takes; answers the mission as it now stands. */
export async function act(
  host: HostConnection,
  id: string,
  action: Action,
  body: Record<string, unknown> = {},
) {
  return mustBe(
    oneMission(
      await pluginCall(host, path(id, `/${action}`), {
        body,
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      }),
    ),
  )
}

/** Makes another format of a delivered Learn mission. */
export const makeFormat = (host: HostConnection, id: string, format: Format) =>
  act(host, id, "formats", { format })

/** Adds up to three questions to a delivered Learn mission. */
export const askMore = (host: HostConnection, id: string, questions: string[]) =>
  act(host, id, "followup", { questions })

/**
 * Writes a delivered Learn mission again from the same sources; no choice means the bot's own model.
 * The provider goes only to a host that lets Gots pick one, since any other refuses the request.
 */
export const rewrite = (host: HostConnection, id: string, choice?: Choice, withProvider = false) =>
  act(
    host,
    id,
    "rewrite",
    choice ? { model: choice.model, ...(withProvider ? { provider: choice.provider } : {}) } : {},
  )

/** Deletes a mission with everything it read. One already gone counts as done. */
export const removeMission = (host: HostConnection, id: string) =>
  goneIsDone(() =>
    pluginCall(host, path(id, "/remove"), {
      body: {},
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    }),
  )
