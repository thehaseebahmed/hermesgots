import assert from "node:assert/strict"
import test from "node:test"

import {
  briefBody,
  briefDraftOf,
  briefProblem,
  cardOf,
  contentOf,
  formatOf,
  kindOf,
  markdownOf,
  missedRoom,
  missionOf,
  missionsOf,
  scopeBody,
  scopeDraftOf,
  scopeProblem,
  stageOf,
  typeOf,
} from "../src/lib/research-plan.ts"

const NOW = Date.UTC(2026, 11, 15, 12)

const row = (more = {}) => ({
  id: "r1",
  type: "learn",
  input: "How do transformers work?",
  title: "How transformers work",
  goal: "Understand attention",
  format: "guide",
  audience: "Just me",
  depth: "overview",
  outline: ["The basics", "Attention"],
  source_kinds: ["docs", "articles", "nonsense"],
  stage: "delivered",
  error: null,
  formats: ["guide"],
  followups: [],
  suggestions: ["What is a KV cache?"],
  options: [],
  criteria: [],
  parts: [],
  terms: [],
  found: 9,
  claims: 30,
  written: 2,
  created_at: NOW - 3_600_000,
  updated_at: NOW - 3_000_000,
  ...more,
})

const LEDGER = {
  sources: [
    { id: "s1", title: "Attention is all you need", url: "https://www.arxiv.org/abs/1706" },
  ],
  claims: [
    {
      id: "c1",
      text: "Attention weighs every token.",
      source: "s1",
      snippet: "weighs",
      confidence: "supported",
    },
    {
      id: "c2",
      text: "It scales with length squared.",
      source: "s1",
      snippet: "",
      confidence: "uncertain",
    },
  ],
}

test("a mission is read in the host's shape, unknown kinds of source dropped", () => {
  const m = missionOf(row())
  assert.equal(m.type, "learn")
  assert.deepEqual(m.sources, ["docs", "articles"])
  assert.equal(m.followups, 0)
  assert.equal(m.error, "")
  assert.equal(missionOf({}), undefined)
  const list = missionsOf({ missions: [row(), { nope: 1 }], unavailable: "" })
  assert.equal(list.missions.length, 1)
})

test("a host without follow-ups leaves Missed something? out", () => {
  const { followups: _f, ...older } = row()
  assert.equal(missionOf(older).followups, undefined)
})

test("kinds and types map both ways, review being the literature type", () => {
  assert.equal(kindOf("literature"), "review")
  assert.equal(typeOf("review"), "literature")
  assert.equal(formatOf("Narrative review"), "review")
})

test("stages read as the screen draws them", () => {
  assert.equal(stageOf(missionOf(row({ stage: "brief", busy: "brief" }))), "drafting")
  assert.equal(stageOf(missionOf(row({ stage: "brief" }))), "brief")
  assert.equal(stageOf(missionOf(row({ stage: "scope" }))), "scope")
  assert.equal(stageOf(missionOf(row({ stage: "drafting" }))), "writing")
  assert.equal(stageOf(missionOf(row({ stage: "reading", error: "Search failed" }))), "failed")
  assert.equal(stageOf(missionOf(row())), "done")
})

test("a working card counts in the host's own measures", () => {
  const reading = cardOf(missionOf(row({ stage: "reading", found: 4, claims: 4 })), "p1", NOW)
  assert.equal(reading.meter, "4 sources · 4 claims")
  assert.ok(reading.fill > 0 && reading.fill < 100)
  const writing = cardOf(missionOf(row({ stage: "drafting", written: 1 })), "p1", NOW)
  assert.equal(writing.meter, "Section 2 of 2")
  const done = cardOf(missionOf(row()), "p1", NOW)
  assert.equal(done.group, "week")
  assert.match(done.at, /^Today/)
})

test("a guide's sentences carry their claims, and a flagged one carries none", () => {
  const m = missionOf(
    row({
      ledger: LEDGER,
      outputs: {
        guide: {
          sections: [
            {
              title: "The basics",
              paragraphs: [
                [
                  { text: "Attention weighs every token. ", cites: ["c1"] },
                  { text: "It is magic.", flagged: true },
                ],
              ],
            },
          ],
        },
      },
    }),
  )
  const c = contentOf(m, NOW)
  assert.equal(c.secs[0][0], "The basics")
  assert.deepEqual(c.secs[0][1], [
    ["Attention weighs every token. ", "c1"],
    ["It is magic.", ""],
  ])
  assert.equal(c.src.s1.site, "arxiv.org")
  assert.equal(c.cl.c2[3], true)
  assert.equal(c.sum, "Attention weighs every token.")
  const md = markdownOf(m, c)
  assert.match(md, /^# How transformers work/)
  assert.match(md, /Attention weighs every token\. \[1\]/)
  assert.match(md, /1\. Attention weighs every token\. \(https:\/\/www\.arxiv\.org\/abs\/1706\)/)
})

test("a fact-check's verdict, sides and plain-words change are read", () => {
  const m = missionOf(
    row({
      type: "verify",
      ledger: LEDGER,
      outputs: {
        verdict: {
          verdict: {
            label: "partly_supported",
            why: "Mostly true.",
            parts: [{ part: "p1", for: ["c1"], against: ["c2", "c9"] }],
          },
          change: ["A bigger study."],
        },
      },
    }),
  )
  const c = contentOf(m, NOW)
  assert.equal(c.verdict, "Partly supported")
  assert.deepEqual(c.pro, [["Attention weighs every token.", "c1"]])
  assert.deepEqual(c.con, [["It scales with length squared.", "c2"]])
  assert.deepEqual(c.secs, [["What would change this", [["A bigger study.", ""]]]])
})

test("a comparison keeps every score's reason, the weights, the totals and each side's answer", () => {
  const m = missionOf(
    row({
      type: "compare",
      ledger: LEDGER,
      options: [
        { id: "o1", name: "Cosmos DB" },
        { id: "o2", name: "Postgres" },
      ],
      criteria: [
        { id: "k1", name: "Cost", weight: 5 },
        { id: "k2", name: "Works offline", weight: 2 },
      ],
      decision: {
        ranking: [
          { option: "o2", total: 81, ruled_out: false, thin: [] },
          { option: "o1", total: 78, ruled_out: false, thin: ["k2"] },
        ],
        leader: "o2",
        close: false,
      },
      outputs: {
        memo: {
          options: [
            {
              id: "o1",
              name: "Cosmos DB",
              case: ["Managed.", "Billed."],
              rebuttal: ["Costs add up."],
            },
            {
              id: "o2",
              name: "Postgres",
              case: [[{ text: "Free.", cites: ["c1"] }]],
              rebuttal: [],
            },
          ],
          scores: {
            o1: {
              k1: { score: 3, reason: "Bills monthly.", claims: ["c2"], flagged: false },
              k2: { score: 6, reason: "", claims: [], flagged: true },
            },
            o2: { k1: { score: 9, reason: "Free.", claims: ["c1", "c2"], flagged: false } },
          },
          ruled_out: [{ option: "o1", criterion: "k2", claim: "c2" }],
          verdict: ["Postgres.", "Cosmos DB costs more."],
          flip: ["If money is no object."],
        },
      },
    }),
  )
  const memo = contentOf(m, NOW).memo
  assert.deepEqual(memo.opts, ["Postgres", "Cosmos DB"])
  assert.deepEqual(memo.totals, [81, 78])
  assert.equal(memo.best, 0)
  // The host didn't call it close, so there's no close call and no margin.
  assert.equal(memo.close, -1)
  assert.equal("margin" in memo, false)
  assert.deepEqual(
    memo.rows.map((r) => [r.name, r.weight]),
    [
      ["Cost", 5],
      ["Works offline", 2],
    ],
  )
  assert.deepEqual(memo.rows[0].cells[0], { score: 9, why: [["Free.", "c1", ["c2"]]], thin: false })
  assert.deepEqual(memo.rows[0].cells[1], {
    score: 3,
    why: [["Bills monthly.", "c2"]],
    thin: false,
  })
  assert.deepEqual(memo.rows[1].cells[0], { score: null, why: [], thin: true })
  assert.deepEqual(memo.rows[1].cells[1], { score: 6, why: [], thin: true })
  assert.deepEqual(memo.out, [{ option: 1, row: 1, claim: "c2" }])
  assert.deepEqual(memo.verdict, [[["Postgres.", ""]], [["Cosmos DB costs more.", ""]]])
  assert.deepEqual(memo.cases[1], {
    name: "Cosmos DB",
    case: [[["Managed.", ""]], [["Billed.", ""]]],
    answer: [[["Costs add up.", ""]]],
  })
})

const threeWay = (decision, ruledOut, extra = {}) =>
  contentOf(
    missionOf(
      row({
        type: "compare",
        ledger: LEDGER,
        options: [
          { id: "o1", name: "Cosmos DB" },
          { id: "o2", name: "Postgres" },
          { id: "o3", name: "SQLite" },
        ],
        criteria: [{ id: "k1", name: "Cost", weight: 5 }],
        decision,
        outputs: {
          memo: {
            options: [],
            scores: {
              o1: { k1: { score: 8, reason: "Cheap at first.", claims: [], flagged: false } },
              o2: { k1: { score: 9, reason: "Free.", claims: ["c1"], flagged: false } },
              o3: { k1: { score: 8, reason: "Free.", claims: ["c1"], flagged: false } },
            },
            ruled_out: ruledOut,
            verdict: ["Postgres."],
            flip: [],
            ...extra,
          },
        },
      }),
    ),
    NOW,
  ).memo

test("a close call skips a ruled-out runner-up and keeps the host's margin", () => {
  const memo = threeWay(
    {
      ranking: [
        { option: "o2", total: 80, ruled_out: false, thin: [] },
        { option: "o1", total: 79, ruled_out: true, thin: [] },
        { option: "o3", total: 77, ruled_out: false, thin: [] },
      ],
      leader: "o2",
      margin: 3,
      close: true,
    },
    [{ option: "o1", criterion: "k1", claim: "c2" }],
    { judged_by: { provider: "anthropic", model: "claude-test" } },
  )
  assert.deepEqual(memo.opts, ["Postgres", "Cosmos DB", "SQLite"])
  assert.equal(memo.best, 0)
  assert.equal(memo.close, 2)
  assert.equal(memo.margin, 3)
  assert.equal(memo.judge, "claude-test")
  // A reason with no claim behind it has no source, even when the host didn't flag it.
  assert.deepEqual(memo.rows[0].cells[1], { score: 8, why: [["Cheap at first.", ""]], thin: true })
})

test("with every option ruled out there is no pick", () => {
  const memo = threeWay(
    {
      ranking: [
        { option: "o2", total: 80, ruled_out: true, thin: [] },
        { option: "o1", total: 79, ruled_out: true, thin: [] },
        { option: "o3", total: 77, ruled_out: true, thin: [] },
      ],
      leader: null,
      margin: null,
      close: false,
    },
    [
      { option: "o1", criterion: "k1", claim: "c2" },
      { option: "o2", criterion: "k1", claim: "c2" },
      { option: "o3", criterion: "k1", claim: "c2" },
    ],
  )
  assert.equal(memo.best, -1)
  assert.equal(memo.close, -1)
  assert.equal("margin" in memo, false)
  assert.equal("judge" in memo, false)
  assert.equal(memo.out.length, 3)
})

test("Missed something? has room for three a round, up to twelve sections", () => {
  assert.equal(missedRoom(missionOf(row())), 3)
  assert.equal(missedRoom(missionOf(row({ outline: Array(11).fill("x") }))), 1)
  assert.equal(missedRoom(missionOf(row({ outline: Array(12).fill("x") }))), 0)
})

test("a learn brief needs a goal and who it's for, and sends only its own fields", () => {
  const m = missionOf(row({ stage: "brief" }))
  const d = briefDraftOf(m)
  assert.equal(briefProblem("learn", d), "")
  assert.equal(briefProblem("learn", { ...d, audience: " " }), "Say who it’s for")
  assert.deepEqual(briefBody("learn", d), {
    title: "How transformers work",
    goal: "Understand attention",
    audience: "Just me",
    format: "guide",
    depth: "overview",
  })
})

test("a compare brief weighs 2 to 6 things and 2 to 5 options", () => {
  const m = missionOf(
    row({
      type: "compare",
      stage: "brief",
      options: [
        { id: "o1", name: "Postgres" },
        { id: "o2", name: "SQLite" },
      ],
      criteria: [
        { id: "k1", name: "Speed", weight: 3 },
        { id: "k2", name: "Cost", weight: 9 },
      ],
    }),
  )
  const d = briefDraftOf(m)
  assert.equal(briefProblem("compare", d), "")
  assert.equal(briefProblem("compare", { ...d, options: ["One", " "] }), "Compare 2 to 5 options")
  const body = briefBody("compare", d)
  assert.deepEqual(body.options, ["Postgres", "SQLite"])
  assert.deepEqual(body.criteria, [
    { name: "Speed", weight: 3 },
    { name: "Cost", weight: 5 },
  ])
})

test("a review's years fall from 1800 to next year, the first before the last", () => {
  const m = missionOf(
    row({ type: "literature", stage: "brief", review: { criteria: ["Peer reviewed"] } }),
  )
  const d = briefDraftOf(m)
  assert.equal(briefProblem("literature", d), "")
  const bounds = `A year is from 1800 to ${new Date().getFullYear() + 1}`
  assert.equal(briefProblem("literature", { ...d, fromYear: "20" }), bounds)
  assert.equal(briefProblem("literature", { ...d, fromYear: "1700" }), bounds)
  assert.equal(briefProblem("literature", { ...d, toYear: "9999" }), bounds)
  assert.equal(
    briefProblem("literature", { ...d, fromYear: "2020", toYear: "2010" }),
    "The first year comes before the last",
  )
  assert.equal(briefBody("literature", { ...d, fromYear: "2020" }).from_year, 2020)
})

test("a visit brief leaves out what it doesn't cover, and any time of year is null", () => {
  const m = missionOf(
    row({
      type: "visit",
      stage: "brief",
      visit: {
        place: { name: "Lisbon", region: "", country: "Portugal" },
        covers: ["centre", "places"],
        diets: ["vegan"],
        stay_kinds: ["hotel"],
        month: 0,
      },
    }),
  )
  const d = briefDraftOf(m)
  assert.equal(briefProblem("visit", d), "")
  const body = briefBody("visit", d)
  assert.deepEqual(body.diets, [])
  assert.deepEqual(body.stay_kinds, [])
  assert.equal(body.month, null)
  assert.equal(
    briefProblem("visit", { ...d, visit: { ...d.visit, covers: [] } }),
    "Pick at least one thing to cover",
  )
})

test("the outline gate checks the plan and sends each kind's own body", () => {
  const learn = missionOf(row({ stage: "scope", source_kinds: [] }))
  const d = scopeDraftOf(learn)
  assert.deepEqual(d.sources, ["docs", "articles"])
  assert.equal(scopeProblem(learn, d), "")
  assert.equal(scopeProblem(learn, { ...d, sources: [] }), "Pick at least one kind of source")
  assert.equal(
    scopeProblem(learn, { ...d, outline: Array(7).fill("x") }),
    "The outline holds 6 sections",
  )
  assert.deepEqual(scopeBody(learn, d), {
    outline: ["The basics", "Attention"],
    source_kinds: ["docs", "articles"],
  })

  const review = missionOf(
    row({ type: "literature", stage: "scope", review: { queries: ["attention"], cap: 20 } }),
  )
  assert.deepEqual(scopeBody(review, scopeDraftOf(review)), {
    queries: ["attention"],
    cap: 20,
    preprints: true,
  })

  const visit = missionOf(
    row({
      type: "visit",
      stage: "scope",
      source_kinds: ["guides"],
      visit: { covers: ["centre"], plan: { centre: ["Old town"] }, day_trips: true },
    }),
  )
  assert.deepEqual(scopeBody(visit, scopeDraftOf(visit)), {
    plan: { centre: ["Old town"] },
    day_trips: false,
    source_kinds: ["guides"],
  })
})

test("Learn keeps original paragraphs, cited practice questions, and a checked summary", () => {
  const guide = {
    sections: [
      {
        title: "The basics",
        paragraphs: [
          [{ text: "Attention weighs every token.", cites: ["c1"] }],
          [{ text: "There is more.", cites: ["c2"] }],
        ],
      },
    ],
  }
  const quiz = {
    questions: [
      { question: "What weighs tokens?", choices: ["Attention", "Nothing"], answer: 0, cite: "c1" },
    ],
  }
  const c = contentOf(missionOf(row({ ledger: LEDGER, outputs: { guide, quiz } })), NOW)
  assert.equal(c.guide[0][1].length, 2)
  assert.equal(c.quiz[0][3], "c1")
  assert.equal(c.learnSummary[0][1], "c1")
  assert.ok(c.learnSummary.every(([, id]) => !c.cl[id][3]))
  const pending = contentOf(
    missionOf(
      row({
        ledger: LEDGER,
        pending: { reason: "rewrite" },
        stage: "drafting",
        outputs: { guide: { sections: [] }, quiz: { questions: [] } },
        revisions: [{ number: 1, reason: "first", at: NOW, outputs: { guide, quiz } }],
      }),
    ),
    NOW,
  )
  assert.deepEqual(pending.guide, c.guide)
  assert.deepEqual(pending.quiz, c.quiz)
})

test("Verify retains the stored independent-domain counts, part stances, checked date and search lanes", () => {
  const m = missionOf(
    row({
      type: "verify",
      input: "Original words",
      restatement: "Neutral words",
      parts: [{ id: "p1", text: "First part" }],
      terms: ["literal"],
      strictness: "reputable",
      ledger: {
        ...LEDGER,
        claims: LEDGER.claims.map((c, i) => ({
          ...c,
          part: "p1",
          lane: i === 0 ? "against" : "for",
          stance: i === 0 ? "supports" : "context",
        })),
      },
      searches: { for: ["support query"], against: [] },
      outputs: {
        verdict: {
          checked_at: NOW,
          tags: [{ claim: "c1", part: "p1", stance: "supports" }],
          verdict: {
            label: "thin",
            why: "Stored reason.",
            sources: 1,
            leads: 1,
            parts: [
              {
                part: "p1",
                stance: "thin",
                direction: "supports",
                supporting: 1,
                refuting: 0,
                for: ["c1"],
                against: [],
              },
            ],
          },
          change: [[{ text: "A new study.", cites: ["c1"] }]],
        },
      },
    }),
  )
  const c = contentOf(m, NOW)
  const v = c.verification
  assert.equal(c.verdict, "Thin evidence")
  assert.equal(v.independentSources, 1)
  assert.equal(v.uncheckedLeads, 1)
  assert.equal(v.checkedAt, NOW)
  assert.equal(v.original, "Original words")
  assert.equal(v.restatement, "Neutral words")
  assert.deepEqual(v.parts, [
    {
      part: "p1",
      text: "First part",
      stance: "thin",
      direction: "supports",
      supporting: 1,
      refuting: 0,
      for: ["c1"],
      against: [],
    },
  ])
  assert.deepEqual(v.searches, { for: ["support query"], against: [] })
  assert.deepEqual(v.findings[0], {
    id: "c1",
    part: "p1",
    lane: "against",
    stance: "supports",
    judgedParts: ["p1"],
  })
  assert.deepEqual(v.change, [[["A new study.", "c1"]]])
  const legacy = contentOf(
    missionOf(
      row({
        type: "verify",
        outputs: {
          verdict: {
            verdict: {
              label: "cant_tell",
              why: "Legacy",
              parts: [{ part: "p1", for: [], against: [] }],
            },
          },
        },
      }),
    ),
    NOW,
  ).verification
  assert.equal(legacy.independentSources, undefined)
  assert.equal(legacy.parts[0].supporting, undefined)
  assert.equal(legacy.parts[0].stance, undefined)
  assert.equal(legacy.searches, undefined)
})

test("Visit keeps credited pictures, checked facts, dietary levels and real map points", async () => {
  const { VISIT_EXAMPLE } = await import("../src/components/research-visit-example.ts")
  const m = missionOf(VISIT_EXAMPLE)
  const c = contentOf(m, NOW)
  const g = c.visitGuide
  assert.equal(g.cover.credit, "Stand-in drawing")
  assert.equal(g.brief.place.name, "Hurghada")
  assert.equal(g.brief.month, 3)
  assert.deepEqual(g.located, ["places", "food", "stay"])
  assert.equal(g.hidden, 2)
  assert.equal(g.cards.filter((c) => c.category === "place").length, 5)
  const mosque = g.cards.find((c) => c.id === "v1")
  assert.deepEqual(mosque.point, { lat: 27.2295, lng: 33.8436 })
  assert.equal(mosque.facts[0].claim, "c6")
  assert.equal(mosque.areaId, "a2")
  assert.deepEqual(mosque.tags, ["Landmark", "Sea views"])
  assert.equal(mosque.history[0][0][1], "c1")
  const venue = g.cards.find((c) => c.id === "w1")
  assert.equal(venue.price, "$$")
  assert.equal(venue.diets[0].level, "certified")
  assert.equal(venue.diets[0].claim, "c14")
  assert.equal(g.cards.find((c) => c.id === "w3").diets[0].level, "reported")
  assert.equal(
    g.cards.find((c) => c.id === "h2").facts.length,
    0,
    "unchecked rate is not a checked fact",
  )
  assert.equal(g.cards.find((c) => c.id === "v3").unconfirmed, true)
  const md = markdownOf(m, c)
  assert.match(md, /Outside prayer times \[6\]/)
  assert.match(md, /Halal: certified \[14\]/)
  assert.match(md, /2 venues omitted/)
  const gluten = structuredClone(VISIT_EXAMPLE)
  gluten.outputs.visit.venues[0].diets[0].diet = "gluten_free"
  const glutenMission = missionOf(gluten)
  const glutenMd = markdownOf(glutenMission, contentOf(glutenMission, NOW))
  assert.match(glutenMd, /Gluten-free: certified \[14\]/)
  assert.doesNotMatch(glutenMd, /gluten_free:/)
  const invalid = structuredClone(VISIT_EXAMPLE)
  const p = invalid.outputs.visit.places[0]
  p.image = { url: "javascript:alert(1)", credit: "bad" }
  p.point = { lat: 100, lng: 33 }
  p.facts = [
    { kind: "hours", value: "invented", claim: "c7" },
    { kind: "duration", value: "Missing", claim: "missing" },
  ]
  const bad = contentOf(missionOf(invalid), NOW).visitGuide.cards.find((c) => c.id === "v1")
  assert.equal(bad.image, undefined)
  assert.equal(bad.point, undefined)
  assert.deepEqual(bad.facts, [])
  const legacy = contentOf(
    missionOf(
      row({
        type: "visit",
        outputs: { visit: { places: [{ name: "A place", why: [[{ text: "A note" }]] }] } },
      }),
    ),
    NOW,
  ).visitGuide
  assert.equal(legacy.cards.length, 1)
  assert.equal(legacy.cards[0].image, undefined)
  assert.deepEqual(legacy.located, [])
  assert.equal(legacy.hidden, undefined)
  assert.equal(legacy.cards[0].checkedAt, undefined)
})

test("literature review keeps host paper metadata, exact counts, filters, method and references", async () => {
  const { REVIEW_EXAMPLE } = await import("../src/components/research-review-example.ts")
  const m = missionOf(REVIEW_EXAMPLE)
  const c = contentOf(m, NOW)
  const r = c.review
  assert.equal(c.nsrc, 4)
  assert.equal(c.funnel, "7 found · 6 screened · 4 included · 2 read in full")
  assert.equal(r.question, REVIEW_EXAMPLE.goal)
  assert.deepEqual(r.funnel.excluded, [
    ["Human participants", 1],
    ["Off topic", 1],
  ])
  assert.equal(r.funnel.unsure, 1)
  assert.equal(r.funnel.unscreened, 1)
  assert.deepEqual(r.read, { full: 2, abstract: 2, metadata: 0 })
  assert.equal(r.dropped, 2)
  assert.deepEqual(r.themes[0].claims, ["c4", "c9", "c11"])
  assert.equal(r.themes[0].full, 2)
  assert.equal(r.themes[1].full, 0)
  assert.equal(r.themes[0].paragraphs[0][0][1], "c4")
  assert.equal(r.papers.find((p) => p.id === "s4").screening, "unsure")
  assert.equal(r.papers.find((p) => p.id === "s4").level, "abstract")
  assert.equal(r.papers.find((p) => p.id === "s3").failedCriterion, "Human participants")
  assert.equal(r.papers.find((p) => p.id === "s2").preprint, true)
  assert.equal(r.fields.c5, "limitation")
  assert.equal(r.references.length, 4)
  assert.equal(r.disagreements[0].a, "c4")
  assert.equal(r.disagreements[0].b, "c9")
  assert.deepEqual(r.method.queries, REVIEW_EXAMPLE.review.queries)
  const md = markdownOf(m, c)
  assert.match(md, /## Where findings differ/)
  assert.match(md, /## References/)
  assert.match(md, /## Search and eligibility/)
  const legacy = contentOf(
    missionOf(
      row({
        type: "literature",
        outputs: {
          review: { themes: [{ title: "Legacy", paragraphs: [[{ text: "A finding" }]] }] },
        },
      }),
    ),
    NOW,
  )
  assert.equal(legacy.review.read, undefined)
  assert.equal(legacy.review.funnel, undefined)
  assert.equal(legacy.review.themes[0].full, undefined)
  assert.doesNotMatch(legacy.sum, /0 read in full/)
})
