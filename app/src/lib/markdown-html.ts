/**
 * The raw HTML a message may draw. `RAW_TAGS` are the ones a person or an agent writes in markdown;
 * `KEPT_TAGS` adds what the markdown parser itself makes (a footnote's section, a task's box) and
 * which the sanitizer runs over too. A block is read as HTML only where it names one of `RAW_TAGS`,
 * so `Promise<void>` in a sentence stays the words typed rather than being taken for a tag the
 * sanitizer would unwrap. Import-free, so the renderer's two halves and a test read the one list.
 */
export const RAW_TAGS = [
  "a",
  "abbr",
  "b",
  "blockquote",
  "br",
  "code",
  "dd",
  "del",
  "details",
  "div",
  "dl",
  "dt",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "ins",
  "kbd",
  "li",
  "mark",
  "ol",
  "p",
  "pre",
  "q",
  "s",
  "samp",
  "small",
  "span",
  "strike",
  "strong",
  "sub",
  "summary",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "tt",
  "ul",
  "var",
]

export const KEPT_TAGS = [...RAW_TAGS, "section", "input"]

const OPENS = new RegExp(`<\\/?(?:${RAW_TAGS.join("|")})(?=[\\s/>])`, "i")

/** Whether a block's text names a tag the sanitizer keeps. */
export const holdsHtml = (text: string) => text.includes("<") && OPENS.test(text)
