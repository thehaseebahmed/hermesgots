/**
 * What the Research board draws: Hermes's missions, as the host keeps them (a kind, a brief, an
 * outline with the kinds of source to read, then reading, writing and review), and what a finished
 * one came back with: its sources, the claims taken from them and the write-up built from those
 * claims, every sentence tied to one. The board's clock stands at Tuesday 15 December, so every story
 * reads the same.
 */
import {
  BookMarkedIcon,
  BookOpenTextIcon,
  FileTextIcon,
  GlobeIcon,
  LayersIcon,
  MapPinIcon,
  ScaleIcon,
  ShieldCheckIcon,
  UsersIcon,
  VideoIcon,
  type LucideIcon,
} from "lucide-react"

import type {
  Cell,
  Content,
  Depth,
  Kind,
  Memo,
  Mission,
  Seg,
  Source,
  SourceKind,
  Stage,
  Verdict,
} from "@/lib/research-plan"
import { GREEN_FILL, GREEN_SOFT, GREEN_TEXT } from "./work-marks"

export type { Content, Depth, Kind, Mission, Seg, Source, SourceKind, Stage, Verdict }

export interface KindSpec {
  name: string
  short: string
  icon: LucideIcon
  /** What the ask box suggests while this kind is picked. */
  ex: string
  /** The formats it is written as, as the app names them. Only a guide has more than one. */
  outs: string[]
  /** The pill's tint and ink, and the answer panel's wash. */
  soft: string
  text: string
  wash: string
}

/** The five kinds the plugin runs today, each in its own tone. */
export const KINDS: Record<Kind, KindSpec> = {
  learn: {
    name: "Learn & understand",
    short: "Learn",
    icon: BookOpenTextIcon,
    ex: "Explain how transformers work, starting from the basics",
    outs: ["Guide", "Quiz", "Glossary"],
    soft: "bg-info/12",
    text: "text-info",
    wash: "bg-info/6",
  },
  compare: {
    name: "Compare & decide",
    short: "Compare",
    icon: ScaleIcon,
    ex: "Postgres or Cosmos DB?",
    outs: ["Memo"],
    soft: "bg-merged/12",
    text: "text-merged",
    wash: "bg-merged/6",
  },
  verify: {
    name: "Verify a claim",
    short: "Verify",
    icon: ShieldCheckIcon,
    ex: "Does evidence support X?",
    outs: ["Verdict"],
    soft: GREEN_SOFT,
    text: GREEN_TEXT,
    wash: "bg-primary/6 dark:bg-success/8",
  },
  review: {
    name: "Literature review",
    short: "Review",
    icon: LayersIcon,
    ex: "What does research say about X?",
    // The app calls it narrative wherever the format is named: it follows no registered protocol.
    outs: ["Narrative review"],
    soft: "bg-warning/16",
    text: "text-warning-ink",
    wash: "bg-warning/8",
  },
  visit: {
    name: "Visit a place",
    short: "Visit",
    icon: MapPinIcon,
    ex: "Three days in Lisbon in March",
    outs: ["Visit guide"],
    soft: "bg-destructive/10",
    text: "text-destructive-ink",
    wash: "bg-destructive/6",
  },
}

export const KIND_ORDER: Kind[] = ["learn", "compare", "verify", "review", "visit"]

/** The three the plan names that no host runs yet. */
export const SOON = ["Prepare for something", "Investigate & create", "Brainstorm"]

/** The kinds of source the outline gate offers: these for every kind but a visit. */
export const SOURCE_KINDS: Partial<Record<SourceKind, [string, LucideIcon]>> = {
  papers: ["Papers", FileTextIcon],
  docs: ["Official docs", BookMarkedIcon],
  articles: ["Articles and blogs", GlobeIcon],
  videos: ["Videos and talks", VideoIcon],
  forums: ["Forums", UsersIcon],
}

/** A visit's own kinds of source. */
export const VISIT_KINDS: Partial<Record<SourceKind, [string, LucideIcon]>> = {
  official: ["Official sites", GlobeIcon],
  guides: ["Travel guides", BookMarkedIcon],
  reviews: ["Reviews", UsersIcon],
  forums: ["Forums", UsersIcon],
}

export const sourceKind = (k: SourceKind): [string, LucideIcon] =>
  SOURCE_KINDS[k] ?? VISIT_KINDS[k] ?? ["Articles and blogs", GlobeIcon]

export const MISSIONS: Mission[] = [
  {
    id: "n1",
    kind: "compare",
    who: "hermes",
    stage: "brief",
    at: "Today at 08:40",
    title: "Which e-reader for reading PDFs?",
    q: "Which e-reader is best for reading PDFs and papers?",
    goal: "Pick one e-reader that shows A4 PDFs and papers well, for under €400.",
    format: "Memo",
    aud: "Just me",
    depth: "overview",
    outline: [
      "The e-readers worth a look",
      "How each one shows an A4 PDF",
      "Notes, battery and price",
      "The pick",
    ],
    options: ["Kindle Scribe", "reMarkable Paper Pro", "Kobo Elipsa 2E"],
    criteria: ["How A4 PDFs look", "Notes", "Battery", "Price"],
    look: { docs: true, articles: true, videos: true, forums: true },
  },
  {
    id: "n2",
    kind: "learn",
    who: "hermes",
    stage: "scope",
    at: "Today at 07:55",
    title: "Local-first sync explained",
    q: "Explain local-first sync, starting from the basics",
    goal: "Understand how local-first apps keep devices in sync, well enough to judge it for Gots.",
    format: "Guide",
    aud: "A developer new to sync",
    depth: "deep",
    outline: [
      "What “local-first” means",
      "How devices agree on changes",
      "Conflicts, and who wins",
      "Running a sync server",
      "Where it fits in an app like Gots",
    ],
    look: { papers: true, docs: true, articles: true },
  },
  {
    id: "k1",
    kind: "learn",
    who: "hermes",
    stage: "reading",
    at: "Today at 07:10",
    title: "Running LLMs on a home server",
    src: 9,
    claims: 23,
    srcMax: 18,
    depth: "deep",
  },
  {
    id: "k2",
    kind: "compare",
    who: "hermes",
    stage: "writing",
    at: "Today at 06:30",
    title: "Tailscale or WireGuard for the home server?",
    src: 14,
    claims: 38,
    part: 3,
    parts: 5,
    depth: "overview",
  },
  {
    id: "f1",
    kind: "compare",
    who: "hermes",
    stage: "failed",
    at: "Yesterday at 21:10",
    title: "Best budget mechanical keyboards",
    src: 6,
    claims: 11,
    depth: "overview",
    error: "Something went wrong: the web search tool didn’t answer.",
  },
  {
    id: "r1",
    kind: "learn",
    who: "hermes",
    stage: "done",
    at: "Dec 12",
    group: "week",
    title: "How transformers work",
    depth: "deep",
  },
  {
    id: "r2",
    kind: "compare",
    who: "hermes",
    stage: "done",
    at: "Dec 11",
    group: "week",
    title: "Postgres or Cosmos DB for Gots sync?",
    depth: "deep",
  },
  {
    id: "r3",
    kind: "verify",
    who: "hermes",
    stage: "done",
    at: "Dec 10",
    group: "week",
    title: "Does dark mode save battery on phones?",
    depth: "overview",
  },
  {
    id: "r4",
    kind: "visit",
    who: "hermes",
    stage: "done",
    at: "Dec 3",
    group: "earlier",
    title: "Lisbon in March",
    depth: "overview",
  },
  {
    id: "r5",
    kind: "review",
    who: "hermes",
    stage: "done",
    at: "Nov 28",
    group: "earlier",
    title: "Small language models on phones",
    depth: "deep",
  },
]

/** What another bot finished, for a super agent's list. */
export const OTHERS_MISSIONS: Mission[] = [
  {
    id: "s1",
    kind: "compare",
    who: "scout",
    stage: "done",
    at: "Dec 13",
    group: "week",
    title: "Fujifilm X-T5 or X-S20?",
    depth: "overview",
  },
]

/** The tone each verdict wears, as the app's verdict card colours them. */
export const VERDICT_TONE: Record<Verdict, string> = {
  Supported: GREEN_FILL,
  "Partly supported": "bg-warning",
  Disputed: "bg-warning",
  "Thin evidence": "bg-warning",
  Refuted: "bg-destructive",
  "Not supported": "bg-muted-foreground",
  "Can’t tell": "bg-muted-foreground",
}

const S = (t: string, site: string, kind: SourceKind, quote: string): Source => ({
  t,
  site,
  kind,
  quote,
})

/** One score out of 10 with the judge's reason and the claim behind it; none makes it thin. */
const cell = (score: number, why: string, claim?: string): Cell => ({
  score,
  why: [[why, claim ?? ""]],
  thin: !claim,
})

/** The comparison as the host decides it: weighted scores with reasons, totals out of 100. */
const R2_MEMO: Memo = {
  opts: ["Postgres", "SQLite + sync", "Cosmos DB"],
  rows: [
    {
      name: "Cost",
      weight: 5,
      cells: [
        cell(9, "Free, and runs on the home server you already have.", "c3"),
        cell(9, "Free, and the sync layer is open source too.", "c8"),
        cell(3, "Bills every month for reserved throughput and stored data.", "c2"),
      ],
    },
    {
      name: "Works offline",
      weight: 4,
      cells: [
        cell(6, "The phone keeps a cache; the server holds the main copy.", "c5"),
        cell(9, "The phone holds the main copy, so it works fully offline.", "c5"),
        cell(6, "No source covered working offline with its SDK."),
      ],
    },
    {
      name: "Effort to run",
      weight: 3,
      cells: [
        cell(9, "People who run it at home say it needs little looking after.", "c6"),
        cell(5, "A sync layer leaves conflicts for you to handle.", "c9"),
        cell(9, "Fully managed: no server to patch or back up.", "c11"),
      ],
    },
    {
      name: "Fits your stack",
      weight: 2,
      cells: [
        cell(9, "The plugin already speaks SQL, and backups run on the same box.", "c7"),
        cell(6, "Needs a sync service the plugin doesn’t run yet.", "c10"),
        cell(4, "Ties sync to Azure, which nothing else in Gots uses.", "c12"),
      ],
    },
  ],
  totals: [81, 77, 53],
  best: 0,
  close: 1,
  margin: 4,
  out: [],
  verdict: [
    [["Postgres fits Gots sync best: it costs nothing on the home server you already run, and people who run it at home say it needs little care.", "c3", ["c6"]]],
    [["SQLite with a sync layer is a close second, and wins if working offline matters most.", "c5"], [" Cosmos DB works, but it adds a monthly bill and ties you to Azure.", "c2", ["c12"]]],
  ],
  flip: [[["If Gots must work for days without the server, SQLite with a sync layer takes the lead.", "c5"]]],
  cases: [
    {
      name: "Postgres",
      case: [
        [["Postgres runs on the home server you already keep on, so it adds no bill and no new account.", "c3"], [" People who run it at home call it the most boring part of their setup, in a good way.", "c6"]],
        [["Its weak spot is working offline. The phone keeps a cache and the server holds the main copy, which is fine for a few hours without the server.", "c5"]],
      ],
      answer: [
        [["SQLite with a sync layer is stronger offline, but it leaves conflict handling to you, and that is where sync bugs live.", "c9"]],
      ],
    },
    {
      name: "SQLite + sync",
      case: [
        [["With the main copy on the phone, Gots works fully offline and syncs when it can.", "c5"], [" It costs nothing to run.", "c8"]],
        [["It needs a sync service, which the plugin doesn’t run yet.", "c10"]],
      ],
      answer: [
        [["Postgres needs the server for every write: when the server is down, so is sync.", "c5"]],
      ],
    },
    {
      name: "Cosmos DB",
      case: [
        [["Cosmos DB is fully managed, so there is nothing to patch or back up.", "c11"]],
        [["It bills each month for the throughput you reserve and the data you store.", "c2"]],
      ],
      answer: [
        [["The bill is small at Gots’ size, but it ties sync to Azure, which nothing else in Gots uses.", "c12"]],
      ],
    },
  ],
}

export const CONTENT: Record<string, Content> = {
  r1: {
    sum: "A transformer reads a whole passage at once and lets every word look at every other word. That step, called attention, is stacked many times over, and it’s what lets the model follow meaning across long text.",
    src: {
      s1: S(
        "Attention Is All You Need",
        "arxiv.org",
        "papers",
        "We propose a new simple network architecture, the Transformer, based solely on attention mechanisms.",
      ),
      s2: S(
        "The Illustrated Transformer",
        "jalammar.github.io",
        "articles",
        "Self-attention is the method the Transformer uses to bake the “understanding” of other relevant words into the one we’re currently processing.",
      ),
      s3: S(
        "LLM Course: How do Transformers work?",
        "huggingface.co",
        "docs",
        "All the Transformer models mentioned above have been trained as language models.",
      ),
      s4: S(
        "Attention in transformers, visually explained",
        "youtube.com",
        "videos",
        "Each embedding is updated by the embeddings around it.",
      ),
      s5: S(
        "Tokenizers explained",
        "huggingface.co",
        "docs",
        "Tokenizers translate text into data that can be processed by the model.",
      ),
    },
    cl: {
      c1: [
        "Text is split into tokens, and each token is turned into a list of numbers before the model sees it.",
        "s5",
      ],
      c2: ["Tokens used in similar ways end up with similar numbers.", "s4"],
      c4: [
        "Attention lets each token pull in information from the other tokens that matter to it.",
        "s2",
      ],
      c5: [
        "The transformer was built on attention alone, without the step-by-step reading older models used.",
        "s1",
      ],
      c7: [
        "Several attention “heads” run side by side, each picking up a different kind of link.",
        "s2",
      ],
      c8: ["Layers are stacked, so later layers build on what earlier ones found.", "s4"],
      c11: [
        "Language models are trained by predicting the next token over huge amounts of text.",
        "s3",
      ],
      c14: [
        "Reading the whole passage at once made training much faster than older step-by-step models.",
        "s1",
      ],
      c17: ["The work attention does grows quickly as the text gets longer.", "s2"],
    },
    secs: [
      [
        "Words as numbers",
        [
          [
            "Before a transformer can do anything, text is cut into pieces called tokens, and each one becomes a list of numbers. ",
            "c1",
          ],
          ["Tokens that are used in similar ways end up with similar numbers. ", "c2"],
        ],
      ],
      [
        "Attention",
        [
          [
            "The key idea is attention: each token looks across the passage and pulls in what matters to it. ",
            "c4",
          ],
          [
            "The original design used attention alone, with nothing reading the text word by word. ",
            "c5",
          ],
        ],
      ],
      [
        "Many heads, many layers",
        [
          [
            "Several attention heads run side by side, each picking up a different kind of link. ",
            "c7",
          ],
          ["Layers are stacked, so later ones build on earlier ones. ", "c8"],
        ],
      ],
      [
        "How it learns",
        [
          [
            "A language model learns by guessing the next token, over and over, across a huge amount of text. ",
            "c11",
          ],
        ],
      ],
      [
        "Why it took over",
        [
          [
            "Because it reads the whole passage at once, it trains far faster than the models before it. ",
            "c14",
          ],
        ],
      ],
      [
        "Where it struggles",
        [
          [
            "Attention gets expensive as the text gets longer, which is why long documents are hard. ",
            "c17",
          ],
        ],
      ],
    ],
    quiz: [
      [
        "What does attention let a token do?",
        [
          "Pull in what matters from other tokens",
          "Skip the rest of the sentence",
          "Pick the next word at random",
        ],
        0,
      ],
      [
        "Why did transformers train faster than older models?",
        ["They used fewer words", "They read the whole passage at once", "They had no layers"],
        1,
      ],
      [
        "What is a language model trained to guess?",
        ["The next token", "The title of the text", "How long the text is"],
        0,
      ],
    ],
    gloss: [
      ["Token", "A piece of text, often part of a word, that the model reads as one unit.", "c1"],
      ["Embedding", "The list of numbers a token becomes.", "c2"],
      ["Attention", "How a token pulls in what matters from the others.", "c4"],
      ["Head", "One of several attention steps that run side by side.", "c7"],
      ["Layer", "One round of attention and processing. Models stack many.", "c8"],
    ],
    stats: [
      ["Sources found", "64"],
      ["Sources read", "31"],
      ["Sources used", "22"],
      ["Claims checked on the page", "61"],
      ["Searches", "18"],
      ["Took", "24 min"],
    ],
    nsrc: 22,
    nclaims: 61,
    revs: [["First version", "Dec 12"]],
  },
  r2: {
    sum: "Postgres fits Gots sync best: it runs on the home server you already have and adds no bill. SQLite with a sync layer is a close second if working offline matters most. Cosmos DB works, but it adds a monthly cost and ties you to Azure.",
    src: {
      s1: S(
        "Azure Cosmos DB pricing",
        "azure.microsoft.com",
        "docs",
        "You are billed for the throughput provisioned and the storage consumed.",
      ),
      s2: S(
        "PostgreSQL: About",
        "postgresql.org",
        "docs",
        "PostgreSQL is a powerful, open source object-relational database system.",
      ),
      s3: S(
        "Local-first software",
        "inkandswitch.com",
        "papers",
        "In local-first software, the primary copy of the data is on the local device.",
      ),
      s4: S(
        "Running Postgres at home: lessons learned",
        "news.ycombinator.com",
        "forums",
        "It has been the most boring part of my home server, in the best way.",
      ),
    },
    cl: {
      c2: ["Cosmos DB bills for the throughput you set aside and the storage you use.", "s1"],
      c3: ["Postgres is open source and free to run on your own machine.", "s2"],
      c5: ["Keeping the main copy on the device lets an app work fully offline.", "s3"],
      c6: ["People running Postgres at home report it needs little looking after.", "s4"],
      c7: ["Postgres takes plain SQL, the kind the plugin already writes.", "s2"],
      c8: ["The sync layers the paper looks at are open source.", "s3"],
      c9: ["A sync layer leaves conflicting edits for the app to settle.", "s3"],
      c10: ["A sync layer runs as a service of its own beside the database.", "s3"],
      c11: ["Cosmos DB is a fully managed service: Azure patches and backs it up.", "s1"],
      c12: ["Cosmos DB runs only on Azure.", "s1"],
    },
    opts: ["Postgres", "SQLite + sync", "Cosmos DB"],
    crit: [
      ["Cost", [5, 5, 2]],
      ["Works offline", [3, 5, 3]],
      ["Effort to run", [5, 3, 5]],
      ["Fits your stack", [5, 3, 2]],
    ],
    best: 0,
    close: 1,
    memo: R2_MEMO,
    secs: [
      [
        "Cost",
        [
          ["Cosmos DB charges for the capacity you reserve and the data you store. ", "c2"],
          ["Postgres costs nothing to run on the home server. ", "c3"],
        ],
      ],
      [
        "Working offline",
        [
          [
            "If the phone keeps the main copy of the data, Gots works fully offline, which favours SQLite with a sync layer. ",
            "c5",
          ],
        ],
      ],
      [
        "Running it",
        [["People who run Postgres at home say it needs little looking after. ", "c6"]],
      ],
    ],
    stats: [
      ["Sources found", "38"],
      ["Sources read", "19"],
      ["Sources used", "14"],
      ["Claims checked on the page", "33"],
      ["Searches", "12"],
      ["Took", "16 min"],
    ],
    nsrc: 14,
    nclaims: 33,
    revs: [["First version", "Dec 11"]],
  },
  r3: {
    sum: "Partly. Dark mode saves real battery on phones with OLED screens, mostly at high brightness. At the brightness most people use indoors, the saving is small, and on LCD screens there’s none.",
    verdict: "Partly supported",
    src: {
      s1: S(
        "Dark mode can save battery, but only at high brightness",
        "purdue.edu",
        "articles",
        "Switching from light mode to dark mode at 100% brightness can save an average of 39%–47% battery power.",
      ),
      s2: S(
        "Material Design: Dark theme",
        "m3.material.io",
        "docs",
        "Dark themes reduce the luminance emitted by device screens.",
      ),
      s3: S(
        "How OLED displays work",
        "displaymate.com",
        "articles",
        "Each OLED pixel produces its own light.",
      ),
      s4: S(
        "Does dark mode actually save battery?",
        "reddit.com",
        "forums",
        "On my LCD phone I saw no difference at all.",
      ),
    },
    cl: {
      c1: [
        "At full brightness, dark mode saved about 39 to 47 percent of battery on the OLED phones tested.",
        "s1",
      ],
      c2: ["At the brightness most people use, the saving was only a few percent.", "s1"],
      c3: ["Each OLED pixel makes its own light, so a black pixel uses almost no power.", "s3"],
      c4: ["LCD screens light every pixel from behind, so dark colours don’t save power.", "s3"],
      c5: ["Dark themes cut how much light the screen gives off.", "s2"],
    },
    pro: [
      ["On OLED screens, dark pixels use almost no power.", "c3"],
      ["At full brightness, the saving can be large.", "c1"],
    ],
    con: [
      ["At normal indoor brightness, the saving is a few percent.", "c2"],
      ["LCD screens save nothing.", "c4"],
    ],
    secs: [
      [
        "What the tests found",
        [
          [
            "A study of OLED phones found dark mode saved about 39 to 47 percent at full brightness. ",
            "c1",
          ],
          ["At the brightness most people use, it was only a few percent. ", "c2"],
        ],
      ],
      [
        "Why the screen matters",
        [
          [
            "On an OLED screen each pixel makes its own light, so a black pixel uses almost nothing. ",
            "c3",
          ],
          ["LCD screens are lit from behind, so they don’t save anything. ", "c4"],
        ],
      ],
    ],
    stats: [
      ["Sources found", "27"],
      ["Sources read", "12"],
      ["Sources used", "9"],
      ["Claims checked on the page", "21"],
      ["Searches", "9"],
      ["Took", "11 min"],
    ],
    nsrc: 9,
    nclaims: 21,
    // A verification is never rewritten: the plugin refuses a rewrite for every kind but Learn.
    revs: [["First version", "Dec 10"]],
  },
  r4: {
    sum: "Three days fit Lisbon well in March: mild, quieter than summer, and walkable if you stay central. Spend a day in Alfama and the centre, one in Belém, and keep one for LX Factory and the food halls.",
    src: {
      s1: S(
        "Visit Lisboa",
        "visitlisboa.com",
        "official",
        "Lisbon is a city of light, of seven hills, of trams and miradouros.",
      ),
      s2: S(
        "Lisbon travel guide",
        "lonelyplanet.com",
        "guides",
        "Belém is home to some of Lisbon’s most iconic monuments.",
      ),
      s3: S(
        "Where to stay in Lisbon",
        "reddit.com",
        "forums",
        "Stay in Baixa or Chiado and you can walk almost everywhere.",
      ),
    },
    cl: {
      c1: ["Alfama is the old quarter, with steep lanes and viewpoints.", "s1"],
      c2: ["Belém has the tower and the monastery close together.", "s2"],
      c3: ["Staying in Baixa or Chiado puts most sights within walking distance.", "s3"],
    },
    visit: [
      ["The centre", "Alfama, Baixa and the viewpoints"],
      ["Places", "Belém Tower, Jerónimos Monastery, LX Factory"],
      ["Food", "Time Out Market and the pastry shops in Belém"],
      ["Where to stay", "Baixa or Chiado, to walk everywhere"],
    ],
    secs: [
      ["The centre", [["Alfama is the old quarter, all steep lanes and viewpoints. ", "c1"]]],
      [
        "Belém",
        [["The tower and the monastery sit close together, so one morning covers both. ", "c2"]],
      ],
      ["Where to stay", [["In Baixa or Chiado you can walk to most of it. ", "c3"]]],
    ],
    stats: [
      ["Sources found", "30"],
      ["Sources read", "14"],
      ["Sources used", "11"],
      ["Claims checked on the page", "26"],
      ["Searches", "10"],
      ["Took", "13 min"],
    ],
    nsrc: 11,
    nclaims: 26,
    revs: [["First version", "Dec 3"]],
  },
  r5: {
    sum: "Small models now run on recent phones for focused jobs like summarising and replying. They fall short of large models on reasoning, and memory and battery are the main limits.",
    funnel: "86 of 86 screened · 21 included · 21 read",
    src: {
      s1: S(
        "MobileLLM: Optimizing sub-billion parameter language models for on-device use",
        "arxiv.org",
        "papers",
        "We focus on designing top-quality LLMs with fewer than a billion parameters, a practical choice for mobile deployment.",
      ),
      s2: S(
        "Gemini Nano on Android",
        "developer.android.com",
        "docs",
        "Gemini Nano runs on device.",
      ),
    },
    cl: {
      c1: ["Models under a billion parameters are a practical size for phones.", "s1"],
      c2: ["Some phones now ship a small model that runs on the device.", "s2"],
    },
    secs: [
      [
        "What works today",
        [
          ["Models under a billion parameters are a practical size for phones. ", "c1"],
          ["Some phones now ship one built in. ", "c2"],
        ],
      ],
    ],
    stats: [
      ["Sources found", "86"],
      ["Sources read", "21"],
      ["Sources used", "21"],
      ["Claims checked on the page", "54"],
      ["Searches", "22"],
      ["Took", "31 min"],
    ],
    nsrc: 21,
    nclaims: 54,
    revs: [["First version", "Nov 28"]],
  },
  s1: {
    sum: "The X-S20 suits you better for travel: it’s smaller and lighter, and its battery lasts longer. Pick the X-T5 only if you want the higher resolution and the dials.",
    src: {
      s1: S("Fujifilm X-S20", "fujifilm-x.com", "docs", "Compact and lightweight body."),
      s2: S(
        "Fujifilm X-T5 review",
        "dpreview.com",
        "articles",
        "A 40MP sensor in a classic dial-based body.",
      ),
    },
    cl: {
      c1: ["The X-S20 has a compact, light body.", "s1"],
      c2: ["The X-T5 has a 40MP sensor and classic dials.", "s2"],
    },
    opts: ["X-S20", "X-T5"],
    crit: [
      ["Size and weight", [5, 3]],
      ["Image detail", [3, 5]],
      ["Battery", [5, 3]],
    ],
    close: -1,
    secs: [
      ["Size", [["The X-S20 is the smaller, lighter body. ", "c1"]]],
      ["Detail", [["The X-T5 has the higher resolution sensor. ", "c2"]]],
    ],
    stats: [
      ["Sources found", "22"],
      ["Sources read", "9"],
      ["Sources used", "7"],
      ["Claims checked on the page", "15"],
      ["Searches", "7"],
      ["Took", "9 min"],
    ],
    nsrc: 7,
    nclaims: 15,
    revs: [["First version", "Dec 13"]],
  },
}

/** What a mission started on the board comes back with: a short write-up of its kind. */
function made(m: Mission, bot: string): Content {
  const two = m.title.replace(/[?…]$/, "").split(/ or | vs\.? | versus /i)
  return {
    sum: `Here’s what ${bot} found about “${m.title}”, with every sentence tied to a source it read.`,
    funnel: m.kind === "review" ? "40 of 40 screened · 12 included · 12 read" : undefined,
    src: {
      s1: S("An overview of the topic", "wikipedia.org", "articles", "A short overview."),
      s2: S("The official documentation", "the official docs", "docs", "The official reference."),
    },
    cl: {
      c1: ["The main idea, in one sentence.", "s1"],
      c2: ["What the official docs say about it.", "s2"],
    },
    opts:
      m.kind === "compare" && two.length === 2
        ? [
            two[0].replace(/^(which|is|should i (use|get|pick)?)\s+/i, ""),
            two[1].replace(/ for .*$/, ""),
          ]
        : undefined,
    crit: [
      ["Cost", [4, 3]],
      ["Effort to run", [3, 4]],
      ["Fits what you have", [4, 3]],
    ],
    close: 1,
    pro: [["The main finding backs it.", "c1"]],
    con: [["One source is less sure.", "c2"]],
    visit: [
      ["The centre", "Where to start"],
      ["Places", "What to see"],
      ["Food", "Where to eat"],
      ["Where to stay", "Which area to sleep in"],
    ],
    quiz: [
      [
        "Which source does the write-up check its claims against?",
        ["The official documentation", "A forum thread", "None of them"],
        0,
      ],
    ],
    gloss: [
      ["Main idea", "The point the write-up opens with.", "c1"],
      ["Official docs", "The reference the write-up checks the main idea against.", "c2"],
    ],
    secs: [
      [
        "The short version",
        [
          ["The main idea, in one sentence. ", "c1"],
          ["The official docs say the same. ", "c2"],
        ],
      ],
    ],
    stats: [
      ["Sources found", "24"],
      ["Sources read", "12"],
      ["Sources used", "8"],
      ["Claims checked on the page", "19"],
      ["Searches", "8"],
      ["Took", "10 min"],
    ],
    nsrc: 8,
    nclaims: 19,
    revs: [["First version", "Today"]],
  }
}

export const contentOf = (m: Mission, bot: string): Content => CONTENT[m.id] ?? made(m, bot)

/** The host's stages, in order. A brief and an outline each wait for the person. */
export const STAGES = ["Brief", "Outline", "Reading", "Writing", "Reviewing"]

export const stageAt = (m: Mission): number =>
  ({
    drafting: 0,
    brief: 0,
    outlining: 1,
    scope: 1,
    reading: 2,
    writing: 3,
    reviewing: 4,
    failed: 2,
    done: 5,
  })[m.stage]

export const WORKING: Stage[] = ["drafting", "outlining", "reading", "writing", "reviewing"]
/** The stages that wait for the person: a brief or an outline to approve, or a mission that stopped. */
export type NeedKind = "brief" | "scope" | "failed"
export const NEEDS: NeedKind[] = ["brief", "scope", "failed"]
export const isNeed = (s: Stage): s is NeedKind => (NEEDS as Stage[]).includes(s)

/** What a working mission's count says, in the host's own measures. */
export function meterOf(m: Mission): string {
  if (m.meter) return m.meter
  if (m.stage === "reading") return `${m.src ?? 0} sources · ${m.claims ?? 0} claims`
  if (m.stage === "writing")
    return `${m.kind === "compare" ? "Step" : "Section"} ${m.part} of ${m.parts}`
  if (m.stage === "reviewing") return "Checking every sentence has a source"
  if (m.stage === "drafting") return "Drafting the brief"
  return "Drafting the outline"
}

/** A working mission's stage, as the big words over its progress. */
export function stageHead(m: Mission): string {
  if (m.stage === "failed") return "It stopped"
  if (m.stage === "reading") return "Reading"
  if (m.stage === "writing") return "Writing it up"
  if (m.stage === "reviewing") return "Reviewing"
  if (m.stage === "drafting") return "Drafting the brief"
  return "Drafting the outline"
}

/** How far through its stage a working mission is, from 0 to 100. */
export function stageFill(m: Mission): number {
  if (m.fill !== undefined) return m.fill
  if (m.stage === "reading") return Math.round(((m.src ?? 0) / (m.srcMax || 1)) * 100)
  if (m.stage === "writing") return Math.round(((m.part ?? 0) / (m.parts || 1)) * 100)
  return 40
}

/** A comparison's leader and, when the totals sit close, the option it was a close call with. */
export function decision(c: Content): { best: number; close: number } | null {
  if (!c.opts) return null
  if (c.best !== undefined) return { best: c.best, close: c.close ?? -1 }
  if (!c.crit) return null
  const tot = c.opts.map((_, i) => c.crit!.reduce((a, cr) => a + cr[1][i], 0))
  return { best: tot.indexOf(Math.max(...tot)), close: c.close ?? -1 }
}

/** The line a library card previews the answer with, in the kind's own shape. */
export function previewOf(m: Mission, c: Content, quiz: boolean): string {
  const d = m.kind === "compare" ? decision(c) : null
  if (d && c.opts)
    return `${c.opts[d.best]} comes out ahead${d.close >= 0 ? `, a close call with ${c.opts[d.close]}` : ""}`
  if (m.kind === "verify") return `${c.nsrc} sources weighed`
  if (m.kind === "review") return c.funnel ?? ""
  if (m.kind === "visit") return (c.visit ?? []).map((v) => v[0]).join(" · ")
  const n = c.secs.length
  return `${n} ${n === 1 ? "section" : "sections"} · ${c.nsrc} sources${quiz ? " · Quiz" : ""}`
}

/** What Missed something? suggests for a guide. Only a guide can be read for more. */
export const MISSED: Record<string, string[]> = {
  r1: [
    "How attention copes with very long text",
    "Why transformers replaced older language models",
    "What a KV cache is",
  ],
}
export const MISSED_DEFAULT = [
  "What it costs to run this for a year",
  "Where it falls short",
  "What to read next",
]
/** The plugin asks for 1 to 3 questions a round. */
export const MISSED_ROOM = 3

/** The rewrite picker's models. These are examples: the picker lists the host's own. */
export const MODELS: [id: string, name: string, where: string][] = [
  ["big", "gpt-oss 120b", "On the home server"],
  ["qwen", "Qwen3 32B", "On the home server"],
]

export interface ShareLink {
  id: string
  days: number
  made: string
  left: string
}

export const LINKS: Record<string, ShareLink[]> = {
  r3: [{ id: "l1", days: 14, made: "Dec 10", left: "Expires in 9 days" }],
}

export type FeedItem = [claim: string, site: string, kind: SourceKind]

/** The claims the reading page shows coming in, for a mission whose sources aren't written up yet. */
export const FEED: Record<string, FeedItem[]> = {
  k1: [
    ["Running a 70B model needs about 40 GB of memory at 4-bit.", "r/LocalLLaMA", "forums"],
    ["Ollama runs models on a home server with one command.", "ollama.com", "docs"],
    ["Quantised models trade a little accuracy for much less memory.", "huggingface.co", "docs"],
    [
      "A used workstation GPU is often the cheapest way to more memory.",
      "Tim Dettmers’s blog",
      "articles",
    ],
  ],
}

/** The claims coming in while a mission reads: its own feed, or the claims it has so far. */
export const feedOf = (m: Mission, c: Content): FeedItem[] =>
  FEED[m.id] ??
  Object.values(c.cl).map(([t, sid]): FeedItem => [
    t,
    c.src[sid]?.site ?? "",
    c.src[sid]?.kind ?? "articles",
  ])
