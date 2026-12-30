# app-next draws a mermaid fence as its diagram

A reply that answered with a sequence diagram drew a code block: the fence's label, its copy control, and
forty lines of `sequenceDiagram` where the reader wanted the picture those lines describe. The model had
written the one shape markdown gives a diagram, and app-next had no rule for the fence — every fence went
to the dark code block. Today's app grew that rule first (ADR 0146); this is the same rule drawn by the
new app's own chrome.

**So a closed ```mermaid fence draws its diagram where the fence stood.** `mermaidParts`
(`app-next/src/lib/mermaid-fences.ts`) tiles a markdown text into the stretches it shows as they are and
the fences it holds; `Markdown` (`app-next/src/components/markdown.tsx`) draws each stretch through
react-markdown and each fence through `Diagram` (`app-next/src/components/diagram.tsx`). One renderer is
where a reply, your own bubble, a routine's answer, the Previewer's notes and a skill's text draw, so a
diagram cannot draw on one surface and stay code on another, and the chat's own bubble — which until now
drew its words as plain text — draws the markdown it was given, diagrams included.

**The rule is a fence rule in `Markdown`, not a branch in react-markdown's `code` hook.** The hook is
handed a fence's body with no position: it cannot tell a fence that has closed from one still arriving,
nor a list item's example from a fence at the margin, and it is handed an inline code span the same way.
What the decision needs is the text's own lines and columns, and the rule is what reads them. It is one
module rather than today's app's split of scanner and policy (`app/src/lib/fences.ts` beside
`mermaid-fences.ts`), because that split exists for a second fence kind — `openui`'s — which app-next does
not draw: one kind, one file, and the scan splits back out the day a second kind arrives.

**Only a closed fence draws.** An opener in the first column whose info string is exactly `mermaid`, and a
closer that has arrived — indented up to three spaces, as markdown allows, or the fence markdown closed
would be left open here and swallow every diagram after it. Anything else is the code it is: a fence still
streaming, one set into a list item, one quoted, one inside another fence, `mermaid extra`, `Mermaid`, a
four-space indent. So a reply's fence draws once its closer lands and not before — which is also why a
streaming reply fetches nothing: the drawing is never mounted for an open fence, and no import is asked
for on its way in.

**The drawing stands in the code block's frame, on the page's card.** The frame is the code block's —
the label, the Copy code control, and the source in the body until the drawing replaces it where it
stands, so nothing is empty and nothing flashes. The plate under the drawing is not the code block's dark
one: mermaid is drawn in the app's tokens, which are the page's colours, and app-next's dark plate carries
the same plate in both modes while the tokens do not. Light tokens on it in light mode are loud white
boxes on black; dark tokens on it in dark mode leave a drawing with no edges at all. On the page's card the
tokens read as they do everywhere else, and mermaid's own palette rule — a box the page's token cannot
read under becomes a shade of the surface — finishes the job. `CodeFrame` and `CodeBlock`
(`app-next/src/components/code-block.tsx`) carry both surfaces, `code` and `card`.

**mermaid is asked for on an effect, never imported at the top.** A chunk that cannot be fetched takes the
same path as a source that will not parse: the source, plus one quiet line under it — mermaid's own first
line where it refused the source, the app's own sentence otherwise, and a plain word for the chunk that
never arrived (`app-next/src/lib/mermaid-failure.ts`). Never a stack trace, and never mermaid's error
graphic, which is switched off (`suppressErrorRendering`).

**The colours go in as hex.** mermaid's directive sanitiser drops any value matching neither
`[\d "#%(),.;A-Za-z]` nor a plain colour, so `var(--border)` never arrives, and its colour arithmetic
reads hex where the app's tokens compute to `oklch()`. `toHex` (`app-next/src/lib/theme.ts`, the same
canvas read today's app uses) is applied where each token is read, off the element the diagram stands in,
and `mermaidTheme` (`app-next/src/lib/mermaid-theme.ts`) maps them onto the `base` theme's variables, one
per colour a box, a word, a connector, a label, a note and a section is drawn in. The surface is the first
painted solid under the frame, and the ink is the element's own words where they read on it and the
surface's own contrast where they do not — the frame's inherited `color` is the page's foreground, which on
a dark plate is the one colour that cannot be read.

**`securityLevel: "strict"`, and `htmlLabels` left at mermaid's default.** A diagram is a model's markup
drawn inside this document, so its labels are sanitised. `htmlLabels` stays on because a model writes
`<br/>` and long labels in its diagrams, and losing that wrapping costs more than the CSS isolation a
`foreignObject` gives up.

**One global config, so one drawing at a time, and one id per drawing.** `initialize` writes mermaid's one
config, so renders are serialised, and a render that failed must not hold the queue behind it. Each frame
mints a DOM-safe id — `useId`'s colons are no DOM id, and mermaid selects the svg it draws by the id it is
handed — and the copy a tap opens holds the same string under a name of its own, since mermaid removes an
element by the id it was given.

**A drawing is worth a larger look, and the app already has the place for one.** A tap on it opens the
**Previewer** (`app-next/src/components/previewer.tsx`) on a one-file list: the sheet on a phone, the panel
at the right edge from 1024 px, with the shared overlay back stack, in the same zoom box a picture is drawn
in — so a double tap, two fingers or Ctrl and scroll do to a diagram what they do to a photo, which the
sheet this replaced could not do. `PreviewView` gains a `diagram`, which is the one kind a file's name
cannot say (`Diagram` would read as a download), so `PreviewFile` carries `view` beside `type` and `svg`
beside `src`, and `viewOf` answers a file's kind from what it says or what its name says. Nothing is read
and nothing is signed: the svg the reply already had is drawn again under a renamed id.

**The chunk is a path, not a name.** One rule says which chunks are mermaid's — a chunk carrying a module
of mermaid's own packages, or one the module `import("mermaid")` names reaches and the app's own code does
not (`app-next/src/lib/mermaid-chunks.ts`) — and both halves of the build ask it: `app-next/vite.config.ts`
names those chunks under `assets/mermaid/`, the service worker leaves that path out of the precache and
holds it in one cache-first route with a bounded lifetime, and `app-next/scripts/check-mermaid-chunks.mjs`
— run by `checks.sh app-next` — asks the same rule of the built chunks and the built worker. The build
before the rule precached 132 entries and 7.8 MiB, 95 of them mermaid's; it precaches 37 and 2.5 MiB now.

## Considered options

- **Drawing from the `code` hook.** It is the shortest path and it cannot answer the question: the hook
  sees a body, not a position, so an arriving fence would draw as soon as its first line landed, and a
  list item's example would draw as a diagram.
- **Today's split of scanner and policy.** Two files and a `FencePolicy` row for one fence kind. The
  policy layer earns its keep where two features share a scan and disagree about where an opener may
  stand; app-next has one, and a second gets the split when it comes.
- **Keeping the drawing on the code block's dark plate.** It is the more faithful mirror of today's app,
  where the frame's plate is the surface the drawing stands on. It cannot work here: the dark plate is the
  same in both modes while the tokens are not, so the drawing would be loud white boxes in light mode and
  edgeless in dark.
- **`mmd`, `diagram`, or the info string matched case-insensitively.** The info string is the one thing a
  model writes, and `mermaid` is the name the whole diagrams ecosystem writes. An alias that arrives
  draws as code, which is visible, copyable and fixable.
- **Rendering on the host and posting an image.** A host would need a headless renderer, a per-fence call
  and a cache of its own for a picture the app already holds the source of, and the diagram would stop
  drawing when the host was away.
- **A rasterised image, a `data:` URL.** It needs a rasteriser, loses the app's colours on a theme flip,
  and a picture cannot be panned at its own width the way the svg can.
- **mermaid's own `dark` and `default` palettes.** They follow the mode and nothing else, so a diagram
  would be a second palette on the same screen.
- **Precaching all of it.** Every reader would pay 5.2 MiB at install for a feature most of them never
  see.

## Costs

- Importing mermaid costs about 162 kB gzipped on the first drawing a device sees, and every diagram type
  together is 5250 KiB raw across 95 chunks (1.45 MB gzipped). The first build with it precached all of
  it; the naming rule and the worker's ignore keep it at 37 entries and 2.5 MiB, and the gate is what
  catches the rule drifting at build time — nothing catches it at deploy time.
- A closer may be indented up to three spaces while a diagram's opener must stand at the margin, so a
  walker reading only the margin would leave a fence open and swallow every diagram after it.
- The split sits beside the reply's own text, so a diagram after a link or footnote definition and its use
  before it is cut across one — the same hole today's app has.
- jsdom has no layout and mermaid measures a diagram with `getBBox`, so the component tier pins the frame,
  the source that stands in the drawing's place, the fallback and the Previewer it opens; the drawing itself
  is the browser's, and the captures show it.
- `securityLevel: "strict"` sanitises labels, so a source that writes HTML in one draws plainer here than
  where it was copied from. `htmlLabels` on means a label is page HTML in a `foreignObject`, so the
  drawing is not a self-contained image; export is a non-goal, so nothing depends on that today.
- A theme flip redraws every diagram this device has mounted once — there is no visibility gate — and the
  drawing it already has stays painted until the next one lands, so the source never flashes where the
  picture was.
- The chat's own bubble now draws markdown, so a message that was meant literally — a line of `**` and
  asterisks, a filename that looks like emphasis — is drawn as what those marks say. Today's app already
  draws it that way, so the app and its replacement agree.
