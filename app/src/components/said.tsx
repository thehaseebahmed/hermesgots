/** A sentence that may name a command or a rule in backticks, which is set in code type. */
export function Said({
  children,
  code = "text-[0.92em]",
}: {
  children: string
  /** The classes of a named part beyond its face. */
  code?: string
}) {
  return children.split("`").map((part, index) =>
    index % 2 ? (
      <code key={index} className={`font-mono ${code}`}>
        {part}
      </code>
    ) : (
      part
    ),
  )
}
