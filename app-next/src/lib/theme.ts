/**
 * The app's themes, and the device's choice between them. A **theme** is the colour palette the
 * whole app draws with: Catppuccin's Latte and Mocha, or AMOLED's true white and true black with
 * Catppuccin's accents. A **mode** (light, dark or system) stays with next-themes on this device;
 * only the theme choice follows the linked host, as the appearance document `sync.ts` carries.
 *
 * The choice is kept in this device's localStorage for the first paint, as the mode is, and the
 * same record is the one the account sync merges on its clock. `data-theme` on the root element
 * picks the tokens in `index.css`; an old build without a choice reads AMOLED.
 */
import { CATPPUCCIN } from "./catppuccin.ts"
import { readLocal, writeLocal } from "./local.ts"

/** The themes in the order Appearance draws them: alphabetically by label. */
export const THEMES = [
  { value: "amoled", label: "AMOLED" },
  { value: "catppuccin", label: "Catppuccin" },
] as const

export type ThemeName = (typeof THEMES)[number]["value"]

/** The theme a device draws until someone picks another, and an account carries none. */
export const DEFAULT_THEME: ThemeName = "amoled"

export interface ThemeRecord {
  value: ThemeName
  /** This device's clock for the choice, and the clock the account's record merges on. */
  at: number
}

/** The handful of colours a card's miniature app draws with, one set per theme and mode. */
export interface ThemePreview {
  background: string
  card: string
  foreground: string
  muted: string
  mutedForeground: string
  accent: string
  border: string
}

/**
 * The previews under the Appearance cards. Catppuccin's come straight from its palette; AMOLED's
 * are its own light and dark tokens, so a card shows the palette it offers beside the one in use.
 */
export const THEME_PREVIEWS: Record<ThemeName, { light: ThemePreview; dark: ThemePreview }> = {
  catppuccin: {
    light: {
      background: CATPPUCCIN.latte.base.hex,
      card: CATPPUCCIN.latte.base.hex,
      foreground: CATPPUCCIN.latte.text.hex,
      muted: CATPPUCCIN.latte.mantle.hex,
      mutedForeground: CATPPUCCIN.latte.subtext1.hex,
      accent: CATPPUCCIN.latte.green.hex,
      border: CATPPUCCIN.latte.surface0.hex,
    },
    dark: {
      background: CATPPUCCIN.mocha.base.hex,
      card: CATPPUCCIN.mocha.surface0.hex,
      foreground: CATPPUCCIN.mocha.text.hex,
      muted: CATPPUCCIN.mocha.surface1.hex,
      mutedForeground: CATPPUCCIN.mocha.subtext1.hex,
      accent: CATPPUCCIN.mocha.green.hex,
      border: CATPPUCCIN.mocha.surface1.hex,
    },
  },
  amoled: {
    light: {
      background: "#ffffff",
      card: "#ffffff",
      foreground: "#0a0a0a",
      muted: "#f0f0f0",
      mutedForeground: "#525252",
      accent: CATPPUCCIN.latte.green.hex,
      border: "#d7d7d7",
    },
    dark: {
      background: "#000000",
      card: "#0a0a0a",
      foreground: "#fafafa",
      muted: "#161616",
      mutedForeground: "#b7b7b7",
      accent: CATPPUCCIN.mocha.green.hex,
      border: "#1f1f1f",
    },
  },
}

/** The account document this app keeps its theme choice in, apart from today's `settings`. */
export const THEME_DOCUMENT = "appearance"

/** The name of that document's record that holds the theme choice. */
export const THEME_RECORD = "theme"

const KEY = "theme-choice"

export function isThemeName(raw: unknown): raw is ThemeName {
  return THEMES.some((theme) => theme.value === raw)
}

export function themeLabel(value: ThemeName) {
  return (
    THEMES.find((theme) => theme.value === value)?.label ??
    THEMES.find((theme) => theme.value === DEFAULT_THEME)?.label ??
    DEFAULT_THEME
  )
}

/** This device's record: the stored choice, or AMOLED at clock 0 so an account's choice can win. */
export function readThemeRecord(): ThemeRecord {
  try {
    const stored: unknown = JSON.parse(readLocal(KEY) ?? "null")
    if (stored && typeof stored === "object" && isThemeName((stored as ThemeRecord).value)) {
      const at = (stored as ThemeRecord).at
      return {
        value: (stored as ThemeRecord).value,
        at: typeof at === "number" && Number.isFinite(at) && at > 0 ? Math.floor(at) : 0,
      }
    }
  } catch {
    // A mangled value is no stored choice: the default stands.
  }
  return { value: DEFAULT_THEME, at: 0 }
}

function writeThemeRecord(record: ThemeRecord) {
  writeLocal(KEY, JSON.stringify(record))
}

const listeners = new Set<() => void>()

export function subscribeTheme(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function announce() {
  for (const listener of listeners) listener()
}

/** Puts the chosen theme on the root element, where `index.css` reads `data-theme`. */
export function applyTheme(value: ThemeName, notify = true) {
  if (typeof document !== "undefined") document.documentElement.dataset.theme = value
  if (notify) announce()
}

/** Applies the stored choice at startup, before the first paint. */
export function applyStoredTheme() {
  applyTheme(readThemeRecord().value, false)
}

/** The device's theme now. */
export function currentTheme(): ThemeName {
  return readThemeRecord().value
}

/**
 * Picks a theme on this device: applies it at once and moves the record's clock so the next sync
 * carries it to the account. Pressing the theme already in use writes nothing.
 */
export function setThemeChoice(value: ThemeName, now = Date.now()): ThemeRecord {
  const current = readThemeRecord()
  if (current.value === value) {
    applyTheme(value)
    return current
  }
  const next: ThemeRecord = { value, at: Math.max(now, current.at + 1) }
  writeThemeRecord(next)
  applyTheme(value)
  return next
}

/** The theme record as the account's appearance document holds it. */
export function themeDoc(record: ThemeRecord = readThemeRecord()) {
  return { [THEME_RECORD]: { at: record.at, value: record.value } }
}

/**
 * Takes the account's record for this device: a value this build knows replaces the stored choice
 * and is applied at once; an unknown value changes nothing.
 */
export function adoptTheme(entry: { at?: unknown; value?: unknown } | undefined): boolean {
  if (!entry || !isThemeName(entry.value)) return false
  const at =
    typeof entry.at === "number" && Number.isFinite(entry.at) && entry.at > 0
      ? Math.floor(entry.at)
      : 0
  writeThemeRecord({ value: entry.value, at })
  applyTheme(entry.value)
  return true
}

/**
 * A colour the app resolves in `oklch()` as the hex a diagram needs. mermaid's directive sanitiser
 * drops any value that is not a plain colour, and its colour arithmetic reads hex, so a token is read
 * this way where a drawing takes one.
 *
 * A canvas keeps whatever `fillStyle` it already had when the value it is handed is not a colour, so
 * the value is tried from two different starting colours: one that survives both was not a colour, and
 * is answered as it came. Each call has a canvas of its own — nine tokens a diagram — because a kept
 * one would answer the next value from the colour it was left holding. A page with no canvas to ask
 * answers the value as it came too.
 */
export function toHex(color: string) {
  const reader = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
  if (!reader) return color
  const from = (start: string) => {
    reader.fillStyle = start
    reader.fillStyle = color
    return reader.fillStyle
  }
  if (from("#000000") === "#000000" && from("#ffffff") === "#ffffff") return color
  reader.clearRect(0, 0, 1, 1)
  reader.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = reader.getImageData(0, 0, 1, 1).data
  const pairs = a === 255 ? [r, g, b] : [r, g, b, a]
  return `#${pairs.map((n) => n.toString(16).padStart(2, "0")).join("")}`
}

