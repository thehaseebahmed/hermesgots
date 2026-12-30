/**
 * The header's side buttons: round, 48 px, frosted, floating over the content with no bar behind
 * them. They carry an icon and no words, so each says what it does in its label.
 */
import type { ComponentProps } from "react"

import { cn } from "@/lib/utils"

export function FloatButton({
  className,
  size = 48,
  style,
  ...props
}: ComponentProps<"button"> & { size?: number }) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-background/85 text-foreground shadow-sm ring-1 ring-border backdrop-blur-md transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&_svg]:size-5",
        className,
      )}
      style={{ width: size, height: size, ...style }}
      {...props}
    />
  )
}
