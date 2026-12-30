import { prLook } from "@/components/chat/pr-look"
import { ItemRow } from "@/components/item-list"
import { PickRow } from "@/components/pick-row"
import type { PullRequestRef } from "@/lib/db"
import { openExternal } from "@/lib/native"
import { cn } from "@/lib/utils"

/**
 * A pull request as a row the two lists that carry one draw: the state's disc as its mark, the title,
 * then the state word, the number and the repo on the muted line. On a project's Pull requests tab
 * it is the app's list row — the same `ItemRow` a Code session wears, with its 40px disc, its 20px
 * glyph and no chevron — because a list of pull requests is a line of the screen; the row still goes
 * to GitHub when pressed, and says so in its name even though it points nowhere itself. In a chat's
 * Outputs drawer it is a pick — it goes somewhere rather than choosing, so it keeps the 32px mark
 * and the chevron and no tick.
 */
export function PrRow({
  pr,
  density = "pick",
}: {
  pr: PullRequestRef
  density?: "pick" | "list"
}) {
  const look = prLook(pr)
  const Icon = look.icon
  const title = pr.title || `#${pr.number}`
  const label = `Pull request ${pr.number} in ${pr.repo}, ${look.label}`
  const open = () => pr.url && openExternal(pr.url)
  const line = (
    <>
      <span className={look.text}>{look.label[0].toUpperCase() + look.label.slice(1)}</span>
      {` · #${pr.number} · ${pr.repo}`}
    </>
  )
  if (density === "list")
    return (
      <li>
        <ItemRow
          icon={<Icon className={cn(look.spin && "motion-safe:animate-spin")} />}
          tone={look.tone}
          title={title}
          line={line}
          label={label}
          disabled={!pr.url}
          onOpen={open}
        />
      </li>
    )
  return (
    <PickRow
      leading={
        <span className={cn("flex size-8 items-center justify-center rounded-xl", look.className)}>
          <Icon className={cn("size-4", look.spin && "motion-safe:animate-spin")} />
        </span>
      }
      title={<span className="truncate font-medium">{title}</span>}
      line={line}
      label={label}
      disabled={!pr.url}
      onPick={open}
    />
  )
}
