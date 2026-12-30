import type { LucideIcon } from "lucide-react"

import { Fab } from "@/components/fab"

/**
 * The one control that switches a page's state from over it rather than from a bar (ADR 0228): the
 * browser's holder switch, where a thumb already is rather than in a row the page has to make room
 * for. It stands on `Fab`'s corner, so nothing here places anything.
 *
 * It says the state it is in with its mark, and pressing it moves that state to the other side, so a
 * screen never explains its state twice; `description` is what a screen reader hears, which is what
 * pressing it does. A `label` is drawn beside the mark where a caller can afford the width — the
 * browser cannot, since what the reader has done to the page rides in the same corner.
 *
 * A screen with nothing of its own to switch draws none: this is a mode, not a second `+`.
 */
export function ControlFab({
  state,
  icon,
  label,
  description,
  onPress,
  className,
}: {
  /** Which side the control is on, as the screen names it; also what a test finds it by. */
  state: string
  icon: LucideIcon
  /** The word beside the mark, where the corner has room for one: it is as wide as a thumb at most. */
  label?: string
  /** What the press does, in words: the bar's own kind of label, for a control with no text. */
  description: string
  onPress: () => void
  /** Where the control stands, where a screen's own foot places it: the corner by default. */
  className?: string
}) {
  return (
    <Fab
      data-control-fab={state}
      icon={icon}
      label={label}
      description={description}
      onPress={onPress}
      className={className}
    />
  )
}
