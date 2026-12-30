/**
 * The phone's menu drawer: a scrim and the left drawer at 85% of the screen (up to 80) that slides
 * in from the left and leaves by swiping it back, a press on the scrim, or Escape.
 */
import { Drawer } from "@base-ui/react/drawer"
import { useState, type ReactNode } from "react"

import { OverlayFrameContext, STILL_LAYER, useOverlayOpen } from "./overlay"

export function PhoneMenuDrawer({
  onClose,
  children,
}: {
  onClose: () => void
  children: ReactNode
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const { open, closing, onOpenChange } = useOverlayOpen(onClose)
  return (
    <div ref={setHost} data-closing={closing || undefined} className="contents">
      <Drawer.Root open={open} swipeDirection="left" onOpenChange={onOpenChange}>
        <Drawer.Portal container={host} keepMounted className="contents">
          <Drawer.Backdrop
            forceRender
            className="m-scrim absolute inset-0 z-30 overflow-hidden overscroll-contain bg-black/32"
          />
          <Drawer.Viewport
            {...STILL_LAYER}
            className="absolute inset-0 z-30 flex overflow-hidden overscroll-contain"
          >
            <Drawer.Popup
              render={<aside aria-label="Menu" />}
              aria-modal="true"
              initialFocus={true}
              className="m-drawer relative flex h-full w-[85%] max-w-80 flex-col bg-sidebar pt-[var(--safe-top)] pb-[var(--safe-bottom)] shadow-xl outline-none transition-transform duration-[var(--dur-short4)] ease-[var(--ease-emphasized-decelerate)] data-swiping:transition-none [transform:translateX(var(--drawer-swipe-movement-x))]"
            >
              <OverlayFrameContext.Provider value={host}>{children}</OverlayFrameContext.Provider>
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  )
}
