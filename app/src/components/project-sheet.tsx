/**
 * The pop-up a start screen picks its mode in: **Chat** at the top, which starts a thread, then the
 * chosen bot's projects, one of which starts a coding session in it.
 *
 * It is a pick list, not the Projects screen in a sheet: a row a pop-up offers is a `PickRow`, and a
 * project that cannot start a session says why and takes no press. The pill that opens it is passed as
 * `anchor`, so the surface gives a phone and a tablet the sheet and a laptop the menu beside that pill
 * (ADR 0145, ADR 0237) — the same surface the bot pill beside it opens.
 *
 * The search is the list's own rule, as every pick's is: it stands over a list long enough to look
 * something up in, and a handful of projects opens on the rows (ADR 0142's pick list).
 */
import { useEffect, useMemo, useState, type RefObject } from "react"
import { FolderGit2Icon, FolderIcon, MessageCircleIcon, PlusIcon } from "lucide-react"

import { PickGroup, PickRow } from "@/components/pick-row"
import { PickSurface } from "@/components/pick-surface"
import { SearchField } from "@/components/search-field"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { botName } from "@/lib/bot-name"
import { startBlocked } from "@/lib/code"
import { serverConfig } from "@/lib/connection"
import type { Profile } from "@/lib/db"
import { filterByFuzzy } from "@/lib/fuzzy"
import { useChanges } from "@/lib/live"
import { projectKey, reposOf } from "@/lib/project-list"
import { cloneLine, readProjects, useProjects } from "@/lib/projects"
import { quietly } from "@/lib/report"

export function ProjectSheet({
  open,
  onOpenChange,
  anchor,
  bot,
  chosen,
  onPick,
  onClear,
  onNewProject,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The pill the pop-up opens from: from 1024px it is a menu beside it, not a drawer. */
  anchor?: RefObject<HTMLElement | null>
  /** Whose projects the sheet lists: the bot the session would start on. */
  bot: Profile
  /** The project key the pill holds, so the row it holds reads as picked. */
  chosen?: string
  onPick: (key: string) => void
  /** Clear the project and start a chat instead. Left out where the screen can only start sessions. */
  onClear?: () => void
  /** New project, for a bot that has none: the Projects list is where one is made. */
  onNewProject: () => void
}) {
  return (
    <PickSurface
      open={open}
      onOpenChange={onOpenChange}
      anchor={anchor}
      title="Start with"
      data={{ "data-project-sheet": "" }}
    >
      {/*
        The list is a visit's own: it mounts with the pop-up, so its search starts empty and its
        read is made as the pop-up opens rather than when the screen does.
      */}
      <Picks
        bot={bot}
        chosen={chosen}
        onPick={onPick}
        onClear={onClear}
        onNewProject={onNewProject}
      />
    </PickSurface>
  )
}

function Picks({
  bot,
  chosen,
  onPick,
  onClear,
  onNewProject,
}: {
  bot: Profile
  chosen?: string
  onPick: (key: string) => void
  onClear?: () => void
  onNewProject: () => void
}) {
  const { baseUrl, apiKey } = serverConfig(bot)
  const server = { baseUrl, apiKey }
  const projects = useProjects(server)
  // Only this host's changes: the picker lists one bot's projects, so another server's news is no
  // reason to read this one again.
  const changes = useChanges("projects", server)
  const [query, setQuery] = useState("")

  const refresh = () => void readProjects(server).catch(quietly("Reading projects"))

  // Filled as the pop-up opens, and again when the bot's host says a project moved. A host that
  // answers nothing leaves the sheet saying so rather than drawing a list it never read.
  useEffect(() => {
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a fresh read per open, host and change
  }, [baseUrl, apiKey, changes])

  // Alphabetical, the picker's own order: a pin is the Projects list's, and this sheet has no bands. One
  // bot's list has nothing to fold, and the rows are rebuilt only
  // when the list or the bot moves — not on every keystroke in the search above.
  const listed = useMemo(
    () =>
      [...(projects ?? [])]
        .filter((project) => !project.archived)
        .map((project) => ({
          key: projectKey({ baseUrl, apiKey }, project.id),
          project,
        }))
        .sort((a, b) => a.project.name.localeCompare(b.project.name)),
    [projects, baseUrl, apiKey],
  )
  // The search reads what the row draws, which is the project's name: its description left the row
  // with the repository line, and a word only the description holds would list a project with nothing
  // on screen saying why.
  const shown = filterByFuzzy(listed, query, (row) => [row.project.name])
  // One rule for every pick's search: a list long enough to look something up in carries the field,
  // and the chat row counts among the rows.
  const searchable = listed.length + (onClear ? 1 : 0) > 6

  return (
    <div className="flex min-h-0 flex-col gap-3">
      {searchable && <SearchField value={query} onChange={setQuery} label="Search projects" />}
      {projects === undefined ? (
        <p className="flex items-center gap-2 px-1 py-2 text-sm text-muted-foreground">
          <Spinner className="size-4" /> Reading projects…
        </p>
      ) : (
        <div data-slot="project-picks" className="flex min-h-0 flex-col gap-3 overflow-y-auto">
          <PickGroup mode="choose" label="Start with">
            {onClear && (
              <PickRow
                leading={<MessageCircleIcon />}
                title="Chat"
                selected={!chosen}
                onPick={onClear}
                data={{ "data-slot": "pick-chat" }}
              />
            )}
            {shown.map(({ key, project }) => {
              // A project still cloning or one whose clone failed is drawn as the Projects list draws
              // it and takes no press; a ready one that can't start a session says why.
              const blocked = project.status === "ready" ? startBlocked(project) : undefined
              const repos = reposOf(project)
              // Every row is one line — the project's name. A row that takes no press carries why
              // behind the info mark at its end: a clone still going or one that failed, or a ready
              // project with nowhere to work.
              const reason =
                project.status !== "ready" ? (project.error ?? cloneLine(project)) : blocked
              return (
                <PickRow
                  key={key}
                  leading={repos.git ? <FolderGit2Icon /> : <FolderIcon />}
                  title={project.name}
                  selected={key === chosen}
                  reason={reason}
                  disabled={Boolean(reason)}
                  onPick={() => onPick(key)}
                />
              )
            })}
          </PickGroup>
          {listed.length === 0 ? (
            <div className="flex flex-col items-start gap-3 px-1 py-2">
              <p className="text-sm text-muted-foreground">
                No projects on {botName(bot)}.
              </p>
              <Button variant="outline" className="h-11 rounded-full" onClick={onNewProject}>
                <PlusIcon /> New project
              </Button>
            </div>
          ) : (
            shown.length === 0 && (
              <p className="px-1 py-2 text-sm text-muted-foreground">No projects match.</p>
            )
          )}
        </div>
      )}
    </div>
  )
}
