/**
 * The world the leaderboard is climbed in, drawn with CSS 3D so its towers wear the app's own tokens
 * and its bot is the app's own coin. `Climb` (`lib/leaderboard-climb.ts`) says where everything is;
 * one loop here writes that to the page, past React, and stops once the world is still.
 */
import { TrophyIcon } from "lucide-react"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react"

import {
  BOARD_PITCH,
  Climb,
  DAYS,
  FLOOR,
  PITCH,
  TALLEST,
  YOU,
  boardPlots,
  ceilingHeight,
  heightLines,
  plotsOf,
  shownAround,
  totalOf,
  type Camera,
  type ClimbBoard,
} from "@/lib/leaderboard-climb"
import { reducedMotion } from "@/lib/motion"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { BotCoin } from "./bot-coin"
import "./climb.css"

/** What goes public, a floor each: the reader's tower is built of these and nothing else. */
const FLOORS = ["Name", "Tokens", "Models", "Modes"]
/** The three steps up to the reader's place, which say nothing about how long they have been here. */
const STEPS = ["Ready", "Set", "Go"]
/** The open place is as tall as the floors that will fill it. */
const OPEN = FLOORS.length * FLOOR

/** Where the camera stands for each part of the story. */
export type Shot = "arrive" | "overview" | "walk" | "share" | "joined"

const DRAG_FROM = 6
/** Degrees a lone tower turns for each pixel dragged or scrolled sideways. */
const TURN = 0.6
/** How far round a lone tower starts, so it opens with a turn that shows it can be turned. */
const OPENING = -75
/** The strip at each side that belongs to the phone's own Back gesture. */
const EDGE = 24

const tokens = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })

interface StageProps {
  board: ClimbBoard
  /** The top of the token scale. Given, the board stands alone, without the invitation's staircase. */
  ceiling?: number
  viewer?: string
  bot: Bot
  shot: Shot
  /** The tower the bot is on: a day, the reader's place, or someone's name. */
  on: string
  raised: boolean
  /** Whether what goes public stands in the reader's place. */
  filled: boolean
  name?: string
  /** Stands beside the words rather than over them. */
  wide: boolean
  /** The world has one side of the screen and the words the other. */
  beside: boolean
  /** Starts where the story is rather than playing its way there. */
  midway: boolean
  onPick: (login: string) => void
  onTouch: () => void
}

interface Bit {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  spin: number
  life: number
  colour: string
}

/** The camera for a shot, as far as the world's own numbers decide it. */
function cameraFor(
  shot: Shot,
  climb: Climb,
  on: string,
  count: number,
  { width, height }: { width: number; height: number },
  wide: boolean,
  beside: boolean,
  ceiling?: number,
): Camera {
  const tower = climb.towers.get(on)
  const at = { x: tower?.x.to ?? 0, y: tower?.h.to ?? 0 }
  if (ceiling) {
    const { first, size } = shownAround(count, Math.round(-at.x / BOARD_PITCH))
    const tall = ceilingHeight(size)
    const across = size * BOARD_PITCH + 190
    // Room over the ceiling for the bot, and under the ground for the towers' near corners.
    const zoom = Math.min((width - 40) / across, (height - 16) / (tall + 170))
    return {
      x: -(first + (size - 1) / 2) * BOARD_PITCH,
      y: tall / 2 + 20,
      z: 1100 / zoom - 1100,
      turn: 28,
      tip: -12,
    }
  }
  const you = DAYS.length * PITCH
  switch (shot) {
    case "arrive":
      return { x: PITCH * 1.5, y: 96, z: wide ? -330 : beside ? 420 : 150, turn: 24, tip: -15 }
    case "overview": {
      // From the leader's side, so the board towers and the staircase runs away to where you stand.
      const across = count * PITCH * 0.72
      const room = beside ? width * 0.5 : width * 0.94
      return {
        x: (DAYS.length + count * 0.62) * PITCH,
        y: beside ? 330 : 300,
        // A short board is still as tall as its leader, which has to fit whole.
        z: Math.max(beside ? 560 : 900, 1100 * (across / room - 1) + 300),
        turn: -46,
        tip: -7,
      }
    }
    case "walk":
      return {
        x: at.x,
        y: at.y - (wide ? 40 : 70),
        z: wide ? -40 : beside ? 560 : 170,
        turn: 23,
        tip: -13,
      }
    case "share":
      return {
        x: you,
        // A short phone's words reach higher, so the tower stands higher over them.
        y: beside ? 110 : 10 - Math.max(0, 800 - height) * 0.22,
        z: wide ? -330 : beside ? 120 : -90,
        turn: 20,
        tip: -9,
      }
    case "joined":
      return {
        x: you + PITCH * 0.5,
        y: 130,
        z: wide ? -120 : beside ? 380 : 90,
        turn: 24,
        tip: -12,
      }
  }
}

export function ClimbStage(props: StageProps) {
  const {
    board,
    ceiling,
    viewer,
    bot,
    shot,
    on,
    raised,
    filled,
    name,
    wide,
    beside,
    midway,
    onPick,
    onTouch,
  } = props
  const view = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const coin = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const shadow = useRef<HTMLDivElement>(null)
  const sparks = useRef<HTMLCanvasElement>(null)
  const towers = useRef(new Map<string, HTMLElement>())
  const [climb] = useState(() => new Climb())
  const lone = Boolean(ceiling) && board.people.length === 1
  const loop = useRef({ frame: 0, last: 0, bits: [] as Bit[] })
  const sway = useRef({ turn: 0, tip: 0, lookX: 0, lookY: 0 })
  const aim = useRef<Camera>(undefined)
  const first = useRef(true)
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })

  const draw = useCallback(() => {
    const { cam } = climb
    if (!world.current || !coin.current || !body.current || !shadow.current) return
    world.current.style.transform = `translateZ(${-cam.z.at}px) rotateX(${cam.tip.at}deg) rotateY(${cam.turn.at}deg) translate3d(${-cam.x.at}px, ${cam.y.at}px, 0)`
    for (const [key, el] of towers.current) {
      const tower = climb.towers.get(key)
      if (!tower) continue
      const h = Math.max(0, tower.h.at - tower.dip.at)
      el.style.transform = `translate3d(${tower.x.at}px, 0, 0) rotateY(${climb.facing.at}deg)`
      el.style.visibility = tower.h.at < 1 ? "hidden" : ""
      el.style.setProperty("--h", `${-h}px`)
      el.style.setProperty("--tall", `${h / TALLEST}`)
    }
    const { x, y, spin, stretch, on: under, hop } = climb.bot
    coin.current.style.transform = `translate3d(${x}px, ${-y}px, 0) rotateY(${-cam.turn.at}deg) rotateX(${-cam.tip.at}deg)`
    const tall = Math.min(1.35, Math.max(0.62, stretch.at))
    body.current.style.transform = `scale(${1 / Math.sqrt(tall)}, ${tall}) rotateY(${spin}deg)`
    body.current.toggleAttribute("data-flying", Boolean(hop))
    body.current.style.setProperty("--look-x", `${sway.current.lookX}px`)
    body.current.style.setProperty("--look-y", `${sway.current.lookY}px`)
    const top = climb.top(under)
    const off = Math.max(0, y - top.y)
    shadow.current.style.transform = `translate3d(${top.x}px, ${-top.y - 1}px, 0) rotateX(90deg) scale(${1 / (1 + off / 120)})`
    shadow.current.style.opacity = `${hop && Math.abs(x - top.x) > PITCH / 2 ? 0 : 1 / (1 + off / 90)}`
  }, [climb])

  const sprinkle = useCallback((dt: number) => {
    const canvas = sparks.current
    const { bits } = loop.current
    const ink = canvas?.getContext?.("2d")
    if (!canvas || !ink) return false
    const scale = Math.min(2, window.devicePixelRatio || 1)
    const [w, h] = [canvas.clientWidth * scale, canvas.clientHeight * scale]
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h })
    ink.clearRect(0, 0, w, h)
    for (const bit of bits) {
      bit.life -= dt
      bit.vy += 900 * dt
      bit.vx *= 1 - 1.2 * dt
      bit.x += bit.vx * dt
      bit.y += bit.vy * dt
      ink.save()
      ink.globalAlpha = Math.min(1, Math.max(0, bit.life * 2))
      ink.translate(bit.x * scale, bit.y * scale)
      ink.rotate(bit.spin * bit.life)
      // Each piece turns over as it falls, so it thins to a line and back.
      ink.scale(1, Math.cos(bit.spin * bit.life * 1.7))
      ink.fillStyle = bit.colour
      ink.beginPath()
      ink.roundRect(
        (-bit.size / 2) * scale,
        (-bit.size / 2) * scale,
        bit.size * scale,
        bit.size * scale,
        2 * scale,
      )
      ink.fill()
      ink.restore()
    }
    loop.current.bits = bits.filter((bit) => bit.life > 0)
    return loop.current.bits.length > 0
  }, [])

  const wake = useCallback(() => {
    if (reducedMotion()) {
      climb.settle()
      draw()
      return
    }
    if (loop.current.frame) return
    loop.current.last = 0
    const frame = (now: number) => {
      const dt = loop.current.last ? (now - loop.current.last) / 1000 : 1 / 60
      loop.current.last = now
      const moving = climb.step(dt)
      const falling = sprinkle(Math.min(dt, 0.05))
      draw()
      loop.current.frame = moving || falling ? requestAnimationFrame(frame) : 0
    }
    loop.current.frame = requestAnimationFrame(frame)
  }, [climb, draw, sprinkle])

  /** Throws bits up from the bot's feet: a puff for a landing, a shower for joining. */
  const burst = useCallback((count: number, force: number) => {
    const box = view.current?.getBoundingClientRect()
    const feet = coin.current?.firstElementChild?.getBoundingClientRect()
    if (!box || !feet || !view.current) return
    const style = getComputedStyle(view.current)
    const colours = [1, 2, 3, 4, 5].map((n) => style.getPropertyValue(`--chart-${n}`).trim())
    for (let i = 0; i < count; i += 1) {
      const way = -Math.PI / 2 + (Math.random() - 0.5) * (count > 20 ? 2 : 2.9)
      const speed = force * (0.35 + Math.random() * 0.65)
      loop.current.bits.push({
        x: feet.left + feet.width / 2 - box.left,
        y: feet.bottom - box.top,
        vx: Math.cos(way) * speed,
        vy: Math.sin(way) * speed,
        size: 4 + Math.random() * (count > 20 ? 7 : 3),
        spin: (Math.random() - 0.5) * 14,
        life: 0.5 + Math.random() * (count > 20 ? 1.4 : 0.3),
        colour: colours[i % colours.length],
      })
    }
  }, [])

  const look = useCallback(() => {
    if (!aim.current) return
    const { turn, tip } = sway.current
    climb.look({ ...aim.current, turn: aim.current.turn + turn, tip: aim.current.tip + tip })
    // Words in the world are sized against the distance they are read from.
    world.current?.style.setProperty("--far", `${(1100 + aim.current.z) / 1100}`)
  }, [climb])

  useEffect(() => {
    climb.listen((key, turns) => {
      if (reducedMotion()) return
      if (latest.current.shot === "joined" && turns === 3) burst(90, 760)
      else if (!latest.current.ceiling && key === latest.current.board.people[0]?.login)
        burst(28, 420)
      else burst(turns ? 10 : 6, 170)
    })
    const { current } = loop
    return () => {
      climb.listen()
      cancelAnimationFrame(current.frame)
      current.frame = 0
    }
  }, [climb, burst])

  // The towers: the staircase a step at a time, the board as a wave from the near end.
  useLayoutEffect(() => {
    const plots = ceiling
      ? boardPlots(board, ceiling)
      : plotsOf(board).map((plot, i) => (raised || i <= DAYS.length ? plot : { ...plot, h: 0 }))
    const count = board.people.length
    const arriving = first.current && !midway
    climb.place(plots, (key, i) => {
      if (arriving) return i * 0.42
      return raised && i > DAYS.length && climb.top(key).y < 1
        ? (count + DAYS.length - i) * 0.07
        : 0
    })
    if (first.current) {
      climb.stand(latest.current.on, 620)
      if (midway) climb.settle()
    }
    wake()
  }, [climb, board, ceiling, raised, midway, wake])

  useLayoutEffect(() => {
    // Back to its front by the short way, however many times it went round.
    climb.face(0, lone && !reducedMotion() ? OPENING : climb.facing.at % 360)
    wake()
  }, [climb, lone, wake])

  // React listens for a wheel passively, and a sideways one left alone is the browser's Back.
  useEffect(() => {
    const el = view.current
    if (!el || !lone) return
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return
      event.preventDefault()
      climb.face(climb.facing.to - event.deltaX * TURN)
      wake()
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [climb, lone, wake])

  const named = useRef(midway && Boolean(name))
  useLayoutEffect(() => {
    const won = Boolean(name) && !named.current
    named.current = Boolean(name)
    if (first.current ? midway : on === climb.bot.on && !won) return
    climb.hop(on, won ? { high: 170, turns: 3 } : undefined)
    wake()
  }, [climb, on, name, midway, wake])

  useLayoutEffect(() => {
    const { clientWidth = 0, clientHeight = 0 } = view.current ?? {}
    // Before a page has a layout, as in a test, a phone's own size stands in.
    const size = { width: clientWidth || 390, height: clientHeight || 844 }
    aim.current = cameraFor(shot, climb, on, board.people.length, size, wide, beside, ceiling)
    look()
    if (first.current) {
      // It opens close on the first step and draws back as the staircase builds.
      climb.open(midway ? 0 : 320)
      draw()
    }
    first.current = false
    wake()
  }, [climb, shot, on, board, wide, beside, ceiling, midway, look, draw, wake])

  // Each floor that slides in nudges the tower and the bot on it.
  useEffect(() => {
    if (!filled || midway || reducedMotion()) return
    const timers = FLOORS.map((_, i) =>
      setTimeout(
        () => {
          climb.press(YOU, 90)
          wake()
        },
        200 + i * 150,
      ),
    )
    return () => timers.forEach(clearTimeout)
  }, [climb, filled, midway, wake])

  useEffect(() => {
    const el = view.current
    if (!el || typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(() => {
      const now = latest.current
      aim.current = cameraFor(
        now.shot,
        climb,
        now.on,
        now.board.people.length,
        { width: el.clientWidth, height: el.clientHeight },
        now.wide,
        now.beside,
        now.ceiling,
      )
      look()
      wake()
    })
    watch.observe(el)
    return () => watch.disconnect()
  }, [climb, look, wake])

  const drag = useRef<{
    x: number
    y: number
    from: number
    facing: number
    moved: boolean
    /** Where it last was and how fast it goes, in pixels a second, for a throw. */
    last: { x: number; t: number; v: number }
  }>(undefined)

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - box.left
    if (event.button !== 0) return
    if (event.pointerType === "touch" && (x < EDGE || x > box.width - EDGE)) return
    onTouch()
    const from = board.people.findIndex((p) => p.login === on)
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      from,
      facing: climb.facing.to,
      moved: false,
      last: { x: event.clientX, t: performance.now(), v: 0 },
    }
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (reducedMotion() && !drag.current) return
    const box = event.currentTarget.getBoundingClientRect()
    const face = coin.current?.firstElementChild?.getBoundingClientRect()
    if (face) {
      const dx = event.clientX - (face.left + face.width / 2)
      const dy = event.clientY - (face.top + face.height / 2)
      const far = Math.hypot(dx, dy) || 1
      const reach = Math.min(1, far / 160)
      sway.current.lookX = (dx / far) * reach * 5
      sway.current.lookY = (dy / far) * reach * 4
    }
    const held = drag.current
    if (held) {
      const dx = event.clientX - held.x
      const dy = event.clientY - held.y
      if (!held.moved && Math.hypot(dx, dy) < DRAG_FROM) return
      if (!held.moved) {
        held.moved = true
        event.currentTarget.setPointerCapture(event.pointerId)
        event.currentTarget.dataset.dragging = ""
      }
      sway.current.tip = Math.max(-14, Math.min(9, -dy * 0.06))
      if (lone) {
        const now = performance.now()
        const v = ((event.clientX - held.last.x) / Math.max(4, now - held.last.t)) * 1000
        held.last = { x: event.clientX, t: now, v: held.last.v * 0.5 + v * 0.5 }
        climb.face(held.facing + dx * TURN)
      } else if (shot === "walk" && held.from >= 0 && board.people.length > 1) {
        const last = board.people.length - 1
        // Dragging the world left walks right, up the board.
        const to = Math.max(0, Math.min(last, Math.round(held.from + dx / (PITCH * 0.72))))
        const next = board.people[to].login
        if (next !== latest.current.on) onPick(next)
      } else sway.current.turn = Math.max(-38, Math.min(38, dx * 0.16))
    } else if (event.pointerType === "mouse") {
      sway.current.turn = ((event.clientX - box.left) / box.width - 0.5) * 12
      sway.current.tip = -((event.clientY - box.top) / box.height - 0.5) * 6
    }
    look()
    wake()
  }

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const held = drag.current
    drag.current = undefined
    delete event.currentTarget.dataset.dragging
    if (!held) return
    sway.current.turn = 0
    sway.current.tip = 0
    // Let go while moving, it carries on a little; stopped first, it stays where it was put.
    if (lone && held.moved && !reducedMotion() && performance.now() - held.last.t < 90)
      climb.face(climb.facing.to + Math.max(-180, Math.min(180, held.last.v * 0.12)))
    look()
    wake()
    if (held.moved || event.type === "pointercancel") return
    const hit = (event.target as Element).closest?.<HTMLElement>("[data-login], [data-bot]")
    if (hit?.dataset.login && shot === "walk") onPick(hit.dataset.login)
    else if (hit && "bot" in hit.dataset) {
      climb.hop(climb.bot.on, { high: 90, turns: 1 })
      wake()
    }
  }

  const most = Math.max(0, ...board.people.map((p) => totalOf(p.parts)))
  // The leaderboard can hold 50 people; the climb is given no more than it draws.
  const near = ceiling
    ? shownAround(
        board.people.length,
        board.people.findIndex((p) => p.login === on),
      )
    : { first: 0, size: board.people.length }
  const middle = -(near.first + (near.size - 1) / 2) * BOARD_PITCH
  const reach = (near.size * BOARD_PITCH) / 2 + 50
  const keep = (key: string) => (el: HTMLElement | null) => {
    if (el) towers.current.set(key, el)
    else towers.current.delete(key)
  }

  return (
    <div
      ref={view}
      aria-hidden
      data-walk={shot === "walk" || undefined}
      data-explore={Boolean(ceiling) || undefined}
      data-beside={beside || undefined}
      className="climb-view"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div ref={world} data-raised={raised || undefined} className="climb-world">
        <div className="climb-ground" />
        {ceiling &&
          [{ tokens: 0, h: 0 }, ...heightLines(ceiling)].map((tick) => (
            <div
              key={tick.tokens}
              className="climb-line climb-axis"
              style={{
                left: middle - reach,
                width: reach * 2,
                transform: `translate3d(0, ${(-tick.h * ceilingHeight(near.size)) / TALLEST}px, -62px)`,
              }}
            >
              <span>{tokens.format(tick.tokens)}</span>
            </div>
          ))}
        {!ceiling &&
          heightLines(most).map((line) => (
            <div
              key={line.tokens}
              className="climb-line"
              style={{ transform: `translate3d(0, ${-line.h}px, -150px)` }}
            >
              {[0, 1, 2, 3].map((n) => (
                <span key={n}>{tokens.format(line.tokens)}</span>
              ))}
            </div>
          ))}
        {!ceiling && DAYS.map((key, i) => <Day key={key} keep={keep(key)} label={STEPS[i]} />)}
        {!ceiling && (
          <div ref={keep(YOU)} className="climb-solid">
            <div data-filled={filled || undefined} className="climb-solid climb-open">
              <div
                className="climb-solid"
                style={{ transform: `scaleY(calc(var(--tall) * ${TALLEST / OPEN}))` }}
              >
                <Walls />
              </div>
              <div className="climb-solid" style={{ transform: "translateY(var(--h))" }}>
                <div className="climb-roof" />
              </div>
            </div>
            <div className="climb-solid" style={{ transform: "translateY(var(--h))" }}>
              {FLOORS.map((floor, i) => (
                <div
                  key={floor}
                  data-in={filled || undefined}
                  className="climb-solid climb-block climb-floor"
                  style={{ "--i": i, top: (FLOORS.length - i) * FLOOR } as CSSProperties}
                >
                  <Walls />
                  <div className="climb-solid" style={{ transform: `translateY(${-FLOOR}px)` }}>
                    <div className="climb-roof" />
                  </div>
                  <span className="climb-label" style={{ top: -FLOOR }}>
                    {floor}
                  </span>
                </div>
              ))}
            </div>
            {name && (
              <div className="climb-solid" style={{ transform: "translateY(var(--h))" }}>
                <span className="climb-plate climb-named shadow-md">
                  <span className="block text-lg leading-6 font-semibold">–</span>
                  <span className="block truncate text-xs leading-4 font-medium">{name}</span>
                </span>
              </div>
            )}
          </div>
        )}
        {board.people.slice(near.first, near.first + near.size).map((person, i) => (
          <Tower
            key={person.login}
            keep={keep(person.login)}
            person={person}
            rank={near.first + i + 1}
            // The leaderboard's towers are read from further off, so a plate says one short thing.
            mark={
              !ceiling
                ? undefined
                : person.login === viewer
                  ? "You"
                  : `${board.people.length === 1 ? person.login.slice(0, 1).toUpperCase() : near.first + i + 1}`
            }
            back={shot !== "overview" && on !== person.login}
          />
        ))}
        <div ref={shadow} className="climb-shadow" />
        <div ref={coin} className="climb-solid" style={{ zIndex: 1 }}>
          <div ref={body} data-bot className="climb-bot">
            <BotCoin face={bot.face} label="" size={84} cue={false} state="ready" />
          </div>
        </div>
      </div>
      <canvas ref={sparks} className="pointer-events-none absolute inset-0 size-full" />
    </div>
  )
}

function Walls() {
  return (
    <>
      <div className="climb-wall climb-left" />
      <div className="climb-wall climb-right" />
      <div className="climb-wall climb-front" />
    </>
  )
}

function Day({ keep, label }: { keep: (el: HTMLElement | null) => void; label: string }) {
  return (
    <div ref={keep} className="climb-solid climb-block climb-day">
      <div className="climb-solid" style={{ transform: "scaleY(var(--tall))" }}>
        <Walls />
      </div>
      <div className="climb-solid" style={{ transform: "translateY(var(--h))" }}>
        <div className="climb-roof" />
        <span className="climb-label">{label}</span>
      </div>
    </div>
  )
}

function Tower({
  keep,
  person,
  rank,
  mark,
  back,
}: {
  keep: (el: HTMLElement | null) => void
  person: ClimbBoard["people"][number]
  rank: number
  mark?: string
  back: boolean
}) {
  const total = totalOf(person.parts)
  // Every other model is the ground floor, so a tower's roof is a model that has a name.
  const others = totalOf(person.parts.slice(5))
  const shares = [0, 1, 2, 3, 4, 5].map(
    (i) => `${((others + totalOf(person.parts.slice(0, i))) / (total || 1)) * 100}%`,
  )
  const top = person.parts.slice(0, 5).reduce((last, n, i) => (n > 0 ? i : last), -1)
  const style = Object.fromEntries(shares.map((share, i) => [`--p${i}`, share]))
  return (
    <div
      ref={keep}
      data-login={person.login}
      data-back={back || undefined}
      className="climb-solid climb-tower"
      style={{ "--roof": top < 0 ? "var(--input)" : `var(--chart-${top + 1})` } as CSSProperties}
    >
      <div
        className="climb-solid climb-walls"
        style={{ ...style, transform: "scaleY(var(--tall))" } as CSSProperties}
      >
        <Walls />
        <div className="climb-wall climb-rear" />
      </div>
      <div className="climb-solid" style={{ transform: "translateY(var(--h))" }}>
        <div className="climb-roof" />
        <span className={cn("climb-plate", !back && "shadow-md")}>
          {mark !== undefined ? (
            <span className="climb-mark">{mark}</span>
          ) : (
            <>
              <span className="flex items-center justify-center gap-1 text-lg leading-6 font-semibold tabular-nums">
                {rank === 1 && <TrophyIcon className="size-4 text-warning-ink" />}
                {rank}
              </span>
              <span className="block truncate text-xs leading-4 font-medium">{person.login}</span>
            </>
          )}
        </span>
      </div>
    </div>
  )
}
