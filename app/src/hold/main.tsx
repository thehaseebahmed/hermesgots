/**
 * The Mac app's hold-to-dictate overlay, a page of its own in a window that never takes focus
 * (`src-tauri/src/dictation.rs`). It loads none of the app: the theme, the overlay and what a take
 * needs to be heard, logged and pasted.
 */
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "@/index.css"
import { HoldOverlay } from "@/hold/hold-overlay"
import { readLocal } from "@/lib/local"
import { applyStoredTheme } from "@/lib/theme"

/** The light or dark mode and the theme the app was left in, read from the store the main window writes. */
function applyLook() {
  let mode = readLocal("theme")
  if (mode !== "light" && mode !== "dark") {
    mode = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
  }
  const root = document.documentElement
  root.classList.remove("light", "dark")
  root.classList.add(mode)
  root.style.colorScheme = mode
  applyStoredTheme()
}

applyLook()
// The main window may change either while this one waits hidden: read both again before each take.
window.addEventListener("storage", applyLook)

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <HoldOverlay beforeTake={applyLook} />
  </StrictMode>,
)
