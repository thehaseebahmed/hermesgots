import { useEffect, useSyncExternalStore } from "react"
import { useLiveQuery } from "dexie-react-hooks"

import { connectionKey } from "@/lib/connection"
import { listEnabledProfiles, listReachableProfiles, type Profile } from "@/lib/db"
import { equal } from "@/lib/equal"
import { usePluginAnswersByServer } from "@/lib/features"
import { cachedHost, keepHost } from "@/lib/host-cache"
import { listProjects, type HermesConfig, type HermesProject } from "@/lib/hermes"
import { quietly } from "@/lib/report"
import { createSignal } from "@/lib/store"

/**
 * Each server's Hermes Projects as last read, shared by the Code screen, a project and a session
 * that hasn't started, so they show the same list, and a read already on its way is joined rather
 * than sent again. A screen that opens reads what this device kept first, so the list lands before
 * any host answers (G4).
 */
let lists = new Map<string, HermesProject[]>()
const reading = new Map<string, Promise<HermesProject[]>>()
const { subscribe, notify } = createSignal()

const PROJECTS_ROUTE = "projects"

export function projectsCacheKey(server: { baseUrl: string; apiKey: string }) {
  return `${connectionKey(server)}\n${PROJECTS_ROUTE}`
}

/**
 * Keeps a host's whole answer for the next open — this device's copy, never synced (ADR 0132) — and
 * writes nothing when it is what is already held: the list reads on a beat, and a row rewritten
 * every time is a write no open needed.
 */
async function keepProjects(server: HermesConfig, projects: HermesProject[]) {
  const held = await cachedHost<HermesProject[]>(server, PROJECTS_ROUTE)
  if (equal(held, projects)) return
  await keepHost(server, PROJECTS_ROUTE, projects)
}

function cachedProjects(server: HermesConfig) {
  return cachedHost<HermesProject[]>(server, PROJECTS_ROUTE)
}

/**
 * Reads the server's projects now and shares the answer. A read already on its way is joined, since
 * two screens opening together ask a host once; `fresh` is the read a change asks for, which must not
 * be answered by one sent before it — it starts its own and takes the key, so a read asked after it
 * joins the new one rather than the old.
 */
export function readProjects(server: HermesConfig, fresh = false): Promise<HermesProject[]> {
  const key = connectionKey(server)
  const joined = fresh ? undefined : reading.get(key)
  if (joined) return joined
  const asked = listProjects(server)
    .then(async (projects) => {
      await keepProjects(server, projects)
      // A new map, so screens reading every server's list see the change — and only when the
      // answer moved, so a poll that found the same list draws nothing again.
      if (!equal(lists.get(key), projects)) {
        lists = new Map(lists).set(key, projects)
        notify()
      }
      return projects
    })
    .finally(() => {
      // Only this read's own entry: a fresh read asked while it was on its way holds the key now.
      if (reading.get(key) === asked) reading.delete(key)
    })
  reading.set(key, asked)
  return asked
}

/**
 * Reads every connection's projects at once, for a screen drawing the shared store. A host that
 * doesn't answer is swallowed rather than failing the others, and the list it kept stays on screen.
 * `fresh` starts a read even where one is on its way: what a change asks for when it hands back.
 */
export function syncProjects(servers: HermesConfig[], fresh = false) {
  return Promise.all(
    servers.map((server) => readProjects(server, fresh).catch(quietly("Reading projects"))),
  )
}

/**
 * A connection the host answered while its copy was being read is left as the host said it, since an
 * older copy must never stand over a live answer: the connections asked, and the copies written, are
 * each checked against the store once the read of them is over.
 */
async function hydrate(servers: HermesConfig[]) {
  const missing = servers.filter((server) => !lists.has(connectionKey(server)))
  if (!missing.length) return
  const answers = await Promise.all(
    missing.map(async (server) => ({ server, held: await cachedProjects(server) })),
  )
  const found = answers.filter(
    (one): one is { server: HermesConfig; held: HermesProject[] } =>
      Boolean(one.held) && !lists.has(connectionKey(one.server)),
  )
  if (!found.length) return
  const next = new Map(lists)
  for (const { server, held } of found) next.set(connectionKey(server), held)
  lists = next
  notify()
}

/**
 * Drops every connection this device's enabled bots no longer name. The store never forgets a key by
 * itself, and `deleteProfile` has already taken the kept copy, so a bot re-added on the same
 * connection would otherwise open on the list it left behind while the host's answer was still out.
 *
 * The profiles are read rather than the screen's servers: a screen that has not answered yet names
 * none, and composing with nothing must not empty a store its own bots still hold.
 */
async function forgetDeparted() {
  const named = new Set((await listEnabledProfiles()).map((profile) => connectionKey(profile)))
  const kept = new Map(lists)
  for (const key of kept.keys()) if (!named.has(key)) kept.delete(key)
  if (kept.size === lists.size) return
  lists = kept
  notify()
}

/** Fills the store from what this device kept, once per connection, and answers every list. */
export function useProjectsCopy(servers: HermesConfig[]) {
  const keys = servers.map((server) => connectionKey(server)).join("\n")
  useEffect(() => {
    // Hydrated first: what this composition names is kept, and only what it does not name goes.
    void hydrate(servers).then(forgetDeparted)
    // The connections, not the array a screen happened to build them in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys])
  return useAllProjects()
}

/** The server's projects as last read, or undefined before the first answer. */
export function useProjects(server: HermesConfig | undefined) {
  const key = server ? connectionKey(server) : ""
  // A project's page opened cold from a notification draws the kept project before its own read.
  useEffect(() => {
    if (!server) return
    void hydrate([server])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return useSyncExternalStore(subscribe, () => (key ? lists.get(key) : undefined))
}

/** Every server's projects as last read, by `connectionKey`. */
export function useAllProjects() {
  return useSyncExternalStore(subscribe, () => lists)
}

/** A project the host is still making: its first clone, or a repo being added or taken away. */
export function makingProject(project: HermesProject) {
  return (
    project.status === "cloning" ||
    project.folders.some((folder) => folder.status === "cloning" || folder.status === "removing")
  )
}

/** How far a project that isn't whole has got, as its row and its page both say it. */
export function cloneLine(project: HermesProject) {
  const total = project.folders.length
  if (!total) return "Creating…"
  const done = project.folders.filter((folder) => folder.status === "done").length
  return `Cloning ${Math.min(done + 1, total)} of ${total}`
}

/** What a failed clone says where the host gave no reason of its own. */
export const CLONE_FAILED = "Couldn't clone the project's repositories."

/**
 * The bots that can make a project, and whether the Hosts have answered yet: every enabled bot whose
 * Host's plugin advertises `projects` is what a screen offers to start a project with. The one place
 * this is asked, since Home's foot and the Projects list both ask it — and a second copy of the rule
 * would let the two disagree about a bot the sheet then cannot use.
 *
 * `answered` is the other half of the answer: a Host whose read is still out may yet name the feature,
 * so a screen waits on it rather than saying the Host cannot, and a Host that is away has said nothing
 * rather than "no" (`features.ts`).
 */
export function useProjectMakers(): { bots: Profile[]; answered: boolean } {
  const candidates = useLiveQuery(listReachableProfiles, []) ?? []
  const { features, answered } = usePluginAnswersByServer(candidates)
  const named = features("projects")
  return {
    bots: candidates.filter((bot) => named[connectionKey(bot)] === "yes"),
    answered: candidates.every((bot) => answered(connectionKey(bot))),
  }
}
