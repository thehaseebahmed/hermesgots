/**
 * Which canvases show their widget in place of their card in Canvas's list, from which bots, and at
 * which size. Kept on this device and synced with the appearance document, so the reader's other
 * phones and computers show the same faces at the same sizes; what a tile caches of its canvas
 * (title, version, refresh) is this device's own read and is never synced. It is stored under the key
 * the board of widgets used, so the widgets a device had on its board became the canvases that show
 * as their widget.
 */
import { WIDGET_SIZES, type WidgetSize } from "./widget-sizes.ts"
import { localRecord } from "./local-record.ts"

export interface BoardTile {
  /** The bot whose canvas it is. */
  bot: string
  /** The canvas. */
  id: string
  size: WidgetSize
  /** Its title and the sizes its widget allows, as last read, so another bot's tile draws too. */
  title?: string
  sizes?: WidgetSize[]
  /** Its version and how often its widget is drawn again, as last read, for its picture's freshness. */
  version?: number
  docsAt?: number
  at?: number
  refresh?: number
  /** Asked for as a widget from the start box: it shows as its widget once the widget lands. */
  pending?: boolean
}

const SIZES = new Set<string>(WIDGET_SIZES)

function parseBoard(raw: unknown): BoardTile[] {
  return Array.isArray(raw)
    ? raw.flatMap((t: Record<string, unknown>) =>
        t && typeof t.bot === "string" && typeof t.id === "string" && SIZES.has(t.size as string)
          ? [
              {
                bot: t.bot,
                id: t.id,
                size: t.size as WidgetSize,
                ...(typeof t.title === "string" ? { title: t.title } : {}),
                ...(typeof t.version === "number" ? { version: t.version } : {}),
                ...(typeof t.docsAt === "number" ? { docsAt: t.docsAt } : {}),
                ...(typeof t.at === "number" ? { at: t.at } : {}),
                ...(typeof t.refresh === "number" ? { refresh: t.refresh } : {}),
                ...(t.pending === true ? { pending: true } : {}),
                ...(Array.isArray(t.sizes)
                  ? {
                      sizes: t.sizes.filter((s): s is WidgetSize => SIZES.has(s as string)),
                    }
                  : {}),
              },
            ]
          : [],
      )
    : []
}

export const sameTile = (a: { bot: string; id: string }, b: { bot: string; id: string }) =>
  a.bot === b.bot && a.id === b.id

/** The board as the reader chose it: which canvases, at which size. */
const chosen = (tiles: BoardTile[]) =>
  tiles.map(({ bot, id, size, pending }) => ({ bot, id, size, ...(pending ? { pending } : {}) }))

export const boardRecord = localRecord<BoardTile[]>({
  key: "canvas-board",
  parse: parseBoard,
  shared: chosen,
  join: (remote, local) =>
    remote.map((t) => {
      const kept = local.find((l) => sameTile(l, t))
      if (!kept) return t
      const { pending: _, ...cached } = kept
      return { ...cached, ...t }
    }),
})

export const setBoard = (change: (was: BoardTile[]) => BoardTile[]) => boardRecord.set(change)

export const useBoard = (): BoardTile[] => boardRecord.use()

/**
 * The board's tiles for one bot brought up to date with its canvases as just read: titles, sizes,
 * versions and refreshes copied in, and tiles whose canvas is gone or lost its widget taken off. Unchanged, it is the
 * same array, so nothing is written.
 */
export function syncBoard(
  bot: string,
  canvases: {
    id: string
    title: string
    archived: boolean
    version: number
    docsAt?: number
    at?: number
    widget: { sizes: WidgetSize[]; refreshMinutes: number; defaultSize?: WidgetSize } | null
  }[],
) {
  setBoard((was) => {
    let changed = false
    const next = was.flatMap((t) => {
      if (t.bot !== bot) return [t]
      const c = canvases.find((x) => x.id === t.id)
      if (c && !c.widget && t.pending) return [t]
      if (!c?.widget) {
        changed = true
        return []
      }
      const { sizes, refreshMinutes: refresh } = c.widget
      const landed = t.pending ? c.widget.defaultSize : undefined
      const size =
        landed && sizes.includes(landed)
          ? landed
          : sizes.includes(t.size)
            ? t.size
            : (sizes[0] ?? t.size)
      if (
        !t.pending &&
        t.title === c.title &&
        size === t.size &&
        String(t.sizes) === String(sizes) &&
        t.version === c.version &&
        t.docsAt === c.docsAt &&
        t.at === c.at &&
        t.refresh === refresh
      )
        return [t]
      changed = true
      const { pending: _, ...kept } = t
      return [
        {
          ...kept,
          title: c.title,
          sizes: [...sizes],
          size,
          version: c.version,
          ...(c.docsAt !== undefined ? { docsAt: c.docsAt } : {}),
          ...(c.at !== undefined ? { at: c.at } : {}),
          refresh,
        },
      ]
    })
    return changed ? next : was
  })
}
