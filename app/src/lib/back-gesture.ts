/**
 * The visual half of Android's predictive back gesture: as the system reports progress, the
 * frontmost open sheet or drawer follows the finger, and it settles when the gesture cancels or
 * commits. Base UI's swipe variables are already on those surfaces, so this only drives them.
 */

let active: HTMLElement | undefined

function topDialog(): HTMLElement | undefined {
  const open = document.querySelectorAll<HTMLElement>(
    '[role="dialog"][data-open], [role="alertdialog"][data-open]',
  )
  return open[open.length - 1]
}

function reset(el: HTMLElement) {
  el.removeAttribute("data-back-gesture")
  el.style.removeProperty("--drawer-swipe-movement-x")
  el.style.removeProperty("--drawer-swipe-movement-y")
}

/**
 * Draws the frontmost sheet or drawer at `progress` (0..1) of the back gesture. `undefined`
 * clears the gesture after a cancel or commit.
 */
export function setBackProgress(progress: number | undefined) {
  if (active && (!active.isConnected || active.getAttribute("data-open") === null)) {
    reset(active)
    active = undefined
  }
  if (progress === undefined) {
    if (active) reset(active)
    active = undefined
    return
  }
  if (!active) {
    active = topDialog()
    if (!active) return
  }
  const amount = Math.min(1, Math.max(0, progress))
  active.setAttribute("data-back-gesture", "")
  if (active.classList.contains("m-drawer")) {
    active.style.removeProperty("--drawer-swipe-movement-y")
    active.style.setProperty("--drawer-swipe-movement-x", `calc(${amount} * -100%)`)
  } else if (active.classList.contains("m-sheet")) {
    active.style.removeProperty("--drawer-swipe-movement-x")
    active.style.setProperty("--drawer-swipe-movement-y", `calc(${amount} * 100%)`)
  }
}
