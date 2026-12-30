/**
 * The redesign's screens are responsive: each one fills the space it is given and lays itself out
 * for the device that space is. Storybook's Viewport toolbar sets that space, so one story shows a
 * moment on a phone, a tablet or a desktop; the stories in `redesign-screen-*.stories.tsx` no longer
 * draw a device per frame.
 *
 * Three layouts, by width:
 * - below 1024 px a **phone**: the floating header, the row of places under the box, sheets from the
 *   bottom edge. 1024 px is the app's one breakpoint (DESIGN.md, ADR 0055), so a 768 px tablet held
 *   upright gets the phone's layout, as it does in the app today.
 * - 1024 px to 1279 px a **tablet**: the boards' 1024 by 768 tablet, the 80 px rail and cards in place
 *   of bottom sheets.
 * - 1280 px and wider a **desktop**: the docked 320 px sidebar.
 *
 * The 1280 px line is the boards' own, where a tablet starts on the rail and a desktop opens; it is
 * part of the proposal under review, not a breakpoint the app has today.
 */
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react"

import { WIDTHS } from "@/lib/media"
import { cn } from "@/lib/utils"

export type Device = "phone" | "tablet" | "desktop"

/**
 * Where each wider layout starts, in CSS pixels of the screen's own width: the app's `lg` and `xl`
 * steps (`@/lib/media`), so a screen here steps where the app's CSS does.
 */
const BREAKPOINTS = { tablet: WIDTHS.lg, desktop: WIDTHS.xl } as const

/** The layout a screen of this width draws. */
// oxlint-disable-next-line react/only-export-components
export function deviceFor(width: number): Device {
  if (width >= BREAKPOINTS.desktop) return "desktop"
  if (width >= BREAKPOINTS.tablet) return "tablet"
  return "phone"
}

const DeviceContext = createContext<Device>("phone")

/** The layout the screen around this component draws: a phone's unless a wider one is measured. */
// oxlint-disable-next-line react/only-export-components
export function useDevice(): Device {
  return useContext(DeviceContext)
}

/** Draws everything inside as one device, as a test does to see a moment on a given size. */
export function DeviceProvider({ device, children }: { device: Device; children: ReactNode }) {
  return <DeviceContext.Provider value={device}>{children}</DeviceContext.Provider>
}

/**
 * Fills its parent and tells everything inside which device its own width is, again on every
 * resize. It measures itself, not the window, so a screen laid out in a narrower box than the window
 * still draws for the box.
 */
export function Responsive({ children, className }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  // A phone until the box is measured, before the first paint: the window's width is not the box's.
  const [device, setDevice] = useState<Device>("phone")
  const drawn = useRef<Device>("phone")
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    // Only a change of layout sets state, so a resize inside one layout schedules nothing.
    const measure = () => {
      const next = deviceFor(el.getBoundingClientRect().width)
      if (next === drawn.current) return
      drawn.current = next
      setDevice(next)
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return (
    <div ref={box} data-device={device} className={cn("relative size-full", className)}>
      <DeviceProvider device={device}>{children}</DeviceProvider>
    </div>
  )
}
