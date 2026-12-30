// The Gots plugin's search (search.py), for the mock Hermes server: GET …/search?q= answers what
// holds every word typed, each as the start of a word. It looks through the chats this mock keeps
// transcripts of and its shelf; meetings and research are found by name alone.

const ROOT = "/api/plugins/gots/search"
const LIMIT = 30
const WORD = /[\p{L}\p{N}]+/gu

const fold = (text) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()

export const wordsOf = (query) => [...new Set(fold(query).match(WORD) ?? [])]

const holds = (text, words) => {
  const held = fold(text).match(WORD) ?? []
  return words.every((word) => held.some((one) => one.startsWith(word)))
}

const lineOf = (row) => ({ by: row.role === "user" ? "you" : "bot", text: row.content.slice(0, 320) })

function inChats(words, transcripts, titles) {
  return [...transcripts].flatMap(([id, every]) => {
    const rows = every.filter(
      (row) => ["user", "assistant"].includes(row.role) && typeof row.content === "string" && row.content,
    )
    const held = rows.flatMap((row, i) => (holds(row.content, words) ? [i] : []))
    if (!held.length) return []
    const at = held.at(-1)
    return [
      {
        kind: "chat",
        id,
        session: id,
        row: rows[at].id,
        title: titles.get(id) ?? "",
        at: Math.round(rows[at].timestamp * 1000),
        count: held.length,
        ...lineOf(rows[at]),
        before: at > 0 ? lineOf(rows[at - 1]) : null,
        after: at + 1 < rows.length ? lineOf(rows[at + 1]) : null,
      },
    ]
  })
}

function inShelf(words, items) {
  return items.flatMap((item) => {
    const held = item.textParts.filter((part) => holds(part.text, words))
    if (!held.length) return []
    return [
      {
        kind: "shelf",
        id: item.id,
        title: item.title,
        at: item.created_at,
        count: held.length,
        text: held[0].text.slice(0, 320),
        bot: item.bot,
      },
    ]
  })
}

export function handleSearch(req, res, url, { json, transcripts, titles, shelf }) {
  if (req.method !== "GET" || url.pathname !== ROOT) return false
  const words = wordsOf(url.searchParams.get("q"))
  if (!words.length) {
    json(res, 400, { error: { message: "Search for some words." } })
    return true
  }
  const hits = []
  const cut = []
  for (const found of [inChats(words, transcripts, titles), inShelf(words, shelf)]) {
    if (found.length > LIMIT) cut.push(found[0].kind)
    hits.push(...found.sort((a, b) => b.at - a.at).slice(0, LIMIT))
  }
  json(res, 200, { object: "gots.search", query: words.join(" "), hits, cut, missed: [] })
  return true
}
