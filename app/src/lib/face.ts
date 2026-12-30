/**
 * A bot's face: the coin's shape, colour, eyes and surface (the design canvas's BotCoin). It is
 * synced with the bot in the account's sealed `bots` document as `face`, a field earlier versions
 * of Gots keep without reading, so a face picked here reaches every device. Import-free, so unit
 * tests read it.
 */

export const EYES = ["pill", "dot", "square", "oval", "diamond", "line", "visor"] as const
export type Eyes = (typeof EYES)[number]

export const FINISHES = ["matte", "chalk", "glass", "clay", "metal", "neon"] as const
export type Finish = (typeof FINISHES)[number]

export const LOBES = [0, 5, 6, 7, 8, 9] as const

/** The agent a bot runs on, where its host says: none is Hermes. */
export type AgentRuntime = "claude" | "codex"

/**
 * The outlines no ordinary coin can take: each belongs to one agent, so a Claude or Codex bot reads
 * as one at a glance. The bot's runtime gives it, never a pick, so it is never saved with the face.
 */
export const AGENT_SHAPES = { claude: "terminal", codex: "dewdrop" } as const
export type AgentShape = (typeof AGENT_SHAPES)[AgentRuntime]

/** The finish an agent's coin starts with; the owner can change it like any other bot's. */
const AGENT_FINISHES: Record<AgentRuntime, Finish> = { claude: "clay", codex: "matte" }

export interface Face {
  /** 0–359, the coin's colour. */
  hue: number
  tone: "solid" | "light"
  /** How many bumps its edge has; 0 is a plain circle. */
  lobes: number
  /** 0–1, how far the bumps are turned. */
  turn: number
  eyes: Eyes
  finish: Finish
  /** An agent's own outline, from the bot's runtime; it replaces `lobes` and is never saved. */
  shape?: AgentShape
}

/** The agent's outline for a runtime, or none for a Hermes bot. */
export function agentShape(runtime: unknown): AgentShape | undefined {
  return runtime === "claude" || runtime === "codex" ? AGENT_SHAPES[runtime] : undefined
}

/** A new face for a bot on a runtime: an agent's coin starts in that agent's finish. */
export function agentStart(face: Face, runtime: unknown): Face {
  return runtime === "claude" || runtime === "codex"
    ? { ...face, finish: AGENT_FINISHES[runtime] }
    : face
}

/** The face as it is saved: its runtime's outline is drawn, not kept. */
export function savedFace(face: Face): Face {
  const { shape: _shape, ...saved } = face
  return saved
}

/** A ready face without its palette name, so only face fields are ever saved. */
export function readyFace(i: number): Face {
  const { name: _name, ...face } = READY_FACES[i]
  return face
}

/** The ten ready faces setup offers, in their order on the canvas. */
export const READY_FACES: readonly (Face & { name: string })[] = [
  { name: "Ember", hue: 25, eyes: "square", finish: "chalk", lobes: 6, tone: "solid", turn: 0.1 },
  { name: "Copper", hue: 45, eyes: "pill", finish: "metal", lobes: 9, tone: "solid", turn: 0.4 },
  { name: "Marigold", hue: 70, eyes: "oval", finish: "clay", lobes: 8, tone: "light", turn: 0.2 },
  { name: "Pickle", hue: 130, eyes: "line", finish: "neon", lobes: 5, tone: "solid", turn: 0.6 },
  { name: "Pine", hue: 150, eyes: "pill", finish: "matte", lobes: 7, tone: "solid", turn: 0.1 },
  { name: "Lagoon", hue: 180, eyes: "square", finish: "glass", lobes: 0, tone: "solid", turn: 0 },
  { name: "Sky", hue: 210, eyes: "dot", finish: "chalk", lobes: 9, tone: "light", turn: 0.3 },
  { name: "Cobalt", hue: 240, eyes: "visor", finish: "metal", lobes: 6, tone: "solid", turn: 0.7 },
  { name: "Plum", hue: 290, eyes: "diamond", finish: "clay", lobes: 5, tone: "solid", turn: 0.5 },
  { name: "Blush", hue: 330, eyes: "dot", finish: "glass", lobes: 8, tone: "solid", turn: 0.2 },
]

/** Stable unsigned hash for choosing the first candidate of an id-derived face. */
export function hashId(id: string): number {
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return hash
}

/** The face a bot wears until one is picked, chosen from its id so it stays put on every device. */
export function defaultFace(id: string): Face {
  return readyFace(hashId(id) % READY_FACES.length)
}

/**
 * A synced value read field by field, so a record from another build can never draw a broken coin.
 * A Claude or Codex bot's runtime gives it its agent's outline: a saved record can never claim one.
 */
export function faceOf(value: unknown, id: string, runtime?: unknown): Face {
  const shape = agentShape(runtime)
  const read = readFace(value, id, runtime)
  return shape ? { ...read, shape } : read
}

function readFace(value: unknown, id: string, runtime: unknown): Face {
  const fallback = agentStart(defaultFace(id), runtime)
  if (!value || typeof value !== "object") return fallback
  const v = value as Record<string, unknown>
  const num = (x: unknown, min: number, max: number) =>
    typeof x === "number" && Number.isFinite(x) && x >= min && x <= max ? x : undefined
  return {
    hue: num(v.hue, 0, 359) ?? fallback.hue,
    tone: v.tone === "light" || v.tone === "solid" ? v.tone : fallback.tone,
    lobes: (LOBES as readonly number[]).includes(v.lobes as number)
      ? (v.lobes as number)
      : fallback.lobes,
    turn: num(v.turn, 0, 1) ?? fallback.turn,
    eyes: (EYES as readonly string[]).includes(v.eyes as string) ? (v.eyes as Eyes) : fallback.eyes,
    finish: (FINISHES as readonly string[]).includes(v.finish as string)
      ? (v.finish as Finish)
      : fallback.finish,
  }
}

export function sameFace(a: Face, b: Face) {
  return (
    a.hue === b.hue &&
    a.tone === b.tone &&
    a.lobes === b.lobes &&
    a.turn === b.turn &&
    a.eyes === b.eyes &&
    a.finish === b.finish &&
    a.shape === b.shape
  )
}
