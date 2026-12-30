/**
 * A visit on the device. The brief form sends the place, what it covers, the diets and when, as
 * edited, and drops the diets once food is not covered; the Scope Gate sends each covered
 * section's points, whether day trips count and where it reads; a bot whose plugin can't plan a
 * visit is refused before anything is posted. The canvas draws what the plugin stored and decides
 * nothing itself: places split by in the city and within reach, each venue with how strongly it
 * meets each diet, a reported strict diet in the warning tone, unconfirmed cards marked, and the
 * venues left out counted. Whether a venue is listed and at what level is the plugin's.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { ReadingStats } from "@/components/reading-stats"
import { VisitCanvas } from "@/components/research-view/visit"
import { VisitBriefForm, VisitScopeForm } from "@/components/visit"
import { db } from "@/lib/db"
import {
  createMission,
  hasReadingStats,
  toDiagnostics,
  toMarkdown,
  typeOf,
  type Claim,
  type Mission,
  type Source,
  type VisitBrief,
  type VisitOutput,
} from "@/lib/research"
import {
  absent,
  botProfile,
  click,
  find,
  findAll,
  findText,
  json,
  mount,
  researchHost,
  type,
} from "./component-kit.tsx"

const BRIEF: VisitBrief = {
  place: { name: "Hurghada", region: "Red Sea Governorate", country: "Egypt" },
  covers: ["centre", "places", "food"],
  diets: ["halal"],
  dietNote: "",
  month: 3,
  interests: "",
  stay: { kinds: ["hotel", "rental"], budget: "any", note: "" },
  plan: {
    centre: ["El Dahar, the old town"],
    places: ["El Mina Mosque", "Mons Porphyrites"],
    food: ["Seafood"],
    stay: [],
  },
  dayTrips: true,
}

function mission(patch: Partial<Mission> = {}): Mission {
  return {
    id: "r_1",
    profileId: "bot-1",
    type: "visit",
    input: "Hurghada in March, I eat halal",
    title: "Visiting Hurghada",
    goal: "Get to know Hurghada before a visit.",
    format: "visit",
    audience: "",
    depth: "overview",
    outline: [],
    sources: ["official", "guides", "reviews", "forums"],
    stage: "brief",
    createdAt: 1,
    found: 0,
    claimCount: 0,
    written: 0,
    formats: [],
    suggestions: [],
    options: [],
    criteria: [],
    visit: BRIEF,
    ...patch,
  }
}

const span = (text: string, cites: string[] = []) => [{ text, cites }]
const CHECKED = Date.UTC(2026, 10, 30)

const SOURCES: Source[] = [
  { id: "s1", title: "Hurghada tourism", url: "https://example.org/a", kind: "official" },
  { id: "s2", title: "Halal board", url: "https://example.org/b", kind: "official" },
  { id: "s3", title: "Reviews", url: "https://example.org/c", kind: "reviews" },
]

const claim = (id: string, source: string, words: string, place?: string): Claim => ({
  id,
  source,
  place,
  text: words,
  snippet: words,
  confidence: "supported",
})

const CLAIMS: Claim[] = [
  claim("c1", "s1", "A fishing village turned resort."),
  claim("c2", "s1", "The mosque stands on the corniche.", "El Mina Mosque"),
  claim("c3", "s1", "Rome quarried purple stone here.", "Mons Porphyrites"),
  claim("c4", "s2", "Bayt Sayadeen is certified halal.", "Bayt Sayadeen"),
  claim("c5", "s3", "Locals say the grill is halal.", "Sakkala Grill House"),
  claim("c6", "s3", "Sakkala is a walk from the marina."),
  claim("c7", "s1", "The resort has its own reef."),
]

const photo = (name: string) => ({
  url: `https://host.test/p/${name}.jpg`,
  alt: name,
  credit: "Ada Lens",
  license: "CC BY-SA 4.0",
  page: `https://commons.test/${name}`,
})

const OUTPUT: VisitOutput = {
  cover: photo("coast"),
  glance: [span("A resort town that grew from a fishing village.", ["c1"])],
  centre: [{ title: "El Dahar", paragraphs: [span("The oldest quarter.", ["c1"])] }],
  history: [span("The town is young.", ["c1"])],
  places: [
    {
      id: "v1",
      name: "El Mina Mosque",
      kind: "Mosque",
      area: "El Dahar",
      group: "city",
      travel: "",
      why: [span("The landmark mosque.", ["c2"])],
      history: [span("Built as the town grew.", ["c2"])],
      practical: [],
      image: photo("mosque"),
      unconfirmed: false,
      checkedAt: CHECKED,
    },
    {
      id: "v4",
      name: "Mons Porphyrites",
      kind: "Roman quarry",
      area: "Eastern Desert",
      group: "reach",
      travel: "About 2 hours by road",
      why: [span("A Roman quarry town.", ["c3"])],
      history: [],
      practical: [],
      unconfirmed: true,
      checkedAt: CHECKED,
    },
  ],
  dishes: [{ name: "Sayadeya", line: [span("Fish over spiced rice.", ["c4"])] }],
  venues: [
    {
      id: "w1",
      name: "Bayt Sayadeen",
      area: "El Dahar",
      cuisine: "Seafood",
      price: "$$",
      why: [span("Fish grilled to order.", ["c4"])],
      diets: [{ diet: "halal", level: "certified", claim: "c4" }],
      image: photo("fish"),
      unconfirmed: false,
      checkedAt: CHECKED,
    },
    {
      id: "w3",
      name: "Sakkala Grill House",
      area: "Sakkala",
      cuisine: "Grill",
      price: "$$",
      why: [span("A family grill.", ["c5"])],
      diets: [{ diet: "halal", level: "reported", claim: "c5" }],
      unconfirmed: true,
      checkedAt: CHECKED,
    },
  ],
  hidden: 6,
  areas: [
    {
      id: "a1",
      name: "Sakkala",
      suits: "First visits, divers",
      why: [span("A walk from the marina.", ["c6"])],
      unconfirmed: false,
      checkedAt: CHECKED,
    },
  ],
  stays: [
    {
      id: "h1",
      name: "Coral Bay Resort",
      kind: "Beach resort",
      area: "Resort strip",
      price: "$$$",
      why: [span("A private beach on its own reef.", ["c7"])],
      practical: [span("Rates include breakfast and dinner.", ["c7"])],
      unconfirmed: false,
      checkedAt: CHECKED,
    },
    {
      id: "h3",
      name: "Dar El Dahar",
      kind: "Guesthouse",
      area: "El Dahar",
      price: "$",
      why: [span("Good value, say reviewers.", ["c6"])],
      practical: [],
      unconfirmed: true,
      checkedAt: CHECKED,
    },
  ],
  checkedAt: CHECKED,
  located: [],
}

const delivered = (patch: Partial<Mission> = {}) =>
  mission({
    stage: "delivered",
    formats: ["visit"],
    found: 3,
    ledger: { sources: SOURCES, claims: CLAIMS },
    outputs: { visit: OUTPUT },
    ...patch,
  })

test("the visit brief confirms the place, what it covers, the diets and when, as edited", async () => {
  const bot = botProfile("visit-brief")
  await db.profiles.put(bot)
  const posts = researchHost(["research", "research_visit"], "visit")
  await mount(<VisitBriefForm mission={mission()} />, async () => {
    assert.equal((find('input[aria-label="Place"]') as HTMLInputElement).value, "Hurghada")
    assert.equal((find('input[aria-label="Country"]') as HTMLInputElement).value, "Egypt")
    assert.equal(findText('[role="checkbox"]', "Halal")?.getAttribute("aria-checked"), "true")
    await type(find('input[aria-label="Country"]'), "")
    assert.ok(
      (findText("button", "Continue") as HTMLButtonElement).disabled,
      "a place with no country is not sent",
    )
    await type(find('input[aria-label="Country"]'), "Egypt")
    await click(findText('[role="checkbox"]', "Vegan"))
    await type(find('input[aria-label="Other dietary needs"]'), "No nuts")
    await type(find('input[aria-label="Interests"]'), "Diving")
    await click(findText("button", "Continue"))
  })
  assert.deepEqual(posts, [
    {
      path: "/api/plugins/gots/research/r_1/brief",
      body: {
        place: { name: "Hurghada", region: "Red Sea Governorate", country: "Egypt" },
        covers: ["centre", "places", "food"],
        diets: ["vegan", "halal"],
        diet_note: "No nuts",
        month: 3,
        interests: "Diving",
        stay_kinds: [],
        budget: "any",
        stay_note: "",
      },
    },
  ])
  await db.profiles.delete(bot.id)
})

test("a visit that leaves food out asks no diets and sends none", async () => {
  const bot = botProfile("visit-no-food")
  await db.profiles.put(bot)
  const posts = researchHost(["research", "research_visit"], "visit")
  await mount(<VisitBriefForm mission={mission()} />, async () => {
    await click(findText('[role="checkbox"]', "Food"))
    absent('[aria-label="Dietary needs"]')
    absent('input[aria-label="Other dietary needs"]')
    await click(findText("button", "Continue"))
  })
  const body = posts[0]?.body as { covers: string[]; diets: string[]; diet_note: string }
  assert.deepEqual(body.covers, ["centre", "places"])
  assert.deepEqual(body.diets, [])
  assert.equal(body.diet_note, "")
  await db.profiles.delete(bot.id)
})

test("the visit Scope Gate sends each section's points, whether day trips count and where it reads", async () => {
  const bot = botProfile("visit-scope")
  await db.profiles.put(bot)
  const posts = researchHost(["research", "research_visit"], "visit")
  await mount(<VisitScopeForm mission={mission({ stage: "scope" })} />, async () => {
    assert.equal(
      findText('[role="radio"]', "Up to 3 hours away")?.getAttribute("aria-checked"),
      "true",
    )
    assert.equal(findAll('input[aria-label^="Point "]').length, 4)
    await click(findText('[role="radio"]', "In the city only"))
    await click(findText('[role="checkbox"]', "Forums"))
    await click(findText("button", "Approve and start research"))
  })
  assert.deepEqual(posts, [
    {
      path: "/api/plugins/gots/research/r_1/start",
      body: {
        plan: BRIEF.plan,
        day_trips: false,
        source_kinds: ["official", "guides", "reviews"],
      },
    },
  ])
  await db.profiles.delete(bot.id)
})

test("a visit that covers no places asks no day trips and sends none", async () => {
  const bot = botProfile("visit-no-day-trips")
  await db.profiles.put(bot)
  const posts = researchHost(["research", "research_visit"], "visit")
  const scoped = mission({
    stage: "scope",
    visit: {
      ...BRIEF,
      covers: ["food"],
      plan: { ...BRIEF.plan, centre: [], places: [], stay: [] },
    },
  })
  await mount(<VisitScopeForm mission={scoped} />, async () => {
    absent('[role="radio"]')
    await click(findText("button", "Approve and start research"))
  })
  assert.equal((posts[0]?.body as { day_trips: unknown }).day_trips, false)
  await db.profiles.delete(bot.id)
})

test("a visit is refused where the plugin lacks research_visit", async () => {
  const posts = researchHost(["research", "research_literature"], "visit")
  await assert.rejects(
    createMission(botProfile("visit-old"), "Hurghada in March", "visit"),
    /needs an update for Visit a place/,
  )
  assert.deepEqual(posts, [], "nothing is posted")
})

/** The guide's part named on its chip: Overview, See, Eat or Stay. */
const part = (name: string) =>
  click(
    findAll('[aria-label="Parts of the guide"] button').find((b) => b.textContent === name) ?? null,
  )
/** A row's detail, opened from the row. */
const open = (row: string) => click(find(`${row} > button`))

test("the visit guide draws places by reach, each venue's diet levels and the venues left out", async () => {
  const cited: string[] = []
  await mount(<VisitCanvas mission={delivered()} onCite={(id) => cited.push(id)} />, async () => {
    // The overview names what each part holds, and the parts wait behind their chips.
    absent('[data-section="places"]')
    assert.match(find('[data-door="places"]')?.textContent ?? "", /El Mina Mosque/)
    await part("See")
    const places = find('[data-section="places"]')?.textContent ?? ""
    assert.ok(places.indexOf("In the city") < places.indexOf("El Mina Mosque"))
    assert.ok(places.indexOf("Within reach") < places.indexOf("Mons Porphyrites"))
    assert.match(find('[data-place="v4"]')?.textContent ?? "", /About 2 hours by road/)
    assert.match(find('[data-place="v4"]')?.textContent ?? "", /Unconfirmed/)
    assert.doesNotMatch(find('[data-place="v1"]')?.textContent ?? "", /Unconfirmed/)
    // A row is scanned; its history waits in the detail it opens.
    assert.doesNotMatch(find('[data-place="v1"]')?.textContent ?? "", /The history behind it/)
    await open('[data-place="v1"]')
    assert.match(find('[data-detail="v1"]')?.textContent ?? "", /The history behind it/)
    await click(find('[data-slot="sheet-close"]') ?? find('[aria-label="Close"]'))

    await part("Eat")
    assert.equal(
      find('[data-venue="w1"] [data-diet="halal"]')?.getAttribute("data-level"),
      "certified",
    )
    assert.match(
      find('[data-venue="w3"] [data-diet="halal"]')?.className ?? "",
      /text-warning-ink/,
      "a reported strict diet wears the warning tone on its row",
    )
    assert.equal(
      find("[data-hidden]")?.textContent,
      "6 more places came up, but nothing confirmed they're halal.",
    )
    await open('[data-venue="w1"]')
    const certified = find('[data-detail="w1"] [data-diet="halal"]')
    assert.match(certified?.textContent ?? "", /Halal · Certified/)
    assert.equal(
      find(`[data-detail="w1"] a[aria-label$="on a map"]`)?.getAttribute("href"),
      "https://www.google.com/maps/search/?api=1&query=Bayt%20Sayadeen%2C%20El%20Dahar%2C%20Hurghada%2C%20Egypt",
    )
    await click(certified?.querySelector("button") ?? null)
  })
  assert.deepEqual(cited, ["c4"])
})

test("a part's map points are asked for once, when the reader opens it, and never on the overview", async () => {
  const asked: string[] = []
  const located = delivered()
  located.outputs.visit = { ...located.outputs.visit!, located: ["food"] }
  await mount(
    <VisitCanvas mission={located} onCite={() => undefined} onLocate={(p) => asked.push(p)} />,
    async () => {
      assert.deepEqual(asked, [], "the overview asks for nothing")
      await part("See")
      await part("Overview")
      await part("See")
      await part("Eat")
      assert.deepEqual(asked, ["places"], "once a part, and a part already looked up not at all")
    },
  )
  // A guide still being written asks for nothing; its cards aren't all there yet.
  const reading = delivered({ stage: "drafting" })
  await mount(
    <VisitCanvas mission={reading} onCite={() => undefined} onLocate={(p) => asked.push(p)} />,
    async () => {
      await part("See")
      assert.deepEqual(asked, ["places"])
    },
  )
})

test("a visit still reading waits under each covered heading and leaves out what it doesn't cover", async () => {
  const reading = mission({
    stage: "reading",
    visit: { ...BRIEF, covers: ["centre", "food"] },
  })
  await mount(<VisitCanvas mission={reading} onCite={() => undefined} />, async () => {
    absent("[data-section]")
    assert.deepEqual(
      findAll('[aria-label="Parts of the guide"] button').map((b) => b.textContent),
      ["Overview", "Eat"],
    )
    assert.deepEqual(
      findAll("h3").map((h) => h.textContent),
      ["At a glance", "City centre"],
    )
    await part("Eat")
    assert.deepEqual(
      findAll("h3").map((h) => h.textContent),
      ["Food"],
    )
  })
  assert.equal(typeOf("visit").read(delivered()), "3 sources · 4 places")
})

test("a visit's Markdown carries the place, its sections, each venue's diets and the count left out", () => {
  const md = toMarkdown(delivered(), "visit")
  assert.match(md, /^# Visiting Hurghada\n\nHurghada, Red Sea Governorate, Egypt\n/)
  assert.match(md, /## City centre\n\n### El Dahar/)
  assert.match(
    md,
    /### Within reach\n\n\*\*Mons Porphyrites\*\* \(Roman quarry · Eastern Desert · About 2 hours by road\) · Unconfirmed/,
  )
  assert.match(md, /\*\*Bayt Sayadeen\*\* \(Seafood · El Dahar · \$\$\)/)
  assert.match(md, /Halal: certified\[4\]/)
  assert.match(md, /Halal: reported\[5\]/)
  assert.match(md, /6 more places came up, but nothing confirmed they're halal\./)
})

test("a visit's pictures carry their credit, and a card the plugin found none for draws none", async () => {
  await mount(<VisitCanvas mission={delivered()} onCite={() => undefined} />, async () => {
    const cover = find("[data-photo] figcaption a")
    assert.equal(cover?.textContent, "Ada Lens · CC BY-SA 4.0")
    assert.equal(cover?.getAttribute("href"), "https://commons.test/coast")
    await part("See")
    assert.equal(
      find('[data-place="v1"] [data-photo] img')?.getAttribute("src"),
      "https://host.test/p/mosque.jpg",
    )
    absent('[data-place="v4"] [data-photo]')
    // A row's thumbnail is too small to carry its credit, so the detail's picture does.
    await part("Eat")
    absent('[data-venue="w1"] figcaption')
    await open('[data-venue="w1"]')
    assert.match(
      find('[data-detail="w1"] figcaption')?.textContent ?? "",
      /Ada Lens · CC BY-SA 4\.0/,
    )
  })
})

test("a visit that covers where to stay sends the kinds of stay, the budget and the note", async () => {
  const bot = botProfile("visit-stay")
  await db.profiles.put(bot)
  const posts = researchHost(["research", "research_visit"], "visit")
  await mount(<VisitBriefForm mission={mission()} />, async () => {
    absent('[aria-label="Budget"]')
    await click(findText('[role="checkbox"]', "Where to stay"))
    assert.equal(findText('[role="checkbox"]', "Hotels")?.getAttribute("aria-checked"), "true")
    assert.equal(
      findText('[role="checkbox"]', "Holiday rentals")?.getAttribute("aria-checked"),
      "true",
    )
    await click(findText('[role="checkbox"]', "Hotels"))
    await click(findText('[role="checkbox"]', "Holiday rentals"))
    assert.ok(
      (findText("button", "Continue") as HTMLButtonElement).disabled,
      "a stay with no kind is not sent",
    )
    await click(findText('[role="checkbox"]', "Holiday rentals"))
    await click(findText('[role="radio"]', "$$"))
    await type(find('input[aria-label="Other stay needs"]'), "A kitchen")
    await click(findText("button", "Continue"))
  })
  const body = posts[0]?.body as Record<string, unknown>
  assert.deepEqual(body.covers, ["centre", "places", "food", "stay"])
  assert.deepEqual(body.stay_kinds, ["rental"])
  assert.equal(body.budget, "mid")
  assert.equal(body.stay_note, "A kitchen")
  await db.profiles.delete(bot.id)
})

const staying = (kinds: ("hotel" | "rental")[]) =>
  delivered({
    visit: {
      ...BRIEF,
      covers: ["stay"],
      stay: { kinds, budget: "any", note: "" },
      plan: { ...BRIEF.plan, stay: ["Areas"] },
    },
  })

test("where to stay draws areas, each searchable for homes where rentals were asked, and hotels", async () => {
  const cited: string[] = []
  await mount(
    <VisitCanvas mission={staying(["hotel", "rental"])} onCite={(id) => cited.push(id)} />,
    async () => {
      await part("Stay")
      const stay = find('[data-section="stay"]')?.textContent ?? ""
      assert.ok(stay.indexOf("Areas") < stay.indexOf("Sakkala"))
      assert.ok(stay.indexOf("Hotels") < stay.indexOf("Coral Bay Resort"))
      assert.match(find('[data-area="a1"]')?.textContent ?? "", /Good for first visits, divers/)
      assert.match(
        find('[data-stay="h1"]')?.textContent ?? "",
        /Beach resort · Resort strip · \$\$\$/,
      )
      assert.match(find('[data-stay="h3"]')?.textContent ?? "", /Unconfirmed/)
      await open('[data-area="a1"]')
      assert.equal(
        find('[data-detail="a1"] a[aria-label="Search homes in Sakkala"]')?.getAttribute("href"),
        "https://www.airbnb.com/s/Sakkala%2C%20Hurghada%2C%20Egypt/homes",
      )
      await click(find('[data-slot="sheet-close"]') ?? find('[aria-label="Close"]'))
      await open('[data-stay="h1"]')
      assert.match(find('[data-detail="h1"]')?.textContent ?? "", /Booking/)
      assert.ok(find('[data-detail="h1"] a[aria-label="Coral Bay Resort on a map"]'))
    },
  )
  await mount(<VisitCanvas mission={staying(["hotel"])} onCite={() => undefined} />, async () => {
    await part("Stay")
    await open('[data-area="a1"]')
    assert.ok(find('[data-detail="a1"]'))
    absent('[data-detail="a1"] a[aria-label^="Search homes"]')
  })
})

test("a visit's Markdown carries where to stay", () => {
  const md = toMarkdown(staying(["rental"]), "visit")
  assert.match(md, /## Where to stay\n\n### Areas\n\n\*\*Sakkala\*\* \(Good for first visits, divers\)/)
  assert.match(md, /\[Search homes in Sakkala\]\(https:\/\/www\.airbnb\.com\/s\//)
  assert.match(md, /\*\*Dar El Dahar\*\* \(Guesthouse · El Dahar · \$\) · Unconfirmed/)
})

test("a visit's reading stats draw the plugin's counts by section and kind, and the venues hidden", async () => {
  const stats = toDiagnostics({
    searches: 31,
    claims: 47,
    cap: 240,
    supported: 29,
    refused: 9,
    unreadable: 18,
    sections: { centre: 6, places: 19, food: 22, stay: 0 },
    things: { place: 8, venue: 11, dish: 4, area: 0, hotel: 0 },
    hidden: 7,
  })
  assert.ok(stats)
  const reading = mission({ stage: "delivered", diagnostics: stats })
  assert.ok(hasReadingStats(reading))
  assert.ok(!hasReadingStats(mission({ stage: "scope", diagnostics: stats })), "nothing read yet")
  await mount(<ReadingStats mission={reading} />, async () => {
    const text = document.body.textContent ?? ""
    assert.match(text, /Claims47 of 240/)
    assert.match(text, /Passages refused9/)
    assert.match(text, /Claims on pages that couldn't be read18/)
    assert.match(text, /Food22/)
    assert.doesNotMatch(text, /Where to stay|Hotels|Areas/)
    assert.match(text, /Places to eat11/)
    assert.match(text, /Places to eat hidden by the diet rule7/)
  })
})

test("reading stats a plugin sends in another shape read as zero rather than as its words", () => {
  const stats = toDiagnostics({ searches: "many", claims: -2, cap: 120, sections: "x" })
  assert.deepEqual(
    {
      searches: stats?.searches,
      claims: stats?.claims,
      sections: stats?.sections,
      hidden: stats?.hidden,
    },
    { searches: 0, claims: 0, sections: undefined, hidden: undefined },
  )
  assert.equal(toDiagnostics(null), undefined)
})
