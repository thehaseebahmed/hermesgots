/**
 * A pick's surface and the list it opens: the sheet a phone and a tablet get, the menu beside the
 * button a pill was pressed in on a laptop or wider, or the centred card a wide screen gets, the same
 * list inside either. Neither is a screen of its own, so nothing is pushed and nothing is kept.
 *
 * The shape lives here rather than in the settings screen that needed it first, because it is the
 * app's one "choose a thing" pop-up: a list's rows say with their mode what a pick means (one of
 * several, a switch, a way out, a cursor to run), so a caller passes only what its rows say and what
 * choosing one does. The search field is the list's own too — a list long enough to search is a list
 * whose reader is looking for one row rather than reading all of them.
 *
 * `anchor` is the button the pick was opened from. A pick that is one press from a pill passes it, so
 * the surface decides sheet or menu from the screen's width in one place: two pills that each decided
 * it for themselves are how the bot's opened a dropdown at every width while the project's opened a
 * sheet (ADR 0237).
 */
import { useState, type ReactNode, type RefObject } from "react"

import { PickGroup, PickRow } from "@/components/pick-row"
import { SearchField } from "@/components/search-field"
import {
  CentredTitle,
  Popup,
  PopupContent,
  PopupHeader,
  PopupTitle,
  type MenuSide,
} from "@/components/popup"
import { usePopupForm } from "@/lib/popup-form"
import { cn } from "@/lib/utils"

/**
 * The surface a pick is shown on. `data` is the one attribute a flow may need to find it by, since
 * the sheet it draws is otherwise the same sheet every pick draws. `bare` is a body that brings its
 * own edges: the model pick's list carries the sheet's gutter itself — the same 24px every sheet
 * keeps, and the same one a provider's sheet stacked over it keeps — so a surface adding 16px more
 * would set its rows wider than the sheet it opens on top of itself.
 */
export function PickSurface({
  open,
  onOpenChange,
  title,
  anchor,
  side,
  data,
  bare,
  matchAnchor,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  /** The button the pick opened from: from 1024px it is a menu beside it rather than a sheet. */
  anchor?: RefObject<HTMLElement | null>
  /** Which side of that button the menu opens on; a pill at the foot of a screen opens upward. */
  side?: MenuSide
  /** A `data-` attribute for a flow to read the surface by. */
  data?: Record<string, string>
  /** Whether the body draws its own gutter, leaving the surface none to add. */
  bare?: boolean
  /** Whether a menu takes the width of the control it opened from: a field's pick is a field wide. */
  matchAnchor?: boolean
  children: ReactNode
}) {
  return (
    <Popup open={open} onOpenChange={onOpenChange} anchor={anchor} side={side}>
      <PopupContent initialFocus={false} {...(matchAnchor ? { matchAnchor } : {})}>
        <PickShell title={title} bare={bare} data={data}>
          {children}
        </PickShell>
      </PopupContent>
    </Popup>
  )
}

/**
 * A pick's heading and body. It reads the form it was rendered in from the pop-up's own context, which
 * is why it is a component of its own: `PickSurface` calls the pop-up, so it stands above the context
 * and can only see the default.
 *
 * A menu is the rows and nothing else — a title over a list beside the pill that opened it names what
 * the press already said (ADR 0253) — while the sheet and the drawer keep theirs, since a body arrives
 * there with no pill in sight. A menu keeps the words as its accessible name, unsaid aloud twice.
 */
function PickShell({
  title,
  bare,
  data,
  children,
}: {
  title: string
  bare?: boolean
  data?: Record<string, string>
  children: ReactNode
}) {
  const menu = usePopupForm() === "menu"
  return (
    <>
      <PopupHeader className={menu ? "min-h-0 p-0" : "min-h-16"}>
        {menu ? (
          <PopupTitle className="sr-only">{title}</PopupTitle>
        ) : (
          <CentredTitle>{title}</CentredTitle>
        )}
      </PopupHeader>
      <div
        className={cn(
          "flex min-h-0 flex-col overflow-y-auto",
          // One 16px on every side, the width a sheet keeps. A menu's own surface holds 12px under its
          // body (`popup.tsx`), so the body adds the 4 that make the four sides equal.
          !bare && (menu ? "px-4 pt-4 pb-1" : "px-4 pb-4"),
        )}
        {...data}
      >
        {children}
      </div>
    </>
  )
}

/** One thing a list can pick: what it is called, and the muted line saying what it is. */
export type PickOption = {
  id: string
  label: string
  detail?: string
  /** A muted word beside the label, for one row of a list that stands out from its neighbours. */
  badge?: string
  /** What the row shows before its label, a bot's avatar for one. */
  leading?: ReactNode
  /**
   * The button's name where the label alone reads as nothing to press: a pick that starts something
   * says so in words (`New chat with Nova`), since the visible label is the name of the thing picked.
   */
  name?: string
  /** A `data-` attribute a flow reads its row by. */
  data?: Record<string, string>
}

/**
 * The list a pick offers: searchable where there is much to search, a row per option with the chosen
 * one ticked. It is the same list whether it is pushed as a screen or shown in a card.
 */
export function PickList({
  label,
  options,
  groups,
  selected,
  onPick,
  searchable,
}: {
  label: string
  /** The rows, where they stand in one list. */
  options?: PickOption[]
  /**
   * The same rows under headings, for a list that says what tells its rows apart (ADR 0253): a host,
   * where two hosts serve the bots. A search narrows every group and drops the ones it empties.
   */
  groups?: { label?: string; options: PickOption[] }[]
  selected?: string
  onPick: (id: string) => void
  /** Whether a search field sits on top; default is on once there are more than six. */
  searchable?: boolean
}) {
  const [query, setQuery] = useState("")
  const all = groups?.flatMap((group) => group.options) ?? options ?? []
  const search = searchable ?? all.length > 6
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const keeps = (option: PickOption) =>
    words.every((word) => `${option.label} ${option.detail ?? ""}`.toLowerCase().includes(word))
  const shown = all.filter(keeps)
  const shownGroups = groups
    ?.map((group) => ({ label: group.label, options: group.options.filter(keeps) }))
    .filter((group) => group.options.length)
  return (
    <div className="flex min-h-0 flex-col gap-3">
      {search && (
        <SearchField value={query} onChange={setQuery} label={`Search ${label.toLowerCase()}`} />
      )}
      <div data-pick-list={label} className="flex min-h-0 flex-col gap-4 overflow-y-auto">
        {(shownGroups ?? [{ label: undefined, options: shown }]).map((group, index) => (
          <PickGroup
            key={group.label ?? index}
            mode="choose"
            heading={group.label}
            label={group.label ?? label}
          >
            {group.options.map((option) => (
              <PickRow
                key={option.id}
                leading={option.leading}
                selected={option.id === selected}
                label={option.name}
                data={option.data}
                title={
                  <>
                    <span className="text-base break-all">{option.label}</span>
                    {option.badge && (
                      // Muted, and outlined rather than filled: a chosen row is already `bg-muted`.
                      <span
                        className="shrink-0 rounded-full border px-2 py-0.5 text-xs text-muted-foreground"
                        data-pick-badge
                      >
                        {option.badge}
                      </span>
                    )}
                  </>
                }
                line={option.detail}
                onPick={() => onPick(option.id)}
              />
            ))}
          </PickGroup>
        ))}
        {!shown.length && <p className="px-1 text-sm text-muted-foreground">Nothing matches.</p>}
      </div>
    </div>
  )
}
