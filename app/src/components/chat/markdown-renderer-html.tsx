import { useMemo, type ComponentProps } from "react"
import rehypeRaw from "rehype-raw"
import rehypeSanitize, { defaultSchema } from "rehype-sanitize"

import MarkdownRenderer from "@/components/chat/markdown-renderer"
import { KEPT_TAGS } from "@/lib/markdown-html"

/**
 * GitHub's sanitize schema, with two deltas: the tags are `KEPT_TAGS`, and ids are kept only where
 * they start with the message's prefix. `clobberPrefix` is off because `remark-rehype` already
 * prefixes the ids *it generates* (a footnote's); an `id` a message writes itself starts with
 * nothing, so it is dropped, with `name`, rather than collide with another message's or the app's.
 * An image's `data:` source is also allowed, for an agent's inline one.
 */
function schemaFor(prefix: string) {
  const everywhere = (defaultSchema.attributes?.["*"] ?? []).filter(
    (name) => name !== "id" && name !== "name",
  )
  return {
    ...defaultSchema,
    clobberPrefix: "",
    tagNames: KEPT_TAGS,
    attributes: {
      ...defaultSchema.attributes,
      "*": [...everywhere, ["id", new RegExp(`^${prefix}`)]],
    },
    protocols: {
      ...defaultSchema.protocols,
      src: [...(defaultSchema.protocols?.src ?? []), "data"],
    },
  } as typeof defaultSchema
}

/** The renderer for a block `holdsHtml` routes here: `markdown.tsx` says why it is a chunk of its own. */
export default function MarkdownRendererHtml(
  props: Omit<ComponentProps<typeof MarkdownRenderer>, "rehype">,
) {
  const rehype = useMemo(
    () =>
      [rehypeRaw, [rehypeSanitize, schemaFor(props.prefix)]] as ComponentProps<
        typeof MarkdownRenderer
      >["rehype"],
    [props.prefix],
  )
  return <MarkdownRenderer {...props} rehype={rehype} />
}
