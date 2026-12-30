/**
 * The app's theme tokens as concrete colours for the Dictation Dune canvas: the canvas needs a
 * colour it can paint, not a CSS variable, so the tokens are read off the root and re-read when
 * the mode or theme changes.
 */
import { useEffect, useState } from "react"

export interface DuneTokens {
  color: string
  muted: string
  surface: string
  border: string
  buttonColor: string
  font: string
}

const FALLBACK: DuneTokens = {
  color: "#ededed",
  muted: "#7d7d83",
  surface: "#1e1e1e",
  border: "#292929",
  buttonColor: "#343434",
  font: "ui-sans-serif, system-ui, sans-serif",
}

function read(): DuneTokens {
  if (typeof document === "undefined") return FALLBACK
  const styles = getComputedStyle(document.documentElement)
  const token = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback
  return {
    color: token("--foreground", FALLBACK.color),
    muted: token("--muted-foreground", FALLBACK.muted),
    surface: token("--muted", FALLBACK.surface),
    border: token("--border", FALLBACK.border),
    buttonColor: token("--secondary", FALLBACK.buttonColor),
    font: styles.fontFamily || FALLBACK.font,
  }
}

/** The current theme's Dune colours; redraws when the root's mode or theme changes. */
export function useDuneTokens(): DuneTokens {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return
    const observer = new MutationObserver(() => setTick((n) => n + 1))
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme", "style"],
    })
    return () => observer.disconnect()
  }, [])
  return read()
}
