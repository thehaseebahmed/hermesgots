/**
 * A model's visible name in a narrow row: whole leading path segments drop as the space runs out,
 * so `litellm/anthropic/claude-sonnet-5.5` shows `anthropic/claude-sonnet-5.5` on the first trim and
 * `claude-sonnet-5.5` on the second. Import-free, so the unit tier pins the rule.
 */

/** Every suffix of a model name cut at a slash: the whole name first, then each shorter tail. */
export function modelSuffixes(name: string): string[] {
  const parts = name.split("/")
  return parts.map((_, at) => parts.slice(at).join("/"))
}

/** The longest suffix whose measured width fits the space, or the last segment when none fits. */
export function trimModelName(name: string, widths: readonly number[], available: number): string {
  if (widths.length === 0) return name
  const options = modelSuffixes(name)
  for (let at = 0; at < options.length; at++) {
    if ((widths[at] ?? Infinity) <= available + 0.5) return options[at]
  }
  return options[options.length - 1] ?? name
}
