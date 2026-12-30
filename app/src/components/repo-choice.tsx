import { FolderGit2Icon } from "lucide-react"

import { cn } from "@/lib/utils"
import { repoKey, type RepoRef } from "@/lib/workspace"

/**
 * A session's repositories, one row each: its mark and its name, never the branch it works on or
 * starts from. A chosen row keeps the chip's grey and a row switched off takes the dashed outline
 * that says it is not in the session. Each pill is as wide as what it holds — a list of short
 * names is a column of short pills, not a stack of bars — and the column stands on its own centre
 * line, so pills of different widths line up down the middle rather than on the widest one's left
 * edge; only a name longer than the list's width is cut. Rows are presses only where the caller gives
 * `onToggle`, which switches one by its `repoKey`; without one the list is the same rows read.
 */
export function RepoChoice({
  repos,
  selected,
  onToggle,
  className,
}: {
  repos: RepoRef[]
  /** The repositories still chosen, by `repoKey`. */
  selected: readonly string[]
  /** Switches one repository on or off, where the choice is live. */
  onToggle?: (key: string) => void
  className?: string
}) {
  if (!repos.length) return null
  const chosen = new Set(selected)
  return (
    <ul
      aria-label="Repositories"
      className={cn("flex w-fit max-w-xs flex-col items-center gap-2", className)}
    >
      {repos.map((repo) => {
        const key = repoKey(repo)
        const on = chosen.has(key)
        return (
          <li
            key={key}
            className={cn(
              "flex min-h-11 w-fit max-w-full min-w-0 items-center rounded-full px-4 text-sm",
              on ? "bg-muted" : "border border-dashed text-muted-foreground",
            )}
          >
            {onToggle ? (
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onToggle(key)}
                className="flex w-full min-w-0 items-center rounded-full text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <FolderGit2Icon className="mr-2 size-4 shrink-0 opacity-70" aria-hidden />
                <span className="min-w-0 truncate">{repo.name}</span>
              </button>
            ) : (
              <span className="flex w-full min-w-0 items-center">
                <FolderGit2Icon className="mr-2 size-4 shrink-0 opacity-70" aria-hidden />
                <span className="min-w-0 truncate">{repo.name}</span>
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
