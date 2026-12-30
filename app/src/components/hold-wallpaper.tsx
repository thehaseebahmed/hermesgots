/**
 * The desktop behind Resize's preview: dunes under a low sun or moon, drawn for Gots, so what shows through a
 * see-through card can be judged against light, dark and detail. Its colours are the theme's own,
 * mixed into the background, so it dims with dark mode.
 */
import { useId } from "react"

const tint = (color: string, share: number, into = "--background") =>
  `color-mix(in oklab, var(${color}) ${share}%, var(${into}))`

export function HoldWallpaper({ className }: { className?: string }) {
  const id = useId()
  return (
    <svg
      aria-hidden
      data-slot="hold-wallpaper"
      className={className}
      viewBox="0 0 640 280"
      preserveAspectRatio="xMidYMax slice"
    >
      <defs>
        <linearGradient id={`${id}sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: tint("--chart-3", 42) }} />
          <stop offset="0.45" style={{ stopColor: tint("--chart-4", 34) }} />
          <stop offset="0.8" style={{ stopColor: tint("--chart-2", 38) }} />
        </linearGradient>
        <linearGradient id={`${id}far`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: tint("--chart-2", 52) }} />
          <stop offset="1" style={{ stopColor: tint("--chart-4", 48) }} />
        </linearGradient>
        <linearGradient id={`${id}mid`} x1="0" y1="0" x2="1" y2="0.6">
          <stop offset="0" style={{ stopColor: tint("--chart-4", 60) }} />
          <stop offset="1" style={{ stopColor: tint("--chart-2", 66) }} />
        </linearGradient>
        <linearGradient id={`${id}near`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: tint("--chart-3", 72) }} />
          <stop offset="1" style={{ stopColor: tint("--chart-4", 74) }} />
        </linearGradient>
      </defs>
      <rect width="640" height="280" fill={`url(#${id}sky)`} />
      {/* A sun by day, a moon in dark mode: the light one of the two in either. */}
      <g className="fill-background dark:fill-foreground">
        <circle cx="456" cy="104" r="62" opacity="0.2" />
        <circle cx="456" cy="104" r="38" opacity="0.75" />
      </g>
      <path
        d="M0 158 C70 128 128 122 196 146 S330 186 404 150 S560 112 640 142 V280 H0Z"
        fill={`url(#${id}far)`}
      />
      <path
        d="M0 206 C84 206 130 158 214 158 C282 158 306 214 392 210 C486 206 540 166 640 178 V280 H0Z"
        fill={`url(#${id}mid)`}
      />
      {/* The shaded side of the middle dune, from its crest. */}
      <path
        d="M214 158 C282 158 306 214 392 210 C330 236 270 236 236 212 C214 196 232 178 214 158Z"
        style={{ fill: tint("--chart-4", 78) }}
        opacity="0.55"
      />
      <path
        d="M0 232 C96 200 178 214 262 238 S446 262 520 230 S612 208 640 212 V280 H0Z"
        fill={`url(#${id}near)`}
      />
      <g fill="none" strokeLinecap="round" style={{ stroke: tint("--chart-2", 40) }} opacity="0.4">
        <path d="M0 246 C96 214 178 228 262 252 S446 276 520 244 S612 222 640 226" />
        <path d="M0 262 C96 230 178 244 262 268" />
        <path d="M470 270 C510 254 580 236 640 242" />
      </g>
    </svg>
  )
}
