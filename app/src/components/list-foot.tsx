import { useEffect, useRef, useState, type ReactNode } from "react"
import { FolderKanbanIcon, MessageCircleIcon, PlusIcon, UsersIcon, XIcon } from "lucide-react"

import { FootSearch, FootSearchClose } from "@/components/foot-search"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { COLUMN } from "@/lib/layout"

/**
 * The field's own name, for the control that shows and hides it — and for the bar's field, which takes
 * the same name because only one of the two is ever in the tree (ADR 0145).
 */
export const CHATS_SEARCH_FIELD_ID = "chats-search"

/** The picks' own name, for the control that shows and hides them. */
const PICKS_ID = "new-picks"

/**
 * A pick's pill: one line of a thumb's height, the app's border and shadow. Only its own beat differs
 * from another's, so the line is written once and each pill wears `t-stagger-line` beside it.
 */
const PILL = cn(
  "t-stagger-line inline-flex h-11 items-center gap-2 rounded-full border border-border",
  "bg-background px-4 text-sm font-medium whitespace-nowrap shadow-lg outline-none",
  "hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
)

/**
 * The bar a list keeps at the foot of its scroll (see GLOSSARY: foot): the search at the left, where a
 * thumb reaches without crossing the list, and the one button the screen spends at the right. It keeps
 * its place in the flow (`sticky`, not `fixed`), so the last row ends above it and is reachable rather
 * than hidden behind it.
 *
 * **The search is the foot's, at every width.** The circle becomes a field as tall as the button
 * beside it, in the same row, so nothing above the foot moves when it opens, and its ways out are
 * Escape and the muted X the button wears while the field is up — a press outside does not close it,
 * because the reader is typing in it. A foot that starts nothing has no button to wear that X, so the
 * field is given a close circle of its own beside it (`FootSearchClose`, which the Skills tab draws
 * too): a search is never trapped with only a key to leave it by. The surface itself is
 * `FootSearch`'s, which the Skills tab wears too; what is here is the button that closes it and what
 * the words narrow, both the screen's.
 *
 * **The button at the right is the pick itself** (ADR 0141): a `+` while it is closed, an X while its
 * actions stand above it as pills — one line each, New chat nearest the thumb, New room above it where
 * the Host advertises one, and New project at the top where the list's screen offers one — and the
 * muted X while the search holds the foot. The pills stay
 * mounted and inert while closed, so the rise and its quiet fade both play (transitions-dev's texts
 * reveal); they hang above the button rather than in the foot's box, so an open cluster never resizes
 * the bar under the reader's thumb. Pressing the button, pressing anywhere else, or Escape closes the
 * picks, and every way out returns the focus to the button.
 *
 * The foot owns its own controls — their refs, what each opens, and where the focus goes when
 * something closes — so the screen it sits on is the list and the rows, not the bar's machinery.
 */
export function ListFoot({
  canMakeRoom,
  searchable,
  query,
  onQueryChange,
  onNewChat,
  onNewRoom,
  onNewProject,
  newPicker,
  onNew,
  newLabel = "New",
  searchLabel = "Search chats",
  searchOpen,
  onSearchOpenChange,
}: {
  canMakeRoom?: boolean
  /** Whether the search is this bar's to offer: from the laptop width up the bar's own field holds it. */
  searchable: boolean
  /** The words the list is narrowed by. The foot holds whether its field is up; the screen holds what
   * the field asked for, since the rows are the screen's. */
  query: string
  onQueryChange: (query: string) => void
  onNewChat?: () => void
  /** New room, where the Host can make one: the room screen picks its bots on its own seats. */
  onNewRoom?: () => void
  /**
   * The foot's third pick, above New room where a screen offers one: Home starts a project from its
   * tree, which is the one list that stands for everything the app makes. The screen opens the sheet,
   * since a bar knows no sheet — it only says which pick was pressed.
   */
  onNewProject?: () => void
  /**
   * A list with one thing to start (Code's sessions) gives the button that one action: it opens no
   * picks, and `newLabel` names it.
   */
  onNew?: () => void
  /**
   * The list's one action, where it is a pick rather than a press: Routines starts a new routine on one
   * of a bot's, so the foot's button is the dropdown itself (ADR 0258).
   */
  newPicker?: ReactNode
  newLabel?: string
  searchLabel?: string
  /**
   * Whether the field is up, where the screen holds that itself: a list that also draws a field of
   * its own above the rows has to lay that one down while this one stands, so the screen keeps the
   * answer and the two can never be in the tree together (ADR 0145).
   */
  searchOpen?: boolean
  /** The field opened or closed, for a screen that holds `searchOpen`. */
  onSearchOpenChange?: (open: boolean) => void
}) {
  // One value, three states: the foot shows the search, the picks, or neither — never two of them,
  // and no pair of booleans that could both be true (ADR 0141).
  const [held, setHeld] = useState<"closed" | "picks" | "search">("closed")
  const surface = searchOpen === undefined ? held : searchOpen ? "search" : held === "search" ? "closed" : held
  const setSurface = (next: "closed" | "picks" | "search") => {
    setHeld(next)
    onSearchOpenChange?.(next === "search")
  }
  // What the button can start. A list that starts nothing has no picks to offer, and draws no button
  // over a search that already has its own circle; where the bar holds the field there is nothing
  // left for the button to be at all.
  const starts = Boolean(
    newPicker || onNew || onNewChat || (onNewRoom && canMakeRoom) || onNewProject,
  )
  const open = surface === "picks" && !onNew && !newPicker && starts
  const searching = searchable && (surface === "search" || query.trim() !== "")
  // The exit is one quiet fade, played while the pills are already inert: the class is what starts it,
  // and it is taken off again once it has run.
  const [hiding, setHiding] = useState(false)
  const newToggle = useRef<HTMLButtonElement>(null)

  const closePicks = () => {
    setSurface("closed")
    window.requestAnimationFrame(() => newToggle.current?.focus())
  }
  const togglePicks = () => (onNew ? onNew() : open ? closePicks() : setSurface("picks"))
  // Putting the field away is all this does: `FootSearch` returns the focus to the circle and lets the
  // words go, so closing by Escape and closing by this button are one path. The words are let go here
  // too, because the field is up wherever they are: clearing the surface alone would leave them
  // narrowing a list whose field is still standing.
  const closeSearch = () => {
    setSurface("closed")
    onQueryChange("")
  }

  useEffect(() => {
    if (open) {
      setHiding(false)
      return
    }
    setHiding(true)
    const timer = window.setTimeout(() => setHiding(false), 200)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePicks()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open])

  return (
    <div
      data-slot="list-foot"
      className="pointer-events-none sticky bottom-0 z-20 mt-auto bg-gradient-to-t from-background via-background/90 to-transparent px-4 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))]"
    >
      <div
        className={cn(
          COLUMN,
          "flex items-center gap-2",
          // Where the bar holds the search, the New cluster is the row's only control and keeps its
          // right edge, which is the slot a thumb finds it in at every width.
          searchable ? "justify-between" : "justify-end",
        )}
      >
        {searchable && (
          <FootSearch
            // The field is up wherever words are narrowing the list, even if this width's field was
            // never opened: a reader who narrows in the bar and then narrows the window must not be
            // left with a list missing rows and no field to clear (ADR 0145's move clears nothing).
            open={searching}
            onOpen={() => setSurface("search")}
            onClose={closeSearch}
            query={query}
            onQueryChange={onQueryChange}
            label={searchLabel}
            fieldId={CHATS_SEARCH_FIELD_ID}
          />
        )}
        {/* A pick has no plus to turn into the search's way out, so the circle stands beside it. */}
        {searching && (!starts || Boolean(newPicker)) && <FootSearchClose onClose={closeSearch} />}

        <div className="relative flex shrink-0 flex-col items-end">
          {/*
            The picks have no scrim of their own, so the foot lays one: a press meant for a row closes
            them instead of opening the row behind them.
          */}
          {open && (
            <button
              type="button"
              tabIndex={-1}
              aria-hidden
              className="pointer-events-auto fixed inset-0 cursor-default"
              onClick={closePicks}
            />
          )}
          {!onNew && !newPicker && starts && (
            <div
              id={PICKS_ID}
              data-picks
              data-toast-above={open || undefined}
              aria-hidden={!open}
              inert={!open}
              className={cn(
                "t-stagger pointer-events-auto absolute right-0 bottom-full z-10 mb-2 flex flex-col items-end gap-2",
                open && "is-shown",
                hiding && "is-hiding",
              )}
            >
              {onNewProject && (
                <button
                  type="button"
                  aria-label="New project"
                  onClick={() => {
                    closePicks()
                    onNewProject()
                  }}
                  className={cn(PILL, "t-stagger-line--3")}
                >
                  <FolderKanbanIcon aria-hidden className="size-5 text-muted-foreground" />
                  New project
                </button>
              )}
              {canMakeRoom && (
                <button
                  type="button"
                  aria-label="New room"
                  onClick={() => {
                    closePicks()
                    onNewRoom?.()
                  }}
                  className={cn(PILL, "t-stagger-line--2")}
                >
                  <UsersIcon aria-hidden className="size-5 text-muted-foreground" />
                  New room
                </button>
              )}
              <button
                type="button"
                aria-label="New chat"
                onClick={() => {
                  closePicks()
                  onNewChat?.()
                }}
                className={PILL}
              >
                <MessageCircleIcon aria-hidden className="size-5 text-muted-foreground" />
                New chat
              </button>
            </div>
          )}
          {newPicker && (
            // The foot's own box takes no press (its picks fan over the rows), so the pick it stands
            // in place of the button gives the press back.
            <div className="pointer-events-auto">{newPicker}</div>
          )}
          {!newPicker && starts && (
            <Button
              ref={newToggle}
              data-toast-above
              data-new-menu
              data-search-close={searching || undefined}
              size="icon-lg"
              className={cn(
                "pointer-events-auto relative z-10 size-11 shrink-0 rounded-full",
                searching ? "bg-muted text-foreground shadow-none hover:bg-muted/80" : "shadow-lg",
              )}
              onClick={() => (searching ? closeSearch() : togglePicks())}
              aria-label={searching ? "Close search" : open ? "Close" : newLabel}
              aria-expanded={searching || onNew ? undefined : open}
              aria-controls={searching || onNew ? undefined : PICKS_ID}
            >
              {/* transitions-dev's icon swap: both faces in one cell, the state picks which shows. */}
              <span aria-hidden className="t-icon-swap" data-state={searching || open ? "b" : "a"}>
                <PlusIcon className="t-icon" data-icon="a" />
                <XIcon className="t-icon" data-icon="b" />
              </span>
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
