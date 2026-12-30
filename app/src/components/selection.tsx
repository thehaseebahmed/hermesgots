/**
 * A list's selection (ADR 0245, ADR 0319). A finger held on a row, a right-click or the menu key picks
 * it; while anything is picked a tap picks or drops a row rather than opening it, the list's box gives
 * way to the bar, and back leaves the selection before it leaves the screen. A verb puts the
 * selection away at the press and runs behind it: the rows it takes away leave the list at once, and
 * any a host refused come back, said once for the whole press.
 *
 * The owner of the bar holds the selection (`useSelection`) and hands it down through
 * `SelectionScope`, so a row drawn by a part of its own — each bot's place in Lineup — reads the same
 * one (`usePick`).
 */
import { Trash2Icon, XIcon, type LucideIcon } from "lucide-react"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from "react"

import {
  added,
  byBot,
  counted,
  keyParts,
  pickKey,
  refusedWords,
  selectionWords,
  toggled,
} from "@/lib/selection"
import { tell } from "@/lib/tell"
import { cn } from "@/lib/utils"
import { useOverlayLayer } from "./overlay"
import { AskOnce } from "./sheets"
import { useHold } from "./use-hold"

export interface Selection {
  picked: string[]
  selecting: boolean
  has: (key: string) => boolean
  toggle: (key: string) => void
  hold: (key: string) => void
  clear: () => void
  /** Rows a batch is taking away: drawn as gone from the press until their list no longer holds them. */
  gone: ReadonlySet<string>
  /** Drops these keys from the pick and from `gone`: rows their list no longer holds. */
  forget: (keys: readonly string[]) => void
  /**
   * Puts the selection away and runs `task` behind it. `task` answers the keys its host refused; with
   * `hide`, the picked rows leave the list at the press and only those come back. `failed` words the
   * one sentence a refusal says.
   */
  run: (
    keys: string[],
    task: (keys: string[]) => Promise<string[] | void>,
    how: { hide?: boolean; failed: (count: number) => string },
  ) => void
}

/**
 * The selection over a list whose rows are `keys`. A row another device removed leaves the pick, and a
 * row a batch took away is forgotten once the list no longer holds it. Without `keys` (a list drawn
 * by parts of its own) each part prunes its own rows through `useListed`. A list that is not `shown` holds no pick, so back on another
 * screen is that screen's.
 */
// oxlint-disable-next-line react/only-export-components
export function useSelection(
  keys?: readonly string[],
  shown = true,
  /** The rows picked as the list opens: a screen story's moment. */
  initial: string[] = [],
): Selection {
  const [held, setHeld] = useState<string[]>(initial)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set())
  const present = useMemo(() => keys && new Set(keys), [keys])
  // Leaving the screen puts the pick away, as a render-time reset of this hook's own state.
  if (!shown && held.length) setHeld([])
  const picked = !shown ? [] : present ? held.filter((k) => present.has(k)) : held
  // A row a batch hid is forgotten once its list no longer holds it, so a row brought back draws.
  if (present && [...hidden].some((k) => !present.has(k)))
    setHidden(new Set([...hidden].filter((k) => present.has(k))))
  const gone = hidden
  const forget = useCallback((keys: readonly string[]) => {
    const drop = new Set(keys)
    setHeld((was) => (was.some((k) => drop.has(k)) ? was.filter((k) => !drop.has(k)) : was))
    setHidden((was) =>
      [...was].some((k) => drop.has(k)) ? new Set([...was].filter((k) => !drop.has(k))) : was,
    )
  }, [])
  const selecting = picked.length > 0
  const clear = useCallback(() => setHeld([]), [])
  useOverlayLayer(selecting, clear)
  const run: Selection["run"] = (keys, task, how) => {
    setHeld([])
    if (how.hide) setHidden((was) => new Set([...was, ...keys]))
    void task(keys)
      .catch(() => keys)
      .then((refused) => {
        const back = refused ?? []
        if (how.hide && back.length)
          setHidden((was) => new Set([...was].filter((k) => !back.includes(k))))
        if (back.length) tell.error(how.failed(back.length))
      })
  }
  return {
    picked,
    selecting,
    has: (key) => picked.includes(key),
    toggle: (key) => setHeld((p) => toggled(p, key)),
    hold: (key) => setHeld((p) => added(p, key)),
    clear,
    gone,
    forget,
    run,
  }
}

/**
 * For one bot's part of a list drawn by parts of its own: forgets the picks and hidden rows of that
 * bot which its `keys` no longer hold. `keys` is undefined until the bot's list has been read.
 */
// oxlint-disable-next-line react/only-export-components
export function useListed(sel: Selection, botId: string, keys: readonly string[] | undefined) {
  const listed = keys?.join("\0")
  const { picked, gone, forget } = sel
  useEffect(() => {
    if (listed === undefined) return
    const have = new Set(listed ? listed.split("\0") : [])
    const stale = [...picked, ...gone].filter(
      (key) => keyParts(key).botId === botId && !have.has(key),
    )
    if (stale.length) forget(stale)
  }, [listed, picked, gone, botId, forget])
}

const SelectionContext = createContext<Selection | undefined>(undefined)

/** Hands a selection to the rows drawn under it. */
export function SelectionScope({ value, children }: { value: Selection; children: ReactNode }) {
  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>
}

/** The selection a list's rows are drawn under, if any. */
// oxlint-disable-next-line react/only-export-components
export function useSelectionScope() {
  return useContext(SelectionContext)
}

/**
 * The handlers a row's own button spreads to be picked: a hold picks it, and while the list is
 * selecting a tap picks or drops it in place of `open`. With no selection above it, the row only opens.
 */
// oxlint-disable-next-line react/only-export-components
export function usePick(key: string, open?: () => void) {
  const sel = useSelectionScope()
  // The finger that held is still down: the click its lift makes is no tap. A right-click or the menu
  // key makes no click, so only a finger's hold sets this, and every new press starts clear.
  const heldDown = useRef(false)
  const hold = useHold(
    sel &&
      ((by) => {
        heldDown.current = by === "touch"
        sel.hold(key)
      }),
  )
  if (!sel) return { picked: false, selecting: false, props: { onClick: open } }
  const picked = sel.has(key)
  return {
    picked,
    selecting: sel.selecting,
    props: {
      ...hold,
      "aria-pressed": sel.selecting ? picked : undefined,
      "data-pick": "",
      onPointerDown: (e: PointerEvent) => {
        heldDown.current = false
        hold.onPointerDown?.(e)
      },
      onClick: () => {
        if (heldDown.current) {
          heldDown.current = false
          return
        }
        if (sel.selecting) sel.toggle(key)
        else open?.()
      },
    },
  }
}

/**
 * What a picked row wears: its page's soft tint and an outline in the page's colour, so a pick reads by
 * shape as well as colour. A row not picked wears nothing, even while the list is selecting.
 */
// oxlint-disable-next-line react/only-export-components
export const PICKED = "bg-(--hub-soft) ring-2 ring-(--hub) ring-inset"

export function BarButton({
  ref,
  icon: Icon,
  label,
  disabled,
  danger,
  haspopup,
  onClick,
}: {
  ref?: Ref<HTMLButtonElement>
  icon: LucideIcon
  label: string
  disabled?: boolean
  danger?: boolean
  /** Opens a menu, which a screen reader hears. */
  haspopup?: boolean
  onClick?: () => void
}) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      aria-haspopup={haspopup ? "menu" : undefined}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex size-11 items-center justify-center rounded-full hover:bg-accent disabled:opacity-40",
        danger && "text-destructive-ink",
      )}
    >
      <Icon className="size-5" />
    </button>
  )
}

/** The bar a selection stands on, in the list's box's place: the way out, the count and the verbs. */
export function SelectionBar({
  count,
  onDone,
  children,
}: {
  count: number
  onDone: () => void
  children: ReactNode
}) {
  return (
    <div
      role="toolbar"
      aria-label={selectionWords(count)}
      className="mx-3 flex items-center gap-1 rounded-3xl bg-popover p-2 shadow-lg ring-1 ring-border"
    >
      <BarButton icon={XIcon} label="Stop selecting" onClick={onDone} />
      <span className="flex-1 text-sm font-semibold whitespace-nowrap">
        {selectionWords(count)}
      </span>
      {children}
    </div>
  )
}

/** Deletes these rows of one bot's on its host, and answers the ids it refused. */
export type Remover = (ids: string[]) => Promise<string[]>

/**
 * The bar of a list whose rows take Delete alone — a meeting, a research mission — over one bot's
 * rows or every bot's. Delete asks once for the whole pick, and the rows leave the list at the press.
 */
// oxlint-disable-next-line react/only-export-components
export function useDeleteBar(
  sel: Selection,
  removers: Map<string, Remover>,
  words: { one: string; many?: string; body: string },
) {
  const [asking, setAsking] = useState<string[]>()
  const bar = sel.selecting ? (
    <SelectionBar count={sel.picked.length} onDone={sel.clear}>
      <BarButton icon={Trash2Icon} label="Delete" danger onClick={() => setAsking(sel.picked)} />
    </SelectionBar>
  ) : undefined
  const over = asking && (
    <AskOnce
      title={`Delete ${counted(asking.length, words.one, words.many)}?`}
      body={words.body}
      yes="Delete"
      no="Cancel"
      onYes={() => {
        sel.run(
          asking,
          async (keys) => {
            const refused = await Promise.all(
              [...byBot(keys)].map(async ([botId, ids]) => {
                const remove = removers.get(botId)
                const failed = remove ? await remove(ids) : ids
                return failed.map((id) => pickKey(botId, id))
              }),
            )
            return refused.flat()
          },
          { hide: true, failed: (n) => refusedWords(n, "delete", words.one, words.many) },
        )
        setAsking(undefined)
      }}
      onNo={() => setAsking(undefined)}
    />
  )
  return { bar, over }
}
