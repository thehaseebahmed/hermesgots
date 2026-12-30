/**
 * The Projects list's row, drawn wherever a project is listed: the Projects screen's own list, and
 * the sheet a Code session picks its project in. A project still cloning says how far it has got and
 * offers its cancel; one whose clone failed says why; a ready one names its repositories and opens
 * its page, or, where the list is picking rather than opening, is the pick itself.
 */
import { useState } from "react"
import { FolderGit2Icon, FolderIcon, XIcon } from "lucide-react"

import { ItemRow, rowLine } from "@/components/item-list"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { deleteProject } from "@/lib/hermes"
import type { FeaturePane } from "@/lib/pane"
import { reposOf, type ProjectRow } from "@/lib/project-list"
import { CLONE_FAILED, cloneLine } from "@/lib/projects"
import { tell } from "@/lib/tell"

// A project's row and its order are the pure rule's (`lib/project-list.ts`), which the list's own
// search and the sheet that picks a project both read; re-exported here for the sheet's import.
export type { ProjectRow } from "@/lib/project-list"
export { orderProjects } from "@/lib/project-list"

function CloneItem({
  row,
  pane,
  picked,
  onChanged,
  onOpen,
  locked,
}: {
  row: ProjectRow
  pane?: FeaturePane
  /** The caller's own say that this row is the picked one, which wins over the pane's selection. */
  picked?: boolean
  onChanged: () => void
  onOpen?: () => void
  /** A list that only picks: the row takes no press, and offers no way to a project's page. */
  locked?: boolean
}) {
  const { profile, project } = row
  const [busy, setBusy] = useState(false)
  const failed = project.status === "failed"
  const cancel = async () => {
    setBusy(true)
    try {
      await deleteProject(profile, project.id)
    } catch (reason) {
      tell.error(reason instanceof Error ? reason.message : "Couldn't update the project.")
    }
    setBusy(false)
    onChanged()
  }
  if (failed) {
    const key = `${profile.id}/${project.id}`
    // A failed project has a page to read but nothing to start, so a picking list gives it no press.
    const link = { to: `/projects/${key}`, replace: Boolean(pane?.open), state: { project } }
    return (
      <ItemRow
        icon={<FolderGit2Icon />}
        tone="warning"
        botId={profile.botId}
        title={project.name}
        warn
        line={<span className="truncate">{project.error ?? CLONE_FAILED}</span>}
        selected={picked ?? pane?.selected === key}
        disabled={locked}
        link={onOpen || locked ? undefined : link}
      />
    )
  }
  return (
    <div className="flex items-center gap-1">
      <div className="min-w-0 flex-1">
        <ItemRow
          icon={<Spinner />}
          tone="muted"
          botId={profile.botId}
          title={project.name}
          line={<span className="truncate">{cloneLine(project)}</span>}
          disabled={locked}
        />
      </div>
      <Button
        variant="ghost"
        size="icon-lg"
        className="size-11 rounded-full"
        disabled={busy}
        onClick={() => void cancel()}
        aria-label={`Cancel ${project.name}`}
      >
        <XIcon />
      </Button>
    </div>
  )
}

export function ProjectItem({
  row,
  pane,
  picked,
  onChanged,
  onOpen,
  blocked,
  picking,
}: {
  row: ProjectRow
  pane?: FeaturePane
  /**
   * The caller's own say that this row is the picked one — a sheet holding a project key, which is
   * not the route key the pane selects by — and it wins over `pane.selected`.
   */
  picked?: boolean
  onChanged: () => void
  /** The press a picking list makes, in place of the walk to the project's page. */
  onOpen?: () => void
  /** Why this project can't start a session here: its line says so, and it takes no press. */
  blocked?: string
  /** A list that only picks gives no way to a project's page, so a row it can't pick takes no press. */
  picking?: boolean
}) {
  const { profile, project } = row
  if (project.status !== "ready")
    return (
      <CloneItem
        row={row}
        pane={pane}
        picked={picked}
        onChanged={onChanged}
        onOpen={onOpen}
        locked={picking}
      />
    )
  const repos = reposOf(project)
  // One line, never two: what the project says about itself, else the repositories it holds.
  const line = project.description?.trim() || repos.names
  const key = `${profile.id}/${project.id}`
  const link = { to: `/projects/${key}`, replace: Boolean(pane?.open), state: { project } }
  return (
    <ItemRow
      icon={repos.git ? <FolderGit2Icon /> : <FolderIcon />}
      tone="muted"
      botId={profile.botId}
      title={project.name}
      line={
        blocked ? (
          <span className="truncate">{blocked}</span>
        ) : (
          rowLine(line)
        )
      }
      warn={Boolean(blocked)}
      pinned={Boolean(project.pinnedAt)}
      selected={picked ?? pane?.selected === key}
      disabled={Boolean(blocked)}
      link={onOpen || blocked ? undefined : link}
      onOpen={blocked ? undefined : onOpen}
    />
  )
}
