import { createContext, useContext } from "react"

import { useLarge } from "@/lib/media"

/** What a pop-up is on this screen: see `Popup` in `components/popup.tsx`. */
export type PopupForm = "sheet" | "drawer" | "menu" | "dialog"

export const PopupFormContext = createContext<PopupForm>("sheet")

/**
 * Whether what is drawn stands on a pop-up's surface rather than on a page's. A pop-up is its own
 * surface — `bg-popover`, over a page whose own is `bg-background` — so a bar inside one takes that
 * fill instead of the page's, on a phone's sheet as on a laptop's drawer (ADR 0221).
 */
export const PopupSurfaceContext = createContext(false)

/** Whether a pop-up opened now is a side drawer (or an anchored menu) rather than a bottom sheet. */
export function usePopupDrawer() {
  return useLarge()
}

/** The form of the pop-up this is rendered in. */
export function usePopupForm() {
  return useContext(PopupFormContext)
}

/** Whether this stands inside a pop-up, and so on the pop-up's surface. */
export function usePopupSurface() {
  return useContext(PopupSurfaceContext)
}
