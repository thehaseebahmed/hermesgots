/** A sentence that may name a command or a rule in backticks, which is set in code type. */
export function Said({
  children,
  codeClassName = "text-[0.92em]",
}: {
  children: string
  codeClassName?: string
}) {
  return children.split("`").map((part, index) =>
    index % 2 ? (
      <code key={index} className={`font-mono ${codeClassName}`}>
        {part}
      </code>
    ) : (
      part
    ),
  )
}
