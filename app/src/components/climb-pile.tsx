/**
 * What stays with the reader, as a pile they can pick up and throw. The line over it bends under a
 * throw and sends the thing back, which is the promise the words beside it make. The chips are a
 * plain wrapped list first: with reduced motion, or before the page is measured, that is all they are.
 */
import { useEffect, useRef, type PointerEvent } from "react"

import { stepPile, type Chip } from "@/lib/leaderboard-climb"
import { reducedMotion } from "@/lib/motion"

/** `NEVER` in `community-settings.tsx`, a chip each. */
const PRIVATE = [
  "Messages",
  "Prompts",
  "Files",
  "Repos",
  "Projects",
  "Session titles",
  "Your email",
]

/** How far the line gives. */
const GIVE = 26
const STEP = 1 / 120

export function ClimbPile() {
  const box = useRef<HTMLDivElement>(null)
  const line = useRef<SVGPathElement>(null)
  const sim = useRef({
    chips: [] as (Chip & { el: HTMLElement; homeX: number; homeY: number; lean: number })[],
    frame: 0,
    last: 0,
    left: 0,
    quiet: 0,
    bend: { at: 0, v: 0, x: 0 },
    held: undefined as
      { index: number; dx: number; dy: number; x: number; y: number; t: number } | undefined,
  })

  // Pinned at both ends, and pulled to where it was last met.
  const drawLine = (w: number) => {
    const { at, x } = sim.current.bend
    const pull = Math.max(w * 0.15, Math.min(w * 0.85, x))
    line.current?.setAttribute("d", `M2 ${GIVE} Q${pull} ${GIVE + at * 2} ${w - 2} ${GIVE}`)
  }

  const wake = () => {
    const s = sim.current
    s.quiet = 0
    if (s.frame || !box.current) return
    s.last = 0
    const frame = (now: number) => {
      const el = box.current
      if (!el) return
      const size = { w: el.clientWidth, h: el.clientHeight, give: GIVE }
      s.left += Math.min(s.last ? (now - s.last) / 1000 : 1 / 60, 0.05)
      s.last = now
      while (s.left >= STEP) {
        s.left -= STEP
        const hit = stepPile(s.chips, size, STEP)
        if (hit) {
          s.bend.x = hit.x
          s.bend.v -= Math.min(900, hit.speed) * 0.5
        }
        s.bend.v += (-s.bend.at * 700 - s.bend.v * 13) * STEP
        s.bend.at += s.bend.v * STEP
      }
      // A chip held or carried past the line stretches it with it.
      const past = s.chips.find((chip) => chip.y < 0)
      if (past) {
        s.bend.x = past.x + past.w / 2
        s.bend.at = Math.min(s.bend.at, past.y)
      }
      let busy = Math.abs(s.bend.at) > 0.2 || Math.abs(s.bend.v) > 4
      for (const chip of s.chips) {
        const lean = Math.max(-14, Math.min(14, chip.vx * 0.014))
        chip.lean += (lean - chip.lean) * 0.18
        chip.el.style.transform = `translate(${chip.x - chip.homeX}px, ${chip.y - chip.homeY}px) rotate(${chip.lean}deg)`
        if (chip.held || Math.hypot(chip.vx, chip.vy) > 26 || Math.abs(chip.lean) > 0.2) busy = true
      }
      drawLine(size.w)
      s.quiet = busy ? 0 : s.quiet + 1
      s.frame = s.quiet > 20 ? 0 : requestAnimationFrame(frame)
    }
    s.frame = requestAnimationFrame(frame)
  }

  useEffect(() => {
    const el = box.current
    const s = sim.current
    if (!el) return
    const measure = () => {
      if (!el.clientWidth) return
      drawLine(el.clientWidth)
      if (reducedMotion()) return
      const top = Math.min(...[...el.children].map((c) => (c as HTMLElement).offsetTop))
      s.chips = [...el.children].map((child, i) => {
        const chip = child as HTMLElement
        const was = s.chips[i]
        return {
          el: chip,
          homeX: chip.offsetLeft,
          homeY: chip.offsetTop,
          x: was?.x ?? chip.offsetLeft,
          // They start up under the line and drop into a pile.
          y: was?.y ?? chip.offsetTop - top,
          w: chip.offsetWidth,
          h: chip.offsetHeight,
          vx: was?.vx ?? (i % 2 ? 1 : -1) * (60 + i * 30),
          vy: was?.vy ?? 0,
          lean: 0,
        }
      })
      wake()
    }
    measure()
    const watch = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure)
    // The chips too: a font that arrives late changes where the list wraps.
    for (const part of [el, ...el.children]) watch?.observe(part)
    return () => {
      watch?.disconnect()
      cancelAnimationFrame(s.frame)
      s.frame = 0
    }
  }, [])

  const spot = (event: PointerEvent) => {
    const at = box.current!.getBoundingClientRect()
    return { x: event.clientX - at.left, y: event.clientY - at.top }
  }

  const onPointerDown = (event: PointerEvent<HTMLUListElement | HTMLDivElement>) => {
    const s = sim.current
    const index = s.chips.findIndex((chip) => chip.el.contains(event.target as Node))
    if (index < 0 || event.button !== 0 || reducedMotion()) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const at = spot(event)
    const chip = s.chips[index]
    chip.held = true
    chip.vx = chip.vy = 0
    chip.el.dataset.held = ""
    s.held = { index, dx: at.x - chip.x, dy: at.y - chip.y, ...at, t: performance.now() }
    wake()
  }

  const onPointerMove = (event: PointerEvent) => {
    const s = sim.current
    if (!s.held || !box.current) return
    const at = spot(event)
    const chip = s.chips[s.held.index]
    const dt = Math.max(4, performance.now() - s.held.t) / 1000
    // The finger's last few moves make the throw, so a stop before letting go drops it.
    chip.vx = chip.vx * 0.5 + ((at.x - s.held.x) / dt) * 0.5
    chip.vy = chip.vy * 0.5 + ((at.y - s.held.y) / dt) * 0.5
    chip.x = Math.max(0, Math.min(box.current.clientWidth - chip.w, at.x - s.held.dx))
    const y = Math.min(box.current.clientHeight - chip.h, at.y - s.held.dy)
    // Past the line it comes along less and less, as against something stretched.
    chip.y = y < 0 ? -GIVE * (1 - 1 / (1 - y / 60)) : y
    Object.assign(s.held, at, { t: performance.now() })
    wake()
  }

  const onPointerUp = () => {
    const s = sim.current
    if (!s.held) return
    const chip = s.chips[s.held.index]
    chip.held = false
    delete chip.el.dataset.held
    if (performance.now() - s.held.t > 90) chip.vx = chip.vy = 0
    chip.vx = Math.max(-1800, Math.min(1800, chip.vx))
    chip.vy = Math.max(-1800, Math.min(1800, chip.vy))
    s.held = undefined
    wake()
  }

  return (
    <div className="relative" style={{ paddingTop: GIVE }}>
      <svg
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 w-full overflow-visible"
        height={GIVE * 2}
      >
        <path
          ref={line}
          d={`M2 ${GIVE} H2`}
          fill="none"
          stroke="var(--hub)"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      <div
        ref={box}
        role="list"
        aria-label="Never shared"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="relative flex h-[168px] touch-none flex-wrap content-end justify-center gap-1.5 overflow-visible select-none motion-reduce:touch-auto [@media(max-height:560px)]:h-[104px] [@media(max-height:700px)]:h-[132px]"
      >
        {PRIVATE.map((words) => (
          <span
            key={words}
            role="listitem"
            className="inline-flex h-11 cursor-grab items-center rounded-full bg-background px-4 text-sm font-medium whitespace-nowrap shadow-sm ring-1 ring-border data-held:z-10 data-held:cursor-grabbing data-held:shadow-lg max-[380px]:px-3 max-[380px]:text-[13px]"
          >
            {words}
          </span>
        ))}
      </div>
    </div>
  )
}
