import type { ReactNode } from "react"

import { Caption, Group } from "@/components/settings-chrome"
import { botGroups } from "@/lib/bot-groups"
import type { Profile } from "@/lib/db"

/**
 * Bots as a settings page lists them: one card of rows per host, captioned by the host where two hosts
 * serve them (ADR 0249's rule, ADR 0258), so a page of many bots never needs a host on a row. One host
 * draws no caption, so a device with one host reads the page it always did.
 */
export function BotHostGroups<T extends Profile>({
  bots,
  row,
  caption,
}: {
  bots: readonly T[]
  row: (bot: T) => ReactNode
  /**
   * How a host is captioned; a settings page's `Caption` where it is left out. A sheet draws its own,
   * since its gutter is the sheet's rather than a page's (the room's seat picker).
   */
  caption?: (label: string) => ReactNode
}) {
  return (
    <>
      {botGroups(bots).map((group) => (
        <section key={group.key || "none"} data-slot="bot-host" className="flex flex-col gap-2">
          {group.label && (caption ? caption(group.label) : <Caption>{group.label}</Caption>)}
          <Group>{group.bots.map(row)}</Group>
        </section>
      ))}
    </>
  )
}
