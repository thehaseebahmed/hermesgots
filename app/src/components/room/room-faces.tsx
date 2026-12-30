import { Bot } from "@/components/bot"
import { cn } from "@/lib/utils"

/** The cells a room's cluster fills at most: a 2×2 of 20px pictures, in the 40px a chat's disc takes. */
const CELLS = 4

/**
 * A room's mark, drawn as its members: their bots' pictures inside the box a chat's disc takes, and a
 * count for the members it could not show (ADR 0126).
 *
 * The box is the whole point. A chat's row stands a 40px disc in its mark's column, and a room's row
 * stands this instead, so the cluster fills that same 40px square — two pictures a line, four cells —
 * and every row in a list starts its words on one line rather than the rooms' starting further right.
 * It is also what lets a room's own bar wear the mark its row does.
 *
 * No disc backs it: the app draws bots as their art everywhere else, and a circle behind a character
 * that is not round would be a second shape to explain. The count takes the last cell rather than
 * standing outside the cluster, so the mark's width never grows with the roster.
 *
 * `label` is the members' names, and with it the cluster is one named picture rather than decoration:
 * a room's line says what was last said in it, so the names a screen reader used to hear there now
 * ride the mark, as a single `role="img"` and never a list of unlabelled images. Without a label it
 * stays hidden from a screen reader, which is what a bar that already names its roster under its title
 * needs.
 */
export function RoomFaces({
  shown,
  more,
  label,
  collapsed = false,
  className,
}: {
  /** The bots to draw, in the order the Host seats them. Only the first four are ever handed over. */
  shown: string[]
  /** How many members the row could not draw a picture for. */
  more: number
  /** The members' names, for the reader who cannot see the pictures: the cluster becomes one image. */
  label?: string
  /** A rail draws no room for a cluster: it shows the member a room is most likely to answer as. */
  collapsed?: boolean
  className?: string
}) {
  if (!shown.length && !more) return null
  if (collapsed) return <Bot id={shown[0]} className={cn("size-5", className)} />
  // Three pictures and the count where members are left over, and four pictures where they are not.
  const drawn = shown.slice(0, more > 0 ? CELLS - 1 : CELLS)
  const left = more + (shown.length - drawn.length)
  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      data-room-faces
      className={cn(
        "flex size-10 shrink-0 flex-wrap content-center items-center justify-center",
        className,
      )}
    >
      {drawn.map((id, at) => (
        <Bot key={`${id}-${at}`} id={id} className="size-5" />
      ))}
      {left > 0 && (
        <span
          data-room-faces-more
          className="flex size-5 items-center justify-center rounded-full bg-muted text-[10px] leading-none font-semibold text-muted-foreground tabular-nums"
        >
          +{left}
        </span>
      )}
    </span>
  )
}
