/**
 * How a redesign Screens story shows a moment: the live screen started at that moment, filling the
 * canvas, laid out for whatever width Storybook's Viewport toolbar gives it (`responsive.tsx`).
 * Nothing is drawn around the screen, so what a story shows is what the app would.
 *
 * A story carries the moment's name and its tag (Works today, New in the app, Needs plugin work,
 * Future) and nothing else. What the moment shows, and the screen's own rules, are written in
 * `docs/specs/`, and the app-wide rules in `DESIGN.md`.
 */
import type { ReactNode } from "react"

import { Responsive } from "./responsive"

/** The parameters every Screens story file starts from: the screen fills the canvas, edge to edge. */
// oxlint-disable-next-line react/only-export-components
export const SCREEN_PARAMETERS = { layout: "fullscreen" } as const

/** One moment, as its story draws it: the screen filling the canvas. */
export function Screen({ children }: { children: ReactNode }) {
  return <Responsive className="h-dvh w-full overflow-hidden">{children}</Responsive>
}
