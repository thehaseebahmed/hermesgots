/** Fictional literature-review fixture matching the mock Hermes host's stored output; no live papers. */
const paperSource = (
  id: string,
  title: string,
  year: number,
  venue: string,
  authors: string[],
  doi: string,
  more: { preprint?: boolean } = {},
) => ({
  id,
  title,
  url: `https://doi.org/${doi}`,
  kind: "papers",
  doi,
  year,
  venue,
  authors,
  preprint: false,
  screening: "found",
  screen_reason: "",
  screen_fails: "",
  evidence_level: null,
  dropped: 0,
  ...more,
})
const REVIEW_PAPERS = [
  paperSource(
    "s1",
    "Sleep loss and working memory: a randomised trial",
    2021,
    "Sleep",
    ["Ada Okafor", "Lin Wei", "Marta Ruiz"],
    "10.1000/sleep.2021.014",
  ),
  paperSource(
    "s2",
    "A short nap restores recall after a night awake",
    2023,
    "PsyArXiv",
    ["Jonas Berg", "Priya Nair"],
    "10.1000/psyarxiv.nap23",
    { preprint: true },
  ),
  paperSource(
    "s3",
    "Sleep deprivation and spatial memory in mice",
    2020,
    "Neuroscience Letters",
    ["Ken Ito"],
    "10.1000/nl.2020.77",
  ),
  paperSource(
    "s4",
    "Chronic sleep restriction and working memory in shift workers",
    2019,
    "Occupational Medicine",
    ["Sofia Lindqvist", "Omar Haddad"],
    "10.1000/om.2019.203",
  ),
  paperSource(
    "s5",
    "The coffee market after 2020",
    2022,
    "Journal of Commodity Markets",
    ["Rui Costa"],
    "10.1000/jcm.2022.9",
  ),
  paperSource(
    "s6",
    "Total sleep deprivation and executive function: a review of 31 studies",
    2022,
    "Sleep Medicine Reviews",
    [
      "Hannah Weiss",
      "Tomás Vega",
      "Ife Adeyemi",
      "Carl Brandt",
      "Mei Tanaka",
      "Lucas Moreau",
      "Anika Shah",
    ],
    "10.1000/smr.2022.101",
  ),
  paperSource(
    "s7",
    "Sleep and cognition across adolescence",
    2024,
    "Developmental Science",
    ["Noor Rahman"],
    "10.1000/ds.2024.55",
  ),
]
/** How each paper is screened, in the index's order, and what is read of the included ones. */
const REVIEW_SCREENING = [
  {
    screening: "include",
    screen_reason: "A trial of sleep loss and working memory in adults.",
    evidence_level: "full",
    dropped: 1,
  },
  {
    screening: "include",
    screen_reason: "Measures recall after sleep loss in adults.",
    evidence_level: "abstract",
  },
  { screening: "exclude", screen_fails: "Human participants", screen_reason: "An animal study." },
  {
    screening: "unsure",
    screen_reason: "The abstract doesn't say how memory was measured.",
    evidence_level: "abstract",
    dropped: 1,
  },
  { screening: "exclude", screen_fails: "Off topic", screen_reason: "About commodity prices." },
  {
    screening: "include",
    screen_reason: "Reviews studies of sleep deprivation and executive function.",
    evidence_level: "full",
  },
  { screening: "unscreened" },
]
const REVIEW_CLAIMS = [
  {
    id: "c1",
    source: "s1",
    field: "question",
    text: "Does one night without sleep impair working memory in healthy adults?",
    snippet:
      "We tested whether one night of total sleep deprivation impairs working memory in healthy adults.",
  },
  {
    id: "c2",
    source: "s1",
    field: "design",
    text: "trial",
    snippet: "Participants were randomly assigned to a night of sleep or a night of wakefulness.",
  },
  {
    id: "c3",
    source: "s1",
    field: "sample",
    text: "Sixty healthy adults aged 18 to 35.",
    snippet: "Sixty healthy adults (aged 18 to 35) completed the protocol.",
  },
  {
    id: "c4",
    source: "s1",
    field: "finding",
    text: "Accuracy on a working memory task fell by 12% after a night awake.",
    snippet:
      "Accuracy on the n-back task fell by 12% after sleep deprivation relative to rested controls.",
  },
  {
    id: "c5",
    source: "s1",
    field: "limitation",
    text: "A small sample drawn from one university.",
    snippet: "The sample was small and drawn from a single university.",
  },
  {
    id: "c6",
    source: "s2",
    field: "design",
    text: "trial",
    snippet:
      "In a randomised crossover design, participants either napped for 30 minutes or stayed awake.",
  },
  {
    id: "c7",
    source: "s2",
    field: "finding",
    text: "A 30-minute nap restored recall to its rested level.",
    snippet: "A 30-minute nap restored recall to baseline in 40 students.",
  },
  {
    id: "c8",
    source: "s4",
    field: "sample",
    text: "A cohort of 212 night-shift nurses.",
    snippet: "We followed a cohort of 212 night-shift nurses for twelve months.",
  },
  {
    id: "c9",
    source: "s4",
    field: "finding",
    text: "Chronic short sleep did not change working memory accuracy.",
    snippet:
      "Working memory accuracy did not differ between nurses sleeping under five hours and those sleeping longer.",
  },
  {
    id: "c10",
    source: "s6",
    field: "design",
    text: "review",
    snippet: "We reviewed 31 studies of total sleep deprivation and executive function.",
  },
  {
    id: "c11",
    source: "s6",
    field: "finding",
    text: "Across studies, attention suffered more than working memory.",
    snippet:
      "Deficits were largest for sustained attention and smaller and less consistent for working memory.",
  },
  {
    id: "c12",
    source: "s6",
    field: "limitation",
    text: "Most of the studies were small and short.",
    snippet:
      "Most included studies had fewer than 40 participants and a single night of deprivation.",
  },
].map((claim) => ({ confidence: "supported", ...claim }))
const REVIEW_THEMES = [
  {
    id: "t1",
    title: "What a night without sleep does to working memory",
    claims: ["c4", "c9", "c11"],
    papers: 3,
    full: 2,
    paragraphs: [
      [
        { text: "One night awake lowered accuracy on a working memory task.", cites: ["c4"] },
        { text: " Chronic short sleep, in a cohort of nurses, did not.", cites: ["c9"] },
        {
          text: " Across many studies the effect on working memory was smaller and less consistent than on attention.",
          cites: ["c11"],
        },
      ],
    ],
  },
  {
    id: "t2",
    title: "Recovery",
    claims: ["c7"],
    papers: 1,
    full: 0,
    paragraphs: [
      [
        {
          text: "A short nap brought recall back to its rested level in one preprint.",
          cites: ["c7"],
        },
        { text: " How long that lasts is not known.", flagged: true },
      ],
    ],
  },
]
const REVIEW_FUNNEL = {
  index: "OpenAlex",
  keyed: false,
  found: 7,
  duplicates: 2,
  screened: 6,
  included: 4,
  unsure: 1,
  excluded: { "Human participants": 1, "Off topic": 1 },
  unscreened: 1,
}
const reference = (
  s: Pick<
    (typeof REVIEW_PAPERS)[number],
    "authors" | "year" | "title" | "venue" | "preprint" | "url"
  >,
) =>
  `${s.authors.length > 6 ? s.authors.slice(0, 6).join(", ") + ", et al." : s.authors.join(", ")} (${s.year}). ${s.title}. ${s.venue}.${s.preprint ? " Preprint." : ""} ${s.url}`

const date = Date.UTC(2026, 11, 12, 12)
const method = {
  field: "Cognitive psychology",
  from_year: 2018,
  to_year: 2026,
  criteria: [
    "Human participants",
    "Measures working memory or recall",
    "Original research or evidence review",
  ],
  queries: [
    "sleep deprivation working memory adults",
    "sleep restriction memory performance",
    "nap recovery recall",
  ],
  cap: 25,
  preprints: true,
  index: "OpenAlex",
}
const papers = REVIEW_PAPERS.map((p, i) => ({ ...p, ...REVIEW_SCREENING[i] }))
const included = papers.filter((p) => p.screening === "include" || p.screening === "unsure")
export const REVIEW_EXAMPLE = {
  id: "review-example",
  type: "literature",
  stage: "delivered",
  input: "How does sleep loss affect working memory?",
  title: "Sleep loss and working memory",
  goal: "How does sleep loss affect working memory in adults, and what helps recovery?",
  format: "review",
  formats: ["review"],
  created_at: date,
  updated_at: date,
  found: included.length,
  claims: REVIEW_CLAIMS.length,
  written: 1,
  revisions: [{ number: 1, reason: "first", at: date }],
  review: method,
  funnel: { ...REVIEW_FUNNEL, searched_at: date },
  ledger: {
    sources: papers,
    claims: REVIEW_CLAIMS.map((c) => ({
      ...c,
      theme: REVIEW_THEMES.find((t) => t.claims.includes(c.id))?.id,
    })),
  },
  outputs: {
    review: {
      themes: REVIEW_THEMES,
      disagreements: [
        {
          a: "c4",
          b: "c9",
          theme: "t1",
          about: "Whether losing sleep lowers working memory accuracy.",
        },
      ],
      gaps: [
        [
          {
            text: "The studies were small and mostly looked at a single night.",
            cites: ["c5", "c12"],
          },
        ],
      ],
      method,
      funnel: REVIEW_FUNNEL,
      read: { full: 2, abstract: 2, metadata: 0 },
      dropped: 2,
      references: included.map((s) => ({ source: s.id, text: reference(s) })),
    },
  },
}
