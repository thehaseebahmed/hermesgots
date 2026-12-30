/**
 * What a start screen holds before its first send: the bot it would start on, the project a session
 * would start in, the repositories still chosen, and the mode its first turn would run. Nothing is
 * written until the press, so a reader who only looked at the screen leaves no draft session behind
 * (ADR 0186, ADR 0214).
 *
 * One hook for both surfaces — a chat with no project, and a session in one — because the only thing
 * that tells them apart is the project, and two copies of this had already drifted: one opened on the
 * account's remembered project and the other could not name one at all.
 */
import { useLiveQuery } from "dexie-react-hooks"
import { useEffect, useMemo, useState } from "react"

import { projectHost, projectIdOf, startBlocked } from "@/lib/code"
import { rememberedProject, reposFor } from "@/lib/code-choice"
import { rememberStart, useChoices } from "@/lib/code-choice-store"
import { connectionKey, serverConfig } from "@/lib/connection"
import {
  DEFAULT_MODE,
  getOpeningBot,
  setActiveProfile,
  type ModelChoice,
  type Profile,
  type SessionMode,
} from "@/lib/db"
import { chosenOf, storedPick } from "@/lib/model-pick"
import { projectKey } from "@/lib/project-list"
import { readProjects, useProjects } from "@/lib/projects"
import { quietly } from "@/lib/report"
import { beginChat, beginSession } from "@/lib/threads"
import { tell } from "@/lib/tell"
import { useBotOptions } from "@/lib/use-bot-options"
import { useRefusal } from "@/lib/use-refusal"
import { useStartSend } from "@/lib/use-start-send"
import { projectRepos, repoKey, type RepoRef } from "@/lib/workspace"

/**
 * Where a start screen opens its project: `chat` is no project at all — the app's default — and
 * `remembered` is the project the account last started a session in, which the old New session
 * screen opened on.
 */
export type OpenOn = "chat" | "remembered"

export function useSessionStart({
  carried,
  bot: carriedBotId,
  openOn = "chat",
}: {
  /** A project key the address or a chip named, which wins over `openOn` where it can be started. */
  carried?: string
  /**
   * The bot the carried project was opened for — the bot whose screen handed it over. Honoured only
   * where it still serves that project's host, since a key names a host and two bots can share one.
   */
  bot?: string
  openOn?: OpenOn
} = {}) {
  const bots = useBotOptions()
  // `getOpeningBot` reads the stored bot and falls back to the first one the picker lists; wrapped in
  // an object so a device with no enabled bot answers, rather than waiting for a read that will never
  // be anything but `undefined`.
  const opening = useLiveQuery(async () => ({ bot: await getOpeningBot() }), [])
  const [picked, setPicked] = useState<string>()
  const [mode, setMode] = useState<SessionMode>(DEFAULT_MODE)
  // The project, as the reader decided it: undefined before they have, a key once they pick one, and
  // null once they clear it. A key names its host as well as its id, so a switch between two bots on
  // one server keeps it.
  const [chosenKey, setChosenKey] = useState<string | null>()
  // The model pill's pick has no record to be written to yet: it is held here and rides into the
  // session the first send makes, as a new chat's does.
  const [modelChoice, setModelChoice] = useState<ModelChoice>()
  // The repositories still chosen, by folder path, and the project they were chosen for: a record
  // naming another project is a first visit to this one, so the list opens with every repository
  // chosen without a render of the previous project's choice.
  const [selection, setSelection] = useState<{ project?: string; paths: string[] }>()

  // A project a chip or an address named opens the screen on it, where a bot on that connection can
  // start one. It is the reader's stated intent and beats anything the account remembers. A screen
  // that names the bot it was opened for is answered with that bot, where that bot still serves the
  // project's host — otherwise with the first bot that does, as a chip alone always was.
  const carriedBot = carried
    ? (bots?.find((one) => one.id === carriedBotId && connectionKey(one) === projectHost(carried)) ??
      bots?.find((one) => connectionKey(one) === projectHost(carried)))
    : undefined
  const bot =
    bots?.find((one) => one.id === (picked ?? carriedBot?.id ?? opening?.bot?.id)) ?? bots?.[0]
  // The bot's server as one value, so the read below is made once per bot rather than once per
  // render: `readProjects` tells every screen that reads the list, which renders this one again.
  const server = useMemo(() => (bot ? serverConfig(bot) : undefined), [bot])
  // The connection the read is for. The bot's row is a new object whenever the profile table
  // re-emits, while the host it names has not moved — one read per host, not one per emission.
  const serverKey = server ? connectionKey(server) : ""
  // The list the pick comes from: a subscription, so the picker fills as a host answers.
  const projects = useProjects(server)
  // The choice the account remembers, read live so one the `code` document brings in opens this
  // screen too: the bot's last started project, and that project's last set of repositories.
  const choices = useChoices()
  // The project the screen opens on where the reader named none: the account's remembered one, when
  // the screen asked for it and the bot still has it and can start a session.
  const lastProject = bot
    ? rememberedProject(choices ?? [], bot.id, (id) => {
        const one = projects?.find((project) => project.id === id)
        return one ? startBlocked(one) === undefined : false
      })
    : undefined
  const carriedUsable =
    carriedBot && carried && projects
      ? projects.find(
          (one) => projectKey(carriedBot, one.id) === carried && startBlocked(one) === undefined,
        )
      : undefined
  const openingKey = carriedUsable
    ? carried
    : openOn === "remembered" && bot && lastProject
      ? projectKey(bot, lastProject)
      : undefined
  const project = chosenKey === undefined ? openingKey : (chosenKey ?? undefined)
  const chosen = project && projects ? projects.find((one) => one.id === projectIdOf(project)) : undefined
  // The project's repositories, and the ones this visit opens on: the remembered set narrowed to
  // what the project has now, every one where nothing usable is remembered, and the reader's own
  // taps once they have made one for this project. A switch between two bots on one server (the same
  // project key) keeps what the reader chose.
  const repos: RepoRef[] = chosen ? projectRepos(chosen) : []
  const paths = repos.map(repoKey)
  const wanted =
    project && bot ? reposFor(choices ?? [], bot.id, projectIdOf(project), paths) : paths
  const selected = project && selection?.project === project ? selection.paths : wanted
  // The bot's list as the screen opens, since a phone opening straight here has no Code list beside
  // it to have read them: the remembered project is one of these, and nothing opens until they land.
  useEffect(() => {
    if (!server) return
    void readProjects(server).catch(quietly("Reading projects"))
    // The connection is what the read is for: the bot's row is a new object whenever the profile
    // table re-emits, and one read per emission is what this avoids.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `server` is read through its key
  }, [serverKey])
  // The session's start is a write, and a refused one says the host's own words above the composer,
  // where the control that made it stands. Its subject is the bot, so a switch carries none of what
  // was said about the one before it.
  const refusal = useRefusal(bot?.id)
  // The first send of a surface with no record yet: the shared guard and handover of a new chat's,
  // with this screen's own record — the project, the chosen folders, the mode — made on the press.
  // The hook is called here, above the returns, so its own hooks run in the same order every render;
  // its body reads the choices the render settles below, which is what a press sees.
  const start = useStartSend(async () => {
    // No project is a chat: the one screen starts either, and the project is the whole of what tells
    // them apart (ADR 0237).
    if (!chosen) return beginChat(bot!.id, { modelChoice: chosenOf(modelChoice) })
    const session = await beginSession(bot!.id, {
      projectId: chosen!.id,
      startRepos: selected,
      // The pick, not the mode a bot without the plugin shows in its place: the fallback is a fact
      // of the screen, and a session recorded as Accept edits could never open in Auto again.
      mode,
      modelChoice: chosenOf(modelChoice),
    })
    // What a start remembers, not what a tap picked: the next visit opens here, in these. Nothing
    // waits on it — a deployment that doesn't know the `code` document yet notes the refusal, and
    // the send goes on.
    void rememberStart(bot!.id, chosen!.id, selected).catch(quietly("Remembering the start"))
    return session
  })
  const pickBot = (next: Profile) => {
    setPicked(next.id)
    // Two bots on one server share their projects, so the key stands across a switch between them —
    // whether the reader pressed it or the screen opened on it. Another server is another list: the
    // screen falls back to that bot's own remembered project, and to nothing when it has none.
    const current = chosenKey === undefined ? openingKey : chosenKey
    setChosenKey(current && projectHost(current) === connectionKey(next) ? current : undefined)
    setSelection(undefined)
    void setActiveProfile(next.id).catch(quietly("Choosing a bot"))
  }
  /** Pick a project, or clear it with `undefined` to go back to starting a chat. */
  const chooseProject = (key?: string) => {
    setChosenKey(key ?? null)
    setSelection(undefined)
  }
  const toggle = (path: string) => {
    if (!project) return
    const next = selected.includes(path)
      ? selected.filter((one) => one !== path)
      : [...selected, path]
    setSelection({ project, paths: next })
    // The list can be switched empty, and a session started in nothing is no session: the field says
    // so once, in passing, and Send stays shut until a repository is back.
    if (!next.length) tell.note("Select a repository to start a session.")
  }
  return {
    bots,
    bot,
    opening,
    server,
    projects,
    project,
    chosen,
    repos,
    paths,
    selected,
    mode,
    setMode,
    modelChoice,
    chooseModel: (choice: ModelChoice | undefined) => setModelChoice(storedPick(choice)),
    pickBot,
    chooseProject,
    toggle,
    start,
    refusal,
  }
}
