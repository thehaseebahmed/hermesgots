// The Gots plugin's research missions (research.py), for the mock Hermes server. A mission reads
// its question back after a moment, proposes an outline, then "researches": a claim from the
// transformers ledger below every 0.7s, a guide section every 1.5s, a short review, delivered.
// Another format takes 3s. A follow-up reads two more claims, works its questions into the outline
// and writes the whole guide again; a rewrite with another model writes it again from the ledger.
// Each delivery is kept as a revision. MOCK_RESEARCH_FAIL=1 fails the reading once, to show Try
// again; MOCK_RESEARCH_WRITERS=off refuses another model.
import { readFileSync } from "node:fs"

const SOURCES = [
  {
    id: "s1",
    title: "Attention Is All You Need",
    url: "https://arxiv.org/abs/1706.03762",
    kind: "papers",
  },
  {
    id: "s2",
    title: "The Illustrated Transformer",
    url: "https://jalammar.github.io/illustrated-transformer/",
    kind: "articles",
  },
  {
    id: "s3",
    title: "Layer Normalization",
    url: "https://arxiv.org/abs/1607.06450",
    kind: "papers",
  },
  {
    id: "s4",
    title: "Deep Residual Learning for Image Recognition",
    url: "https://arxiv.org/abs/1512.03385",
    kind: "papers",
  },
  {
    id: "s5",
    title: "BERT: Pre-training of Deep Bidirectional Transformers",
    url: "https://arxiv.org/abs/1810.04805",
    kind: "papers",
  },
]

const CLAIMS = [
  {
    id: "c1",
    text: "The Transformer drops recurrence and convolutions and relies on attention alone.",
    source: "s1",
    snippet:
      "We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.",
    confidence: "supported",
  },
  {
    id: "c2",
    text: "Each word is turned into a vector by an embedding before the first layer.",
    source: "s2",
    snippet:
      "As is the case in NLP applications in general, we begin by turning each input word into a vector using an embedding algorithm.",
    confidence: "supported",
  },
  {
    id: "c3",
    text: "Position is added to the embeddings, because nothing else tells the model the order.",
    source: "s1",
    snippet:
      "Since our model contains no recurrence and no convolution, in order for the model to make use of the order of the sequence, we must inject some information about the relative or absolute position of the tokens in the sequence.",
    confidence: "supported",
  },
  {
    id: "c4",
    text: "Attention scores are dot products of a query with every key, scaled by √dₖ and softmaxed.",
    source: "s1",
    snippet:
      "We compute the dot products of the query with all keys, divide each by √dk, and apply a softmax function to obtain the weights on the values.",
    confidence: "supported",
  },
  {
    id: "c5",
    text: "Several heads attend in parallel, each to a different representation subspace.",
    source: "s1",
    snippet:
      "Multi-head attention allows the model to jointly attend to information from different representation subspaces at different positions.",
    confidence: "supported",
  },
  {
    id: "c6",
    text: "Every sub-layer sits inside a residual connection followed by layer normalization.",
    source: "s1",
    snippet:
      "We employ a residual connection around each of the two sub-layers, followed by layer normalization.",
    confidence: "supported",
  },
  {
    id: "c7",
    text: "Residual connections make very deep networks easier to train.",
    source: "s4",
    snippet:
      "We present a residual learning framework to ease the training of networks that are substantially deeper than those used previously.",
    confidence: "supported",
  },
  {
    id: "c8",
    text: "Layer normalization normalizes over a layer's units, so it doesn't depend on the batch.",
    source: "s3",
    snippet:
      "We transpose batch normalization into layer normalization by computing the mean and variance used for normalization from all of the summed inputs to the neurons in a layer on a single training case.",
    confidence: "supported",
  },
  {
    id: "c9",
    text: "The decoder masks future positions, so a prediction only sees earlier outputs.",
    source: "s1",
    snippet:
      "This masking, combined with fact that the output embeddings are offset by one position, ensures that the predictions for position i can depend only on the known outputs at positions less than i.",
    confidence: "supported",
  },
  {
    id: "c10",
    text: "Encoder-only models like BERT read the whole sentence in both directions at once.",
    source: "s5",
    snippet:
      "BERT is designed to pre-train deep bidirectional representations from unlabeled text by jointly conditioning on both left and right context in all layers.",
    confidence: "supported",
  },
  {
    id: "c11",
    text: "The base model trained in 12 hours on eight P100 GPUs.",
    source: "s1",
    snippet: "We trained the base models for a total of 100,000 steps or 12 hours.",
    confidence: "uncertain",
  },
]

// What a follow-up round finds, whatever was asked.
const MORE_CLAIMS = [
  {
    id: "c12",
    text: "The model was trained with the Adam optimizer and a learning rate that warms up, then decays.",
    source: "s1",
    snippet:
      "We used the Adam optimizer with β1 = 0.9, β2 = 0.98 and ϵ = 10−9. We varied the learning rate over the course of training.",
    confidence: "supported",
  },
  {
    id: "c13",
    text: "BERT is pre-trained by predicting masked words from the words around them.",
    source: "s5",
    snippet:
      "The masked language model randomly masks some of the tokens from the input, and the objective is to predict the original vocabulary id of the masked word based only on its context.",
    confidence: "supported",
  },
]

const SUGGESTIONS = [
  "How is a transformer trained?",
  "Why do transformers need so much data?",
  "What limits how long the input can be?",
]

const GUIDE = [
  {
    title: "Why transformers exist",
    paragraphs: [
      [
        {
          text: "Before 2017, language models read a sentence one word at a time, carrying a memory forward. The Transformer threw that out: it looks at every word at once and lets each one decide which others matter.",
          cites: ["c1"],
        },
        {
          text: " That's why they took over almost every language task within a few years.",
          flagged: true,
        },
      ],
    ],
  },
  {
    title: "From words to vectors",
    paragraphs: [
      [
        {
          text: "The model can't read text, so each word (strictly, each token) becomes a list of numbers, its embedding.",
          cites: ["c2"],
        },
        {
          text: " Because attention looks at all the words at once, the order would be lost, so a positional signal is added to every embedding.",
          cites: ["c3"],
        },
      ],
    ],
  },
  {
    title: "Attention, step by step",
    paragraphs: [
      [
        {
          text: "Each word asks a question (its query) and offers a label (its key). Comparing one word's query with every key gives a score per word; scaled and passed through a softmax, the scores become weights for mixing the words' values.",
          cites: ["c4"],
        },
      ],
      [
        {
          text: "One set of weights can only capture one kind of relationship, so the model runs several attention heads side by side and joins their results.",
          cites: ["c5"],
        },
      ],
    ],
  },
  {
    title: "Stacking layers",
    paragraphs: [
      [
        {
          text: "A layer is attention followed by a small feed-forward network. Each of the two is wrapped in a shortcut that adds its input back to its output, then normalized.",
          cites: ["c6"],
        },
        {
          text: " The shortcuts are what let dozens of layers train at all,",
          cites: ["c7"],
        },
        {
          text: " and normalizing per layer keeps the numbers in range without depending on the batch.",
          cites: ["c8"],
        },
      ],
    ],
  },
  {
    title: "Encoders, decoders and what came next",
    paragraphs: [
      [
        {
          text: "The original model has an encoder that reads the input and a decoder that writes the output one token at a time, masked so it never peeks ahead.",
          cites: ["c9"],
        },
        {
          text: " Later models kept only one half: BERT is an encoder that reads in both directions,",
          cites: ["c10"],
        },
        {
          text: " while GPT-style models are decoders that predict the next word.",
          flagged: true,
        },
      ],
    ],
  },
]

const QUIZ = [
  {
    question: "What did the Transformer remove that earlier language models relied on?",
    choices: ["Embeddings", "Recurrence", "Softmax", "Training data"],
    answer: 1,
    cite: "c1",
  },
  {
    question: "Why is a positional signal added to each embedding?",
    choices: [
      "To make the vectors shorter",
      "Attention alone doesn't know word order",
      "To mark the end of a sentence",
      "It speeds up training",
    ],
    answer: 1,
    cite: "c3",
  },
  {
    question: "What are attention scores divided by before the softmax?",
    choices: ["The batch size", "The number of heads", "√dₖ", "The sentence length"],
    answer: 2,
    cite: "c4",
  },
  {
    question: "Why does the decoder mask future positions?",
    choices: [
      "To save memory",
      "So a prediction only sees earlier outputs",
      "To handle long sentences",
      "Because the encoder can't",
    ],
    answer: 1,
    cite: "c9",
  },
]

const GLOSSARY = [
  {
    term: "Attention",
    definition: "Weighing every other word by how much it matters to this one.",
    cite: "c4",
  },
  {
    term: "Embedding",
    definition: "The list of numbers a word becomes before the model reads it.",
    cite: "c2",
  },
  {
    term: "Head",
    definition: "One of several attention calculations run side by side.",
    cite: "c5",
  },
  {
    term: "Layer normalization",
    definition: "Rescaling a layer's outputs so they stay in a steady range.",
    cite: "c8",
  },
  {
    term: "Positional encoding",
    definition: "The signal added to embeddings so the model knows word order.",
    cite: "c3",
  },
  {
    term: "Residual connection",
    definition: "A shortcut that adds a sub-layer's input back to its output.",
    cite: "c6",
  },
]

const OUTLINE = [
  "Why transformers replaced recurrent networks",
  "Tokens, embeddings and positional encoding",
  "Self-attention: queries, keys and values",
  "Multi-head attention and feed-forward layers",
  "Encoder, decoder and the models built on them",
]


// A comparison: three runtimes on three criteria, with a claim or two for each cell, the advocates'
// cases and the judge's scores. Node.js wins; Deno is ruled out on one criterion.
const COMPARE_SOURCES = [
  { id: "s1", title: "Bun documentation: runtime", url: "https://bun.sh/docs/runtime", kind: "docs" },
  { id: "s2", title: "Node.js releases", url: "https://nodejs.org/en/about/previous-releases", kind: "docs" },
  { id: "s3", title: "Deno manual: compatibility", url: "https://docs.deno.com/runtime/fundamentals/node/", kind: "docs" },
]

const COMPARE_CLAIMS = [
  { id: "c1", option: "o1", criterion: "k1", source: "s1", confidence: "supported", text: "Bun starts and installs packages much faster than Node.js.", snippet: "Bun starts up to 4x faster than Node.js and installs packages up to 25x faster than npm." },
  { id: "c2", option: "o2", criterion: "k1", source: "s2", confidence: "supported", text: "Node.js ships V8 and has no startup-time advantage over its rivals.", snippet: "Node.js is built on the V8 JavaScript engine and runs a single-threaded event loop." },
  { id: "c3", option: "o3", criterion: "k1", source: "s3", confidence: "uncertain", text: "Deno's startup is quick for small programs, but type checking adds time.", snippet: "Deno checks types by default, which adds a step before a program runs." },
  { id: "c4", option: "o2", criterion: "k2", source: "s2", confidence: "supported", text: "Node.js has the largest package ecosystem and every tool supports it.", snippet: "The npm registry hosts more than two million packages, and Node.js is the runtime they target first." },
  { id: "c5", option: "o1", criterion: "k2", source: "s1", confidence: "supported", text: "Bun aims to run most Node.js packages unchanged, but not all of them.", snippet: "Bun implements the majority of Node.js APIs, and some modules are not yet fully supported." },
  { id: "c6", option: "o3", criterion: "k2", source: "s3", confidence: "supported", text: "Deno can run npm packages, but some native add-ons don't work.", snippet: "Deno supports npm packages through npm: specifiers, with limits on native add-ons." },
  { id: "c7", option: "o2", criterion: "k3", source: "s2", confidence: "supported", text: "Node.js publishes long-term support lines that get fixes for years.", snippet: "Even-numbered releases become Long Term Support and are maintained for 30 months." },
  { id: "c8", option: "o1", criterion: "k3", source: "s1", confidence: "supported", text: "Bun is younger and its releases change behavior more often.", snippet: "Bun is still under active development and some APIs may change between minor releases." },
]

const COMPARE_OPTIONS = [
  { id: "o1", name: "Bun" },
  { id: "o2", name: "Node.js" },
  { id: "o3", name: "Deno" },
]
const COMPARE_CRITERIA = [
  { id: "k1", name: "Speed", weight: 4 },
  { id: "k2", name: "Ecosystem", weight: 5 },
  { id: "k3", name: "Stability", weight: 3 },
]

const para = (...spans) => [spans]
const CASES = {
  o1: para({ text: "Bun is the fastest of the three to start and to install packages.", cites: ["c1"] }, { text: " It runs most Node.js code unchanged, though not all.", cites: ["c5"] }),
  o2: para({ text: "Node.js has the largest ecosystem, and every tool targets it first.", cites: ["c4"] }, { text: " Its long-term support lines are maintained for years.", cites: ["c7"] }),
  o3: para({ text: "Deno runs npm packages, and small programs start quickly.", cites: ["c6", "c3"] }),
}
const REBUTTALS = {
  o1: para({ text: "Node.js's ecosystem lead is real, but Bun runs most of it unchanged.", cites: ["c4", "c5"] }),
  o2: para({ text: "Bun starts faster, but it is younger and its behavior changes more often.", cites: ["c1", "c8"] }),
  o3: para({ text: "Neither rival is as strict about types by default.", flagged: true }),
}
const SCORES = {
  o1: {
    k1: { score: 9, reason: "Starts and installs far faster than the others.", claims: ["c1"], flagged: false },
    k2: { score: 6, reason: "Runs most but not all Node.js packages.", claims: ["c5"], flagged: false },
    k3: { score: 4, reason: "Younger, with APIs that still move.", claims: ["c8"], flagged: false },
  },
  o2: {
    k1: { score: 6, reason: "No startup advantage.", claims: ["c2"], flagged: false },
    k2: { score: 10, reason: "The biggest ecosystem by a long way.", claims: ["c4"], flagged: false },
    k3: { score: 9, reason: "Long-term support lines.", claims: ["c7"], flagged: false },
  },
  o3: {
    k1: { score: 6, reason: "Quick for small programs; type checking adds time.", claims: ["c3"], flagged: false },
    k2: { score: 3, reason: "No claim shows it covers native add-ons.", claims: [], flagged: true },
    k3: { score: 6, reason: "", claims: [], flagged: true },
  },
}
const VERDICT = para(
  { text: "Node.js leads: it has the largest ecosystem and the most stable releases.", cites: ["c4", "c7"] },
  { text: " Bun's speed is real but it weighs less than compatibility here.", cites: ["c1"] },
)
const FLIP = para({ text: "Packages Bun fully supports would close the gap.", cites: ["c5"] })

const VERIFY_SOURCES = [
  { id: "s1", title: "Coffee consumption and cardiovascular disease: a meta-analysis", url: "https://www.bmj.com/content/359/bmj.j5024", kind: "papers" },
  { id: "s2", title: "Coffee and heart health", url: "https://www.heart.org/en/news/coffee-and-heart-health", kind: "articles" },
  { id: "s3", title: "Coffee drinking and acute myocardial infarction", url: "https://jamanetwork.com/journals/jama/fullarticle/202478", kind: "papers" },
  { id: "s4", title: "Is coffee bad for your heart?", url: "https://www.health.harvard.edu/heart-health/coffee-and-your-heart", kind: "articles" },
]

/** Each lane's claims, in the order the mock records them: the for lane, then the against lane. */
const VERIFY_CLAIMS = [
  { id: "c1", lane: "for", stance: "supports", part: "p1", source: "s3", confidence: "supported", text: "Heavy coffee drinkers had a higher rate of heart attacks in one case-control study.", snippet: "Drinking more than six cups a day was associated with a higher risk of acute myocardial infarction." },
  { id: "c2", lane: "against", stance: "supports", part: "p1", source: "s1", confidence: "supported", text: "Studies of daily coffee drinkers report heart attacks among them at every intake level.", snippet: "Cardiovascular events were recorded across all categories of coffee intake." },
  { id: "c3", lane: "for", stance: "context", part: "p2", source: "s4", confidence: "supported", text: "Caffeine briefly raises blood pressure.", snippet: "Caffeine can cause a short but dramatic increase in blood pressure." },
  { id: "c4", lane: "against", stance: "refutes", part: "p2", source: "s1", confidence: "supported", text: "Moderate coffee drinking was linked to a lower risk of cardiovascular disease.", snippet: "Coffee consumption was associated with a lower risk of cardiovascular mortality, with the largest reduction at three to four cups a day." },
  { id: "c5", lane: "for", stance: "supports", part: "p2", source: "s2", confidence: "uncertain", text: "Unfiltered coffee raises LDL cholesterol.", snippet: "Unfiltered coffee contains cafestol, which raises LDL cholesterol." },
]

const VERIFY_SEARCHES = {
  for: ["coffee causes heart attacks study", "daily coffee myocardial infarction risk", "unfiltered coffee cholesterol heart"],
  against: ["coffee lowers cardiovascular risk meta-analysis", "moderate coffee heart attack cohort"],
}

/** A fixed judgement of the fixed claims; the mock never works a verdict out (research.py does). */
const VERIFY_TAGS = [
  { claim: "c1", part: "p1", stance: "supports" },
  { claim: "c2", part: "p1", stance: "supports" },
  { claim: "c3", part: "p2", stance: "context" },
  { claim: "c4", part: "p2", stance: "refutes" },
  { claim: "c5", part: "p2", stance: "supports" },
]
const VERIFY_VERDICT = {
  label: "partly_supported",
  why: "Two or more independent sources back 1 of 2 parts, but not the rest.",
  sources: 3,
  leads: 1,
  parts: [
    { part: "p1", stance: "supported", direction: null, supporting: 2, refuting: 0, for: ["c1", "c2"], against: [] },
    { part: "p2", stance: "thin", direction: "refutes", supporting: 0, refuting: 1, for: [], against: ["c4"] },
  ],
}
const VERIFY_CHANGE = para(
  { text: "A randomised trial showing daily coffee raises heart attack risk would move the second part.", cites: ["c4"] },
  { text: " So would cohort studies that separate filtered from unfiltered coffee.", cites: ["c5"] },
)

/** A literature review's fixed papers, as the index would name them and as the plugin screens them. */
const paperSource = (id, title, year, venue, authors, doi, more = {}) => ({
  id, title, url: `https://doi.org/${doi}`, kind: "papers", doi, year, venue, authors, preprint: false,
  screening: "found", screen_reason: "", screen_fails: "", evidence_level: null, dropped: 0, ...more,
})
const REVIEW_PAPERS = [
  paperSource("s1", "Sleep loss and working memory: a randomised trial", 2021, "Sleep", ["Ada Okafor", "Lin Wei", "Marta Ruiz"], "10.1000/sleep.2021.014"),
  paperSource("s2", "A short nap restores recall after a night awake", 2023, "PsyArXiv", ["Jonas Berg", "Priya Nair"], "10.1000/psyarxiv.nap23", { preprint: true }),
  paperSource("s3", "Sleep deprivation and spatial memory in mice", 2020, "Neuroscience Letters", ["Ken Ito"], "10.1000/nl.2020.77"),
  paperSource("s4", "Chronic sleep restriction and working memory in shift workers", 2019, "Occupational Medicine", ["Sofia Lindqvist", "Omar Haddad"], "10.1000/om.2019.203"),
  paperSource("s5", "The coffee market after 2020", 2022, "Journal of Commodity Markets", ["Rui Costa"], "10.1000/jcm.2022.9"),
  paperSource("s6", "Total sleep deprivation and executive function: a review of 31 studies", 2022, "Sleep Medicine Reviews", ["Hannah Weiss", "Tomás Vega", "Ife Adeyemi", "Carl Brandt", "Mei Tanaka", "Lucas Moreau", "Anika Shah"], "10.1000/smr.2022.101"),
  paperSource("s7", "Sleep and cognition across adolescence", 2024, "Developmental Science", ["Noor Rahman"], "10.1000/ds.2024.55"),
]
/** How each paper is screened, in the index's order, and what is read of the included ones. */
const REVIEW_SCREENING = [
  { screening: "include", screen_reason: "A trial of sleep loss and working memory in adults.", evidence_level: "full", dropped: 1 },
  { screening: "include", screen_reason: "Measures recall after sleep loss in adults.", evidence_level: "abstract" },
  { screening: "exclude", screen_fails: "Human participants", screen_reason: "An animal study." },
  { screening: "unsure", screen_reason: "The abstract doesn't say how memory was measured.", evidence_level: "abstract", dropped: 1 },
  { screening: "exclude", screen_fails: "Off topic", screen_reason: "About commodity prices." },
  { screening: "include", screen_reason: "Reviews studies of sleep deprivation and executive function.", evidence_level: "full" },
  { screening: "unscreened" },
]
const REVIEW_CLAIMS = [
  { id: "c1", source: "s1", field: "question", text: "Does one night without sleep impair working memory in healthy adults?", snippet: "We tested whether one night of total sleep deprivation impairs working memory in healthy adults." },
  { id: "c2", source: "s1", field: "design", text: "trial", snippet: "Participants were randomly assigned to a night of sleep or a night of wakefulness." },
  { id: "c3", source: "s1", field: "sample", text: "Sixty healthy adults aged 18 to 35.", snippet: "Sixty healthy adults (aged 18 to 35) completed the protocol." },
  { id: "c4", source: "s1", field: "finding", text: "Accuracy on a working memory task fell by 12% after a night awake.", snippet: "Accuracy on the n-back task fell by 12% after sleep deprivation relative to rested controls." },
  { id: "c5", source: "s1", field: "limitation", text: "A small sample drawn from one university.", snippet: "The sample was small and drawn from a single university." },
  { id: "c6", source: "s2", field: "design", text: "trial", snippet: "In a randomised crossover design, participants either napped for 30 minutes or stayed awake." },
  { id: "c7", source: "s2", field: "finding", text: "A 30-minute nap restored recall to its rested level.", snippet: "A 30-minute nap restored recall to baseline in 40 students." },
  { id: "c8", source: "s4", field: "sample", text: "A cohort of 212 night-shift nurses.", snippet: "We followed a cohort of 212 night-shift nurses for twelve months." },
  { id: "c9", source: "s4", field: "finding", text: "Chronic short sleep did not change working memory accuracy.", snippet: "Working memory accuracy did not differ between nurses sleeping under five hours and those sleeping longer." },
  { id: "c10", source: "s6", field: "design", text: "review", snippet: "We reviewed 31 studies of total sleep deprivation and executive function." },
  { id: "c11", source: "s6", field: "finding", text: "Across studies, attention suffered more than working memory.", snippet: "Deficits were largest for sustained attention and smaller and less consistent for working memory." },
  { id: "c12", source: "s6", field: "limitation", text: "Most of the studies were small and short.", snippet: "Most included studies had fewer than 40 participants and a single night of deprivation." },
].map((claim) => ({ confidence: "supported", ...claim }))
const REVIEW_THEMES = [
  {
    id: "t1", title: "What a night without sleep does to working memory", claims: ["c4", "c9", "c11"], papers: 3, full: 2,
    paragraphs: [[
      { text: "One night awake lowered accuracy on a working memory task.", cites: ["c4"] },
      { text: " Chronic short sleep, in a cohort of nurses, did not.", cites: ["c9"] },
      { text: " Across many studies the effect on working memory was smaller and less consistent than on attention.", cites: ["c11"] },
    ]],
  },
  {
    id: "t2", title: "Recovery", claims: ["c7"], papers: 1, full: 0,
    paragraphs: [[
      { text: "A short nap brought recall back to its rested level in one preprint.", cites: ["c7"] },
      { text: " How long that lasts is not known.", flagged: true },
    ]],
  },
]
const REVIEW_FUNNEL = { index: "OpenAlex", keyed: false, found: 7, duplicates: 2, screened: 6, included: 4, unsure: 1, excluded: { "Human participants": 1, "Off topic": 1 }, unscreened: 1 }
const reference = (s) =>
  `${s.authors.length > 6 ? s.authors.slice(0, 6).join(", ") + ", et al." : s.authors.join(", ")} (${s.year}). ${s.title}. ${s.venue}.${s.preprint ? " Preprint." : ""} ${s.url}`

/** A visit's fixed reading of Hurghada. The places to eat are made up for the mock. */
const VISIT_SOURCES = [
  { id: "s1", title: "Hurghada | Experience Egypt", url: "https://www.experienceegypt.eg/en/destinations/hurghada", kind: "official" },
  { id: "s2", title: "Hurghada", url: "https://en.wikipedia.org/wiki/Hurghada", kind: "guides" },
  { id: "s3", title: "Giftun Islands", url: "https://en.wikipedia.org/wiki/Giftun_Islands", kind: "guides" },
  { id: "s4", title: "Mons Porphyrites", url: "https://en.wikipedia.org/wiki/Mons_Porphyrites", kind: "guides" },
  { id: "s5", title: "Bayt Sayadeen: menu", url: "https://bayt-sayadeen.example/menu", kind: "official" },
  { id: "s6", title: "Eating halal on the Red Sea coast", url: "https://halal-travels.example/hurghada", kind: "reviews" },
  { id: "s7", title: "Where locals eat in El Dahar", url: "https://forum.example/t/hurghada-el-dahar-food", kind: "forums" },
  { id: "s8", title: "Restaurants in Hurghada", url: "https://reviews.example/hurghada-restaurants", kind: "reviews" },
  { id: "s9", title: "Where to stay in Hurghada", url: "https://travel-guide.example/hurghada/where-to-stay", kind: "guides" },
  { id: "s10", title: "Coral Bay Resort: rooms and rates", url: "https://coral-bay-resort.example/rooms", kind: "official" },
  { id: "s11", title: "Hotels in Hurghada", url: "https://reviews.example/hurghada-hotels", kind: "reviews" },
  { id: "s12", title: "Renting a flat in Hurghada", url: "https://forum.example/t/hurghada-apartments", kind: "forums" },
]
const vclaim = (id, source, section, text, snippet, more = {}) => ({ id, source, section, text, snippet, confidence: "supported", ...more })
const VISIT_CLAIMS = [
  vclaim("c1", "s2", "centre", "Hurghada was a small fishing village before it grew into a resort town.", "Hurghada was founded in the early 20th century as a small fishing village and became a resort from the 1980s."),
  vclaim("c2", "s1", "centre", "El Dahar is the town's older quarter, with its market and mosques.", "El Dahar is the oldest part of the town, home to the traditional souk and many of its mosques."),
  vclaim("c3", "s1", "centre", "Sakkala is the busy middle of town, with shops, bars and the marina.", "Sakkala is the town centre, with hotels, shops and restaurants close to the marina."),
  vclaim("c4", "s7", "centre", "Microbuses run along the main roads and are the cheap way to get about.", "The blue and white microbuses run up and down the main roads all day and cost a few pounds."),
  vclaim("c5", "s1", "places", "El Mina Mosque stands on the corniche by the port, its two minarets visible from the sea.", "El Mina Mosque, on the corniche near the port, is known for its twin minarets.", { place: "v1" }),
  vclaim("c6", "s1", "places", "Visitors can enter outside prayer times if they dress modestly.", "Non-Muslim visitors are welcome outside prayer times and should dress modestly.", { place: "v1" }),
  vclaim("c7", "s2", "places", "The marina was built as part of the town's growth as a resort.", "The marina was developed as part of the expansion of tourism in Hurghada.", { place: "v2" }),
  vclaim("c8", "s3", "places", "The Giftun Islands lie offshore and are a protected area.", "The Giftun Islands are located off the coast of Hurghada and form part of a protected area.", { place: "v3" }),
  vclaim("c9", "s3", "places", "Boats leave Hurghada for the islands' reefs and beaches.", "The islands are a popular destination for snorkelling and diving trips from Hurghada.", { place: "v3", confidence: "uncertain" }),
  vclaim("c10", "s4", "places", "Mons Porphyrites was a Roman quarry for the purple stone emperors used.", "Mons Porphyrites was the source of imperial porphyry, quarried for the emperors of Rome.", { place: "v4" }),
  vclaim("c11", "s4", "places", "Ruins of the quarry workers' town and temples remain in the desert.", "The remains of the settlement, its temples and the roads used to haul the stone survive.", { place: "v4" }),
  vclaim("c12", "s2", "places", "El Gouna is a newer resort town north of Hurghada built around lagoons.", "El Gouna is a resort town north of Hurghada, built on a series of lagoons.", { place: "v5" }),
  vclaim("c13", "s5", "food", "Bayt Sayadeen serves fish grilled to order and sayadeya.", "Fresh fish grilled to order, sayadeya and seafood soups.", { place: "w1" }),
  vclaim("c14", "s5", "food", "Its meat is certified halal by the regional board.", "All our meat is certified halal by the Red Sea Halal Board.", { place: "w1", diet: ["halal"] }),
  vclaim("c15", "s6", "food", "Koshary El Corniche is a cheap, busy koshari shop.", "Koshary El Corniche is the busiest koshari counter on the seafront, and cheap.", { place: "w2" }),
  vclaim("c16", "s6", "food", "Its owner says everything served is halal.", "The owner told us everything they serve is halal; there is no alcohol on the menu.", { place: "w2", diet: ["halal"] }),
  vclaim("c31", "s6", "food", "Its koshari is vegan, cooked without butter or ghee.", "The koshari here is vegan: no butter, no ghee, just oil.", { place: "w2", diet: ["vegan", "vegetarian"] }),
  vclaim("c17", "s7", "food", "Sakkala Grill House is a family grill locals recommend.", "Sakkala Grill House is where we take family, proper kofta and grilled chicken.", { place: "w3" }),
  vclaim("c18", "s7", "food", "Forum posters say its meat is halal.", "It's halal, like most places in town that aren't in the hotels.", { place: "w3", diet: ["halal"] }),
  vclaim("c19", "s8", "food", "Reviewers name The Lighthouse as good for seafood by the marina.", "The Lighthouse has great seafood right by the marina.", { place: "w4", confidence: "uncertain" }),
  vclaim("c20", "s2", "food", "Koshari, of rice, lentils and pasta under tomato sauce, is Egypt's everyday dish.", "Koshari, a mixture of rice, lentils and macaroni topped with tomato sauce, is a national dish."),
  vclaim("c21", "s2", "food", "Sayadeya is the coast's fish and rice dish.", "Sayadeya, fish served on spiced rice, is a speciality of the coastal towns."),
  vclaim("c22", "s9", "stay", "Sakkala puts you a walk from the marina, the shops and the boats out to the islands.", "Stay in Sakkala to be within walking distance of the marina, the shops and the dive boats.", { place: "a1" }),
  vclaim("c23", "s12", "stay", "Flats to rent are easiest to find around Sakkala and the marina.", "Most of the holiday flats are in Sakkala and around the marina, and owners rent by the week.", { place: "a1" }),
  vclaim("c24", "s9", "stay", "El Dahar is the cheapest part of town and the closest to local life.", "El Dahar is the budget choice: older, busier and much more local than the resort strip.", { place: "a2" }),
  vclaim("c25", "s9", "stay", "The resort strip south of town has the beach hotels, with their own sand and reefs.", "South of Sakkala, the long resort strip is lined with beach hotels, most with a private beach and house reef.", { place: "a3" }),
  vclaim("c26", "s12", "stay", "The strip is a taxi ride from the old town.", "From the resort strip you'll need a taxi into El Dahar.", { place: "a3", confidence: "uncertain" }),
  vclaim("c27", "s10", "stay", "Coral Bay Resort has a private beach and a house reef.", "Our private beach opens onto our own house reef, perfect for snorkelling.", { place: "h1" }),
  vclaim("c28", "s10", "stay", "Its rates include breakfast and dinner.", "All rates include breakfast and dinner at the main restaurant.", { place: "h1" }),
  vclaim("c29", "s11", "stay", "Reviewers say the Marina Lodge is small, quiet and by the dive boats.", "Small and quiet, and you can walk to the dive boats in five minutes.", { place: "h2" }),
  vclaim("c32", "s3", "places", "Boat trips to the islands leave in the morning and take most of the day.", "Most boat trips to Giftun leave around 9am and return late afternoon.", { place: "v3" }),
  vclaim("c33", "s4", "places", "A visit to the quarry is a full-day trip by four-wheel drive.", "Reaching the site requires a 4x4 and makes for a full day out.", { place: "v4" }),
  vclaim("c34", "s5", "food", "Bayt Sayadeen opens from noon until midnight.", "Open daily 12:00 to 00:00.", { place: "w1" }),
  vclaim("c35", "s6", "food", "Koshary El Corniche opens early and serves breakfast.", "It opens at 8 and the morning crowd comes for ful and koshari.", { place: "w2" }),
  vclaim("c36", "s10", "stay", "Rooms at Coral Bay Resort start at about $140 a night.", "Double rooms from USD 140 per night, half board.", { place: "h1" }),
  vclaim("c37", "s11", "stay", "Reviewers paid about $60 a night at the Marina Lodge.", "We paid around $60 a night for a double.", { place: "h2", confidence: "uncertain" }),
  vclaim("c38", "s11", "stay", "Dar El Dahar costs about $25 a night with breakfast.", "About $25 a night including breakfast on the roof.", { place: "h3", confidence: "uncertain" }),
  vclaim("c30", "s11", "stay", "Dar El Dahar is a guesthouse in the old town that reviewers call good value.", "Dar El Dahar is great value: a family-run guesthouse in the old town.", { place: "h3", confidence: "uncertain" }),
]
const VISIT_DAY = Date.UTC(2026, 10, 30)
const img = (name, alt) => ({
  url: `{{host}}/api/plugins/gots/research/visit-image/${name}.svg`,
  alt,
  credit: "Stand-in drawing",
  license: "",
  page: "",
})

export const VISIT_OUTPUT = {
  cover: img("cover", "The Red Sea coast at sunset"),
  glance: [[
    { text: "Hurghada is a resort town on Egypt's Red Sea coast that grew from a small fishing village.", cites: ["c1"] },
    { text: " Most visitors come for the reefs and islands offshore.", cites: ["c8", "c9"] },
    { text: " In March the sea is cool but the days are warm and dry.", flagged: true },
  ]],
  centre: [
    { title: "El Dahar, the old town", paragraphs: [[{ text: "El Dahar is the oldest quarter, with the souk and most of the mosques.", cites: ["c2"] }]] },
    { title: "Sakkala and the marina", paragraphs: [[{ text: "Sakkala is where the shops, restaurants and the marina are.", cites: ["c3"] }]] },
    { title: "Getting around", paragraphs: [[{ text: "Microbuses run along the main roads all day and cost a few pounds.", cites: ["c4"] }]] },
  ],
  history: [[
    { text: "The town itself is young: it was a fishing village until tourism grew from the 1980s.", cites: ["c1"] },
    { text: " Its deeper history lies inland, where Rome quarried stone in the Eastern Desert.", cites: ["c10"] },
  ]],
  places: [
    {
      image: img("mosque", "A white mosque with twin minarets by the sea"), tags: ["Landmark", "Sea views"], facts: [{ kind: "entry", value: "Outside prayer times", claim: "c6" }], point: { lat: 27.2295, lng: 33.8436 }, area_id: "a2",
      id: "v1", name: "El Mina Mosque", kind: "Mosque", area: "El Dahar", group: "city", travel: "",
      why: [[{ text: "The town's landmark mosque stands on the corniche, its twin minarets seen from the sea.", cites: ["c5"] }]],
      history: [[{ text: "It was built as Hurghada grew, beside the port the fishing village grew around.", cites: ["c1", "c5"] }]],
      practical: [[{ text: "Open to visitors outside prayer times; dress modestly.", cites: ["c6"] }]],
      unconfirmed: false, checked_at: VISIT_DAY,
    },
    {
      image: img("marina", "Sailing boats in the marina at dusk"), tags: ["Evenings", "Promenade"], facts: [], point: { lat: 27.2232, lng: 33.8467 }, area_id: "a1",
      id: "v2", name: "Hurghada Marina", kind: "Marina", area: "Sakkala", group: "city", travel: "",
      why: [[{ text: "The promenade around the marina is where the town comes out in the evening.", cites: ["c3"] }]],
      history: [[{ text: "It was built as part of the town's growth into a resort.", cites: ["c7"] }]],
      practical: [],
      unconfirmed: false, checked_at: VISIT_DAY,
    },
    {
      image: img("islands", "Sandy islands in turquoise water"), tags: ["Snorkelling", "Beaches", "Boat trip"], facts: [{ kind: "duration", value: "Most of a day", claim: "c32" }], point: { lat: 27.1867, lng: 33.9566 },
      id: "v3", name: "Giftun Islands", kind: "Islands", area: "Offshore, by boat", group: "city", travel: "",
      why: [[{ text: "A protected group of islands with reefs and beaches, reached on a day's boat trip.", cites: ["c8", "c9"] }]],
      history: [],
      practical: [],
      unconfirmed: true, checked_at: 0,
    },
    {
      image: img("quarry", "Ruined columns below desert mountains"), tags: ["Roman ruins", "Desert"], facts: [{ kind: "duration", value: "A full day, by 4x4", claim: "c33" }], point: { lat: 27.2500, lng: 33.3000 },
      id: "v4", name: "Mons Porphyrites", kind: "Roman quarry", area: "Eastern Desert", group: "reach", travel: "About 2 hours by road",
      why: [[{ text: "The ruins of a Roman quarry town in the mountains, rarely crowded.", cites: ["c11"] }]],
      history: [[
        { text: "Rome quarried the purple stone its emperors used here, and hauled it to the Nile.", cites: ["c10", "c11"] },
      ]],
      practical: [],
      unconfirmed: false, checked_at: VISIT_DAY,
    },
    {
      image: img("lagoon", "Low white houses along a lagoon"), tags: ["Lagoons", "Afternoon out"], facts: [], point: { lat: 27.3947, lng: 33.6783 },
      id: "v5", name: "El Gouna", kind: "Resort town", area: "North of Hurghada", group: "reach", travel: "About 30 minutes by road",
      why: [[{ text: "A newer town built around lagoons, good for an afternoon away from Hurghada's main strip.", cites: ["c12"] }]],
      history: [],
      practical: [],
      unconfirmed: false, checked_at: VISIT_DAY,
    },
  ],
  dishes: [
    { name: "Koshari", image: img("koshari", "A bowl of koshari"), line: [[{ text: "Rice, lentils and pasta under tomato sauce, Egypt's everyday dish.", cites: ["c20"] }]] },
    { name: "Sayadeya", image: img("fish", "Fish on spiced rice"), line: [[{ text: "The coast's fish on spiced rice.", cites: ["c21"] }]] },
  ],
  venues: [
    {
      image: img("fish", "Grilled fish on rice"), tags: ["Fish", "Dinner"], facts: [{ kind: "hours", value: "Noon to midnight", claim: "c34" }], point: { lat: 27.2318, lng: 33.8410 }, area_id: "a2",
      id: "w1", name: "Bayt Sayadeen", area: "El Dahar", cuisine: "Seafood", price: "$$",
      why: [[{ text: "Fish grilled to order, and sayadeya.", cites: ["c13"] }]],
      diets: [{ diet: "halal", level: "certified", claim: "c14" }],
      unconfirmed: false, checked_at: VISIT_DAY,
    },
    {
      image: img("koshari", "A bowl of koshari"), tags: ["Quick", "Breakfast"], facts: [{ kind: "meals", value: "From breakfast", claim: "c35" }], point: { lat: 27.2270, lng: 33.8448 },
      id: "w2", name: "Koshary El Corniche", area: "Corniche", cuisine: "Egyptian", price: "$",
      why: [[{ text: "The busiest koshari counter on the seafront, and cheap.", cites: ["c15"] }]],
      diets: [
        { diet: "halal", level: "stated", claim: "c16" },
        { diet: "vegan", level: "reported", claim: "c31" },
      ],
      unconfirmed: false, checked_at: VISIT_DAY,
    },
    {
      image: img("kofta", "Kofta skewers on a grill"), tags: ["Families", "Kofta"], facts: [], point: { lat: 27.2205, lng: 33.8445 }, area_id: "a1",
      id: "w3", name: "Sakkala Grill House", area: "Sakkala", cuisine: "Grill", price: "$$",
      why: [[{ text: "A family grill locals recommend for kofta.", cites: ["c17"] }]],
      diets: [{ diet: "halal", level: "reported", claim: "c18" }],
      unconfirmed: false, checked_at: VISIT_DAY,
    },
    {
      image: img("seafood", "A plate of prawns and mussels"), tags: ["Seafood"], facts: [], point: { lat: 27.2225, lng: 33.8480 }, area_id: "a1",
      id: "w4", name: "The Lighthouse", area: "Marina", cuisine: "Seafood", price: "$$$",
      why: [[{ text: "Seafood by the marina, as reviewers tell it.", cites: ["c19"] }]],
      diets: [],
      unconfirmed: true, checked_at: 0,
    },
    {
      image: img("koshari", "A café counter with bread and jam"), tags: ["Breakfast"], facts: [], point: { lat: 27.2260, lng: 33.8452 },
      id: "w5", name: "Corniche Café", area: "Corniche", cuisine: "Café", price: "$",
      why: [[{ text: "A café locals mention for breakfast, with no page left to check it against.", flagged: true }]],
      diets: [],
      unconfirmed: true, checked_at: 0,
    },
  ],
  areas: [
    {
      image: img("marina", "Sailing boats in the marina at dusk"), tags: ["Walkable", "Dive boats"],
      id: "a1", name: "Sakkala", suits: "First visits, divers",
      why: [[{ text: "A walk from the marina, the shops and the boats out to the islands.", cites: ["c22"] }, { text: " Holiday flats are easiest to find here.", cites: ["c23"] }]],
      unconfirmed: false, checked_at: VISIT_DAY,
    },
    {
      image: img("mosque", "A white mosque with twin minarets by the sea"), tags: ["Cheapest", "Local"],
      id: "a2", name: "El Dahar", suits: "Budgets, local life",
      why: [[{ text: "The cheapest part of town and the closest to how Hurghada lives.", cites: ["c24"] }]],
      unconfirmed: false, checked_at: VISIT_DAY,
    },
    {
      image: img("resort", "A low white hotel above a pool with palms"), tags: ["Private beaches", "Quiet"],
      id: "a3", name: "The resort strip", suits: "Beaches, families",
      why: [[{ text: "Beach hotels with their own sand and reefs,", cites: ["c25"] }, { text: " a taxi ride from the old town.", cites: ["c26"] }]],
      unconfirmed: false, checked_at: VISIT_DAY,
    },
  ],
  stays: [
    {
      image: img("resort", "A low white hotel above a pool with palms"), tags: ["Private beach", "House reef", "Half board"], facts: [{ kind: "rate", value: "From about $140", claim: "c36" }], point: { lat: 27.1550, lng: 33.8320 }, area_id: "a3",
      id: "h1", name: "Coral Bay Resort", kind: "Beach resort", area: "Resort strip", price: "$$$",
      why: [[{ text: "A private beach that opens onto its own reef.", cites: ["c27"] }]],
      practical: [[{ text: "Rates include breakfast and dinner.", cites: ["c28"] }]],
      unconfirmed: false, checked_at: VISIT_DAY,
    },
    {
      image: img("marina", "The marina by the hotel"), tags: ["Quiet", "By the dive boats"], facts: [{ kind: "rate", value: "About $60", claim: "c37" }], point: { lat: 27.2210, lng: 33.8470 }, area_id: "a1",
      id: "h2", name: "Marina Lodge", kind: "Small hotel", area: "Sakkala", price: "$$",
      why: [[{ text: "Small and quiet, five minutes' walk from the dive boats.", cites: ["c29"] }]],
      practical: [],
      unconfirmed: false, checked_at: VISIT_DAY,
    },
    {
      image: img("guesthouse", "A small white house with a blue door"), tags: ["Family-run", "Roof breakfast"], facts: [{ kind: "rate", value: "About $25", claim: "c38" }], point: { lat: 27.2360, lng: 33.8400 }, area_id: "a2",
      id: "h3", name: "Dar El Dahar", kind: "Guesthouse", area: "El Dahar", price: "$",
      why: [[{ text: "A family-run guesthouse in the old town that reviewers call good value.", cites: ["c30"] }]],
      practical: [],
      unconfirmed: true, checked_at: 0,
    },
  ],
  checked_at: VISIT_DAY,
}
const VISIT_PLAN = {
  centre: ["What El Dahar, the old town, is like", "Sakkala and the marina", "Getting around"],
  places: ["El Mina Mosque", "Hurghada Marina", "Giftun Islands", "Mons Porphyrites, the Roman quarry"],
  food: ["Egyptian dishes to try", "Places to eat in the centre that meet the diet", "Seafood by the marina"],
  stay: ["Which areas suit a first visit", "Hotels by the beach or the marina", "Renting a flat"],
}

/** The ranking as research.py's `decide` works it out: weighted scores out of 100. */
function decide(m) {
  const memo = m.outputs.memo
  if (!memo?.scores) return { ranking: [], leader: null, margin: null, close: false }
  const ruled = new Set((memo.ruled_out ?? []).map((r) => r.option))
  const weight = m.criteria.reduce((sum, k) => sum + k.weight, 0)
  const rows = m.options.map((o) => {
    const cells = memo.scores[o.id] ?? {}
    const got = m.criteria.reduce((sum, k) => sum + (cells[k.id]?.score ?? 0) * k.weight, 0)
    const thin = m.criteria.filter((k) => cells[k.id]?.flagged || cells[k.id]?.score == null).map((k) => k.id)
    return { option: o.id, total: Math.round((got / (weight * 10)) * 100), ruled_out: ruled.has(o.id), thin }
  })
  const ranking = rows.sort((a, b) => a.ruled_out - b.ruled_out || b.total - a.total)
  const eligible = ranking.filter((r) => !r.ruled_out)
  const margin = eligible.length > 1 ? eligible[0].total - eligible[1].total : null
  return { ranking, leader: eligible[0]?.option ?? null, margin, close: margin !== null && margin <= 5 }
}

const SOURCE_KINDS = ["papers", "docs", "articles", "videos", "forums"]
const VISIT_KINDS = ["official", "guides", "reviews", "forums"]
const SECTIONS = ["centre", "places", "food", "stay"]
const STAY_KINDS = ["hotel", "rental"]
const BUDGETS = ["any", "budget", "mid", "luxury"]
const DIETS = ["vegan", "vegetarian", "pescatarian", "halal", "kosher", "gluten_free"]
const FAIL_ONCE = process.env.MOCK_RESEARCH_FAIL === "1"
const WRITERS = process.env.MOCK_RESEARCH_WRITERS !== "off"
const HOUR = 3_600_000
const missions = new Map()
let failed = false

function mission(fields) {
  const now = Date.now()
  return {
    type: "learn",
    goal: "",
    format: "guide",
    audience: "",
    depth: "overview",
    outline: [],
    source_kinds: ["papers", "docs", "articles"],
    stage: "brief",
    busy: null,
    error: null,
    formats: [],
    making: null,
    written: 0,
    followups: [],
    suggestions: [],
    revisions: [],
    pending: null,
    writer: null,
    researcher: { provider: "anthropic", model: "claude-opus-5-5" },
    created_at: now,
    updated_at: now,
    ledger: { sources: [], claims: [] },
    outputs: {},
    ...fields,
  }
}

function delivered(id, fields, formats) {
  const outputs = {}
  if (formats.includes("guide")) outputs.guide = { sections: GUIDE }
  if (formats.includes("quiz")) outputs.quiz = { questions: QUIZ }
  if (formats.includes("glossary")) outputs.glossary = { terms: GLOSSARY }
  missions.set(
    id,
    mission({
      id,
      ...fields,
      stage: "delivered",
      formats,
      written: GUIDE.length,
      suggestions: SUGGESTIONS,
      ledger: { sources: SOURCES, claims: [...CLAIMS] },
      outputs,
    }),
  )
  const m = missions.get(id)
  revise(m, "first", {}, m.created_at + 0.4 * HOUR)
}

/** Keeps what the mission delivers now as its next revision. */
function revise(m, reason, detail = {}, at = Date.now()) {
  m.revisions.push({
    number: m.revisions.length + 1,
    reason,
    ...detail,
    claims: m.ledger.claims.length,
    at,
    outline: [...m.outline],
    outputs: structuredClone(m.outputs),
  })
}

/** A guide section for an outline point: the canned one it matches, or the follow-up's answer. */
function section(point, index) {
  const known = OUTLINE.indexOf(point)
  if (known >= 0) return GUIDE[known]
  if (/learn|train|mask/i.test(point))
    return {
      title: point,
      paragraphs: [
        [
          {
            text: "Training adjusts the weights with the Adam optimizer, with a learning rate that warms up and then decays.",
            cites: ["c12"],
          },
          {
            text: " Models like BERT first learn by filling in masked words from the words around them.",
            cites: ["c13"],
          },
        ],
      ],
    }
  return { ...GUIDE[index % GUIDE.length], title: point }
}

delivered(
  "transformers",
  {
    input: "Explain how transformers work, starting from the basics",
    title: "How transformers work",
    goal: "Understand how a transformer turns text into predictions, from embeddings to attention to stacked layers.",
    audience: "A developer new to machine learning",
    outline: OUTLINE,
    created_at: Date.now() - 26 * HOUR,
  },
  ["guide", "quiz"],
)
missions.set(
  "crdts",
  mission({
    id: "crdts",
    input: "How do CRDTs work and why do local-first apps use them?",
    title: "CRDTs and local-first apps",
    goal: "Understand what CRDTs are, how they merge edits without a server, and why local-first apps rely on them.",
    audience: "A web developer",
    depth: "deep",
    stage: "scope",
    outline: [
      "The problem: editing the same data on two offline devices",
      "State-based and operation-based CRDTs",
      "Common types: counters, registers, sets and sequences",
      "How local-first apps like Automerge and Yjs use them",
      "Costs: metadata growth and garbage collection",
    ],
    created_at: Date.now() - 1.5 * HOUR,
  }),
)
missions.set(
  "kidney",
  mission({
    id: "kidney",
    input: "what do kidneys actually do",
    title: "What kidneys do",
    goal: "Learn what the kidneys do in the body: filtering blood, balancing fluids and salts, and the hormones they make.",
    format: "glossary",
    audience: "Someone with no biology background",
    source_kinds: ["articles", "docs"],
    created_at: Date.now() - 3 * HOUR,
  }),
)

function summary(m) {
  const { ledger, outputs: _outputs, revisions: _revisions, ...rest } = m
  // A paper a review screened out, or never reached, is not one of its sources.
  const found = ledger.sources.filter((s) => !s.screening || ["include", "unsure"].includes(s.screening)).length
  return { ...rest, found, claims: ledger.claims.length }
}

// The mock runs no searches and refuses no passages, so those counts are made up per claim held.
const SYNTHETIC_SEARCHES_PER_CLAIM = 1.5
const SYNTHETIC_CLAIMS_PER_REFUSAL = 6
const THING_PREFIX = { v: "place", w: "venue", d: "dish", a: "area", h: "hotel" }
function diagnostics(m) {
  const claims = m.ledger.claims
  const supported = claims.filter((c) => c.confidence === "supported").length
  const out = {
    searches: Math.ceil(claims.length * SYNTHETIC_SEARCHES_PER_CLAIM),
    claims: claims.length,
    cap: m.type === "visit" ? 240 : 120,
    supported,
    refused: Math.floor(claims.length / SYNTHETIC_CLAIMS_PER_REFUSAL),
    unreadable: claims.length - supported,
  }
  if (m.type !== "visit" || !m.visit) return out
  const covers = m.visit.covers ?? []
  out.sections = Object.fromEntries(covers.map((s) => [s, claims.filter((c) => c.section === s).length]))
  const places = new Set(claims.map((c) => c.place).filter(Boolean))
  out.things = Object.fromEntries(
    Object.values(THING_PREFIX).map((kind) => [kind, [...places].filter((id) => THING_PREFIX[id[0]] === kind).length]),
  )
  out.hidden = m.visit.diets?.length ? (m.outputs.visit?.hidden ?? 0) : 0
  return out
}

function full(m) {
  const found = { ...summary(m), ledger: m.ledger, outputs: m.outputs, revisions: m.revisions, ...(m.type === "literature" ? {} : { diagnostics: diagnostics(m) }) }
  if (m.type === "compare") return { ...found, decision: decide(m) }
  if (m.type === "verify") return { ...found, verdict: m.outputs.verdict?.verdict ?? null }
  return found
}

// The stand-in drawings, read once: a guide names a dozen and the mock answers on one thread.
const PICTURES = new Map()
function standIn(name) {
  if (!PICTURES.has(name)) {
    let bytes = null
    try {
      bytes = readFileSync(new URL(`./mock-visit/${name}.svg`, import.meta.url))
    } catch {
      bytes = null
    }
    PICTURES.set(name, bytes)
  }
  return PICTURES.get(name)
}

/** A visit's pictures, at the address the host answering this request really serves them from. */
function hosted(visit, host) {
  if (!visit) return visit
  const picture = (image) => image && { ...image, url: image.url.replaceAll("{{host}}", host) }
  const cards = (rows) => (rows ?? []).map((row) => (row.image ? { ...row, image: picture(row.image) } : row))
  return {
    ...visit,
    cover: picture(visit.cover),
    places: cards(visit.places),
    dishes: cards(visit.dishes),
    venues: cards(visit.venues),
    areas: cards(visit.areas),
    stays: cards(visit.stays),
  }
}

function change(m, fields, note) {
  Object.assign(m, fields, { updated_at: Date.now() })
  note(m.id)
}

function later(ms, fn) {
  setTimeout(fn, ms)
}

function readBrief(m, note) {
  later(1500, () => {
    if (!missions.has(m.id)) return
    const text = m.input.trim().replace(/[.?!]+$/, "")
    const topic = text.replace(/^(explain|teach me|tell me about|how does|how do|what is|what are)\s+/i, "")
    change(
      m,
      {
        busy: null,
        title: topic.charAt(0).toUpperCase() + topic.slice(1),
        goal: `Understand ${topic}, starting from the basics and building up to how it's used in practice.`,
        audience: "A curious beginner",
      },
      note,
    )
  })
}

function readComparison(m, note) {
  later(1500, () => {
    if (!missions.has(m.id)) return
    change(
      m,
      {
        busy: null,
        title: "Bun, Node.js or Deno",
        goal: "Decide which JavaScript runtime to build a new backend on.",
        audience: "A developer starting a backend",
        options: COMPARE_OPTIONS,
        criteria: COMPARE_CRITERIA,
      },
      note,
    )
  })
}

/** A claim read back as neutral parts; an opinion is read back as not checkable. */
function readClaim(m, note) {
  later(1500, () => {
    if (!missions.has(m.id)) return
    const opinion = /\b(best|worst|better|worse|ugly|beautiful)\b/i.test(m.input)
    change(
      m,
      opinion
        ? {
            busy: null,
            title: "A matter of taste",
            restatement: m.input.trim().replace(/[!]+$/, "."),
            parts: [{ id: "p1", text: m.input.trim().replace(/[.!?]+$/, "") }],
            terms: [],
            uncheckable: "It is a matter of taste, which evidence can't settle.",
          }
        : {
            busy: null,
            title: "Coffee and heart attacks",
            restatement: "Drinking coffee every day raises the risk of a heart attack.",
            parts: [
              { id: "p1", text: "Daily coffee drinking is associated with heart attacks" },
              { id: "p2", text: "The association is causal" },
            ],
            terms: ["every day", "heart attack"],
            uncheckable: null,
          },
      note,
    )
  })
}

/** A review's question read back with its field, years, criteria and the queries it would run. */
function readReview(m, note) {
  later(1500, () => {
    if (!missions.has(m.id)) return
    change(
      m,
      {
        busy: null,
        title: "Sleep loss and working memory",
        goal: "What does research say about sleep deprivation and working memory?",
        review: {
          field: "Cognitive psychology",
          from_year: 2018,
          to_year: null,
          criteria: ["Human participants", "Measures working memory or recall", "Reports original data or reviews studies that do"],
          queries: ["sleep deprivation working memory", "sleep restriction cognitive performance", "nap recovery memory"],
          cap: 25,
          preprints: true,
        },
      },
      note,
    )
  })
}

const reviewFunnel = (m) => {
  const papers = m.ledger.sources
  const included = papers.filter((s) => ["include", "unsure"].includes(s.screening)).length
  const excluded = {}
  for (const s of papers) if (s.screening === "exclude") excluded[s.screen_fails] = (excluded[s.screen_fails] ?? 0) + 1
  const screened = included + Object.values(excluded).reduce((a, b) => a + b, 0)
  return { ...REVIEW_FUNNEL, searched_at: m.funnel?.searched_at ?? Date.now(), screened, included, unsure: papers.filter((s) => s.screening === "unsure").length, excluded, unscreened: papers.length - screened }
}

/** A review's reading: the search's candidates at once, each screened, then each included one read. */
function reviewRead(m, note) {
  const steps = [() => (m.ledger.sources = REVIEW_PAPERS.map((s) => ({ ...s })))]
  REVIEW_SCREENING.forEach(({ evidence_level: _level, dropped: _dropped, ...screened }, index) =>
    steps.push(() => Object.assign(m.ledger.sources[index], screened)),
  )
  REVIEW_SCREENING.forEach(({ evidence_level, dropped = 0 }, index) => {
    if (!evidence_level) return
    steps.push(() => {
      Object.assign(m.ledger.sources[index], { evidence_level, dropped })
      m.ledger.claims.push(...REVIEW_CLAIMS.filter((c) => c.source === REVIEW_PAPERS[index].id).map((c) => ({ ...c })))
    })
  })
  const step = () => {
    if (!missions.has(m.id) || m.stage !== "reading") return
    const run = steps.shift()
    if (run) return run(), change(m, { funnel: reviewFunnel(m) }, note), later(350, step)
    change(m, { stage: "drafting", written: 0 }, note)
    later(1200, () => synthesise(m, note))
  }
  later(400, step)
}

/** The fixed synthesis, with the counts and the reference list the plugin's code would write. */
function synthesise(m, note) {
  if (!missions.has(m.id) || m.stage !== "drafting") return
  const included = m.ledger.sources.filter((s) => ["include", "unsure"].includes(s.screening))
  for (const theme of REVIEW_THEMES)
    for (const claim of m.ledger.claims) if (theme.claims.includes(claim.id)) claim.theme ??= theme.id
  m.outputs.review = {
    themes: REVIEW_THEMES,
    disagreements: [{ a: "c4", b: "c9", theme: "t1", about: "Whether losing sleep lowers working memory accuracy." }],
    gaps: [[{ text: "The studies were small and mostly looked at a single night.", cites: ["c5", "c12"] }]],
    method: { ...m.review, index: "OpenAlex" },
    funnel: m.funnel,
    read: Object.fromEntries(["full", "abstract", "metadata"].map((level) => [level, included.filter((s) => s.evidence_level === level).length])),
    dropped: included.reduce((sum, s) => sum + s.dropped, 0),
    references: included.map((s) => ({ source: s.id, text: reference(s) })),
  }
  change(m, { written: 1, stage: "reviewing" }, note)
  later(600, () => {
    if (!missions.has(m.id)) return
    m.formats = ["review"]
    revise(m, "first")
    change(m, { stage: "delivered", formats: ["review"], pending: null }, note)
  })
}

/** A visit read back: the place resolved to one town, the sections it covers, and the diet it names. */
function readVisit(m, note) {
  later(1500, () => {
    if (!missions.has(m.id)) return
    const halal = /halal/i.test(m.input)
    const vegan = /vegan/i.test(m.input)
    const month = /march/i.test(m.input) ? 3 : null
    change(
      m,
      {
        busy: null,
        title: "Visiting Hurghada",
        goal: "Get to know Hurghada before a visit: the centre, what to see and why it matters, where to eat and where to stay.",
        visit: {
          place: { name: "Hurghada", region: "Red Sea Governorate", country: "Egypt" },
          covers: SECTIONS,
          diets: [...(halal ? ["halal"] : []), ...(vegan ? ["vegan"] : [])],
          diet_note: "",
          month,
          interests: /div/i.test(m.input) ? "Diving" : "",
          stay_kinds: STAY_KINDS,
          budget: "any",
          stay_note: "",
          plan: { centre: [], places: [], food: [], stay: [] },
          day_trips: true,
        },
      },
      note,
    )
  })
}

function planVisit(m, note) {
  later(1500, () => {
    if (!missions.has(m.id)) return
    const plan = Object.fromEntries(SECTIONS.map((s) => [s, m.visit.covers.includes(s) ? VISIT_PLAN[s] : []]))
    change(m, { busy: null, visit: { ...m.visit, plan }, outline: Object.values(plan).flat() }, note)
  })
}

/**
 * A mission's claims recorded one at a time, each source kept once, then whatever the type does
 * next: a comparison's reading and a visit's are the same walk.
 */
function drain(m, note, { wanted, sources, delay = 400, shape = (claim) => ({ ...claim }), next }) {
  const step = () => {
    if (!missions.has(m.id) || m.stage !== "reading") return
    const claims = m.ledger.claims
    if (claims.length < wanted.length) {
      const claim = wanted[claims.length]
      if (!m.ledger.sources.some((s) => s.id === claim.source)) {
        const source = sources.find((s) => s.id === claim.source)
        if (source) m.ledger.sources.push(source)
      }
      claims.push(shape(claim))
      change(m, {}, note)
      return later(delay, step)
    }
    next()
  }
  later(400, step)
}

function visitRead(m, note) {
  const wanted = VISIT_CLAIMS.filter((c) => m.visit.covers.includes(c.section))
  drain(m, note, {
    wanted,
    sources: VISIT_SOURCES,
    delay: 350,
    next: () => {
      change(m, { stage: "drafting", written: 0 }, note)
      writeVisit(m, note)
    },
  })
}

/** research.py's rule: listed only where every diet asked for is confirmed, showing those diets alone. */
export function listedVenues(venues, diets) {
  const meets = (venue) => diets.every((diet) => venue.diets.some((d) => d.diet === diet))
  const asked = (venue) => ({ ...venue, diets: venue.diets.filter((d) => diets.includes(d.diet)) })
  return venues.filter(meets).map(asked)
}

/** research.py's LOCATED_PARTS: the cards each part's map draws. */
const LOCATED_PARTS = { places: "places", food: "venues", stay: "stays" }

/** A guide's cards as the writer leaves them: no point until the reader opens the part. */
const unlocated = (rows) => rows.map(({ point: _point, ...row }) => row)

function writeVisit(m, note) {
  const covers = m.visit.covers
  const full = {
    ...VISIT_OUTPUT,
    places: unlocated(VISIT_OUTPUT.places),
    venues: unlocated(VISIT_OUTPUT.venues),
    stays: unlocated(VISIT_OUTPUT.stays),
  }
  const day = (rows) => (m.visit.day_trips ? rows : rows.filter((p) => p.group === "city"))
  const venues = listedVenues(full.venues, m.visit.diets)
  const parts = [
    { cover: full.cover, glance: full.glance, centre: [], history: [], places: [], dishes: [], venues: [], hidden: 0, areas: [], stays: [] },
    ...(covers.includes("centre") ? [{ centre: full.centre }] : []),
    ...(covers.includes("places") ? [{ history: full.history, places: day(full.places) }] : []),
    ...(covers.includes("food")
      ? [{ dishes: full.dishes, venues, hidden: full.venues.length - venues.length }]
      : []),
    ...(covers.includes("stay")
      ? [{ areas: full.areas, stays: m.visit.stay_kinds.includes("hotel") ? full.stays : [] }]
      : []),
  ]
  const next = () => {
    if (!missions.has(m.id) || m.stage !== "drafting") return
    const part = parts.shift()
    if (part) {
      m.outputs.visit = { ...(m.outputs.visit ?? {}), ...part, checked_at: full.checked_at }
      change(m, { written: m.written + 1 }, note)
      return later(700, next)
    }
    change(m, { stage: "reviewing" }, note)
    later(600, () => {
      if (!missions.has(m.id)) return
      deliver(m, note, ["visit"])
    })
  }
  later(500, next)
}

/** A comparison's reading: its claims one at a time, then the memo built step by step. */
function compare(m, note) {
  drain(m, note, {
    wanted: COMPARE_CLAIMS,
    sources: COMPARE_SOURCES,
    shape: ({ option, criterion, ...claim }) => ({ ...claim, option, criterion }),
    next: () => {
      change(m, { stage: "drafting", written: 0 }, note)
      later(800, () => memo(m, note))
    },
  })
}

/** A verification's two lanes, reading side by side: each search kept, then each claim recorded. */
function verifyRead(m, note) {
  const steps = []
  const longest = Math.max(VERIFY_SEARCHES.for.length, VERIFY_SEARCHES.against.length)
  for (let i = 0; i < longest; i++)
    for (const lane of ["for", "against"])
      if (VERIFY_SEARCHES[lane][i]) steps.push(() => m.searches[lane].push(VERIFY_SEARCHES[lane][i]))
  for (const claim of VERIFY_CLAIMS)
    steps.push(() => {
      if (!m.ledger.sources.some((s) => s.id === claim.source))
        m.ledger.sources.push(VERIFY_SOURCES.find((s) => s.id === claim.source))
      m.ledger.claims.push({ ...claim })
    })
  const step = () => {
    if (!missions.has(m.id) || m.stage !== "reading") return
    const run = steps.shift()
    if (run) return run(), change(m, {}, note), later(500, step)
    change(m, { stage: "drafting", written: 0 }, note)
    later(1200, () => judgeClaim(m, note))
  }
  later(400, step)
}

/** The judge's fixed tags and the verdict as research.py stores it at delivery. */
function judgeClaim(m, note) {
  if (!missions.has(m.id) || m.stage !== "drafting") return
  m.outputs.verdict = {
    tags: VERIFY_TAGS,
    verdict: VERIFY_VERDICT,
    change: VERIFY_CHANGE,
    checked_at: Date.now(),
  }
  change(m, { written: 1, stage: "reviewing" }, note)
  later(600, () => {
    if (!missions.has(m.id)) return
    m.formats = ["verdict"]
    revise(m, "first")
    change(m, { stage: "delivered", formats: ["verdict"], pending: null }, note)
  })
}

function memo(m, note) {
  const options = m.options.map((o) => ({ id: o.id, name: o.name, case: [], rebuttal: [] }))
  const save = (extra = {}) => {
    m.outputs.memo = { options: structuredClone(options), judged_by: m.judge, ...extra }
    change(m, { written: m.written + 1 }, note)
  }
  const steps = [
    ...options.map((o) => () => ((o.case = CASES[o.id]), save())),
    ...options.map((o) => () => ((o.rebuttal = REBUTTALS[o.id]), save())),
    () =>
      save({
        scores: SCORES,
        ruled_out: [{ option: "o3", criterion: "k2", claim: "c6" }],
        verdict: VERDICT,
        flip: FLIP,
      }),
  ]
  const next = () => {
    if (!missions.has(m.id)) return
    const run = steps.shift()
    if (run) return run(), later(700, next)
    change(m, { stage: "reviewing" }, note)
    later(600, () => {
      if (!missions.has(m.id)) return
      m.formats = ["memo"]
      revise(m, "first")
      change(m, { stage: "delivered", formats: ["memo"], pending: null }, note)
    })
  }
  next()
}

function proposeOutline(m, note) {
  later(1500, () => {
    if (!missions.has(m.id)) return
    const outline = /transformer/i.test(m.input)
      ? OUTLINE
      : [
          `What ${m.title.toLowerCase()} is, in plain words`,
          "The key ideas, one at a time",
          "How the pieces fit together",
          "Common misconceptions",
          "Where to go next",
        ]
    change(m, { busy: null, outline }, note)
  })
}

function research(m, note) {
  const round = m.pending?.reason === "followup"
  const wanted = round ? [...CLAIMS, ...MORE_CLAIMS] : CLAIMS
  const step = () => {
    if (!missions.has(m.id) || m.stage !== "reading") return
    const claims = m.ledger.claims
    if (FAIL_ONCE && !failed && claims.length === 4) {
      failed = true
      return change(m, { error: "The researcher stopped before recording enough sources." }, note)
    }
    if (claims.length < wanted.length) {
      const claim = wanted[claims.length]
      if (!m.ledger.sources.some((s) => s.id === claim.source))
        m.ledger.sources.push(SOURCES.find((s) => s.id === claim.source))
      claims.push(claim)
      change(m, {}, note)
      return later(700, step)
    }
    change(m, round ? { stage: "drafting" } : { stage: "drafting", written: 0 }, note)
    write(m, note)
  }
  later(700, step)
}

/** Drafting, a section at a time; a rewrite starts the guide again, a follow-up's planned anew. */
function write(m, note) {
  const draft = () => {
    if (!missions.has(m.id)) return
    if (m.pending && !m.pending.planned) {
      let outline = m.outline
      if (m.pending.reason === "followup") {
        // Each question goes where it belongs: here, after the second point.
        outline = [...m.outline.slice(0, 2), ...m.pending.questions, ...m.outline.slice(2)].slice(0, 12)
      }
      delete m.outputs[m.format]
      change(m, { outline, written: 0, pending: { ...m.pending, planned: true } }, note)
    }
    if (m.format !== "guide") {
      m.outputs[m.format] = m.format === "quiz" ? { questions: QUIZ } : { terms: GLOSSARY }
      change(m, { written: 1, stage: "reviewing" }, note)
      return later(1000, finish)
    }
    const sections = (m.outputs.guide ??= { sections: [] }).sections
    const index = sections.length
    sections.push(section(m.outline[index], index))
    change(m, { written: sections.length }, note)
    if (sections.length < m.outline.length) return later(1500, draft)
    change(m, { stage: "reviewing" }, note)
    later(1000, finish)
  }
  const finish = () => {
    if (!missions.has(m.id)) return
    const formats = [m.format, ...m.formats.filter((f) => f !== m.format)]
    const { pending } = m
    if (!pending) return deliver(m, note, formats, { suggestions: SUGGESTIONS })
    m.formats = formats
    revise(
      m,
      pending.reason,
      pending.reason === "followup" ? { questions: pending.questions } : { model: pending.model },
    )
    change(m, { stage: "delivered", pending: null, suggestions: [] }, note)
  }
  later(1500, draft)
}

/** A writer's last move: its one format recorded, revised and delivered. */
function deliver(m, note, formats, extra = {}) {
  m.formats = formats
  if (!m.revisions.length) revise(m, "first")
  change(m, { stage: "delivered", pending: null, ...extra }, note)
}

function makeFormat(m, note) {
  later(3000, () => {
    if (!missions.has(m.id)) return
    const format = m.making
    m.outputs[format] =
      format === "quiz" ? { questions: QUIZ } : format === "glossary" ? { terms: GLOSSARY } : { sections: GUIDE }
    change(m, { making: null, formats: [...m.formats, format] }, note)
  })
}

/** What picks a mission back up after a failure: one reading and one writing per type. */
const READERS = { literature: reviewRead, visit: visitRead, compare, verify: verifyRead }
const DRAFTERS = { literature: synthesise, visit: writeVisit, verify: judgeClaim }

/** Answers a research route, or returns false for any other path. */
export async function handleResearch(req, res, path, { json, readBody, noteEvent }) {
  if (!path.startsWith("/api/plugins/gots/research")) return false
  const picture = path.match(/^\/api\/plugins\/gots\/research\/visit-image\/([a-z]+)\.svg$/)
  if (picture && req.method === "GET") {
    const bytes = standIn(picture[1])
    if (!bytes) return json(res, 404, { error: { message: "No such picture." } }), true
    res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "max-age=3600", "Access-Control-Allow-Origin": "*" })
    res.end(bytes)
    return true
  }
  const note = (id) => noteEvent("research", id)
  const host = `http://${req.headers.host}`
  // A visit's pictures name the host they are served from, as the plugin's signed addresses would.
  const answer = (m) => {
    const mission = full(m)
    const visit = mission.outputs?.visit
    if (!visit) return json(res, 200, { object: "gots.research.mission", mission })
    return json(res, 200, {
      object: "gots.research.mission",
      mission: {
        ...mission,
        outputs: { ...mission.outputs, visit: hosted(visit, host) },
        revisions: mission.revisions?.map((revision) => ({
          ...revision,
          outputs: { ...revision.outputs, visit: hosted(revision.outputs?.visit, host) },
        })),
      },
    })
  }
  const fail = (status, message) => json(res, status, { error: { message } })
  if (path === "/api/plugins/gots/research") {
    if (req.method === "GET") {
      const list = [...missions.values()].sort((a, b) => b.created_at - a.created_at).map(summary)
      json(res, 200, { object: "gots.research", missions: list, unavailable: null })
      return true
    }
    const { input, type } = await readBody(req)
    if (typeof input !== "string" || !input.trim()) return fail(400, "The question is required."), true
    if (type && !["learn", "compare", "verify", "literature", "visit"].includes(type))
      return fail(400, "Only Learn & understand, Compare & decide, Verify a claim, Literature review and Visit a place missions can be started so far."), true
    const m = mission({
      id: `r_${Math.random().toString(16).slice(2, 18)}`,
      input,
      title: input,
      busy: "brief",
      ...(type === "compare" ? { type, format: "memo" } : {}),
      ...(type === "verify" ? { type, format: "verdict", restatement: null, parts: [], terms: [], uncheckable: null, strictness: null } : {}),
      ...(type === "literature" ? { type, format: "review", source_kinds: ["papers"], review: null, funnel: null } : {}),
      ...(type === "visit" ? { type, format: "visit", source_kinds: VISIT_KINDS, visit: null } : {}),
    })
    missions.set(m.id, m)
    note(m.id)
    if (type === "literature") readReview(m, note)
    else if (type === "visit") readVisit(m, note)
    else if (type === "compare") readComparison(m, note)
    else if (type === "verify") readClaim(m, note)
    else readBrief(m, note)
    json(res, 202, { object: "gots.research.mission", mission: full(m) })
    return true
  }
  const match = /^\/api\/plugins\/gots\/research\/([^/]+)(?:\/(\w+))?$/.exec(path)
  const m = match && missions.get(decodeURIComponent(match[1]))
  if (!m) return fail(404, "No such mission."), true
  const action = match[2]
  if (!action) return answer(m), true
  const body = await readBody(req)
  const moved = (stages) => !stages.includes(m.stage) || m.busy
  switch (action) {
    case "brief":
      if (moved(["brief"])) return fail(409, "The mission has moved on; reload it."), true
      if (m.type === "visit") {
        const place = body.place ?? {}
        if (typeof place.name !== "string" || !place.name.trim()) return fail(400, "Name the place."), true
        if (typeof place.country !== "string" || !place.country.trim()) return fail(400, "Name the country."), true
        const covers = SECTIONS.filter((s) => (body.covers ?? []).includes(s))
        if (!covers.length) return fail(400, "Cover at least one of the city centre, places to visit, food or where to stay."), true
        const diets = (body.diets ?? []).filter((d) => DIETS.includes(d))
        const month = Number.isInteger(body.month) && body.month >= 1 && body.month <= 12 ? body.month : null
        const visit = {
          ...m.visit,
          place: { name: place.name.trim(), region: (place.region ?? "").trim(), country: place.country.trim() },
          covers,
          diets: covers.includes("food") ? diets : [],
          diet_note: covers.includes("food") ? (body.diet_note ?? "").trim() : "",
          month,
          interests: (body.interests ?? "").trim(),
          stay_kinds: covers.includes("stay") ? STAY_KINDS.filter((k) => (body.stay_kinds ?? []).includes(k)) : [],
          budget: covers.includes("stay") && BUDGETS.includes(body.budget) ? body.budget : "any",
          stay_note: covers.includes("stay") ? (body.stay_note ?? "").trim() : "",
        }
        if (covers.includes("stay") && !visit.stay_kinds.length) return fail(400, "Pick hotels, holiday rentals or both."), true
        change(m, { visit, title: `Visiting ${visit.place.name}`, stage: "scope", busy: "outline", outline: [], error: null }, note)
        planVisit(m, note)
        break
      }
      if (m.type === "literature") {
        if (typeof body.goal !== "string" || !body.goal.trim()) return fail(400, "The question is required."), true
        const criteria = [...new Set((body.criteria ?? []).filter((c) => typeof c === "string" && c.trim()).map((c) => c.trim()))]
        if (criteria.length < 1 || criteria.length > 6) return fail(400, "Give 1 to 6 inclusion criteria."), true
        const year = (value) => (Number.isInteger(value) && value > 0 ? value : null)
        if (year(body.from_year) && year(body.to_year) && body.from_year > body.to_year)
          return fail(400, "The first year is after the last."), true
        const review = { ...m.review, field: (body.field ?? "").trim(), from_year: year(body.from_year), to_year: year(body.to_year), criteria }
        change(m, { goal: body.goal.trim(), review, stage: "scope", outline: review.queries, error: null }, note)
        break
      }
      if (m.type === "verify") {
        if (m.uncheckable) return fail(409, "This claim can't be checked; start another."), true
        if (typeof body.restatement !== "string" || !body.restatement.trim()) return fail(400, "The restatement is required."), true
        const parts = (body.parts ?? []).map((p) => (typeof p === "string" ? p : p?.text)).filter((p) => typeof p === "string" && p.trim())
        if (parts.length < 1 || parts.length > 4) return fail(400, "Check 1 to 4 parts."), true
        const terms = []
        for (const t of body.terms ?? [])
          if (typeof t === "string" && t.trim() && !terms.some((o) => o.toLowerCase() === t.trim().toLowerCase())) terms.push(t.trim())
        if (terms.length > 8) return fail(400, "Take 8 terms at most literally."), true
        change(
          m,
          {
            restatement: body.restatement.trim(),
            parts: parts.map((text, i) => ({ id: `p${i + 1}`, text })),
            terms,
            stage: "scope",
            outline: parts,
            error: null,
          },
          note,
        )
        break
      }
      if (m.type === "compare") {
        const names = [...new Set((body.options ?? []).map((o) => (typeof o === "string" ? o : o?.name)).filter((o) => typeof o === "string" && o.trim()))]
        const criteria = (body.criteria ?? []).filter((k) => typeof k?.name === "string" && k.name.trim())
        if (names.length < 2 || names.length > 5) return fail(400, "Compare 2 to 5 options."), true
        if (criteria.length < 2 || criteria.length > 6) return fail(400, "Judge on 2 to 6 criteria."), true
        if (criteria.some((k) => !Number.isInteger(k.weight) || k.weight < 1 || k.weight > 5))
          return fail(400, "A criterion's weight is a whole number from 1 to 5."), true
        change(
          m,
          {
            goal: body.goal,
            audience: body.audience,
            depth: body.depth,
            options: names.map((name, i) => ({ id: `o${i + 1}`, name })),
            criteria: criteria.map((k, i) => ({ id: `k${i + 1}`, name: k.name, weight: k.weight })),
            stage: "scope",
            outline: criteria.map((k) => k.name),
            error: null,
          },
          note,
        )
        break
      }
      change(m, { goal: body.goal, audience: body.audience, format: body.format, depth: body.depth, stage: "scope", busy: "outline", outline: [], error: null }, note)
      proposeOutline(m, note)
      break
    case "edit":
      if (moved(["scope"])) return fail(409, "The mission has moved on; reload it."), true
      change(m, { stage: "brief", error: null }, note)
      break
    case "start": {
      if (moved(["scope"])) return fail(409, "The mission has moved on; reload it."), true
      if (m.type === "visit") {
        const plan = Object.fromEntries(SECTIONS.map((s) => [s, (body.plan?.[s] ?? []).filter((p) => typeof p === "string" && p.trim()).slice(0, 8)]))
        if (m.visit.covers.some((s) => !plan[s].length)) return fail(400, "Each section needs a point."), true
        const kinds = body.source_kinds ?? []
        if (!kinds.length || kinds.some((k) => !VISIT_KINDS.includes(k))) return fail(400, "Pick the kinds of source."), true
        if (typeof body.day_trips !== "boolean") return fail(400, "day_trips is true or false."), true
        m.ledger = { sources: [], claims: [] }
        m.outputs = {}
        change(m, { visit: { ...m.visit, plan, day_trips: body.day_trips }, outline: Object.values(plan).flat(), source_kinds: kinds, stage: "reading", written: 0, formats: [], error: null }, note)
        visitRead(m, note)
        break
      }
      if (m.type === "literature") {
        const queries = [...new Set((body.queries ?? []).filter((q) => typeof q === "string" && q.trim()).map((q) => q.trim()))]
        if (queries.length < 1 || queries.length > 6) return fail(400, "Give 1 to 6 search queries."), true
        if (!Number.isInteger(body.cap) || body.cap < 5 || body.cap > 40) return fail(400, "Review 5 to 40 papers."), true
        if (typeof body.preprints !== "boolean") return fail(400, "preprints is true or false."), true
        m.ledger = { sources: [], claims: [] }
        m.outputs = {}
        const review = { ...m.review, queries, cap: body.cap, preprints: body.preprints }
        change(m, { review, outline: queries, funnel: null, stage: "reading", written: 0, formats: [], error: null }, note)
        reviewRead(m, note)
        break
      }
      if (m.type === "compare") {
        const kinds = body.source_kinds ?? []
        if (!kinds.length || kinds.some((k) => !SOURCE_KINDS.includes(k))) return fail(400, "Pick the kinds of source."), true
        const judge = body.judge?.model ? { provider: body.judge.provider ?? "", model: body.judge.model } : null
        if (judge && !WRITERS)
          return fail(403, "This host doesn't let Gots pick the model. Allow it with `hermes plugins enable gots`."), true
        m.ledger = { sources: [], claims: [] }
        m.outputs = {}
        change(m, { source_kinds: kinds, judge, stage: "reading", written: 0, formats: [], error: null }, note)
        compare(m, note)
        break
      }
      if (m.type === "verify") {
        const kinds = body.source_kinds ?? []
        if (!kinds.length || kinds.some((k) => !SOURCE_KINDS.includes(k))) return fail(400, "Pick the kinds of source."), true
        if (!["any", "reputable"].includes(body.strictness))
          return fail(400, "strictness must be one of: any, reputable."), true
        m.ledger = { sources: [], claims: [] }
        m.outputs = {}
        m.searches = { for: [], against: [] }
        change(m, { source_kinds: kinds, strictness: body.strictness, stage: "reading", written: 0, formats: [], error: null }, note)
        verifyRead(m, note)
        break
      }
      const outline = (body.outline ?? []).filter((p) => typeof p === "string" && p.trim())
      const kinds = body.source_kinds ?? []
      if (!outline.length) return fail(400, "The outline needs a point."), true
      if (!kinds.length || kinds.some((k) => !SOURCE_KINDS.includes(k))) return fail(400, "Pick the kinds of source."), true
      m.ledger = { sources: [], claims: [] }
      m.outputs = {}
      change(m, { outline, source_kinds: kinds, stage: "reading", written: 0, formats: [], error: null }, note)
      research(m, note)
      break
    }
    case "formats":
      if (m.type === "compare") return fail(400, "A comparison has one format, the memo."), true
      if (m.type === "verify") return fail(400, "A verification has one format, the verdict."), true
      if (m.type === "literature") return fail(400, "A literature review has one format, the review."), true
      if (m.type === "visit") return fail(400, "A visit has one format, the visit guide."), true
      if (moved(["delivered"]) || m.making || m.formats.includes(body.format))
        return fail(409, "That format is already made or on its way."), true
      change(m, { making: body.format, error: null }, note)
      makeFormat(m, note)
      break
    case "followup": {
      if (m.type !== "learn") return fail(400, "Questions can only be added to a Learn & understand mission so far."), true
      if (moved(["delivered"]) || m.making) return fail(409, "The mission has moved on; reload it."), true
      const covered = new Set(m.outline.map((p) => p.toLowerCase()))
      const questions = [...new Set((body.questions ?? []).filter((q) => typeof q === "string" && q.trim()).map((q) => q.trim()))]
        .filter((q) => !covered.has(q.toLowerCase()))
      if (!questions.length) return fail(400, "Ask at least one question it hasn't covered."), true
      if (questions.length > 3) return fail(400, "Ask 3 questions at most at a time."), true
      if (m.outline.length + questions.length > 12) return fail(400, "This mission can't take more questions. Start a new one."), true
      const followups = [...m.followups, { questions, from: m.outline.length, claims: m.ledger.claims.length, at: Date.now() }]
      if (!m.revisions.length) revise(m, "first")
      change(m, { followups, suggestions: [], pending: { reason: "followup", questions }, stage: "reading", error: null }, note)
      research(m, note)
      break
    }
    case "rewrite": {
      if (m.type !== "learn") return fail(400, "Only a Learn & understand mission can be rewritten with another model."), true
      const failedRewrite = m.error && m.pending?.reason === "rewrite"
      if ((moved(["delivered"]) && !failedRewrite) || m.making) return fail(409, "The mission isn't delivered yet."), true
      const model = typeof body.model === "string" && body.model ? { provider: body.provider ?? "", model: body.model } : null
      if (model && !WRITERS)
        return fail(403, "This host doesn't let Gots pick the model. Allow it with `hermes plugins enable gots`."), true
      if (!m.revisions.length) revise(m, "first")
      change(m, { writer: model, pending: { reason: "rewrite", model }, suggestions: [], stage: "drafting", error: null }, note)
      write(m, note)
      break
    }
    case "points": {
      // research.py's locate: the part's points land as a later write of the guide, once.
      if (m.type !== "visit") return fail(400, "Only a visit guide has a map."), true
      if (moved(["delivered"])) return fail(409, "The mission has moved on; reload it."), true
      const key = LOCATED_PARTS[body.part]
      if (!key) return fail(400, "Pick a part of the guide."), true
      if (!(m.outputs.visit?.located ?? []).includes(body.part))
        later(400, () => {
          const visit = m.outputs.visit
          if (!missions.has(m.id) || !visit || (visit.located ?? []).includes(body.part)) return
          const points = new Map(VISIT_OUTPUT[key].map((row) => [row.id, row.point]))
          visit[key] = visit[key].map((row) => (points.get(row.id) ? { ...row, point: points.get(row.id) } : row))
          visit.located = [...(visit.located ?? []), body.part]
          change(m, {}, note)
        })
      break
    }
    case "retry":
      if (!m.error) return fail(409, "Nothing failed."), true
      change(m, { error: null }, note)
      if (m.stage === "reading") (READERS[m.type] ?? research)(m, note)
      else if (m.stage === "drafting") (DRAFTERS[m.type] ?? write)(m, note)
      break
    case "remove":
      missions.delete(m.id)
      note(m.id)
      json(res, 200, { object: "gots.research.removed", removed: true })
      return true
    default:
      return fail(404, "Not found"), true
  }
  answer(m)
  return true
}
