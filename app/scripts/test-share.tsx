/**
 * A shared mission, from the envelope the app seals to the page a stranger opens. Every type's frozen
 * v1 envelope (`scripts/fixtures/share-v1/`) reads and draws, so a share made today still opens after
 * the views move on. The envelope carries only what a reader needs: never the question, always the
 * quotes, and a visit's preferences and a verification's searches only where the sharer keeps them.
 * What the page opens is a stranger's input: a link that isn't http(s) is no
 * link, a picture that isn't Commons's is no picture, a newer or damaged share says so, and a share
 * that reads but won't draw shows a sentence rather than a blank page.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { contentOf } from "@/lib/research-plan"
import { sealShare } from "@/lib/share-crypto"
import { readShare, SHAREABLE, shareEnvelope } from "@/lib/share-format"
import { loadShare } from "@/share/load"
import { SharePage, SharedView, SITE_URL } from "@/share/share-page"
import { absent, click, find, mount, settle } from "./component-kit.tsx"
import { SHARE_PREVIEWS } from "../share-previews/previews.mjs"

const DEFAULT_SHARE_OPTIONS = { preferences: false, searches: false }
type ShareEnvelope = ReturnType<typeof shareEnvelope>

const text = () => document.body.textContent ?? ""
const findAll = (selector: string) => [...document.querySelectorAll(selector)]
const findText = (selector: string, label: string) =>
  findAll(selector).find((one) => one.textContent?.includes(label)) ?? null

const TYPES = ["learn", "compare", "verify", "literature", "visit"] as const
const fixture = (type: (typeof TYPES)[number]): ShareEnvelope =>
  JSON.parse(readFileSync(new URL(`./fixtures/share-v1/${type}.json`, import.meta.url), "utf8"))

/** What each type's canvas draws that no other part of the page does. */
const DRAWS: Record<(typeof TYPES)[number], string> = {
  learn: "What tides work is, in plain words",
  compare: "Node.js",
  verify: "The association is causal",
  literature: "What a night without sleep does to working memory",
  visit: "El Mina Mosque",
}

test("every shareable type has a preview, and only those types do", () => {
  // The share build, its check and the cards read the type list off the previews: a type shared
  // without one would have no page of its own and a link no messenger could describe.
  assert.deepEqual(Object.keys(SHARE_PREVIEWS).sort(), [...SHAREABLE].sort())
  assert.deepEqual([...TYPES].sort(), [...SHAREABLE].sort())
})

for (const type of TYPES) {
  test(`a frozen v1 ${type} share reads and draws`, async () => {
    const shared = readShare(fixture(type))
    assert.equal(shared.mission.type, type)
    assert.equal(shared.mission.stage, "delivered")
    assert.equal(shared.sharedAt, Date.UTC(2026, 11, 2, 12))
    await mount(<SharedView shared={shared} expiresAt={Date.UTC(2026, 11, 9)} />, async () => {
      assert.ok(find("h1")?.textContent?.includes(shared.mission.title))
      if (type === "visit") await click(findText('[role="tab"]', "See"))
      assert.ok(text().includes(DRAWS[type]), `the ${type} workspace draws`)
      assert.ok(find("[data-dates]")?.textContent?.includes("Link works until"))
      assert.equal(find("[data-cta] a")?.getAttribute("href"), SITE_URL)
      absent('[role="alert"]', "nothing about it is damaged")
    })
  })
}

test("a citation opens its claim, with the passage it was checked against", async () => {
  const shared = readShare(fixture("learn"))
  await mount(<SharedView shared={shared} />, async () => {
    const chip = find('button[aria-label^="Claim "]')
    const id = `c${chip?.getAttribute("aria-label")?.replace("Claim ", "")}`
    await click(chip)
    const [words, , quote] = contentOf(shared.mission, 0).cl[id]!
    const sheet = find('[role="dialog"]')?.textContent ?? ""
    assert.ok(sheet.includes(words), "the claim")
    assert.ok(quote && sheet.includes(quote), "its passage")
  })
})

test("a shared guide offers only the formats it holds, and nothing a reader can't do", async () => {
  await mount(<SharedView shared={readShare(fixture("learn"))} />, async () => {
    absent('[role="status"]')
    for (const words of ["Make a", "Research further", "Reading stats"])
      assert.ok(!findText("button, h2", words), `no ${words}`)
  })
})

test("a shared review says when its papers were searched for", async () => {
  await mount(<SharedView shared={readShare(fixture("literature"))} />, async () => {
    await click(findText('[role="tab"]', "Method"))
    const searched = findText("dt", "Searched")?.nextElementSibling?.textContent ?? ""
    assert.match(searched, /2026/)
  })
})

test("a guide's section keeps the follow-up question it answers", async () => {
  const asked = structuredClone(fixture("learn")) as { mission: Record<string, any> }
  asked.mission.outputs.guide.sections[0].question = "Why two tides a day?"
  await mount(<SharedView shared={readShare(asked)} />, async () => {
    assert.ok(text().includes("Why two tides a day?"))
  })
})

test("a shared visit offers no map, whose tiles the page's policy refuses", async () => {
  await mount(<SharedView shared={readShare(fixture("visit"))} />, async () => {
    for (const tab of ["See", "Eat", "Stay"]) {
      const at = findText('[role="tab"]', tab)
      if (!at) continue
      await click(at)
      assert.ok(!findText("button", "Show map"), `no map under ${tab}`)
    }
  })
})

/** A delivered mission as the plugin answers it, with everything a share must leave behind. */
function raw() {
  const mission = structuredClone(fixture("visit").mission) as Record<string, any>
  mission.stage = "delivered"
  mission.input = "A halal weekend for my family, under $200 a night"
  mission.researcher = { provider: "anthropic", model: "claude-opus-5-5" }
  mission.writer = { provider: "openai", model: "gpt-6" }
  mission.revisions = [{ number: 1, reason: "first" }]
  mission.diagnostics = { searched: 40 }
  mission.followups = [{ questions: ["?"] }]
  mission.suggestions = ["Where to park"]
  mission.id = "r_secret"
  mission.error = "boom"
  mission.searches = { for: ["coffee heart"], against: ["coffee safe"] }
  mission.visit = {
    ...mission.visit,
    diets: ["halal"],
    diet_note: "No pork",
    budget: "mid",
    stay_note: "Kids",
  }
  mission.outputs.visit.hidden = 3
  mission.outputs.visit.venues[0].diets = [{ diet: "halal", level: "certified", claim: "c1" }]
  mission.ledger.claims[0].diet = ["halal"]
  return mission
}

test("a share carries no bot, model, history or diagnostics, and none of the chosen-off fields", () => {
  const envelope = shareEnvelope(raw(), DEFAULT_SHARE_OPTIONS, 5)
  const words = JSON.stringify(envelope)
  for (const word of [
    "claude-opus",
    "gpt-6",
    "revisions",
    "diagnostics",
    "followups",
    "Where to park",
    "r_secret",
    "boom",
  ])
    assert.ok(!words.includes(word), `a share leaves out ${word}`)
  assert.ok(!words.includes("my family"), "the question stays behind")
  assert.ok(!words.includes("coffee heart"), "the searches stay behind")
  // The guide's own prose may name a diet; what stays behind is every field that records one.
  assert.ok(!/No pork|Kids/.test(words), "the notes stay behind")
  const visit = envelope.mission.visit as Record<string, unknown>
  // Only what the page draws travels; the preferences are not there to blank.
  assert.deepEqual(
    Object.keys(visit).sort(),
    ["covers", "day_trips", "month", "place", "plan", "stay_kinds"]
      .filter((key) => key in visit)
      .sort(),
  )
  for (const key of ["diets", "diet_note", "interests", "budget", "stay_note"])
    assert.ok(!(key in visit), `the visit's ${key} stays behind`)
  assert.ok((envelope.mission.outputs as any).visit.venues.every((v: any) => !v.diets.length))
  assert.ok((envelope.mission.ledger as any).claims.every((c: any) => !("diet" in c)))
  assert.equal((envelope.mission.outputs as any).visit.hidden, 0)
  assert.ok((envelope.mission.ledger as any).claims[0].snippet, "quotes always travel")
  assert.deepEqual(Object.keys(envelope).sort(), ["mission", "sharedAt", "type", "v"])
})

test("what the sharer turns on travels; the question never does and the quotes always do", () => {
  const envelope = shareEnvelope(raw(), { preferences: true, searches: true }, 5)
  const words = JSON.stringify(envelope)
  assert.ok(!words.includes("my family"), "the question never travels")
  assert.ok(words.includes("coffee heart"))
  assert.ok(words.includes("No pork"))
  assert.equal((envelope.mission.outputs as any).visit.venues[0].diets[0].level, "certified")
  assert.ok((envelope.mission.ledger as any).claims.every((c: { snippet: string }) => c.snippet))
})

test("only a delivered mission of a type the page draws is shared", () => {
  assert.throws(
    () => shareEnvelope({ ...raw(), stage: "reading" }, DEFAULT_SHARE_OPTIONS),
    /finished/,
  )
  assert.throws(
    () => shareEnvelope({ ...raw(), type: "prepare" }, DEFAULT_SHARE_OPTIONS),
    /can't be shared/,
  )
})

const hostile = (change: (mission: Record<string, any>) => void, base = fixture("learn")) => {
  const envelope = structuredClone(base) as ShareEnvelope & { mission: Record<string, any> }
  change(envelope.mission)
  return envelope
}

test("a link that isn't http(s) is no link, and a picture that isn't Commons's is no picture", async () => {
  const learn = readShare(
    hostile((m) => {
      m.ledger.sources[0].url = "javascript:alert(document.domain)"
      m.ledger.sources[1].url = "data:text/html,<script>1</script>"
    }),
  )
  assert.equal(learn.mission.ledger?.sources[0].url, "")
  assert.equal(learn.mission.ledger?.sources[1].url, "")
  const visit = readShare(
    hostile((m) => {
      m.outputs.visit.cover.url = "https://tracker.example/pixel.gif"
      m.outputs.visit.places[0].image.url = "http://upload.wikimedia.org/x.jpg"
      m.outputs.visit.places[1].image.page = "javascript:alert(1)"
    }, fixture("visit")),
  )
  assert.equal(visit.mission.outputs?.visit?.cover, undefined)
  const places = visit.mission.outputs?.visit?.cards.filter((card) => card.category === "place")
  assert.equal(places?.[0]?.image, undefined)
  assert.ok(places?.[1]?.image, "the picture itself is Commons's")
  assert.equal(places[1].image.page, undefined)
  await mount(<SharedView shared={visit} />, async () => {
    assert.ok(
      findAll("img").every((img) =>
        img.getAttribute("src")?.startsWith("https://upload.wikimedia.org/"),
      ),
    )
    assert.ok(findAll("a[href]").every((a) => /^https?:/.test(a.getAttribute("href") ?? "")))
  })
})

test("fields a share never carries are dropped, however they were put there", () => {
  const shared = readShare(
    hostile((m) => {
      m.researcher = { provider: "x", model: "leak" }
      m.profileId = "bot"
      m.error = "Something broke"
      m.busy = "brief"
    }),
  )
  assert.ok(!JSON.stringify(shared.mission).includes("leak"))
  assert.equal(shared.mission.error, "")
  assert.equal(shared.mission.busy, undefined)
})

test("a newer, damaged, oversized or empty share says why", () => {
  assert.throws(() => readShare({ ...fixture("learn"), v: 2 }), /newer Gots/)
  assert.throws(() => readShare({ ...fixture("learn"), v: "1" }), /damaged/)
  assert.throws(() => readShare("nope"), /damaged/)
  assert.throws(() => readShare({ ...fixture("learn"), type: "prepare" }), /can't show/)
  assert.throws(() => readShare({ ...fixture("learn"), type: "verify" }), /damaged/)
  assert.throws(() => readShare(hostile((m) => (m.goal = "x".repeat(20_001)))), /too large/)
  const deep = hostile((m) => {
    let node: Record<string, unknown> = {}
    m.outline = node
    for (let i = 0; i < 40; i++) node = node.next = {}
  })
  assert.throws(() => readShare(deep), /too large/)
  assert.throws(() => readShare(hostile((m) => delete m.outputs)), /nothing to show/)
})

test("a share that reads but won't draw shows a sentence, not a blank page", async () => {
  const shared = readShare(fixture("learn"))
  // The reader turns every wrong type into an empty one, so the hole is made behind it.
  shared.mission.outputs = { guide: [{ title: "Broken", paragraphs: null as never }] }
  const error = console.error
  console.error = () => {}
  try {
    await mount(<SharedView shared={shared} />, async () => {
      assert.ok(text().includes("Part of this share is damaged"))
      assert.ok(find("h1")?.textContent?.includes(shared.mission.title))
      assert.ok(find("[data-cta]"), "the page around it still stands")
    })
  } finally {
    console.error = error
  }
})

test("the page opens a sealed share from its link, and says why one can't be opened", async () => {
  const { bytes, key } = await sealShare(fixture("compare"))
  const id = "A".repeat(22)
  const asked: string[] = []
  const fetcher = (async (url: string) => {
    asked.push(url)
    return url.includes(id)
      ? new Response(bytes, { headers: { "X-Gots-Expires": String(Date.UTC(2026, 11, 9)) } })
      : new Response("{}", { status: 404 })
  }) as typeof fetch
  const opened = await loadShare(`/r/${id}`, `#${key}`, fetcher)
  assert.equal(opened.kind, "ready")
  assert.deepEqual(asked, [`/api/share?id=${id}`])
  await mount(<SharePage load={() => Promise.resolve(opened)} />, async () => {
    await settle()
    assert.ok(text().includes("Bun, Node.js or Deno"))
  })

  const gone = await loadShare(`/r/${"B".repeat(22)}`, `#${key}`, fetcher)
  assert.deepEqual(gone, { kind: "failed", reason: "This share has expired or was deleted." })
  assert.equal((await loadShare(`/r/${id}`, "", fetcher)).kind, "failed")
  assert.equal((await loadShare("/r/short", `#${key}`, fetcher)).kind, "failed")
  const huge = (async () => new Response(new Uint8Array(600 * 1024))) as unknown as typeof fetch
  assert.deepEqual(await loadShare(`/r/${id}`, `#${key}`, huge), {
    kind: "failed",
    reason: "This share is damaged.",
  })
  assert.equal((await loadShare(`/r/stress-test/${id}`, `#${key}`, fetcher)).kind, "ready")
  const typed = await loadShare(`/r/compare/${id}`, `#${key}`, fetcher)
  assert.equal(typed.kind, "ready", "a link's type is for its preview, and the page ignores it")
  const wrong = await loadShare(`/r/${id}`, `#${(await sealShare({})).key}`, fetcher)
  assert.deepEqual(wrong, { kind: "failed", reason: "This link's key doesn't open this share." })
  await mount(<SharePage load={() => Promise.resolve(wrong)} />, async () => {
    await settle()
    assert.ok(findText("[data-reason]", "doesn't open"))
    assert.ok(find("[data-cta]"))
  })
})

test("a share made by a newer Gots offers Try again, and a damaged one does not", async () => {
  const id = "C".repeat(22)
  const serve = (bytes: Uint8Array) => (async () => new Response(bytes)) as unknown as typeof fetch
  const newer = await sealShare({ ...fixture("learn"), v: 2 })
  const later = await loadShare(`/r/${id}`, `#${newer.key}`, serve(newer.bytes))
  assert.equal(later.kind === "failed" && later.retry, true)
  await mount(<SharePage load={() => Promise.resolve(later)} />, async () => {
    await settle()
    assert.ok(findText("[data-reason]", "newer Gots"))
    assert.ok(findText("button", "Try again"))
  })
  const damaged = await loadShare(`/r/${id}`, `#${newer.key}`, serve(new Uint8Array(40)))
  assert.equal(damaged.kind === "failed" && damaged.retry, undefined)
  await mount(<SharePage load={() => Promise.resolve(damaged)} />, async () => {
    await settle()
    assert.ok(!findText("button", "Try again"))
  })
})
