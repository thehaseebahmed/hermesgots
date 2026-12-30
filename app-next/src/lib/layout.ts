/**
 * The one column a chat and a list screen draw in: a 672px box centred in the pane, its gutters
 * outside it, so the header, a reply's text, a card and a list's rows all start on the header's
 * leading edge at every width.
 */
export const COLUMN = "mx-auto w-full max-w-[672px]"

/**
 * A screen's box with room for its 16px gutters outside the column: what a screen holding its own
 * header lays its parts in, each carrying those gutters itself.
 */
export const PAGE = "mx-auto w-full max-w-[704px]"
