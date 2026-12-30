# Research, rethought around the answer

Your bot reads widely and writes back with a source on every sentence. The page opens on the answer list, and a start box sits at the bottom with the five kinds of research as choices above it, then any brief or outline waiting for your yes (approve it right there), then what’s being read, then the library. A finished mission opens on the answer in the shape you asked for: a verdict, a scored pick, a guide, a funnel or a trip. Every sentence is tied to its claim, and each claim shows the words on the page it was checked against.

- **Screen:** `ResearchScreen` in `src/components/research-screen.tsx`
- **Stories:** `Redesign/Screens/Research` in `src/components/redesign-screen-research.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.


Below 768px the Research home rests its box as one roomy row: no +, since the full box has none, the field, and its own Start research button, with the kinds left to the full box. The field opens Research's start page at `research/new`: Back over the bot's coin and greeting, with the full box (the kinds, the words) at its foot and its words field focused; Start research stands muted until there are words, and with words a press on it only opens the page: nothing starts until it is pressed there. A started mission opens in the start page's place, the coin flying into the mission's header.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the bots it draws and the device it was drawn on where they
matter (no device means a phone). The note under it is what the moment shows.
`scripts/test-redesign-screens.tsx` reads this list, so a story named, tagged or started
unlike its line here fails the tests.

### On a phone

- **Research** · `home` · New in the app · phone
  The bottom box with the five kind choices above it, then what needs you, then what’s being read, then the library. Today’s list has the same groups; the bottom start box is new.
- **Hold to select** · `select` · New in the app · phone
  Hold a finished mission's card, or right-click it, to pick it; then a tap picks or drops a card. The selection bar holds the count and Delete, which asks once for the whole pick and takes down any links to them. The missions leave the list at the press and any a host refused come back, said once. Lineup's list picks across bots, each mission deleted on its own bot's host.
- **The brief** · `brief` · Works today · phone
  Title, goal, who it’s for, format and depth, then Confirm brief. Nothing is read until you confirm it. Today has the same brief and gate.
- **A finished guide** · `guide` · New in the app · phone
  The answer first, then the sections. Each sentence can show the number of the claim it came from using Show references. The parts are today’s; the layout is new.
- **One claim** · `claim` · Works today · phone
  The claim, the source it came from and the words on that page it was checked against. Today every claim is checked on its page the same way.

### On a desktop

- **Research** · `home` · New in the app · desktop
  Approve a brief or an outline right on its card, without opening it. Approving from the list is new in the app; the approval itself works today.
- **A finished guide** · `guide` · New in the app · desktop
  Guide, Quiz and Glossary as tabs, all made from the same reading. Sources, Missed something? and Versions sit beside it.

### Before it reads, and while it reads

- **The outline** · `scope` · Works today · desktop
  Edit, remove or add sections and pick where to look, then Start reading. Today has this gate and these source kinds.
- **Reading** · `reading` · New in the app · desktop
  Today’s stages and its sources and claims count, drawn as a stepper. The live list of the latest claims is new. It keeps going with the app closed.

### The answer, in the shape you asked for

- **Compare and decide** · `compare` · New in the app · tablet
  The pick with its total out of 100 and how close the call was, then one table of every score out of 10 with how much each thing matters and the totals. Tap a score for the judge’s reason and its claim; a score with no claim behind it says so. Then what would change the pick, and each side’s case with its answer to the others, folded, and which model judged it. When the host names no pick, as when every option is ruled out, the page says so in place of the pick. The host sends all of it today; the app used to drop the reasons, weights and totals and run each case into its answer.
- **A shared link** · `shared` · Future · phone
  The same page with no app around it: a strip saying where it came from and how long the link lasts, the title and its facts, the answer, the sources and Made with Gots. Links still open today’s share page until the new app has its own.
- **Verify a claim** · `verify` · New in the app · tablet
  TL;DR has a compact, toned verdict tag on the right, with its reason, independent source counts and unchecked leads below. The confirmed restatement is the subtitle. Each checked part pairs its stored stance tag with for/against independent-source counts in one row (wrapping only when needed); the counts convey direction without a separate lean label; tapping it filters Evidence to that part. What would change the verdict and the two search trails follow.

### Two more kinds

- **Visit a place** · `visit` · New in the app · desktop
  A destination guide with the host's credited cover, confirmed location and travel month, diet preferences, TL;DR from the stored glance and photographic doors into See, Eat and Stay. Missing images do not generate fake pictures. City information and history remain in the guide.
- **Literature review** · `review` · New in the app · desktop
  The confirmed question as a subtitle, TL;DR as verbatim opening excerpts of the first two themes, and the themes with the stored paper and full-text counts. Explore papers for a theme opens its linked papers, not a fresh search. Recorded disagreements open the two findings with their original quotations. Research gaps follow. The evidence base distinguishes full text, abstract only and metadata only rather than assigning a quality score.

### After it’s done

- **Missed something?** · `missed` · Works today · desktop
  Tick what it should have covered or say it in your words, and it reads more and writes a new version. Today has this, with a limit on how many at once.
- **Share** · `share` · Works today · desktop
  A read-only link that lasts 1, 7, 14 or 30 days, and the links you’ve shared. A verify mission can include its searches, and a visit its diets, budget and notes. All of this works today.

### Other formats, and when it stops

- **Quiz** · `quiz` · Works today · desktop
  Made from the same sources and claims, so nothing is read again. Today a guide can be turned into a quiz or a glossary.
- **It stopped** · `failed` · Works today · desktop
  The host’s own words and Try again, which keeps what was already read. Both work today.

### Empty, and later

- **Reading the research** · `loading` · Works today · phone
  The host’s missions aren’t read yet: skeleton rows under the title, then the list fades in.
- **Nothing yet** · `empty` · New in the app · desktop
  The start box stays at the bottom, with one plain sentence on how it works.
- **Everyone’s research** · `super` · New in the app · desktop
  Every bot’s missions in one list, each named with its bot. Merging the lists is new in the app.

### Learn & understand proposal

- **Learn proposal — guide** · `learn-proposal` · New in the app · phone
  The learning goal as an unlabelled subtitle directly under the title, concise cited TL;DR before the full guide, navigable chapters, key terms and a direct way to practice or ask a follow-up. Guide, Practice and Sources share the phone reading width equally, inside the 16 px gutters. Tabs and the Key terms toggle have 44 px hit areas. At 1024 px and above, Guide and Practice stay compact and Sources moves to a sidebar visible beside both. Go deeper appears before the Sources list; Practice is accessible from its tab and chapter navigation, not a promotional sidebar card. On the phone Sources tab, Research further appears above the evidence list. Storybook uses an existing seeded ledger; the app now uses the same workspace over the host's delivered guide, quiz and claims. Inline numbered references are off by default. Show references in the mission’s … menu applies to every private mission, persists on the device and syncs across linked devices. The menu does not repeat the Learn workspace’s follow-up action. It does not hide the source ledger or no-source warnings. Older hosts do not write an abstract; extract up to two checked claims from the opening sections as the TL;DR rather than inventing a summary.
- **Learn proposal — practice** · `learn-practice` · New in the app · phone
  Answer each quiz question once, see the result and supporting claim, review its guide section, or try again. A host already supplies questions, the correct answer and the claim id; the score is local to this proposed session.
- **Learn proposal — evidence** · `learn-evidence` · New in the app · desktop
  The sidebar lists sources compactly and expands each to its recorded claims, with checked or unchecked status and the supporting passage. Storybook follow-up selection previews a request rather than claiming the mock has read more; the app uses the host's existing follow-up route and keeps the previous saved delivery readable while it works.
- **Learn proposal — long title** · `learn-long-title` · New in the app · phone
  A long, multi-line mission title in the page itself, below the compact navigation and actions. Its full text is visible with no line limit.

### Compare & decide workspace

- **Compare proposal — decision** · `compare-proposal` · New in the app · phone
  The original host recommendation and cited verdict lead, followed by a compact ranking, exclusions, what would change the pick and expandable option trade-offs. Decision and Scorecard share the phone reading width with Sources; wider screens put Sources in the sidebar. References are off by default and toggle in Mission options. Source claims and score evidence remain accessible.
- **Compare proposal — scorecard** · `compare-scorecard` · New in the app · desktop
  Adjust each delivered criterion's weight between one and five with 44 px controls. A score opens the host's reason and linked claims. Scores and original weights remain unchanged; Reset restores the original priorities. The compact cards wrap up to five options without a horizontal matrix on a phone. The current leader is shown in Your priorities above the criteria.
- **Compare proposal — what-if ranking** · `compare-what-if` · New in the app · phone
  Local weighted recalculation uses the delivered scores on a 0–100 scale. The altered scenario is clearly identified, with ties, margin, thin evidence and no ranking when an eligible score is missing; a ruled-out option cannot lead. The story starts with changed weights so SQLite leads while the original research recommendation remains Postgres. No new host judgment, persistence, or follow-up research is promised. Delivered scored missions use this workspace in the app; legacy output and public shared links retain their existing reader.
- **Compare proposal — sources** · `compare-sources` · New in the app · phone
  Open a source to inspect its recorded claims. The seeded ledger does not invent checked passages or working source URLs. The original Compare story remains unchanged for review.

### Verify a claim workspace

- **Verify — evidence** · `verify-evidence` · New in the app · desktop
  Filter by all parts or a single part. Supports and Refutes are the host-counted evidence, not the lane a researcher used; other findings are explicitly not counted. Every finding opens the recorded claim and its passage, with the unchecked warning preserved.
- **Verify — sources** · `verify-sources` · New in the app · phone
  Sources and recorded Versions are in a full-width Sources tab on a phone and the sidebar on larger devices. Open a source to inspect its findings. Inline reference chips are off by default and toggle in Mission options.
- **Verify — unchecked evidence** · `verify-unchecked` · New in the app · phone
  A stored Can't tell verdict with zero independent sources and one unchecked lead, rather than a falsely confident answer. No client-side rejudgment or new host requests; the sample uses the host's actual output shape. The same workspace reads delivered Verify missions in the app. Older output without a stored verdict and public shared links retain their existing reader; a missing verdict is never shown as Supported. The Storybook examples use the actual mission page and claim sheets, with fictional ledger entries.

### Visit workspace

- **Visit — See** · `visit-see` · New in the app · desktop
  Image-led cards with tags, practical facts and unconfirmed status. Search by name, area or tag and separate in-city sights from day trips. Show map requests a part's coordinates only on an explicit press on a host with research_visit_points, then displays saved pins and opens the same detail as the cards. Old hosts and missing points still have the usable list and an Open in Maps search. No third-party tiles before Show map.
- **Visit — Eat** · `visit-eat` · New in the app · phone
  A compact, scrollable strip of pictured dishes above the venues, with checked dietary evidence that differentiates certified, venue-stated and reported. The guide preserves exclusions for unmet requested diets. Open a card for the stored facts and checked quotations, not a live claim about hours or diet.
- **Visit — Stay** · `visit-stay` · New in the app · desktop
  A compact area strip leads to the associated sights, venues and stays by stored area ID. Hotels show the recorded rate or price band and practical evidence; where rentals were requested, Search holiday homes is a search link, never a fabricated listing. Sources are a phone tab or wider sidebar, with recorded versions. The actual delivered Visit mission shares this workspace. The fictional example uses the repo's mock illustrations, not photographs of verified businesses; public shared links retain their existing reader.

### Literature review workspace

- **Review — papers** · `review-papers` · New in the app · desktop
  Search by paper title, author, year, venue or DOI; filter included (including unsure), excluded, not screened or all papers, and reading depth. An expanded paper shows its screening reason, criterion, citation, reading level, checked extracted fields and omitted fields. The real app opens the original paper; the fictional Storybook sample keeps its citation but no fake live link.
- **Review — method** · `review-method` · New in the app · phone
  Stored screening counts, duplicate and exclusion reasons, eligibility criteria, queries, paper cap, preprint policy, reference list, recorded versions and a copy action. The three tabs share the reading width on phones; the evidence base sits beside the workspace on larger displays. References follow the shared Mission options setting. Older deliveries with missing details say so; no additional host writes or rejudgment. The actual delivered Review uses the same workspace; older shared links retain their existing reader.

## Rules

The board's own measures and rules for this screen, as the canvas wrote them.

### Sizes

- Start box: the shared composer shell at the bottom (52 px on one row until the words become multiline), the send button standing on the right from the first moment, muted until there are words, with five 36 px kind choices above it, each in its own colour, scrolling sideways on a phone.
- Needs you cards: a blue ring, the brief or the outline inside, and 44 px buttons.
- Claim numbers: 22 px chips in JetBrains Mono, right after the sentence they back.
- Compare scores: out of 10 with a bar under each, the pick’s column in purple, the selected score ringed, totals out of 100 in the last row.

### One mission, top to bottom

- Header: back to Research, the bot's coin, Share once signed in, and the … menu. Share is its icon alone below a desktop. The coin is where a start page's coin lands as the mission it started opens; the compact navigation bar has no mission title.
- In the page itself: the kind, the full mission title (wraps without truncating, even for long words), the bot name, when, depth, sources (a link to them all) and claims. Facts wrap as needed. For Learn, Verify and Literature review, the learning goal, confirmed restatement or confirmed question is an unlabelled subtitle directly below the title and above the facts. Until it’s finished, the question you asked shows below the title and facts.
- The answer in the kind’s own shape: verdict, pick, funnel, trip plan or summary.
- Then the sections. The shared Show references preference reveals claim numbers after the sentences they support; shared links keep their references visible. A Learn guide has Guide and Practice, with Sources as a third tab on a phone.
- Beside it: sources, Missed something? and the versions. For Learn, Compare and Verify, use the Sources tab instead on phones.

### What’s already in the app or plugin

- Five kinds ready: learn, compare, verify, literature review and visit. Three more are coming.
- Brief, then an outline gate with source kinds, then reading, writing and review, with the app closed.
- Pushes when a brief or outline needs you, when it’s ready and when it fails. Try again keeps what was read.
- Every sentence tied to a claim, and every claim checked on its page.
- Quiz and glossary from the same reading, Missed something?, rewrite with another model, reading stats, share links, copy and delete.

### What changes

- You start one from the box at the bottom, with the kinds as a row of choices above it.
- A brief or an outline can be approved from its card in the list.
- Working missions get a stepper and a live count. Reading shows the latest claims as they come in.
- Library cards preview the answer: the verdict, the pick, the funnel or the sections.
- A finished mission opens on the answer in its kind’s own shape, before the sections.

### Where tasks fit

- A compare memo ends in a pick, and a pick usually means something to do.
- Later, the pick could become a task in a tasks place, next to to-dos from meetings.

### Motion

- Opening a card is a forward page change: the detail slides in from the right while the board fades, and Back slides it out to the right.
- Back from a mission uses the backward slide.

### What this needs, honestly

- Works today: the kinds, brief, outline, reading, writing, review, claims, formats, missed something, rewrite, stats, share, try again.
- New in the app: the ask box, approving from the list, stepper cards, the claims feed, answer-first layouts and one list for every bot.
- Works today too: the live claims feed. The host saves each claim as it reads, and the app reads the mission again while it does.
- App-only for now: share links are kept on this device, so another phone or computer doesn’t list them.
- Visit: credited host pictures and explicitly requested map points in the delivered private guide.
- Future: turning a pick into a task, and asking across all your missions at once.
