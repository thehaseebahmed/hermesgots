import { useMemo, useRef, useState, type ReactNode } from "react"
import { ChevronDownIcon } from "lucide-react"

import { PILL } from "@/components/chat/pill"
import { PickList, PickSurface, type PickOption } from "@/components/pick-surface"
import type { MenuSide } from "@/components/popup"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"

/** The id the row that picks nothing answers with: no option id can be this. */
const NONE = "\u0000none"

/**
 * A pick and the control that opens it, in one component: the pill above a composer, the full-width
 * box a form field holds, and the app's one pick surface under either — the bottom sheet a phone and
 * a tablet get, the menu beside the trigger from 1024px (ADR 0237). A picker is read for one row
 * someone is looking for rather than for the order the rows were added in, so the list is a
 * `PickList`: each row leads with a picture or an icon, and a list too long to read carries a search.
 *
 * `name` is what the control is called — the field's label, and the surface's title — and, with a
 * `value` in it, the words a screen reader hears: `Bot: Hermes`. A control holding nothing yet says
 * the words it reads — its `placeholder` where it has one (a log's *All bots*), its name otherwise
 * (New routine).
 *
 * The two shapes are the two places a pick stands: `pill` in a row of controls, and `field` in a
 * form, which takes the field's own border and its full width (New project's Bot, Meetings' bot). A
 * pick that can stand on no row at all — a log's *All bots* — says so with `clear`, one row above the
 * rest.
 */
export function PickMenu({
  name,
  title = name,
  variant = "pill",
  value,
  placeholder,
  leading,
  options,
  groups,
  selected,
  searchable,
  disabled,
  side,
  clear,
  loading,
  empty,
  data,
  id,
  initialOpen,
  onPick,
}: {
  /** What the control is called: the field's label, the surface's title, and half the spoken name. */
  name: string
  /** The surface's title where it differs from the control's name. */
  title?: string
  /** Where the pick stands: a pill in a row of controls, or the box a form field holds. */
  variant?: "pill" | "field"
  /** What the control reads: the picked row's label, or nothing where nothing is picked yet. */
  value?: string
  /** What an empty box says it is for, in a field that has picked nothing. */
  placeholder?: string
  /** What stands before the value: the bot's face, an icon. */
  leading?: ReactNode
  /** The rows, where they stand in one list. */
  options?: PickOption[]
  /** The same rows under headings, for a list that says what tells its rows apart (ADR 0258). */
  groups?: { label?: string; options: PickOption[] }[]
  /** The row that is picked, ticked in the list; the control's words are the caller's `value`. */
  selected?: string
  /** Whether the list carries a search; left out, it does once there are more than six rows. */
  searchable?: boolean
  /** Whether there is nothing to pick yet: the control stands shut, and says so. */
  disabled?: boolean
  /** Which side of the trigger the menu opens on; a control at a screen's foot opens upward. */
  side?: MenuSide
  /** A row above the rest that picks none of them, for a control that can stand on no row. */
  clear?: { label: string; onPick: () => void }
  /** Whether the list is still being read: the surface says so rather than drawing an empty list. */
  loading?: boolean
  /** What a list with no rows says. */
  empty?: ReactNode
  /** A `data-` attribute for a flow to read the surface by. */
  data?: Record<string, string>
  /** The trigger's own id, so a field's `<label>` points at the control that opens the list. */
  id?: string
  /** Whether the list is open when it is first drawn: a story's, since a screen opens it on a press. */
  initialOpen?: boolean
  onPick: (id: string) => void
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(Boolean(initialOpen))
  // One shape for the list whatever the caller handed over: the rows under no heading where they
  // stand in one list, and the row that picks nothing above them.
  const listed = useMemo(() => {
    const rows = groups ?? [{ options: options ?? [] }]
    // The row that picks nothing is the list's own, so a flow can read it by name whatever it says.
    return clear
      ? [{ options: [{ id: NONE, label: clear.label, data: { "data-pick-clear": "" } }] }, ...rows]
      : rows
  }, [groups, options, clear])
  const count = listed.reduce((total, group) => total + group.options.length, 0)
  const label = value ?? placeholder ?? name
  // What the control says, in the words a screen reader hears: whose the value is, or the words it
  // reads while it holds none.
  const spoken = value ? `${name}: ${value}` : label
  return (
    <>
      <Button
        ref={trigger}
        id={id}
        type="button"
        variant={variant === "pill" ? "secondary" : "outline"}
        disabled={disabled}
        className={cn(
          variant === "pill"
            ? cn(PILL, "pr-2.5 pl-2")
            : "h-11 w-full justify-start gap-2 rounded-4xl border-input bg-input/30 px-3 text-base font-normal",
        )}
        aria-label={spoken}
        // What the trigger opens, as every pop-up trigger in the app says it: a bare button would
        // announce nothing.
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        {leading}
        <span
          className={cn(
            "truncate",
            variant === "pill" ? "max-w-48" : "flex-1 text-left",
            !value && variant === "field" && "text-muted-foreground",
          )}
        >
          {label}
        </span>
        <ChevronDownIcon
          className={cn("text-muted-foreground", variant === "field" && "ml-auto")}
        />
      </Button>
      <PickSurface
        open={open}
        onOpenChange={setOpen}
        title={title}
        anchor={trigger}
        // A field's menu is the field's width, so the list lines up with the box it came out of.
        {...(variant === "field" ? { matchAnchor: true } : {})}
        {...(side ? { side } : {})}
        {...(data ? { data } : {})}
      >
        {loading ? (
          <p className="flex items-center gap-2 px-1 py-2 text-sm text-muted-foreground">
            <Spinner className="size-4" /> Reading…
          </p>
        ) : count === 0 ? (
          <p className="px-1 py-2 text-sm text-muted-foreground">
            {empty ?? "Nothing to pick yet."}
          </p>
        ) : (
          <PickList
            label={title}
            groups={listed}
            {...(searchable === undefined ? {} : { searchable })}
            {...(selected ? { selected } : {})}
            onPick={(id) => {
              setOpen(false)
              if (id === NONE) {
                clear?.onPick()
                return
              }
              onPick(id)
            }}
          />
        )}
      </PickSurface>
    </>
  )
}
