// The Gots plugin's shelf (shelf.py), for the mock Hermes server: things saved to read, watch or
// listen to later, read into parts and a summary, searched, and asked about. A saved link is
// "fetched" for 0.6s and "read" for 0.8s, then ready with a summary, points and tags. A link whose
// address holds "blocked" fails, to show paste, keep as a link and retry; one saved with no address
// is the user's own words. An upload is kept as a file, which …/file serves and …/file/url signs.
// Asking answers after 0.8s from the items whose words match, naming them. MOCK_SHELF_PDF=off is a
// host with no PDF reader, so `shelf_pdf` isn't advertised. It starts with two ready samples.

const ROOT = "/api/plugins/gots/shelf"
const KINDS = ["read", "watch", "listen", "notes"]
const MAX_UPLOAD = 10 * 1024 * 1024

export const shelfFeatures = () => [
  "shelf",
  "shelf_ask",
  ...(process.env.MOCK_SHELF_PDF === "off" ? [] : ["shelf_pdf"]),
]

const minutes = (words) => (words ? Math.max(1, Math.round(words / 230)) : null)
const wordsOf = (text) =>
  String(text ?? "")
    .split(/\s+/)
    .filter(Boolean).length
const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return ""
  }
}
const kindOf = (url, name = "") =>
  /youtube\.com|youtu\.be|vimeo\.com/.test(url ?? "")
    ? "watch"
    : /\.(mp3|m4a|wav)$/i.test(name) || /podcast|spotify\.com/.test(url ?? "")
      ? "listen"
      : !url && !name
        ? "notes"
        : "read"

const items = new Map()
const asks = new Map()
const files = new Map()

function seed() {
  const now = Date.now()
  const add = (id, at, fields, parts) =>
    items.set(id, {
      id,
      bot: "hermes",
      saved_by: "you",
      how: "app",
      kind: "read",
      url: null,
      file_name: null,
      title: "",
      why: "",
      take: null,
      summary: "",
      points: [],
      tags: [],
      note: null,
      state: "ready",
      step: null,
      error: null,
      done: false,
      later_until: null,
      read_at: null,
      session_id: null,
      created_at: at,
      updated_at: at,
      used: [],
      textParts: parts,
      ...fields,
    })
  add(
    "sh_sample_kv",
    now - 26 * 3600_000,
    {
      url: "https://example.com/kv-cache",
      title: "How a KV cache speeds up decoding",
      why: "For the latency talk",
      take: "Caching keys and values turns each new token into one row of work.",
      summary:
        "A model reuses the keys and values of earlier tokens, so each new token costs one row instead of the whole prompt.",
      points: [
        "Memory grows with context length",
        "Paged caches cut waste",
        "Quantising the cache halves it",
      ],
      tags: ["llm", "latency"],
    },
    [
      {
        title: "Why decoding is slow",
        text: "Without a cache every new token reads the whole prompt again.",
      },
      {
        title: "The cache",
        text: "Keys and values of earlier tokens are kept, so a new token adds one row.",
      },
    ],
  )
  add(
    "sh_sample_tide",
    now - 3 * 86400_000,
    {
      url: "https://example.com/tides",
      title: "Reading a tide table",
      summary: "High and low water, the range between them, and why springs follow the moon.",
      points: ["Two highs a day on most coasts", "Spring tides near full and new moon"],
      tags: ["sea"],
      read_at: now - 2 * 86400_000,
    },
    [
      {
        title: "",
        text: "Most coasts see two high waters a day, about twelve and a half hours apart.",
      },
    ],
  )
}
seed()

function view(item, full = false) {
  const { textParts, used, ...rest } = item
  const words = textParts.reduce((n, p) => n + wordsOf(p.text), 0)
  return {
    ...rest,
    source: hostOf(item.url) || item.file_name || "",
    minutes: minutes(words),
    unread: item.state === "ready" && item.read_at == null,
    parts: full
      ? textParts.map((p, n) => ({ n, title: p.title, minutes: minutes(wordsOf(p.text)) }))
      : textParts.length,
    ...(full ? { used } : {}),
  }
}

/** Reads a saved item the way the host does: fetching, reading, then ready, or failed. */
function readLater(item, noteEvent) {
  const step = (fields) => {
    Object.assign(item, fields, { updated_at: Date.now() })
    noteEvent("shelf", item.id)
  }
  setTimeout(
    () => {
      if (!items.has(item.id)) return
      if (item.url && /blocked/i.test(item.url) && !item.textParts.length)
        return step({ state: "failed", step: null, error: "The page didn't let the host read it." })
      step({ step: "reading" })
      setTimeout(() => {
        if (!items.has(item.id)) return
        if (!item.textParts.length)
          item.textParts = [
            { title: "", text: `What ${item.title || "this page"} says, read by the host.` },
          ]
        step({
          state: "ready",
          step: null,
          title: item.title || hostOf(item.url) || item.file_name || "Saved words",
          take: item.take ?? "The one thing worth keeping from it.",
          summary: item.summary || "A short summary of what it says.",
          points: item.points.length ? item.points : ["The first point", "The second point"],
          tags: item.tags.length ? item.tags : ["saved"],
        })
      }, 800)
    },
    item.url ? 600 : 0,
  )
}

function newItem(fields) {
  const now = Date.now()
  return {
    id: `sh_${Math.random().toString(16).slice(2, 18)}`,
    bot: "hermes",
    saved_by: "you",
    how: "app",
    kind: "read",
    url: null,
    file_name: null,
    title: "",
    why: "",
    take: null,
    summary: "",
    points: [],
    tags: [],
    note: null,
    state: "reading",
    step: "reading",
    error: null,
    done: false,
    later_until: null,
    read_at: null,
    session_id: null,
    created_at: now,
    updated_at: now,
    used: [],
    textParts: [],
    ...fields,
  }
}

/** The items whose words can be looked through, for the search over everything. */
export const readItems = () =>
  [...items.values()].filter((i) => i.state === "ready" || i.state === "link")

function search(query, kind) {
  const terms = String(query ?? "")
    .toLowerCase()
    .split(/\W+/)
    .filter(Boolean)
  const shown = [...items.values()].filter(
    (i) => (i.state === "ready" || i.state === "link") && (!kind || i.kind === kind),
  )
  const scored = shown.flatMap((i) => {
    const about = `${i.title} ${i.why} ${i.summary} ${i.tags.join(" ")}`.toLowerCase()
    const parts = i.textParts.map((p, n) => ({ n, p, low: `${p.title} ${p.text}`.toLowerCase() }))
    const all = (s) => terms.every((t) => s.includes(t))
    const any = (s) => terms.some((t) => s.includes(t))
    const part = parts.find((x) => all(x.low)) ?? parts.find((x) => any(x.low))
    if (!all(about) && !any(about) && !part) return []
    const score = (all(about) ? 2 : 0) + (part ? 1 : 0)
    return [
      {
        score,
        hit: {
          ...view(i),
          ...(part
            ? { match: { part: part.n, title: part.p.title, snippet: part.p.text.slice(0, 240) } }
            : {}),
        },
      },
    ]
  })
  return {
    query: terms.join(" "),
    searched: shown.length,
    items: scored.sort((a, b) => b.score - a.score).map((s) => s.hit),
  }
}

export async function handleShelf(req, res, path, { json, readBody, readRaw, noteEvent }) {
  if (path !== ROOT && !path.startsWith(`${ROOT}/`)) return false
  const fail = (status, message) => (json(res, status, { error: { message } }), true)
  const answer = (item, status = 200) => (
    json(res, status, { object: "gots.shelf.item", item: view(item, true) }),
    true
  )
  const url = new URL(req.url, "http://mock")
  const rest = path.slice(ROOT.length).split("/").filter(Boolean)

  if (!rest.length) {
    if (req.method === "GET") {
      const rows = [...items.values()].sort((a, b) => b.created_at - a.created_at)
      return (
        json(res, 200, {
          object: "gots.shelf",
          items: rows.map((i) => view(i)),
          unavailable: null,
        }),
        true
      )
    }
    const body = await readBody(req)
    const link = String(body.url ?? "").trim()
    const text = String(body.text ?? "").trim()
    if (!link && !text) return fail(400, "Save a link or some words.")
    if (link && !/^https?:\/\//i.test(link)) return fail(400, "That isn't a web address.")
    const item = newItem({
      how: body.how === "share" ? "share" : "app",
      kind: kindOf(link),
      url: link || null,
      title: String(body.title ?? "").trim(),
      why: String(body.why ?? "").trim(),
      step: link ? "fetching" : "reading",
      textParts: text ? [{ title: "", text }] : [],
    })
    if (!link) item.kind = "notes"
    items.set(item.id, item)
    readLater(item, noteEvent)
    return answer(item, 201)
  }

  if (rest[0] === "upload" && rest.length === 1) {
    const data = await readRaw(req)
    if (data.length > MAX_UPLOAD) return fail(413, "The file is larger than 10 MB.")
    const name = url.searchParams.get("name") || "file"
    const type = req.headers["content-type"] || "application/octet-stream"
    if (/pdf/.test(type) && process.env.MOCK_SHELF_PDF === "off")
      return fail(415, "This host can't read PDFs.")
    const item = newItem({
      how: "upload",
      kind: kindOf(null, name) === "notes" ? "read" : kindOf(null, name),
      file_name: name,
      why: url.searchParams.get("why") ?? "",
      textParts: /^text\//.test(type) ? [{ title: "", text: data.toString("utf8") }] : [],
    })
    items.set(item.id, item)
    files.set(item.id, { data, type, name })
    readLater(item, noteEvent)
    return answer(item, 201)
  }

  if (rest[0] === "search" && rest.length === 1) {
    const q = url.searchParams.get("q")
    const kind = url.searchParams.get("kind") || null
    if (!String(q ?? "").trim()) return fail(400, "Search for some words.")
    if (kind && !KINDS.includes(kind)) return fail(400, `kind must be one of ${KINDS.join(", ")}.`)
    return (json(res, 200, { object: "gots.shelf.search", ...search(q, kind) }), true)
  }

  if (rest[0] === "ask" && rest.length === 1) {
    const body = await readBody(req)
    const question = String(body.question ?? "").trim()
    if (!question) return fail(400, "Ask a question.")
    const now = Date.now()
    const ask = {
      id: `sa_${Math.random().toString(16).slice(2, 18)}`,
      bot: "hermes",
      question,
      state: "asking",
      answer: null,
      error: null,
      created_at: now,
      updated_at: now,
    }
    asks.set(ask.id, ask)
    setTimeout(() => {
      const found = search(question, null).items.slice(0, 3)
      Object.assign(ask, {
        state: "answered",
        updated_at: Date.now(),
        answer: found.length
          ? {
              answer: `From your shelf: ${found.map((f) => f.title).join(", ")}.`,
              used: found.map((f) => ({ id: f.id, part: f.match?.part ?? 0 })),
            }
          : { answer: "Nothing on your shelf answers that.", used: [] },
      })
    }, 800)
    return (json(res, 202, { object: "gots.shelf.ask", ask }), true)
  }

  if (rest[0] === "asks" && rest.length === 2) {
    const ask = asks.get(rest[1])
    if (!ask) return fail(404, "No such question.")
    return (json(res, 200, { object: "gots.shelf.ask", ask }), true)
  }

  const item = items.get(rest[0])
  if (!item) return fail(404, "No such item on the shelf.")
  const touched = () => {
    item.updated_at = Date.now()
    noteEvent("shelf", item.id)
  }

  if (rest.length === 1) {
    if (req.method === "GET") return answer(item)
    const body = await readBody(req)
    if (body.title !== undefined && !String(body.title).trim())
      return fail(400, "A title can't be empty.")
    if (body.done !== undefined && typeof body.done !== "boolean")
      return fail(400, "done must be true or false.")
    for (const key of ["why", "title", "summary"])
      if (typeof body[key] === "string") item[key] = body[key].trim()
    if (Array.isArray(body.tags)) item.tags = body.tags.map(String).filter(Boolean)
    if (typeof body.done === "boolean") item.done = body.done
    if ("later_until" in body) item.later_until = body.later_until
    if (body.opened) item.read_at = Date.now()
    touched()
    return answer(item)
  }

  const action = rest.slice(1).join("/")
  if (action === "text") {
    return (
      json(res, 200, {
        object: "gots.shelf.text",
        parts: item.textParts.map((p, n) => ({
          n,
          title: p.title,
          text: p.text,
          minutes: minutes(wordsOf(p.text)),
        })),
      }),
      true
    )
  }
  if (action === "file") {
    const file = files.get(item.id)
    if (!file) return fail(404, "This item has no file.")
    res.writeHead(200, {
      "Content-Type": file.type,
      "Content-Disposition": `inline; filename="${file.name.replace(/"/g, "")}"`,
    })
    res.end(file.data)
    return true
  }
  if (action === "file/url") {
    if (!files.has(item.id)) return fail(404, "This item has no file.")
    const expires = Date.now() + 10 * 60_000
    return (
      json(res, 200, {
        object: "gots.shelf.file_url",
        url: `${ROOT}/${item.id}/file?sig=mock`,
        expires,
      }),
      true
    )
  }
  if (action === "retry") {
    if (item.state !== "failed" && item.state !== "link")
      return fail(409, "Only an item that failed, or a kept link, can be read again.")
    Object.assign(item, { state: "reading", step: item.url ? "fetching" : "reading", error: null })
    touched()
    readLater(item, noteEvent)
    return answer(item)
  }
  if (action === "paste") {
    const body = await readBody(req)
    const text = String(body.text ?? "").trim()
    if (!text) return fail(400, "Paste the text to read.")
    if (item.state === "reading") return fail(409, "This item is still being read.")
    item.textParts = [{ title: "", text }]
    Object.assign(item, { state: "reading", step: "reading", error: null, note: null })
    touched()
    readLater(item, noteEvent)
    return answer(item)
  }
  if (action === "link") {
    if (item.state !== "failed" || !item.url)
      return fail(409, "Only a link that couldn't be read can be kept as a link.")
    Object.assign(item, { state: "link", step: null, error: null })
    touched()
    return answer(item)
  }
  if (action === "remove") {
    items.delete(item.id)
    files.delete(item.id)
    noteEvent("shelf", item.id)
    return (json(res, 200, { object: "gots.shelf.removed", removed: true }), true)
  }
  return fail(404, "Not found")
}
