/**
 * The sheets a phone screen raises from its bottom edge: the + button's, a held thread's. Each sits
 * over a dimmed screen in a 28 px cornered panel, or from 1024 px as a centred card, and is drawn
 * inside the screen it belongs to (ADR 0270). The + button's menu sits beside its button on a wider
 * screen, and the project picker drops from the button that opened it. The … menu is `OptionsMenu`.
 */
import {
  AtSignIcon,
  CameraIcon,
  FileIcon,
  FolderGit2Icon,
  FolderIcon,
  ImageIcon,
  SlashIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"
import { AlertDialog } from "@base-ui/react/alert-dialog"
import { Dialog } from "@base-ui/react/dialog"
import { Drawer } from "@base-ui/react/drawer"
import { Menu } from "@base-ui/react/menu"
import { Popover } from "@base-ui/react/popover"
import { useContext, useRef, useState, type ReactNode, type RefObject } from "react"
import type { SoundName } from "tonette"

import { Spinner } from "@/components/ui/spinner"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu"
import { MODE_LINES, MODE_WORDS, type ModeControl, type SessionMode } from "@/lib/session-work"
import { cn } from "@/lib/utils"
import { InBaseMenu, InMenu } from "./menu-context"
import { ModeLineIcon } from "./mode-badge"
import { OverlayFrameContext, STILL_LAYER, useOverlayOpen } from "./overlay"
import { useDevice } from "./responsive"
import { Segmented } from "./segmented"

interface SheetProps {
  label: string
  children: ReactNode
  onClose?: () => void
  className?: string
  /** Rises from the bottom edge on a tablet too, as the … menu does, instead of the centred card. */
  edge?: boolean
  /** What takes focus as it opens; the first control otherwise. */
  initialFocus?: RefObject<HTMLElement | null>
}

/**
 * What every sheet stands on: the dimmed frame that closes it, Escape, and the dialog itself, from
 * the bottom edge or, as a wide screen's card, under the top edge.
 */
export function SheetFrame({
  label,
  children,
  onClose,
  className,
  edge,
  initialFocus,
}: SheetProps) {
  // Below 1024 px a sheet rises from the bottom edge; from it, a sheet is a centred 520 px card. The
  // card is the redesign's own shape (E12, ADR 0270 and 0271), not DESIGN.md's side drawer.
  const card = useDevice() !== "phone" && !edge
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const outerFrame = useContext(OverlayFrameContext)
  const frame = outerFrame ?? host
  const { open, closing, onOpenChange } = useOverlayOpen(onClose)
  return (
    <div ref={setHost} data-closing={closing || undefined} className="contents">
      {card ? (
        <Dialog.Root open={open} modal onOpenChange={onOpenChange}>
          <Dialog.Portal
            container={frame}
            keepMounted
            data-closing={closing || undefined}
            className="contents"
          >
            <Dialog.Backdrop
              forceRender
              className="m-scrim absolute inset-0 z-30 overflow-hidden overscroll-contain bg-black/32"
            />
            <Dialog.Viewport
              {...STILL_LAYER}
              className="absolute inset-0 z-30 flex items-start justify-center overflow-hidden overscroll-contain pt-[calc(var(--safe-top)+3.5rem)]"
            >
              <Dialog.Popup
                aria-label={label}
                aria-modal="true"
                initialFocus={initialFocus ?? true}
                className={cn(
                  // Sized by what it holds, up to the room the screen has; past that its content scrolls.
                  "m-card relative flex flex-col bg-popover shadow-xl",
                  "max-h-[calc(100%-var(--safe-top)-4.5rem)] w-[520px] rounded-3xl ring-1 ring-border",
                  edge && "mx-auto w-full max-w-[560px]",
                  className,
                )}
              >
                <OverlayFrameContext.Provider value={frame}>
                  {children}
                </OverlayFrameContext.Provider>
              </Dialog.Popup>
            </Dialog.Viewport>
          </Dialog.Portal>
        </Dialog.Root>
      ) : (
        <Drawer.Root open={open} swipeDirection="down" onOpenChange={onOpenChange}>
          <Drawer.Portal
            container={frame}
            keepMounted
            data-closing={closing || undefined}
            className="contents"
          >
            <Drawer.Backdrop
              forceRender
              className="m-scrim absolute inset-0 z-30 overflow-hidden overscroll-contain bg-black/32"
            />
            <Drawer.Viewport
              {...STILL_LAYER}
              className="absolute inset-0 z-30 flex flex-col justify-end overflow-hidden overscroll-contain"
            >
              <Drawer.Popup
                aria-label={label}
                aria-modal="true"
                initialFocus={initialFocus ?? true}
                className={cn(
                  // Sized by what it holds, up to the room the screen has; past that its content scrolls.
                  "m-sheet relative flex flex-col bg-popover shadow-xl",
                  "max-h-[calc(100%-var(--safe-top)-1rem)] rounded-t-[28px]",
                  "transition-transform duration-[var(--dur-short4)] ease-[var(--ease-emphasized-decelerate)] data-swiping:transition-none",
                  "[transform:translateY(var(--drawer-swipe-movement-y))]",
                  edge && "mx-auto w-full max-w-[560px]",
                  className,
                )}
              >
                <OverlayFrameContext.Provider value={frame}>
                  {children}
                </OverlayFrameContext.Provider>
              </Drawer.Popup>
            </Drawer.Viewport>
          </Drawer.Portal>
        </Drawer.Root>
      )}
    </div>
  )
}

export function BottomSheet({
  label,
  children,
  onClose,
  className,
  edge,
  initialFocus,
}: SheetProps) {
  // The drag handle belongs to a sheet that rises from the bottom edge, not to a wide screen's card.
  const card = useDevice() !== "phone" && !edge
  return (
    <SheetFrame
      label={label}
      onClose={onClose}
      edge={edge}
      initialFocus={initialFocus}
      className={cn(
        "gap-2 overflow-y-auto overscroll-contain px-4 pt-2 pb-[max(1.5rem,var(--safe-bottom))]",
        className,
      )}
    >
      {!card && <span aria-hidden className="mx-auto mb-2 h-1 w-9 rounded-full bg-border" />}
      {children}
    </SheetFrame>
  )
}

/** A row of a sheet or a menu: icon, words, and whatever it ends with. */
export function SheetRow({
  icon: Icon,
  lead,
  title,
  sub,
  end,
  danger,
  checked,
  role,
  onClick,
  sound,
}: {
  icon?: LucideIcon
  /** A picture of its own in the icon's place, as a bot's face. */
  lead?: ReactNode
  title: string
  sub?: string
  end?: ReactNode
  danger?: boolean
  /** When supplied, the row is a menu checkbox with a switch indicator. */
  checked?: boolean
  /** "menuitem" inside a menu, which `InMenu` also sets; a plain button otherwise. */
  role?: "menuitem"
  onClick?: () => void
  /** What its press plays, where it is more than a tap: `none` where what it does plays its own. */
  sound?: SoundName | "none"
}) {
  const inMenu = useContext(InMenu)
  const inBaseMenu = useContext(InBaseMenu)
  const className = cn(
    "flex min-h-12 w-full items-center gap-3 rounded-2xl px-2 text-left hover:bg-accent",
    "data-highlighted:bg-accent",
    danger && "text-destructive-ink",
  )
  const content = (
    <>
      {lead}
      {Icon && (
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted">
          <Icon className="size-4" aria-hidden />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        {sub && <span className="block text-xs text-muted-foreground">{sub}</span>}
      </span>
      {checked !== undefined ? (
        <span
          aria-hidden
          className={cn(
            "flex h-5 w-9 shrink-0 items-center rounded-full p-0.5",
            checked ? "justify-end bg-foreground" : "justify-start bg-border",
          )}
        >
          <span className="size-4 rounded-full bg-background" />
        </span>
      ) : (
        end
      )}
    </>
  )
  if (inBaseMenu && checked !== undefined)
    return (
      <Menu.CheckboxItem
        checked={checked}
        onCheckedChange={onClick}
        closeOnClick
        className={className}
      >
        {content}
      </Menu.CheckboxItem>
    )
  if (inBaseMenu)
    return (
      <Menu.Item data-sound={sound} onClick={onClick} className={className}>
        {content}
      </Menu.Item>
    )
  return (
    <button
      type="button"
      role={
        checked !== undefined ? "menuitemcheckbox" : (role ?? (inMenu ? "menuitem" : undefined))
      }
      aria-checked={checked}
      data-sound={sound}
      onClick={onClick}
      className={className}
    >
      {content}
    </button>
  )
}

/** Where each tile takes its files from: a photo library, the camera, or any file. */
type AddFrom = "photos" | "camera" | "files"

const ADD_FROM: [string, LucideIcon, AddFrom][] = [
  ["Photos", ImageIcon, "photos"],
  ["Camera", CameraIcon, "camera"],
  ["Files", FileIcon, "files"],
]

const PICKER: Record<AddFrom, { accept?: string; capture?: "environment" }> = {
  photos: { accept: "image/*" },
  camera: { accept: "image/*", capture: "environment" },
  files: {},
}

const MODE_OPTIONS = (["plan", "accept_edits", "auto"] as const).map((value) => ({
  value,
  label: MODE_WORDS[value],
}))

/**
 * The + button: Photos, Camera and Files, then skills (/) and pointing at a thread or a bot (@).
 */
export function PlusSheet({
  botName,
  onClose,
  onFiles,
  onKey,
  anchor,
  mode,
}: {
  botName: string
  onClose?: () => void
  /** The files picked from a tile. */
  onFiles?: (files: File[]) => void
  /** "/" or "@", to start that menu in the message. */
  onKey?: (key: "/" | "@") => void
  /** The + button it opened from: wider screens open the menu beside it. */
  anchor?: RefObject<HTMLElement | null>
  /** A coding session's mode: a Mode part at the top of the menu switches it. */
  mode?: ModeControl
}) {
  const device = useDevice()
  // The pick moves the switch at once; it clears when the row holds it, or on a failed write.
  const [picked, setPicked] = useState<SessionMode>()
  if (picked !== undefined && (mode === undefined || mode.value === picked)) setPicked(undefined)
  const shown = picked ?? mode?.value
  const saving = Boolean(mode && (mode.saving || (picked !== undefined && picked !== mode.value)))
  const pick = async (next: SessionMode) => {
    if (!mode || saving || next === shown) return
    setPicked(next)
    await mode.onChange(next)
    // The row holds whatever the host answered, so the pick yields to it rather than sticking.
    setPicked(undefined)
  }
  const content = (
    <>
      <div className="grid grid-cols-3 gap-2">
        {ADD_FROM.map(([t, Icon, from]) => (
          <label
            key={t}
            className="flex h-20 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl bg-muted text-sm font-medium hover:bg-accent has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            <Icon className="size-5" aria-hidden /> {t}
            <input
              type="file"
              multiple={from !== "camera"}
              {...PICKER[from]}
              className="sr-only"
              onChange={(e) => {
                const picked = [...(e.target.files ?? [])]
                e.target.value = ""
                if (picked.length) onFiles?.(picked)
              }}
            />
          </label>
        ))}
      </div>
      {mode && shown && (
        <div className="flex flex-col gap-2 py-2">
          <Segmented
            label="Mode"
            options={MODE_OPTIONS}
            value={shown}
            onChange={(next) => void pick(next)}
            saving={saving}
          />
          <p
            aria-live="polite"
            className="flex items-start justify-center gap-2 px-2 text-center text-[13px] leading-[18px] text-muted-foreground max-[379px]:min-h-9"
          >
            <ModeLineIcon mode={shown} />
            {MODE_LINES[shown]}
          </p>
        </div>
      )}
      <SheetRow
        icon={SlashIcon}
        title="Skills and commands"
        sub={`Things ${botName} knows how to do`}
        end={<Key k="/" />}
        onClick={() => onKey?.("/")}
      />
      <SheetRow
        icon={AtSignIcon}
        title="Point at a thread or a bot"
        sub={`So ${botName} knows what you mean`}
        end={<Key k="@" />}
        onClick={() => onKey?.("@")}
      />
    </>
  )
  if (device !== "phone" && anchor)
    return (
      <AnchorDialog label="Add to your message" anchor={anchor} onClose={onClose}>
        {content}
      </AnchorDialog>
    )
  return (
    <BottomSheet label="Add to your message" onClose={onClose}>
      {content}
    </BottomSheet>
  )
}

/**
 * The project picker: the bot's projects that are ready, one row each. A pick makes the new
 * thread a session in that project, and its first message starts it. A wider screen drops a menu
 * from the button that opened it; a phone raises its bottom sheet.
 */
export function ProjectSheet({
  anchor,
  projects,
  failed,
  onPick,
  onProjects,
  onClose,
}: {
  /** The project chip the pick came from: wider screens anchor the menu to it. */
  anchor?: RefObject<HTMLElement | null>
  /** Undefined while they are read. */
  projects?: { id: string; name: string }[]
  failed?: boolean
  onPick: (project: { id: string; name: string }) => void
  /** Opens Projects, where a project is made. */
  onProjects?: () => void
  onClose?: () => void
}) {
  const device = useDevice()
  if (device !== "phone" && anchor)
    return (
      <ProjectMenu label="Select Project" anchor={anchor} onClose={onClose}>
        <DropdownMenuGroup>
          <DropdownMenuLabel>Select Project</DropdownMenuLabel>
          {projects?.length ? (
            projects.map((p) => (
              <DropdownMenuItem key={p.id} onClick={() => onPick(p)}>
                <FolderIcon />
                {p.name}
              </DropdownMenuItem>
            ))
          ) : projects || failed ? (
            <>
              <DropdownMenuItem
                disabled
                className="text-muted-foreground data-disabled:opacity-100"
              >
                {failed && !projects
                  ? "Couldn’t read this bot’s projects."
                  : "Projects show here once one is ready."}
              </DropdownMenuItem>
              {onProjects && (
                <DropdownMenuItem onClick={onProjects}>
                  <FolderIcon />
                  Open Projects
                </DropdownMenuItem>
              )}
            </>
          ) : (
            <DropdownMenuItem disabled className="text-muted-foreground data-disabled:opacity-100">
              <Spinner className="size-4" /> Reading projects…
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
      </ProjectMenu>
    )
  const content = (
    <>
      <p className="px-2 pb-1 font-semibold">Select Project</p>
      {projects?.length ? (
        <div className="m-loaded flex flex-col">
          {projects.map((p) => (
            <SheetRow key={p.id} icon={FolderIcon} title={p.name} onClick={() => onPick(p)} />
          ))}
        </div>
      ) : projects || failed ? (
        <div className="m-loaded flex flex-col">
          <p className="px-2 py-3 text-sm text-muted-foreground">
            {failed && !projects
              ? "Couldn’t read this bot’s projects."
              : "Projects show here once one is ready."}
          </p>
          {onProjects && <SheetRow icon={FolderIcon} title="Open Projects" onClick={onProjects} />}
        </div>
      ) : (
        <ProjectListSkeleton label="Reading projects…" />
      )}
    </>
  )
  return (
    <BottomSheet label="Select Project" onClose={onClose}>
      {content}
    </BottomSheet>
  )
}

/**
 * The repositories a new code session works in, picked from the box's second chip: a switch a
 * repository on a phone's sheet, a checked row in the menu that drops from the chip on a wider
 * screen. A toggle leaves it open, since a session can take several.
 */
export function RepoSheet({
  anchor,
  repos,
  selected,
  onToggle,
  onClose,
}: {
  anchor?: RefObject<HTMLElement | null>
  repos: { name: string; path: string }[]
  /** The repositories still chosen, by folder path. */
  selected: readonly string[]
  onToggle: (path: string) => void
  onClose?: () => void
}) {
  const device = useDevice()
  const sorted = [...repos].sort(
    (a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path),
  )
  if (device !== "phone" && anchor)
    return (
      <ProjectMenu
        label="Select Repositories"
        anchor={anchor}
        onClose={onClose}
        className="w-max min-w-60 max-w-80"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel>Select Repositories</DropdownMenuLabel>
          {sorted.map((repo) => (
            <DropdownMenuCheckboxItem
              key={repo.path}
              checked={selected.includes(repo.path)}
              closeOnClick={false}
              onCheckedChange={() => onToggle(repo.path)}
            >
              <FolderGit2Icon />
              <span className="min-w-0 flex-1 wrap-anywhere">{repo.name}</span>
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
      </ProjectMenu>
    )
  return (
    <BottomSheet label="Select Repositories" onClose={onClose}>
      <p className="px-2 pb-1 font-semibold">Select Repositories</p>
      <div className="flex flex-col">
        {sorted.map((repo) => (
          <SheetRow
            key={repo.path}
            icon={FolderGit2Icon}
            title={repo.name}
            checked={selected.includes(repo.path)}
            onClick={() => onToggle(repo.path)}
          />
        ))}
      </div>
    </BottomSheet>
  )
}

/** Project rows while the picker reads them: the same folder tile and one-line name. */
function ProjectListSkeleton({ label }: { label: string }) {
  return (
    <div role="status" data-skeleton="projects" className="m-skeleton flex flex-col gap-1">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((row) => (
        <div key={row} aria-hidden className="flex min-h-12 items-center gap-3 rounded-2xl px-2">
          <span className="m-skeleton-block size-9 shrink-0 rounded-xl" />
          <span className="m-skeleton-block h-4 w-1/3 rounded-full" />
        </div>
      ))}
    </div>
  )
}

function ProjectMenu({
  label,
  anchor,
  onClose,
  className,
  children,
}: {
  label: string
  anchor: RefObject<HTMLElement | null>
  onClose?: () => void
  /** Its own width, where 240px is not right for the rows. */
  className?: string
  children: ReactNode
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const { open, closing, onOpenChange } = useOverlayOpen(onClose)
  return (
    <div ref={setHost} data-closing={closing || undefined} className="contents">
      <DropdownMenu open={open} modal={false} onOpenChange={onOpenChange}>
        <DropdownMenuContent
          anchor={anchor}
          aria-label={label}
          align="start"
          className={cn("w-60", className)}
          finalFocus={anchor}
          portalProps={{ container: host, keepMounted: true, className: "contents" }}
        >
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** A card beside its button on a wider screen: no dimmed page behind it, and it closes on Escape or a tap away. */
export function AnchorDialog({
  label,
  anchor,
  onClose,
  className,
  initialFocus,
  children,
}: {
  label: string
  anchor: RefObject<HTMLElement | null>
  onClose?: () => void
  /** Its own width and padding, where 380 px is more than it needs. */
  className?: string
  /** What takes focus as it opens; the card itself otherwise. */
  initialFocus?: RefObject<HTMLElement | null>
  children: ReactNode
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const { open, closing, onOpenChange } = useOverlayOpen(onClose)
  return (
    <div ref={setHost} data-closing={closing || undefined} className="contents">
      <Popover.Root
        open={open}
        modal={false}
        onOpenChange={(next, details) => {
          // Its button closes it by toggling. Closing here too, on the press or on the focus the press
          // takes, would leave the click to reopen it. A button marked `data-popup-swap` puts its own
          // popup in this one's place, in one commit, so the history entry is handed over.
          const to =
            details.reason === "outside-press"
              ? details.event.target
              : details.reason === "focus-out" && "relatedTarget" in details.event
                ? details.event.relatedTarget
                : null
          if (
            !next &&
            to instanceof Element &&
            (anchor.current?.contains(to) || to.closest("[data-popup-swap]"))
          ) {
            details.cancel()
            return
          }
          onOpenChange(next)
        }}
      >
        <Popover.Portal container={host} keepMounted className="contents">
          <Popover.Positioner
            anchor={anchor}
            side="top"
            align="start"
            sideOffset={6}
            collisionPadding={8}
            positionMethod="fixed"
            className="z-40"
          >
            <Popover.Popup
              ref={panel}
              aria-label={label}
              initialFocus={initialFocus ?? panel}
              finalFocus={anchor}
              tabIndex={-1}
              className={cn(
                "m-card relative flex max-h-[var(--available-height)] w-[380px] max-w-[calc(100vw-16px)] flex-col gap-2",
                "overflow-y-auto overscroll-contain rounded-3xl bg-popover px-4 py-3 text-popover-foreground",
                "shadow-xl ring-1 ring-border outline-none",
                className,
              )}
            >
              {children}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}

function Key({ k }: { k: string }) {
  return (
    <kbd className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
      {k}
    </kbd>
  )
}

/**
 * A yes-or-no question over the frame, the second button the one that acts. It stays inside the
 * device frame, which `ConfirmDestructive`'s portal can't (see the deviations register).
 */
export function AskOnce({
  title,
  body,
  yes,
  no,
  onYes,
  onNo,
  danger = true,
  sound = danger ? "delete" : undefined,
  neutral = false,
  busy = false,
  onDismiss,
  dismissLabel,
}: {
  title: string
  body: string
  yes: string
  no: string
  onYes: () => void
  onNo: () => void
  /** Off for a question whose yes loses nothing, like ending a recording to write it up. */
  danger?: boolean
  /** What the yes plays: `delete` while it is a danger, or its own where nothing is deleted. */
  sound?: SoundName
  /** Neutral onboarding confirmations use the ordinary app buttons. */
  neutral?: boolean
  busy?: boolean
  /** For a choice where neither answer means “leave”, expose a separate visible exit. */
  dismissLabel?: string
  onDismiss?: () => void
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const outerFrame = useContext(OverlayFrameContext)
  const container = outerFrame ?? host
  const { open, closing, onOpenChange } = useOverlayOpen(onDismiss ?? onNo)
  return (
    <div ref={setHost} data-closing={closing || undefined} className="contents">
      <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
        <AlertDialog.Portal
          container={container}
          keepMounted
          data-closing={closing || undefined}
          className="contents"
        >
          <AlertDialog.Backdrop
            forceRender
            data-closing={closing || undefined}
            className="m-scrim absolute inset-0 z-30 overflow-hidden overscroll-contain bg-black/32"
          />
          <AlertDialog.Viewport
            {...STILL_LAYER}
            className="absolute inset-0 z-30 flex items-center justify-center overflow-hidden overscroll-contain p-6"
          >
            <AlertDialog.Popup
              aria-label={title}
              aria-modal="true"
              data-closing={closing || undefined}
              className="m-card relative w-full max-w-[320px] rounded-3xl bg-popover p-5 text-popover-foreground shadow-xl outline-none"
            >
              <div className="flex items-start">
                <p className="min-w-0 flex-1 text-lg font-semibold">{title}</p>
                {onDismiss && dismissLabel && (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="-mt-2 -mr-2 size-11"
                    aria-label={dismissLabel}
                    onClick={onDismiss}
                  >
                    <XIcon aria-hidden />
                  </Button>
                )}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{body}</p>
              {neutral ? (
                <div className="mt-5 grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    size="lg"
                    className="h-11"
                    disabled={busy}
                    onClick={onNo}
                  >
                    {no}
                  </Button>
                  <Button
                    variant="secondary"
                    size="lg"
                    className="h-11"
                    disabled={busy}
                    onClick={onYes}
                  >
                    {yes}
                  </Button>
                </div>
              ) : (
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={onNo}
                    className="h-11 rounded-full px-4 font-medium whitespace-nowrap hover:bg-accent"
                  >
                    {no}
                  </button>
                  <button
                    type="button"
                    data-sound={sound}
                    onClick={onYes}
                    className={cn(
                      "h-11 rounded-full px-4 font-semibold whitespace-nowrap",
                      danger
                        ? "bg-destructive/10 text-destructive-ink hover:bg-destructive/20 dark:bg-destructive/20"
                        : "bg-primary text-primary-foreground hover:bg-primary/90",
                    )}
                  >
                    {yes}
                  </button>
                </div>
              )}
            </AlertDialog.Popup>
          </AlertDialog.Viewport>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  )
}

/** A sheet's head: its title, an optional line under it, and Close. */
export function SheetHead({
  title,
  sub,
  action,
  onClose,
}: {
  title: ReactNode
  sub?: string
  /** A control beside Close. */
  action?: ReactNode
  onClose: () => void
}) {
  return (
    <div className="flex items-center gap-2 px-1">
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{title}</p>
        {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
      </div>
      {action}
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-accent"
      >
        <XIcon className="size-5" />
      </button>
    </div>
  )
}
