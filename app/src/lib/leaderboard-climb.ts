/**
 * The world the leaderboard invitation is climbed in, with no DOM: where each tower stands, how tall
 * it is, how the bot hops between them, how the camera follows, and the line a private thing can't
 * cross. `climb-stage.tsx` and `climb-pile.tsx` draw what these say. Lengths are CSS pixels, y is up.
 */

export type ClimbPeriod = "today" | "week" | "month"

/** One period of the public board: its most used models, and each person's tokens by them. */
export interface ClimbBoard {
  models: string[]
  /** Most tokens first. `parts` follows `models`, and a last part past them is every other model. */
  people: { login: string; parts: number[] }[]
}

/** A tower's side, and the distance from one tower's middle to the next. */
export const SIDE = 92
export const PITCH = 118
/** The leader's tower; everyone else's is in proportion to it. */
export const TALLEST = 760
/** One floor of the reader's own tower, and so one day's step up to it. */
export const FLOOR = 34
/** The shortest a person's tower gets, so the smallest can still be seen and tapped. */
const LEAST = 24

export const DAYS = ["day1", "day2", "day3"] as const
export const YOU = "you"

export const totalOf = (parts: number[]) => parts.reduce((sum, n) => sum + n, 0)

/** The top of the scale these boards share: their tallest tower, rounded up to 5,000 tokens. */
export function tokenCeiling(...boards: ClimbBoard[]): number {
  const step = 5_000
  const totals = boards.flatMap((board) => board.people.map((person) => totalOf(person.parts)))
  return Math.max(step, Math.ceil(Math.max(0, ...totals) / step) * step)
}

/** The most towers drawn at once on the leaderboard: what a phone can show and a finger can tap. */
export const SHOWN = 7
/** The distance between two towers of the leaderboard, wider than the climb's. */
export const BOARD_PITCH = PITCH * 1.25

/** The people drawn around the one at `index`: where they start, and how many there are. */
export function shownAround(count: number, index: number) {
  const size = Math.min(SHOWN, count)
  const first = Math.max(0, Math.min(count - size, index - Math.floor(size / 2)))
  return { first, size }
}

/**
 * How tall the ceiling stands with this many towers drawn. A short row is a short chart, so the camera
 * comes closer and one person's tower is a thing to look at rather than a pole.
 */
export const ceilingHeight = (shown: number) => Math.min(TALLEST, 270 + shown * 80)

/** The leaderboard's own plots, its leader furthest right, under a scale that tops out at `ceiling`. */
export function boardPlots(board: ClimbBoard, ceiling: number): Plot[] {
  const tall = ceilingHeight(Math.min(SHOWN, board.people.length))
  return board.people.map((person, i) => ({
    key: person.login,
    x: -i * BOARD_PITCH,
    h: Math.max(LEAST, (tall * totalOf(person.parts)) / ceiling),
  }))
}

export interface Plot {
  key: string
  x: number
  h: number
}

/** The staircase, the reader's place as its next step, then the board from its last row to its first. */
export function plotsOf(board: ClimbBoard): Plot[] {
  const most = Math.max(1, ...board.people.map((p) => totalOf(p.parts)))
  const last = board.people.length
  return [
    ...DAYS.map((key, i) => ({ key, x: i * PITCH, h: (i + 1) * FLOOR })),
    { key: YOU, x: DAYS.length * PITCH, h: (DAYS.length + 1) * FLOOR },
    ...board.people.map((person, i) => ({
      key: person.login,
      x: (DAYS.length + last - i) * PITCH,
      h: Math.max(LEAST, (TALLEST * totalOf(person.parts)) / most),
    })),
  ]
}

/** Round token counts to draw height lines at, at most five of them, with each one's height. */
export function heightLines(most: number): { tokens: number; h: number }[] {
  if (most <= 0) return []
  const rough = most / 5
  const unit = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((n) => n * unit).find((n) => n >= rough) ?? 10 * unit
  return Array.from({ length: Math.floor(most / step) }, (_, i) => {
    const tokens = (i + 1) * step
    return { tokens, h: (TALLEST * tokens) / most }
  })
}

export interface Spring {
  at: number
  to: number
  v: number
  k: number
  c: number
}

export const spring = (at: number, k: number, c: number): Spring => ({ at, to: at, v: 0, k, c })

export function pull(s: Spring, dt: number) {
  s.v += ((s.to - s.at) * s.k - s.v * s.c) * dt
  s.at += s.v * dt
}

const snap = (s: Spring) => {
  s.at = s.to
  s.v = 0
}

const resting = (s: Spring, near = 0.05) => Math.abs(s.to - s.at) < near && Math.abs(s.v) < near

/** The height of a throw from `from` to `to` over its peak, `t` of the way through its time. */
export function arc(from: number, to: number, peak: number, t: number) {
  const up = Math.sqrt(Math.max(0, peak - from))
  const down = Math.sqrt(Math.max(0, peak - to))
  const whole = up + down
  return whole === 0 ? to : peak - (whole * t - up) ** 2
}

interface Tower {
  x: Spring
  h: Spring
  /** How far a landing pushed it down. */
  dip: Spring
  /** Seconds before it starts to rise. */
  wait: number
}

interface Hop {
  x: number
  y: number
  peak: number
  t: number
  seconds: number
  turns: number
}

export interface Camera {
  x: number
  y: number
  /** How far back it stands. */
  z: number
  turn: number
  tip: number
}

const STEP = 1 / 120

/** Everything that moves, stepped by the clock. `step` answers whether anything still does. */
export class Climb {
  towers = new Map<string, Tower>()
  cam = {
    x: spring(0, 62, 15),
    y: spring(0, 62, 15),
    z: spring(0, 46, 13),
    turn: spring(0, 60, 14),
    tip: spring(0, 60, 14),
  }
  bot = {
    on: DAYS[0] as string,
    x: 0,
    y: 0,
    spin: 0,
    /** Tall over one, flat under it. */
    stretch: spring(1, 420, 17),
    hop: undefined as Hop | undefined,
  }
  /** How far round a lone tower has been turned, in degrees. The scale behind it stays put. */
  facing = spring(0, 110, 17)
  private onLand?: (key: string, turns: number) => void
  private left = 0

  /** Sends every tower to its plot. A tower not seen before rises from the ground on its plot. */
  place(plots: Plot[], wait: (key: string, index: number) => number = () => 0) {
    const keep = new Set(plots.map((p) => p.key))
    for (const key of this.towers.keys()) if (!keep.has(key)) this.towers.delete(key)
    plots.forEach((plot, i) => {
      let tower = this.towers.get(plot.key)
      if (!tower) {
        tower = {
          x: spring(plot.x, 90, 15),
          h: spring(0, 90, 13),
          dip: spring(0, 300, 16),
          wait: 0,
        }
        this.towers.set(plot.key, tower)
      }
      tower.x.to = plot.x
      if (tower.h.to !== plot.h) tower.wait = wait(plot.key, i)
      tower.h.to = plot.h
    })
  }

  top(key: string) {
    const tower = this.towers.get(key)
    return tower ? { x: tower.x.at, y: tower.h.at - tower.dip.at } : { x: 0, y: 0 }
  }

  /** Hops to a tower from wherever the bot is, in the air included. `high` adds to the peak. */
  hop(key: string, { high = 0, turns = 0 }: { high?: number; turns?: number } = {}) {
    const tower = this.towers.get(key)
    if (!tower) return
    const { bot } = this
    const far = Math.abs(tower.x.to - bot.x) / PITCH
    bot.on = key
    bot.hop = {
      x: bot.x,
      y: bot.y,
      peak: Math.max(bot.y, tower.h.to) + 46 + Math.min(far, 5) * 20 + high,
      t: 0,
      seconds: 0.42 + Math.min(far, 6) * 0.07 + high / 900,
      turns: turns || (far > 1.6 ? 1 : 0),
    }
    bot.stretch.v += 3.2
  }

  look(to: Partial<Camera>) {
    for (const key of Object.keys(to) as (keyof Camera)[]) this.cam[key].to = to[key]!
  }

  /** Told each landing: the tower, and how many turns the hop made. */
  listen(onLand?: (key: string, turns: number) => void) {
    this.onLand = onLand
  }

  /** Stands the bot on a tower, or `above` the ground to fall to one. */
  stand(key: string, above = 0) {
    this.bot.on = key
    this.bot.y = above
  }

  /** Turns a lone tower to `to` degrees, from `from` when it isn't already on its way. */
  face(to: number, from = this.facing.at) {
    this.facing.at = from
    this.facing.to = to
  }

  /** Puts the camera where it is going, `nearer` than that by so much to draw back from. */
  open(nearer = 0) {
    for (const s of Object.values(this.cam)) snap(s)
    this.cam.z.at -= nearer
  }

  /** Puts everything where it is going, for reduced motion and for a story that starts midway. */
  settle() {
    for (const tower of this.towers.values()) {
      tower.wait = 0
      snap(tower.x)
      snap(tower.h)
      snap(tower.dip)
    }
    for (const s of Object.values(this.cam)) snap(s)
    snap(this.facing)
    snap(this.bot.stretch)
    this.bot.hop = undefined
    this.bot.spin = 0
    Object.assign(this.bot, this.top(this.bot.on))
  }

  step(seconds: number): boolean {
    this.left += Math.min(seconds, 0.05)
    while (this.left >= STEP) {
      this.left -= STEP
      this.tick(STEP)
    }
    return !this.still()
  }

  private tick(dt: number) {
    for (const tower of this.towers.values()) {
      if (tower.wait > 0) tower.wait -= dt
      else pull(tower.h, dt)
      pull(tower.x, dt)
      pull(tower.dip, dt)
    }
    for (const s of Object.values(this.cam)) pull(s, dt)
    pull(this.facing, dt)
    const { bot } = this
    pull(bot.stretch, dt)
    const under = this.top(bot.on)
    const { hop } = bot
    if (!hop) {
      bot.x = under.x
      bot.y = under.y
      return
    }
    hop.t = Math.min(1, hop.t + dt / hop.seconds)
    bot.x = hop.x + (under.x - hop.x) * hop.t
    // A tower can rise past the peak while the bot is in the air.
    bot.y = arc(hop.y, under.y, Math.max(hop.peak, under.y), hop.t)
    bot.spin = hop.turns * 360 * (hop.t * hop.t * (3 - 2 * hop.t))
    if (hop.t < 1) return
    bot.hop = undefined
    bot.spin = 0
    bot.stretch.v -= 7
    this.press(bot.on, 190)
    this.onLand?.(bot.on, hop.turns)
  }

  /** Pushes a tower down a little, as a landing or a floor sliding in does. */
  press(key: string, by: number) {
    const tower = this.towers.get(key)
    if (tower) tower.dip.v += by
  }

  private still() {
    if (this.bot.hop || !resting(this.bot.stretch, 0.002) || !resting(this.facing)) return false
    for (const s of Object.values(this.cam)) if (!resting(s)) return false
    for (const t of this.towers.values())
      if (t.wait > 0 || !resting(t.x) || !resting(t.h) || !resting(t.dip)) return false
    return true
  }
}

/** A thing in the pile: its box from the pile's top left corner, y down, and how fast it goes. */
export interface Chip {
  x: number
  y: number
  w: number
  h: number
  vx: number
  vy: number
  held?: boolean
}

const GRAVITY = 2400
const GAP = 4

/**
 * One moment of the pile. The floor and the sides stop a chip; the line along the top gives up to
 * `give` pixels and throws it back. Answers where the line was hit, and how hard.
 */
export function stepPile(
  chips: Chip[],
  box: { w: number; h: number; give: number },
  dt: number,
): { x: number; speed: number } | undefined {
  let hit: { x: number; speed: number } | undefined
  for (const chip of chips) {
    if (chip.held) continue
    chip.vy += GRAVITY * dt
    chip.x += chip.vx * dt
    chip.y += chip.vy * dt
    if (chip.y >= 0) continue
    if (-chip.vy > (hit?.speed ?? 60)) hit = { x: chip.x + chip.w / 2, speed: -chip.vy }
    // The line pushes back harder the further it is stretched.
    chip.vy += -chip.y * 900 * dt
  }
  for (let pass = 0; pass < 6; pass += 1) {
    for (let i = 0; i < chips.length; i += 1)
      for (let j = i + 1; j < chips.length; j += 1) part(chips[i], chips[j])
    for (const chip of chips) contain(chip, box)
  }
  return hit
}

function part(a: Chip, b: Chip) {
  const dx = a.x + a.w / 2 - (b.x + b.w / 2)
  const dy = a.y + a.h / 2 - (b.y + b.h / 2)
  const overX = (a.w + b.w) / 2 + GAP - Math.abs(dx)
  const overY = (a.h + b.h) / 2 + GAP - Math.abs(dy)
  if (overX <= 0 || overY <= 0) return
  const shareA = a.held ? 0 : b.held ? 1 : 0.5
  const shareB = b.held ? 0 : 1 - shareA
  const [axis, speed, over, way] =
    overX < overY
      ? (["x", "vx", overX, dx < 0 ? -1 : 1] as const)
      : (["y", "vy", overY, dy < 0 ? -1 : 1] as const)
  a[axis] += way * over * shareA
  b[axis] -= way * over * shareB
  // Chips that rest on one another rub, so a pile settles rather than sliding.
  if (axis === "y") {
    const rub = (a.vx - b.vx) * 0.02
    a.vx -= rub
    b.vx += rub
  }
  const closing = (a[speed] - b[speed]) * way
  if (closing >= 0) return
  a[speed] -= closing * shareA * 1.2 * way
  b[speed] += closing * shareB * 1.2 * way
}

function contain(chip: Chip, box: { w: number; h: number; give: number }) {
  const right = Math.max(0, box.w - chip.w)
  if (chip.x < 0 || chip.x > right) {
    chip.x = Math.min(Math.max(chip.x, 0), right)
    chip.vx *= -0.5
  }
  const floor = box.h - chip.h
  if (chip.y > floor) {
    chip.y = floor
    chip.vy = chip.vy > 90 ? chip.vy * -0.32 : 0
    chip.vx *= 0.985
  }
  if (chip.y < -box.give) {
    chip.y = -box.give
    chip.vy = Math.abs(chip.vy) * 0.6
  }
}
