import { BoxesIcon } from "lucide-react"

import { PROVIDER_MARKS, providerMarkKey } from "@/lib/provider-marks"
import { cn } from "@/lib/utils"

/**
 * A provider's mark, in the row's own ink: the vendor's artwork where the app knows it, and a neutral
 * glyph where it doesn't.
 *
 * A markless row is not the alternative: the column every title starts after is the row's, not the
 * mark's, so a provider with no artwork would start its name a column's width left of the provider
 * beside it — and a host's list mixes the two, its own endpoints among the vendors it resells. The
 * glyph says "a provider we have no artwork for" rather than standing in for a brand.
 */
export function ProviderMark({
  slug,
  name,
  className,
}: {
  /** The host's own id for the provider, which is read first. */
  slug?: string
  /** The name the host gave it, read where the slug names nothing. */
  name?: string
  /** The mark's own box; a row's leading column gives it `size-5`. */
  className?: string
}) {
  const key = providerMarkKey(slug, name)
  if (!key)
    return (
      <BoxesIcon
        data-provider-mark="none"
        className={cn("opacity-70", className)}
        aria-hidden="true"
      />
    )
  return (
    <svg
      data-provider-mark={key}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d={PROVIDER_MARKS[key]} />
    </svg>
  )
}
