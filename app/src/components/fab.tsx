import type { LucideIcon } from "lucide-react"
import type { ComponentProps } from "react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/**
 * The one control that stands over a page instead of in a bar, at the foot's right corner where a
 * thumb already is (ADR 0228): a mark on its own, or a pill where the corner has room for a word.
 *
 * Its corner, its thumb's height, the safe area under it and the toast it gives room to live here
 * rather than in each caller, so a screen that stands a control over its page takes this one instead
 * of typing a second absolute foot (ADR 0140). What the press does is the screen's: `description` is
 * what a reader hears, and it is the whole of what a control with no words says.
 */
export function Fab({
  icon: Icon,
  label,
  description,
  onPress,
  className,
  ...rest
}: {
  icon: LucideIcon
  /** The word beside the mark, where the corner has room for one: it is as wide as a thumb at most. */
  label?: string
  /** What the press does, in words: the bar's own kind of label, for a control with no text. */
  description: string
  onPress: () => void
  /** Where the control stands, where a screen's own foot places it: the corner by default. */
  className?: string
} & Omit<ComponentProps<typeof Button>, "children" | "className" | "onClick">) {
  return (
    <Button
      data-toast-above
      aria-label={description}
      onClick={onPress}
      className={cn(
        "absolute right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-10 h-14 rounded-full shadow-lg",
        // A mark on its own is a circle; a mark with a word is a pill the word fits.
        label ? "gap-2 pr-5 pl-4" : "w-14 justify-center p-0",
        className,
      )}
      {...rest}
    >
      <Icon className="size-5" />
      {label ? (
        <span aria-hidden className="text-sm font-semibold">
          {label}
        </span>
      ) : null}
    </Button>
  )
}
