/** The shared drawn palette: allocation and rendering must resolve a hue identically. */
import { CATPPUCCIN, type Swatch } from "./catppuccin.ts"

/** The Coin maker's twelve colours, by the names its radios read out. */
export const HUES: { name: string; hue: number }[] = [
  { name: "Green", hue: 150 },
  { name: "Purple", hue: 288 },
  { name: "Red", hue: 0 },
  { name: "Teal", hue: 178 },
  { name: "Olive", hue: 80 },
  { name: "Leaf", hue: 120 },
  { name: "Amber", hue: 50 },
  { name: "Sky", hue: 205 },
  { name: "Pink", hue: 338 },
  { name: "Plum", hue: 312 },
  { name: "Indigo", hue: 262 },
  { name: "Blue", hue: 235 },
]

/** Leaf sits between Catppuccin's green and yellow, so it is the one mixed swatch (four fifths Green). */
const LEAF: Record<"latte" | "mocha", Swatch> = {
  latte: { name: "Leaf", hex: "#789d29", l: 0.6454, c: 0.146, h: 125.68 },
  mocha: { name: "Leaf", hex: "#bbe3a4", l: 0.8708, c: 0.0941, h: 134.55 },
}

/** The catppuccin accents a bot can wear, plus Leaf. */
function accentsOf(flavour: "latte" | "mocha") {
  const p = CATPPUCCIN[flavour]
  return {
    rosewater: p.rosewater,
    flamingo: p.flamingo,
    pink: p.pink,
    mauve: p.mauve,
    red: p.red,
    maroon: p.maroon,
    peach: p.peach,
    yellow: p.yellow,
    green: p.green,
    teal: p.teal,
    sky: p.sky,
    sapphire: p.sapphire,
    blue: p.blue,
    lavender: p.lavender,
    leaf: LEAF[flavour],
  } as const
}

export const ACCENTS = { latte: accentsOf("latte"), mocha: accentsOf("mocha") } as const

export type AccentName = keyof typeof ACCENTS.latte

/** Each fixed hue our faces use, mapped to the Catppuccin accent it wears. */
const HUE_ACCENT: Record<number, AccentName> = {
  0: "red",
  25: "red",
  45: "peach",
  50: "peach",
  70: "yellow",
  80: "yellow",
  120: "leaf",
  130: "leaf",
  150: "green",
  178: "teal",
  180: "teal",
  205: "sky",
  210: "sky",
  235: "sapphire",
  240: "blue",
  262: "blue",
  288: "mauve",
  290: "mauve",
  312: "lavender",
  330: "pink",
  338: "pink",
}

const ACCENT_NAMES = Object.keys(ACCENTS.latte) as AccentName[]

/** The nearest accent by OKLCH hue, for a face or project with a hue of its own. */
function nearestAccent(hue: number): AccentName {
  let best: AccentName = "green"
  let bestDistance = 361
  for (const name of ACCENT_NAMES) {
    const turn = ACCENTS.latte[name].h
    const straight = Math.abs(hue - turn) % 360
    const distance = straight > 180 ? 360 - straight : straight
    if (distance < bestDistance) {
      bestDistance = distance
      best = name
    }
  }
  return best
}

/** The accent a hue wears: a listed hue's own, or the nearest one on the palette. */
export function accentKeyFor(hue: number): AccentName {
  const normalized = ((Math.round(hue) % 360) + 360) % 360
  return HUE_ACCENT[normalized] ?? nearestAccent(normalized)
}

/** That accent's swatch in the given mode: Latte in the light, Mocha in the dark. */
export function accentForHue(hue: number, dark = false): Swatch {
  return ACCENTS[dark ? "mocha" : "latte"][accentKeyFor(hue)]
}
