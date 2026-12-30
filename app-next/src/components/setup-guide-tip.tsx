/** A small, non-modal coachmark. The highlighted control remains the real, clickable control. */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

type Position = { top: number; left: number; width: number }

type GuideProps = {
  anchor: string
  title: string
  body: string
  actions?: ReactNode
  onClose: () => void
  /** The card that determines the coach’s width and placement, instead of its precise target. */
  alignAnchor?: string
  placement?: "above" | "below" | "auto"
  spotlightPadding?: number
  dim?: boolean
  /** Only deliberate side-by-side choices stretch equally; ordinary buttons keep their own size. */
  equalActions?: boolean
}

type Bounds = { x: number; y: number; width: number; height: number }
type HostLayout = {
  dialog: HTMLElement | null
  slot: HTMLElement | null
  view: Bounds
  spotlight: Bounds | null
  coachSpotlight: Bounds | null
  coach: Position & { maxHeight: number }
  overlayTop: number
  overlayLeft: number
}

function visibleAnchor(name: string | undefined) {
  if (!name) return null
  const matches = Array.from(document.querySelectorAll<HTMLElement>("[data-setup-anchor]")).filter(
    (element) => element.dataset.setupAnchor === name,
  )
  return matches.find((element) => element.getClientRects().length > 0) ?? matches[0] ?? null
}

function sameLayout(a: HostLayout | undefined, b: HostLayout) {
  return (
    a?.dialog === b.dialog &&
    a.slot === b.slot &&
    a.overlayTop === b.overlayTop &&
    a.overlayLeft === b.overlayLeft &&
    a.view.x === b.view.x &&
    a.view.y === b.view.y &&
    a.view.width === b.view.width &&
    a.view.height === b.view.height &&
    a.spotlight?.x === b.spotlight?.x &&
    a.spotlight?.y === b.spotlight?.y &&
    a.spotlight?.width === b.spotlight?.width &&
    a.spotlight?.height === b.spotlight?.height &&
    a.coachSpotlight?.x === b.coachSpotlight?.x &&
    a.coachSpotlight?.y === b.coachSpotlight?.y &&
    a.coachSpotlight?.width === b.coachSpotlight?.width &&
    a.coachSpotlight?.height === b.coachSpotlight?.height &&
    a.coach.top === b.coach.top &&
    a.coach.left === b.coach.left &&
    a.coach.width === b.coach.width &&
    a.coach.maxHeight === b.coach.maxHeight
  )
}

/** Intersect the actual rendered target with the guide's visible surface and list viewport.
 * Padding is outside the rows, not a minimum row count or a guessed container height. */
function spotlightBounds(
  rect: DOMRect | undefined,
  view: Bounds,
  padding: number,
  clip?: DOMRect,
): Bounds | null {
  if (!rect || rect.width <= 0 || rect.height <= 0) return null
  const x = Math.max(view.x, rect.left - padding, clip?.left ?? -Infinity)
  const y = Math.max(view.y, rect.top - padding, clip?.top ?? -Infinity)
  const right = Math.min(view.x + view.width, rect.right + padding, clip?.right ?? Infinity)
  const bottom = Math.min(view.y + view.height, rect.bottom + padding, clip?.bottom ?? Infinity)
  return right > x && bottom > y
    ? { x: x - view.x, y: y - view.y, width: right - x, height: bottom - y }
    : null
}

export function GuideTip({
  anchor,
  alignAnchor,
  placement = "auto",
  spotlightPadding = 6,
  dim = true,
  equalActions = false,
  title,
  body,
  actions,
  onClose,
}: GuideProps) {
  const titleId = useId()
  const bodyId = useId()
  const maskId = useId()
  const tip = useRef<HTMLElement>(null)
  const [layout, setLayout] = useState<HostLayout>()
  useLayoutEffect(() => {
    let target: HTMLElement | null = null
    let alignment: HTMLElement | null = null
    let describedBy: string | null = null
    let placedSlot: HTMLElement | null = null
    let adjustedTarget: HTMLElement | null = null
    let measuredCoach: HTMLElement | null = null
    let measuredDialog: HTMLElement | null = null
    let measuredSlot: HTMLElement | null = null
    let frame = 0
    let followFrame = 0
    let settleTimer = 0
    let settleFinalTimer = 0
    const resize =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(scheduleUpdate)
    function scheduleUpdate() {
      update()
      // The visual viewport can change before React/the keyboard has moved an otherwise
      // identically sized composer. Measure again after layout, then one frame after that.
      if (typeof window.requestAnimationFrame !== "function") return
      window.cancelAnimationFrame(frame)
      window.cancelAnimationFrame(followFrame)
      frame = window.requestAnimationFrame(() => {
        update()
        followFrame = window.requestAnimationFrame(update)
      })
    }
    function scheduleViewportUpdate() {
      scheduleUpdate()
      // The app's dvh layout can move a same-size composer after the viewport event and both
      // animation frames. Recheck after the resize settles, without polling a stationary guide.
      window.clearTimeout(settleTimer)
      window.clearTimeout(settleFinalTimer)
      settleTimer = window.setTimeout(scheduleUpdate, 100)
      settleFinalTimer = window.setTimeout(scheduleUpdate, 400)
    }
    function removeDescription() {
      if (!target) return
      if (describedBy === null) target.removeAttribute("aria-describedby")
      else target.setAttribute("aria-describedby", describedBy)
    }
    function update() {
      const match = visibleAnchor(anchor)
      const aligned = visibleAnchor(alignAnchor) ?? match
      if (match !== target) {
        removeDescription()
        if (target) resize?.unobserve(target)
        target = match
        if (target) {
          describedBy = target.getAttribute("aria-describedby")
          target.setAttribute("aria-describedby", [describedBy, bodyId].filter(Boolean).join(" "))
          const bounds = target.getBoundingClientRect()
          const top = window.visualViewport?.offsetTop ?? 0
          const height = window.visualViewport?.height ?? window.innerHeight
          // Keep the spotlight padding visible when a small control was at the scroll edge.
          const nearEdge = bounds.top < top + 24 || bounds.bottom > top + height - 24
          target.scrollIntoView?.({
            block: nearEdge && bounds.height < height * 0.55 ? "center" : "nearest",
            inline: "nearest",
          })
          resize?.observe(target)
        }
      }
      if (alignment !== aligned) {
        if (alignment && alignment !== target) resize?.unobserve(alignment)
        alignment = aligned
        if (alignment) resize?.observe(alignment)
      }
      const container =
        target?.closest<HTMLElement>('[role="dialog"]') ??
        alignment?.closest<HTMLElement>('[role="dialog"]') ??
        null
      const slots = Array.from(
        (container ?? document).querySelectorAll<HTMLElement>("[data-setup-tip-slot]"),
      ).filter((element) => element.dataset.setupTipSlot === anchor)
      const slot = slots.find((element) => element.getClientRects().length > 0) ?? slots[0] ?? null
      // Moving the coach into a portal/slot can resize the sheet after the first DOM mutation.
      // Observe the *current* nodes, not the initial body-mounted coach, so its dim cannot lag.
      if (measuredDialog !== container) {
        if (measuredDialog) resize?.unobserve(measuredDialog)
        measuredDialog = container
        if (measuredDialog) resize?.observe(measuredDialog)
      }
      if (measuredSlot !== slot) {
        if (measuredSlot) resize?.unobserve(measuredSlot)
        measuredSlot = slot
        if (measuredSlot) resize?.observe(measuredSlot)
      }
      if (measuredCoach !== tip.current) {
        if (measuredCoach) resize?.unobserve(measuredCoach)
        measuredCoach = tip.current
        if (measuredCoach) resize?.observe(measuredCoach)
      }
      const frame = container?.getBoundingClientRect()
      const viewport = window.visualViewport
      const view: Bounds =
        frame && container
          ? {
              x: frame.left,
              y: frame.top,
              width: container.clientWidth || frame.width,
              height: container.clientHeight || frame.height,
            }
          : {
              x: viewport?.offsetLeft ?? 0,
              y: viewport?.offsetTop ?? 0,
              width: viewport?.width ?? window.innerWidth,
              height: viewport?.height ?? window.innerHeight,
            }
      const rect = target?.getBoundingClientRect()
      const card = alignment?.getBoundingClientRect()
      const margin = 12
      const bottomMargin = 16
      const gap = 12
      const width = Math.min(
        Math.max(0, view.width - 2 * margin),
        card && card.width > 0 ? card.width : 320,
      )
      const left = Math.max(
        view.x + margin,
        Math.min(
          view.x + view.width - margin - width,
          card ? card.left : view.x + (view.width - width) / 2,
        ),
      )
      const measured = tip.current
      // scrollHeight keeps intrinsic content measurable even when the previous placement capped it.
      const height = measured?.offsetHeight
        ? Math.max(measured.offsetHeight, measured.scrollHeight + 2)
        : 142
      const topEdge = view.y + margin
      const bottomEdge = view.y + view.height - bottomMargin
      const vertical = placement === "above" && card ? card : (rect ?? card)
      // The clear gap starts at the *spotlight edge*, not the unpadded control.
      const spacing = gap + (placement === "above" && alignAnchor ? 0 : spotlightPadding)
      const above = Math.max(0, (vertical?.top ?? bottomEdge) - spacing - topEdge)
      const below = Math.max(0, bottomEdge - ((vertical?.bottom ?? topEdge) + spacing))
      // Honour explicit placement where it fits, otherwise use the other unobstructed side.
      const chooseAbove =
        placement === "above"
          ? above >= height || (below < height && above >= below)
          : below < height && (above >= height || above > below)
      const available = chooseAbove ? above : below
      const availableHeight = Math.max(0, Math.min(view.height - margin - bottomMargin, available))
      const top = chooseAbove
        ? Math.max(
            topEdge,
            (vertical?.top ?? bottomEdge) - spacing - Math.min(height, availableHeight),
          )
        : Math.min(
            bottomEdge - Math.min(height, availableHeight),
            (vertical?.bottom ?? topEdge) + spacing,
          )

      // In-flow slots reserve real scroll space. Bring the finished target/coach pair into view
      // once per step, with a bottom scroll margin; subsequent user scrolling is never fought.
      if (
        slot &&
        measured &&
        slot.contains(measured) &&
        measured.offsetHeight > 0 &&
        placedSlot !== slot
      ) {
        placedSlot = slot
        const tipBounds = measured.getBoundingClientRect()
        if (tipBounds.bottom > bottomEdge || tipBounds.top < topEdge) {
          measured.scrollIntoView?.({ block: "nearest", inline: "nearest" })
        }
      } else if (
        !slot &&
        !container &&
        target &&
        rect &&
        measured?.offsetHeight &&
        adjustedTarget !== target &&
        available < height
      ) {
        // A small fixed target near a viewport edge can move into the centre if scrolling has room.
        adjustedTarget = target
        if (rect.height + height + 2 * spacing + margin + bottomMargin <= view.height) {
          target.scrollIntoView?.({ block: "center", inline: "nearest" })
        }
      }
      const clip = target?.closest<HTMLElement>("[data-setup-clip]")?.getBoundingClientRect()
      const spotlight = spotlightBounds(rect, view, spotlightPadding, clip)
      // Slots belong to the real page/stylesheet, so cut out the coach as well even if an app
      // transition introduces a lower stacking context around the in-flow card.
      const coachSpotlight =
        slot && measured && slot.contains(measured)
          ? spotlightBounds(measured.getBoundingClientRect(), view, 0)
          : null
      const next: HostLayout = {
        dialog: container,
        slot,
        view,
        spotlight,
        coachSpotlight,
        coach: { top, left, width, maxHeight: availableHeight },
        overlayTop: container?.scrollTop ?? view.y,
        overlayLeft: container?.scrollLeft ?? view.x,
      }
      setLayout((old) => (sameLayout(old, next) ? old : next))
    }
    update()
    const observer = new MutationObserver(scheduleUpdate)
    observer.observe(document.body, { childList: true, subtree: true })
    if (tip.current) resize?.observe(tip.current)
    // Resizing the whole surface moves anchored controls even if their own dimensions don't change.
    resize?.observe(document.documentElement)
    resize?.observe(document.body)
    window.addEventListener("resize", scheduleViewportUpdate)
    window.addEventListener("scroll", scheduleUpdate, true)
    window.visualViewport?.addEventListener("resize", scheduleViewportUpdate)
    window.visualViewport?.addEventListener("scroll", scheduleViewportUpdate)
    return () => {
      observer.disconnect()
      resize?.disconnect()
      window.removeEventListener("resize", scheduleViewportUpdate)
      window.removeEventListener("scroll", scheduleUpdate, true)
      window.visualViewport?.removeEventListener("resize", scheduleViewportUpdate)
      window.visualViewport?.removeEventListener("scroll", scheduleViewportUpdate)
      window.clearTimeout(settleTimer)
      window.clearTimeout(settleFinalTimer)
      if (typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(frame)
        window.cancelAnimationFrame(followFrame)
      }
      removeDescription()
    }
  }, [anchor, alignAnchor, placement, spotlightPadding, bodyId])
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose()
    }
    window.addEventListener("keydown", escape)
    return () => window.removeEventListener("keydown", escape)
  }, [onClose])

  const inDialog = Boolean(layout?.dialog)
  const hole = layout?.spotlight
  const overlay = layout && hole && (
    <svg
      aria-hidden
      data-host-stt-spotlight
      className={cn("pointer-events-none z-[55]", inDialog ? "absolute" : "fixed")}
      style={{
        top: layout.overlayTop,
        left: layout.overlayLeft,
        width: layout.view.width,
        height: layout.view.height,
      }}
      viewBox={`0 0 ${layout.view.width} ${layout.view.height}`}
    >
      {dim && (
        <>
          <defs>
            <mask id={maskId}>
              <rect width="100%" height="100%" fill="white" />
              <rect {...hole} rx="12" fill="black" />
              {layout.coachSpotlight && <rect {...layout.coachSpotlight} rx="16" fill="black" />}
            </mask>
          </defs>
          <rect
            width="100%"
            height="100%"
            fill="black"
            fillOpacity=".30"
            mask={`url(#${maskId})`}
          />
        </>
      )}
      <rect
        {...hole}
        rx="12"
        fill="none"
        stroke="currentColor"
        strokeOpacity=".55"
        strokeWidth="1.5"
      />
    </svg>
  )
  const coach = (
    <aside
      ref={tip}
      role="region"
      aria-labelledby={titleId}
      data-setup-tip
      data-host-stt-tip
      className={cn(
        "z-[60] rounded-2xl border border-border bg-popover p-4 text-popover-foreground shadow-lg",
        layout?.slot
          ? "relative w-full scroll-mt-4 scroll-mb-4"
          : inDialog
            ? "sticky bottom-0 mt-4 shrink-0"
            : "fixed",
      )}
      style={
        !layout
          ? { visibility: "hidden" }
          : layout.slot || inDialog
            ? undefined
            : { ...layout.coach, overflowY: "auto" }
      }
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-sm leading-5 font-semibold" aria-live="polite">
            {title}
          </h2>
          <p id={bodyId} className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
            {body}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Exit setup guide"
          className="-mt-1 -mr-1 size-8 shrink-0"
          onClick={onClose}
        >
          <XIcon className="size-4" />
        </Button>
      </div>
      {actions && (
        <div
          className={cn(
            "mt-3 flex flex-wrap items-center justify-center gap-2",
            equalActions && "[&>button]:min-w-0 [&>button]:flex-1",
          )}
        >
          {actions}
        </div>
      )}
    </aside>
  )
  return (
    <>
      {overlay && createPortal(overlay, layout?.dialog ?? document.body)}
      {createPortal(coach, layout?.slot ?? layout?.dialog ?? document.body)}
    </>
  )
}
