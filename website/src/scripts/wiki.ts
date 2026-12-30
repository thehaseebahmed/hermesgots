/**
 * The wiki's script: the search, a Copy button on each command, and the menu folded on a phone.
 * Without it every page still reads and every link still works.
 */

const wide = matchMedia("(min-width: 900px)")
const menu = document.querySelector<HTMLDetailsElement>("[data-wiki-menu]")
if (menu) {
  const fit = () => (menu.open = wide.matches)
  fit()
  wide.addEventListener("change", fit)
  // The menu scrolls by itself on a wide screen, so bring the open page's row into it. Only the menu
  // moves: scrollIntoView would take the page along.
  const here = menu.querySelector<HTMLElement>('[aria-current="page"]')
  if (here && wide.matches) menu.scrollTop = here.offsetTop - menu.offsetTop - menu.clientHeight / 2
}

document.querySelectorAll<HTMLElement>(".wiki-page pre").forEach((pre) => {
  // A command is copied; a drawing in text isn't.
  if (pre.dataset.language === "text" || !navigator.clipboard) return
  const button = document.createElement("button")
  button.type = "button"
  button.className = "wiki-copy"
  button.textContent = "Copy"
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText((pre.querySelector("code")?.textContent ?? "").trimEnd())
      button.textContent = "Copied"
    } catch {
      button.textContent = "Couldn’t copy"
    }
    setTimeout(() => (button.textContent = "Copy"), 1600)
  })
  const frame = document.createElement("div")
  frame.className = "wiki-code"
  pre.replaceWith(frame)
  frame.append(pre, button)
})

interface Row {
  href: string
  title: string
  description: string
  headings: [text: string, slug: string][]
  text: string
}

const search = document.querySelector<HTMLElement>("[data-wiki-search]")
const input = search?.querySelector("input")
const results = search?.querySelector<HTMLElement>("[data-wiki-results]")

if (search && input && results) {
  search.hidden = false
  let rows: Promise<Row[]> | undefined
  const load = () =>
    (rows ??= fetch("/wiki/search.json").then((res) => {
      if (!res.ok) throw new Error(String(res.status))
      return res.json() as Promise<Row[]>
    }))

  const line = (text: string, href?: string, sub?: string) => {
    const item = document.createElement("li")
    const body = document.createElement(href ? "a" : "p")
    if (href) (body as HTMLAnchorElement).href = href
    body.textContent = text
    if (sub) {
      const small = document.createElement("span")
      small.textContent = sub
      body.append(small)
    }
    item.append(body)
    return item
  }

  /** The words around the first match, so a reader sees why the page is listed. */
  const around = (text: string, word: string) => {
    const at = text.toLowerCase().indexOf(word)
    if (at < 0) return undefined
    const start = Math.max(0, text.lastIndexOf(" ", Math.max(0, at - 40)))
    return `${start ? "…" : ""}${text.slice(start, at + 70).trim()}…`
  }

  const find = async () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) {
      results.hidden = true
      return
    }
    let all: Row[]
    try {
      all = await load()
    } catch {
      rows = undefined
      results.replaceChildren(line("The search didn’t load. Try again."))
      results.hidden = false
      return
    }
    const found = all
      .map((row) => {
        const title = row.title.toLowerCase()
        const text = row.text.toLowerCase()
        const heading = row.headings.find(([name]) => words.every((word) => name.toLowerCase().includes(word)))
        // Every word has to be on the page; where it is decides the order.
        const score = words.reduce((sum, word) => {
          if (sum < 0 || !(title.includes(word) || text.includes(word))) return -1
          return sum + (title.includes(word) ? 20 : 0) + Math.min(text.split(word).length - 1, 8)
        }, 0)
        return { row, heading, score: score < 0 ? 0 : score + (heading ? 15 : 0) }
      })
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
    results.replaceChildren(
      ...(found.length
        ? found.map(({ row, heading }) =>
            heading
              ? line(row.title, `${row.href}#${heading[1]}`, heading[0])
              : line(row.title, row.href, around(row.text, words[0]!)),
          )
        : [line("Nothing found. Try another word.")]),
    )
    results.hidden = false
  }

  input.addEventListener("focus", () => void load().catch(() => (rows = undefined)), { once: true })
  input.addEventListener("input", () => void find())
  search.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      input.value = ""
      results.hidden = true
      input.focus()
    } else if (event.key === "Enter" && event.target === input) {
      results.querySelector("a")?.click()
    }
  })
}
