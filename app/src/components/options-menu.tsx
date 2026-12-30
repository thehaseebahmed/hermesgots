/**
 * The … menu: what a screen, a thread or a page can do to the thing it shows. One shape everywhere:
 * below a desktop (a phone, or a tablet on its rail) it rises from the bottom edge as a sheet, centred
 * at the sheet's measure on a wide screen; on a desktop it drops from its … button, right-aligned
 * under it. Its rows are `SheetRow`s, which take the `menuitem` role inside it.
 */
import { Menu } from "@base-ui/react/menu"
import { EllipsisIcon } from "lucide-react"
import { useEffect, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react"

import { cn } from "@/lib/utils"
import { useDevice } from "./responsive"
import { InBaseMenu, InMenu } from "./menu-context"
import { useOverlayOpen } from "./overlay"
import { BottomSheet } from "./sheets"

interface OptionsMenuProps {
  /** The menu's name, as its … button's label says it: "Project options". */
  label: string
  /** What the rows act on, over them in the sheet. The dropdown stands beside the page that says it. */
  title?: string
  /** The … button, which the dropdown hangs from and focus goes back to. */
  anchor?: RefObject<HTMLElement | null>
  onClose: () => void
  children: ReactNode
}

export function OptionsMenu(props: OptionsMenuProps) {
  // Its button says the menu is open while it is, so a screen reader hears it from every caller.
  const { anchor } = props
  useEffect(() => {
    const button = anchor?.current
    if (!button || button.hasAttribute("aria-expanded")) return
    button.setAttribute("aria-expanded", "true")
    return () => button.removeAttribute("aria-expanded")
  }, [anchor])
  return useDevice() === "desktop" ? <Dropdown {...props} /> : <MenuSheet {...props} />
}

/** The … button a page's header ends with, handing itself over as the menu's anchor. */
export function MoreButton({
  label,
  onOpen,
}: {
  label: string
  onOpen: (button: HTMLElement) => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-haspopup="menu"
      onClick={(e) => onOpen(e.currentTarget)}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-muted hover:bg-accent"
    >
      <EllipsisIcon aria-hidden className="size-5" />
    </button>
  )
}

/** Up and down (and Home and End) move between a menu's rows, as a menu's keys do. */
function moveFocus(e: KeyboardEvent<HTMLElement>) {
  const items = [
    ...e.currentTarget.querySelectorAll<HTMLElement>(
      '[role="menuitem"]:not([disabled]), [role="menuitemcheckbox"]:not([disabled])',
    ),
  ]
  if (!items.length) return
  const at = items.indexOf(document.activeElement as HTMLElement)
  const last = items.length - 1
  const next =
    e.key === "ArrowDown"
      ? at < last
        ? at + 1
        : 0
      : e.key === "ArrowUp"
        ? at > 0
          ? at - 1
          : last
        : e.key === "Home"
          ? 0
          : e.key === "End"
            ? last
            : -1
  if (next < 0) return
  e.preventDefault()
  items[next].focus()
}

function MenuSheet({ label, title, onClose, children }: OptionsMenuProps) {
  return (
    <BottomSheet label={label} onClose={onClose} edge className="gap-0">
      {title && <p className="truncate px-2 pb-2 font-semibold">{title}</p>}
      <div role="menu" aria-label={label} onKeyDown={moveFocus} className="flex flex-col">
        <InMenu.Provider value>{children}</InMenu.Provider>
      </div>
    </BottomSheet>
  )
}

function Dropdown({ label, anchor, onClose, children }: OptionsMenuProps) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const { open, closing, onOpenChange } = useOverlayOpen(onClose)
  return (
    <div ref={setHost} data-closing={closing || undefined} className="contents">
      <Menu.Root
        open={open}
        modal={false}
        onOpenChange={(next, details) => {
          const target = details.event.target
          if (
            !next &&
            details.reason === "outside-press" &&
            target instanceof Node &&
            anchor?.current?.contains(target)
          ) {
            details.cancel()
            return
          }
          onOpenChange(next)
        }}
      >
        <Menu.Portal container={host} keepMounted className="contents">
          <Menu.Positioner
            anchor={anchor}
            side="bottom"
            align="end"
            sideOffset={6}
            collisionPadding={8}
            positionMethod="fixed"
            className="z-40"
          >
            <Menu.Popup
              aria-label={label}
              data-side="down"
              finalFocus={anchor}
              className={cn(
                "m-menu relative flex max-h-[var(--available-height)] w-60 flex-col overflow-y-auto",
                "overscroll-contain rounded-2xl bg-popover p-1.5 text-popover-foreground shadow-xl",
                "ring-1 ring-border outline-none",
              )}
            >
              <InBaseMenu.Provider value>{children}</InBaseMenu.Provider>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </div>
  )
}
