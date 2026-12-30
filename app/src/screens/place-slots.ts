import type { ReactNode } from "react"

/** The slots a hub place hands back to the shared Hub frame. */
export interface PlaceSlots {
  body: ReactNode
  dock?: ReactNode
  over?: ReactNode
  wide?: "scroll" | "fill"
}

/** Structural Hub frame metadata reported by the active lazy place. */
export interface PlaceMeta {
  forKey: string
  wide?: PlaceSlots["wide"]
  hasDock: boolean
  hasAside: boolean
}
