/**
 * The browser's `IntersectionObserver` for the component tier. This DOM has no layout, so no box is
 * ever near the screen on its own: the test hands the observer the boxes a browser would report as
 * near, in the order they were watched.
 */
import { act } from "react"

export interface Watched {
  /** The boxes watched now, in the order they were watched. */
  boxes(): Element[]
  /** Tells each observing watcher which of its boxes are near the screen. */
  see(near: (at: number) => boolean): Promise<void>
  /** Puts the browser's own observer back. */
  restore(): void
}

type Tell = (seen: { target: Element; isIntersecting: boolean }[]) => void

/** Installs a fake `IntersectionObserver`; the caller restores the browser's own when done. */
export function watchBoxes(): Watched {
  const was = globalThis.IntersectionObserver
  const live = new Set<{ tell: Tell; boxes: Element[] }>()
  class Observer {
    private readonly one: { tell: Tell; boxes: Element[] }
    constructor(tell: Tell) {
      this.one = { tell, boxes: [] }
      live.add(this.one)
    }
    observe(box: Element) {
      this.one.boxes.push(box)
    }
    unobserve(box: Element) {
      this.one.boxes = this.one.boxes.filter((one) => one !== box)
    }
    disconnect() {
      live.delete(this.one)
    }
    takeRecords() {
      return []
    }
  }
  Object.assign(globalThis, { IntersectionObserver: Observer })
  return {
    boxes: () => [...live].flatMap((one) => one.boxes),
    async see(near) {
      await act(async () => {
        let at = 0
        for (const one of [...live]) {
          const seen = one.boxes.map((target) => ({ target, isIntersecting: near(at++) }))
          one.tell(seen)
        }
      })
    },
    restore() {
      if (was === undefined) delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver
      else Object.assign(globalThis, { IntersectionObserver: was })
    },
  }
}
