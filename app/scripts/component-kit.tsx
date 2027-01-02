/**
 * What a component test drives a screen with: mount it into the DOM `component-hooks.mjs` sets up,
 * let its effects run, press its controls, and ask what it drew.
 */
import assert from "node:assert/strict"
import { act } from "react"
import { createRoot } from "react-dom/client"

import { EXIT_MS } from "@/lib/motion"

/** Lets every effect, microtask, and lazy-loaded route chunk the last step started run out. */
export async function settle() {
  for (let wait = 0; wait < 100 && document.querySelector("[data-lazy-fallback]"); wait += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }
  for (let quiet = 0; quiet < 4; quiet += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
}

/** Waits out a layer leaving (`Presence`): a sheet, the menu or Roster plays out before it goes. */
export async function leave() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, EXIT_MS + 20))
  })
  await settle()
}

/** Draws `element`, runs `body` against it, and takes it down again whatever `body` did. */
export async function mount(element: React.ReactNode, body: () => Promise<void>) {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () => root.render(element))
    await settle()
    await body()
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
}

export async function click(element: Element | null) {
  assert.ok(element, "the control is on screen")
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
  })
  await settle()
}

/** Waits for an effect or network answer to make `ok` true, or fails with `words`. */
export async function until(ok: () => boolean, words: string) {
  for (let i = 0; i < 100 && !ok(); i += 1)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
  assert.ok(ok(), words)
}

/** Records view transitions and lets a test settle or fail them, restoring the browser's own. */
export function installViewTransitions() {
  const doc = document as unknown as {
    startViewTransition?: (update: () => void | Promise<void>) => { finished: Promise<void> }
  }
  const was = doc.startViewTransition
  const ends: (() => void)[] = []
  let started = 0
  doc.startViewTransition = (update) => {
    started += 1
    void update()
    return { finished: new Promise<void>((resolve) => ends.push(resolve)) }
  }
  return {
    get started() {
      return started
    },
    /** Ends every transition still running, as the browser would when its animation finishes. */
    async endAll() {
      for (const end of ends.splice(0)) end()
      await new Promise((resolve) => setTimeout(resolve, 0))
    },
    restore() {
      if (was === undefined) delete doc.startViewTransition
      else doc.startViewTransition = was
    },
  }
}

/** The words of every message bubble the page animated, and for how long, oldest first. */
export function watchLifts() {
  const real = HTMLElement.prototype.animate
  const lifts: { words: string; ms: number }[] = []
  HTMLElement.prototype.animate = function (this: HTMLElement, frames, options) {
    if (this.dataset.slot === "my-bubble")
      lifts.push({
        words: this.textContent ?? "",
        ms: Number(typeof options === "number" ? options : options?.duration),
      })
    return real.call(this, frames, options)
  }
  return { lifts, restore: () => void (HTMLElement.prototype.animate = real) }
}

/** A finger going down on a control, as a touch device sends it: what a held press starts from. */
export async function pressDown(element: Element | null | undefined) {
  assert.ok(element, "the control is on screen")
  await act(async () => {
    element.dispatchEvent(
      new window.PointerEvent("pointerdown", {
        bubbles: true,
        pointerType: "touch",
        clientX: 1,
        clientY: 1,
      }),
    )
  })
}

export const find = (selector: string) => document.querySelector(selector)

/** Whether nothing on the screen matches a selector. */
export const missing = (selector: string) => find(selector) === null

/** Asserts nothing on the screen matches a selector. */
export function absent(selector: string, message?: string) {
  assert.ok(missing(selector), message ?? `nothing on the screen matches ${selector}`)
}

/**
 * Files pasted into a field, as a reader's clipboard hands them over: the app reads clipboardData's
 * files and items, so a case gives it both. The event comes back for a case to read its refusal.
 */
export async function paste(element: Element | null, files: File[]) {
  assert.ok(element, "the field is on screen")
  const field = element as Element
  const event = new Event("paste", { bubbles: true, cancelable: true })
  Object.defineProperty(event, "clipboardData", {
    value: {
      files,
      items: files.map((file) => ({ kind: "file", getAsFile: () => file })),
    },
  })
  await act(async () => {
    field.dispatchEvent(event)
  })
  await settle()
  return event
}
