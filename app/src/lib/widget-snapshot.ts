/**
 * A widget's source as its host answers it, and its own data read from the snapshot that rides it.
 * Import-light: the page Android draws a widget in (`src/widget/`) loads this and none of the app.
 */
import {
  byCodePoint,
  inOrder,
  storedDocs,
  type BridgeQueryCall,
  type CanvasCopy,
  type CanvasDoc,
} from "@/lib/canvas-bridge"

export interface WidgetSource {
  id: string
  version: number
  docsAt: number
  html: string
  foreign: boolean
  documents: CanvasDoc[]
  partial: boolean
}
export function widgetSourceOf(raw: unknown, id: string): WidgetSource | undefined {
  if (!raw || typeof raw !== "object") return
  const r = raw as Record<string, unknown>,
    meta = r.widget as { layout?: unknown } | undefined
  if (
    r.id !== id ||
    typeof r.version !== "number" ||
    typeof r.html !== "string" ||
    !r.html ||
    r.html.length > 131072 ||
    !Array.isArray(r.documents) ||
    typeof r.partial !== "boolean"
  )
    return
  const documents = storedDocs(r.documents)
  // A plugin before 0.165.0 cuts a layout widget's documents to the fields its layout names.
  const cut = Boolean(meta?.layout) && r.whole !== true
  return {
    id,
    version: r.version,
    docsAt: typeof r.docs_at === "number" ? r.docs_at : 0,
    html: r.html,
    foreign: r.foreign === true,
    documents,
    partial: r.partial || cut || documents.length !== r.documents.length,
  }
}
/** Local snapshots never manufacture a count or query result from incomplete data. */
const partialError = () =>
  Object.assign(new Error("The cached canvas data is incomplete."), { code: "partial" })
export function snapshotCopy(source: WidgetSource): CanvasCopy {
  const rows = inOrder(source.documents),
    of = (c: string) => rows.filter((r) => r.collection === c)
  return {
    async docs(c) {
      if (source.partial) throw partialError()
      return of(c)
    },
    async get(c, id) {
      return of(c).find((r) => r.id === id)
    },
    async count(c) {
      if (source.partial) throw partialError()
      return of(c).length
    },
    async whole() {
      return !source.partial
    },
    async page(c, after, limit) {
      if (source.partial) throw partialError()
      const all = of(c).filter((r) => after === null || byCodePoint(r.id, after) > 0),
        sel = all.slice(0, limit)
      return { rows: sel, next: all.length > limit ? (sel.at(-1)?.id ?? null) : null }
    },
  }
}
function value(row: CanvasDoc, field: string): unknown {
  const doc = row.doc
  return doc && typeof doc === "object" && !Array.isArray(doc) && Object.hasOwn(doc, field)
    ? (doc as Record<string, unknown>)[field]
    : null
}
const sqlValue = (v: unknown) => (typeof v === "boolean" ? Number(v) : v)
function comparable(v: unknown) {
  return v === null || typeof v === "number" || typeof v === "string" || typeof v === "boolean"
}
function compare(a: unknown, b: unknown) {
  a = sqlValue(a)
  b = sqlValue(b)
  if (a === b) return 0
  if (a === null || a === undefined) return -1
  if (b === null || b === undefined) return 1
  if (typeof a === "number" && typeof b === "number") return a - b
  if (typeof a === "number") return -1
  if (typeof b === "number") return 1
  return byCodePoint(String(a), String(b))
}
export async function snapshotQuery(source: WidgetSource, call: BridgeQueryCall) {
  if (source.partial) throw partialError()
  let rows = source.documents.filter((r) => r.collection === call.collection)
  // Complex JSON fields are queried by SQLite on the host. Don't invent a different result locally.
  for (const test of call.where) {
    if (rows.some((r) => !comparable(value(r, test.field))))
      throw new Error("This query needs the host.")
    rows = rows.filter((r) => {
      const a = sqlValue(value(r, test.field)),
        b = sqlValue(test.value)
      if (a === null || a === undefined) return false
      switch (test.op) {
        case "eq":
          return a === b
        case "gt":
          return compare(a, b) > 0
        case "lt":
          return compare(a, b) < 0
        case "contains":
          return String(a).includes(String(b))
        case "prefix":
          return String(a).startsWith(String(b))
      }
    })
  }
  const field = call.order.field
  if (field && rows.some((r) => !comparable(value(r, field))))
    throw new Error("This query needs the host.")
  rows = [...rows].sort(
    (a, b) =>
      (field ? compare(value(a, field), value(b, field)) : byCodePoint(a.id, b.id)) *
        (call.order.dir === "desc" ? -1 : 1) || byCodePoint(a.id, b.id),
  )
  return { documents: rows.slice(call.offset, call.offset + call.limit), total: rows.length }
}
