import { useId, useMemo } from "react"
import { useTheme } from "next-themes"

import { accentForHue, eyeLineOf, outlineOf, TERMINAL_BAR, TERMINAL_DOTS } from "@/components/coin"
import { CATPPUCCIN } from "@/lib/catppuccin"
import type { Face } from "@/lib/face"

/**
 * A bot's coin, drawn from its face (`lib/face.ts`) as the design canvas's BotCoin draws it: a
 * lobed edge (or an agent's own outline), two eyes (or one visor), a surface, and a pose for what
 * the bot is doing. The motion
 * lives in `index.css` under `.bc` and stops for reduced motion.
 */

const COIN_STATES = [
  "ready",
  "thinking",
  "writing",
  "tool",
  "working",
  "needs",
  "done",
  "failed",
  "listening",
  "offline",
  "resting",
] as const
export type CoinState = (typeof COIN_STATES)[number]

const WORDS: Record<CoinState, string> = {
  ready: "ready",
  thinking: "thinking",
  writing: "writing",
  tool: "using a tool",
  working: "working",
  needs: "needs you",
  done: "done",
  failed: "stopped",
  listening: "listening",
  offline: "offline",
  resting: "resting",
}

/** Eye shapes on the 48 box: width, height, corner, rotation. */
const SHAPES: Record<Face["eyes"], [number, number, number, number]> = {
  pill: [3.6, 7.2, 1.8, 0],
  dot: [4.6, 4.6, 2.3, 0],
  square: [5, 5, 1.1, 0],
  oval: [6.6, 4.2, 2.1, 0],
  diamond: [4.6, 4.6, 0.9, 45],
  line: [6.4, 1.9, 0.95, 0],
  visor: [15.6, 4, 2, 0],
}

/** Each state's pose: eye width and height scale, where they look, and a cut (1 smile, -1 droop). */
const POSE: Record<CoinState, [number, number, number, number]> = {
  ready: [1, 1, 0, 0],
  thinking: [1, 1, -1.8, 0],
  writing: [1, 0.9, 1.4, 0],
  tool: [1.05, 0.5, 0, 0],
  working: [1, 1, 0, 0],
  needs: [1.18, 1.18, 0, 0],
  done: [1.12, 1.12, -0.6, 1],
  failed: [1.05, 1.05, 1.4, -1],
  listening: [1.1, 1.1, 0.6, 0],
  offline: [1.05, 0, 0.6, 0],
  resting: [1.05, 0, 0.6, 0],
}

const r2 = (v: number) => Math.round(v * 100) / 100

function colours(h: number, dark: boolean, grey: boolean) {
  if (grey)
    return dark
      ? {
          main: CATPPUCCIN.mocha.overlay1.hex,
          pale: CATPPUCCIN.mocha.surface0.hex,
          deep: CATPPUCCIN.mocha.subtext1.hex,
          white: CATPPUCCIN.mocha.text.hex,
        }
      : {
          main: CATPPUCCIN.latte.overlay1.hex,
          pale: CATPPUCCIN.latte.mantle.hex,
          deep: CATPPUCCIN.latte.subtext1.hex,
          white: CATPPUCCIN.latte.base.hex,
        }
  const a = accentForHue(h, dark)
  const C = a.c
  const H = a.h
  return {
    main: a.hex,
    pale: dark
      ? `oklch(0.33 ${(C * 0.4).toFixed(3)} ${H})`
      : `oklch(0.92 ${(C * 0.32).toFixed(3)} ${H})`,
    deep: dark
      ? `oklch(0.86 ${(C * 0.6).toFixed(3)} ${H})`
      : `oklch(0.36 ${(C * 0.9).toFixed(3)} ${H})`,
    white: `oklch(0.99 0.01 ${H})`,
  }
}

interface Eye {
  cx: number
  cy: number
  x: number
  y: number
  w: number
  h: number
  r: number
  t?: string
  cut: boolean
  ct: string
  cw: number
  cx0: number
}

function eye(face: Face, state: CoinState, cx: number, cy: number): Eye {
  const [bw, bh, br, rot] = SHAPES[face.eyes] ?? SHAPES.pill
  const [fw, fh, dy, cut0] = POSE[state]
  const cut = face.eyes === "visor" ? 0 : cut0
  const ey = cy + dy
  const w = bw * fw
  const h = rot ? bh * fw : Math.max(1.3, bh * fh)
  const r = Math.min(br * fw, h / 2)
  const t = rot
    ? `translate(${r2(cx)} ${r2(ey)}) scale(1 ${r2(Math.max(0.28, fh))}) rotate(${rot}) translate(${r2(-cx)} ${r2(-ey)})`
    : undefined
  const off = cut * h * (rot ? 0.75 : 0.52)
  return {
    cx: r2(cx),
    cy: r2(ey),
    x: r2(cx - w / 2),
    y: r2(ey - h / 2),
    w: r2(w),
    h: r2(h),
    r: r2(r),
    t,
    cut: Boolean(cut),
    ct: `translate(0 ${r2(off)})${t ? ` ${t}` : ""}`,
    cw: r2(w + 1.2),
    cx0: r2(cx - w / 2 - 0.6),
  }
}

export interface BotCoinProps {
  face: Face
  /** The bot's name, which the coin's label starts with. Empty where the words beside it name it. */
  label: string
  state?: CoinState
  size?: number
  /** Holds every motion, for a coin that sits in a list or a picker. */
  still?: boolean
  /**
   * Draws the state's ring or arc round the coin; off when the surface draws that cue on its own
   * ring, or another face on screen carries it.
   */
  cue?: boolean
  /** Draws the coin for a dark surface in either colour mode, as the design canvas's `dark` asks. */
  dark?: boolean
  className?: string
}

export function BotCoin({
  face,
  label,
  state = "ready",
  size = 48,
  still = false,
  cue = true,
  dark: darkSurface,
  className,
}: BotCoinProps) {
  const { resolvedTheme } = useTheme()
  const dark = darkSurface ?? resolvedTheme === "dark"
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "")
  const d = useMemo(
    () => outlineOf({ lobes: face.lobes, turn: face.turn, shape: face.shape }),
    [face.lobes, face.turn, face.shape],
  )

  const { hue, finish } = face
  const grey = state === "offline"
  const col = colours(hue, dark, grey)
  const light = face.tone === "light"
  // Chalk grain and clay shade need room to read: under 28px they draw plain.
  const fine = size >= 28
  const accent = accentForHue(hue, dark)
  const C = accent.c
  const H = accent.h
  const neonFill = grey
    ? dark
      ? "oklch(0.25 0 0)"
      : "oklch(0.35 0 0)"
    : `oklch(${dark ? 0.2 : 0.26} ${(C * 0.35).toFixed(3)} ${H})`
  const neonInk = grey ? col.pale : `oklch(0.9 ${(C * 0.7).toFixed(3)} ${H})`
  const glassFill = grey
    ? col.pale
    : dark
      ? `oklch(${light ? 0.3 : 0.38} ${(C * 0.6).toFixed(3)} ${H})`
      : `oklch(${light ? 0.94 : 0.88} ${(C * (light ? 0.3 : 0.5)).toFixed(3)} ${H})`
  const fill =
    finish === "glass" ? glassFill : finish === "neon" ? neonFill : light ? col.pale : col.main
  const edge =
    finish === "glass" || (light && finish !== "neon" && finish !== "chalk") ? col.main : "none"
  const ink =
    finish === "glass"
      ? dark
        ? col.white
        : col.deep
      : finish === "neon"
        ? neonInk
        : light
          ? col.deep
          : col.white
  const grain = light ? col.main : col.white
  const single = face.eyes === "visor"
  const line = eyeLineOf(face)
  const eyes = single
    ? [eye(face, state, 24, line)]
    : [eye(face, state, 18.8, line), eye(face, state, 29.2, line)]
  const working =
    state === "thinking" || state === "writing" || state === "tool" || state === "working"
  const id = (name: string) => `${uid}-${name}`

  return (
    <svg
      className={["bc", `bc-${state}`, still && "bc-still", className].filter(Boolean).join(" ")}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role={label ? "img" : undefined}
      aria-label={label ? `${label}, ${WORDS[state]}` : undefined}
      aria-hidden={label ? undefined : true}
      style={{ overflow: "visible", flexShrink: 0 }}
    >
      <defs>
        {finish === "metal" && (
          <linearGradient id={id("metal")} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.5" />
            <stop offset="0.3" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.48" stopColor="#000" stopOpacity="0.2" />
            <stop offset="0.6" stopColor="#fff" stopOpacity="0.38" />
            <stop offset="0.82" stopColor="#000" stopOpacity="0.12" />
            <stop offset="1" stopColor="#fff" stopOpacity="0.22" />
          </linearGradient>
        )}
        {finish === "chalk" && fine && (
          <>
            <filter id={id("grain")} x="0" y="0" width="100%" height="100%">
              <feTurbulence
                type="fractalNoise"
                baseFrequency="1.7"
                numOctaves={1}
                seed={5}
                result="n"
              />
              <feColorMatrix
                in="n"
                type="matrix"
                values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -2.6 1.55"
                result="dots"
              />
              <feComposite in="SourceGraphic" in2="dots" operator="in" result="g" />
              <feComposite in="g" in2="SourceAlpha" operator="in" />
            </filter>
            <filter id={id("rough")} x="-15%" y="-15%" width="130%" height="130%">
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.9"
                numOctaves={2}
                seed={11}
                result="n"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="n"
                scale="1.6"
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
          </>
        )}
        {finish === "neon" && (
          <filter id={id("glow")} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="1.3" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        )}
        {finish === "clay" && fine && (
          <filter id={id("clay")} x="-10%" y="-10%" width="120%" height="120%">
            <feGaussianBlur in="SourceAlpha" stdDeviation="1.7" result="b" />
            <feOffset in="b" dx="-1.4" dy="-2" result="up" />
            <feComposite in="SourceAlpha" in2="up" operator="out" result="lo" />
            <feFlood floodColor="#000" floodOpacity="0.24" />
            <feComposite in2="lo" operator="in" result="shadow" />
            <feOffset in="b" dx="1.2" dy="1.6" result="dn" />
            <feComposite in="SourceAlpha" in2="dn" operator="out" result="hi" />
            <feFlood floodColor="#fff" floodOpacity="0.4" />
            <feComposite in2="hi" operator="in" result="lit" />
            <feMerge>
              <feMergeNode in="shadow" />
              <feMergeNode in="lit" />
            </feMerge>
          </filter>
        )}
      </defs>
      {cue && (state === "needs" || state === "failed") && (
        <circle
          className="bc-o bc-ring"
          cx="24"
          cy="24"
          r="22.6"
          fill="none"
          stroke={state === "failed" ? "var(--destructive)" : "var(--info)"}
          strokeWidth="2"
        />
      )}
      {cue && working && (
        <g className="bc-o bc-arc">
          <circle
            cx="24"
            cy="24"
            r="22.6"
            fill="none"
            stroke={dark ? col.deep : col.main}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeDasharray="30 112"
            transform="rotate(-90 24 24)"
          />
        </g>
      )}
      <g
        className="bc-o bc-body"
        style={state === "failed" ? { transform: "rotate(-7deg)" } : undefined}
      >
        <path d={d} fill={fill} stroke={edge} strokeWidth="1.5" />
        {finish === "chalk" && (
          <g>
            <path
              d={d}
              fill={grain}
              fillOpacity="0.38"
              filter={fine ? `url(#${id("grain")})` : undefined}
            />
            <path
              d={d}
              fill="none"
              stroke={grain}
              strokeOpacity="0.85"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeDasharray="6 1.4 3.5 1 8 1.6"
              filter={fine ? `url(#${id("rough")})` : undefined}
              transform="translate(24 24) scale(0.9) translate(-24 -24)"
            />
          </g>
        )}
        {finish === "neon" && (
          <path
            d={d}
            fill="none"
            stroke={grey ? col.main : `oklch(${dark ? 0.78 : 0.68} ${C} ${H})`}
            strokeWidth="1.7"
            filter={`url(#${id("glow")})`}
          />
        )}
        {finish === "clay" && fine && <path d={d} fill="#000" filter={`url(#${id("clay")})`} />}
        {face.shape === "terminal" && (
          <g>
            <path d={TERMINAL_BAR} fill="#000" fillOpacity="0.2" />
            {TERMINAL_DOTS.map((cx) => (
              <circle key={cx} cx={cx} cy="13" r="1.2" fill={ink} fillOpacity="0.8" />
            ))}
          </g>
        )}
        <g className="bc-look">
          {eyes.map((e, i) => (
            <g key={i} className="bc-lid" style={{ transformOrigin: `${e.cx}px ${e.cy}px` }}>
              <rect x={e.x} y={e.y} width={e.w} height={e.h} rx={e.r} transform={e.t} fill={ink} />
              {e.cut && (
                <rect
                  x={e.cx0}
                  y={e.y}
                  width={e.cw}
                  height={e.h}
                  rx={e.r}
                  transform={e.ct}
                  fill={fill}
                />
              )}
            </g>
          ))}
        </g>
        {finish === "glass" && (
          <g>
            <path
              d={d}
              fill="none"
              stroke="#fff"
              strokeOpacity="0.75"
              strokeWidth="0.9"
              transform="translate(24 24) scale(0.86) translate(-24 -24)"
            />
            <path
              d="M12.6 21.2 A11.6 11.6 0 0 1 20.6 12.9"
              fill="none"
              stroke="#fff"
              strokeOpacity="0.9"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <circle cx="23.6" cy="12.2" r="0.95" fill="#fff" fillOpacity="0.9" />
            <ellipse cx="28.5" cy="35.6" rx="6.2" ry="1.7" fill="#fff" fillOpacity="0.4" />
          </g>
        )}
        {finish === "metal" && <path d={d} fill={`url(#${id("metal")})`} />}
      </g>
      {state === "done" && (
        <circle
          cx="39.5"
          cy="39.5"
          r="5"
          fill="var(--info)"
          stroke="var(--background)"
          strokeWidth="2"
        />
      )}
    </svg>
  )
}

/** A navigation mark, not a presence indicator: the bot's own silhouette and eyes in pure monochrome. */
export function StaticBotMark({ face, size = 20 }: { face: Face; size?: number }) {
  const shape = outlineOf(face)
  const line = eyeLineOf(face)
  const eyes =
    face.eyes === "visor"
      ? [eye(face, "ready", 24, line)]
      : [eye(face, "ready", 18.8, line), eye(face, "ready", 29.2, line)]
  return (
    <svg
      data-static-bot-mark
      aria-hidden="true"
      viewBox="5 5 38 38"
      width={size}
      height={size}
      className="shrink-0"
    >
      <path d={shape} className="fill-black dark:fill-white" />
      {eyes.map((e, i) => (
        <rect
          key={i}
          x={e.x}
          y={e.y}
          width={e.w}
          height={e.h}
          rx={e.r}
          transform={e.t}
          className="fill-white dark:fill-black"
        />
      ))}
    </svg>
  )
}
