/**
 * What a share link's preview says, by mission type: the page title and description a messenger
 * shows, and the card drawn for it (`scripts/build-share-previews.mjs`). The keys are the shareable
 * types (`SHAREABLE` in `src/lib/share-format.ts`, which `scripts/test-share.tsx` holds them to), and
 * the build, its check and the cards all read the type list from here.
 */
export const SHARE_PREVIEWS = {
  learn: {
    title: "A guide made with Gots",
    description: "Research with every claim tied to its source.",
    heading: "A guide",
    line: "Researched with Gots, every claim tied to its source.",
    bot: "nova",
  },
  compare: {
    title: "A comparison made with Gots",
    description: "Options weighed on what matters, with the sources behind each score.",
    heading: "A comparison",
    line: "Options weighed on what matters, with the sources behind each score.",
    bot: "pixel",
  },
  verify: {
    title: "A fact check made with Gots",
    description: "A claim checked against sources for it and against it.",
    heading: "A fact check",
    line: "A claim checked against sources for it and against it.",
    bot: "byte",
  },
  literature: {
    title: "A literature review made with Gots",
    description: "Papers found, screened and read, with the quotes behind every finding.",
    heading: "A literature review",
    line: "Papers found, screened and read, with the quotes behind every finding.",
    bot: "wink",
  },
  visit: {
    title: "A travel guide made with Gots",
    description: "A place researched from its own sources.",
    heading: "A travel guide",
    line: "A place researched from its own sources, ready for the trip.",
    bot: "sunny",
  },
}

/** The card a link shows where its path names no type: `share.html`'s own head. */
export const DEFAULT_PREVIEW = {
  title: "Research shared from Gots",
  description: "Research with every claim tied to its source.",
  heading: "Shared research",
  line: "Made with Gots, every claim tied to its source.",
  bot: "bubble",
}
