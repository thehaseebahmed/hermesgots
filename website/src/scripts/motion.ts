/**
 * The site's script: one-shot reveals, the headline that becomes the name a moment after the page draws, the
 * nav's glass once the page scrolls, its sound button and the waiting list's form. Everything is progressive: without
 * the script (or with reduced motion) the page is a plain stack, so nothing is hidden until this says
 * it can animate.
 */

import { isSoundOn, onSoundChange, setSoundOn } from "../lib/sound"

const root = document.documentElement
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches

root.classList.add("js")

if (!reduced && "IntersectionObserver" in window) {
  root.classList.add("motion")
  const seen = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        entry.target.classList.add("is-in")
        seen.unobserve(entry.target)
      }
    },
    { rootMargin: "0px 0px -10% 0px", threshold: 0.1 },
  )
  document.querySelectorAll("[data-reveal]:not(.ss-stage *)").forEach((element) => seen.observe(element))
}

// The nav takes its glass once the page has moved under it.
const nav = document.querySelector<HTMLElement>("[data-nav]")
if (nav) {
  const update = () => nav.classList.toggle("is-scrolled", window.scrollY > 8)
  update()
  window.addEventListener("scroll", update, { passive: true })
}

// The scenes' sounds. Under reduced motion no scene plays, so there is nothing to turn on.
const speaker = document.querySelector<HTMLButtonElement>("[data-sound-toggle]")
if (speaker && !reduced && "AudioContext" in window) {
  speaker.hidden = false
  speaker.addEventListener("click", () => setSoundOn(!isSoundOn()))
  onSoundChange(() => speaker.setAttribute("aria-pressed", String(isSoundOn())))
}

// The headline becomes the name on its own a moment after the page draws, so a reader who never
// touches the hero still meets it. A tab opened in the background waits until it is looked at.
const title = document.querySelector<HTMLElement>("[data-hero-title]")
if (title) {
  const meet = () => window.setTimeout(() => title.classList.add("is-met"), 2400)
  if (document.visibilityState === "visible") meet()
  else
    document.addEventListener(
      "visibilitychange",
      () => document.visibilityState === "visible" && meet(),
      { once: true },
    )
}

// The bots' tabs: a press or the arrow keys pick a bot, and until the reader picks one they turn
// on their own while the section is in view and the reader is neither over it nor in it. Without the script every bot's panel is shown.
document.querySelectorAll<HTMLElement>("[data-jobs]").forEach((jobs) => {
  const tabs = [...jobs.querySelectorAll<HTMLButtonElement>("[role=tab]")]
  const panels = [...jobs.querySelectorAll<HTMLElement>("[role=tabpanel]")]
  let current = 0
  let timer = 0
  let picked = false
  let inView = false
  let over = false
  let focused = false
  const show = (next: number, focus = false) => {
    current = (next + tabs.length) % tabs.length
    tabs.forEach((tab, i) => {
      tab.setAttribute("aria-selected", String(i === current))
      tab.tabIndex = i === current ? 0 : -1
    })
    panels.forEach((panel, i) => panel.classList.toggle("is-on", i === current))
    if (focus) tabs[current].focus()
  }
  const turn = () => {
    window.clearInterval(timer)
    if (inView && !picked && !over && !focused) timer = window.setInterval(() => show(current + 1), 11000)
  }
  const stop = () => {
    picked = true
    turn()
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => {
      stop()
      show(i)
    })
    tab.addEventListener("keydown", (event) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
      if (!step) return
      event.preventDefault()
      stop()
      show(current + step, true)
    })
  })
  jobs.addEventListener("pointerdown", stop, { once: true })
  if (reduced || !("IntersectionObserver" in window)) return
  jobs.addEventListener("mouseenter", () => {
    over = true
    turn()
  })
  jobs.addEventListener("mouseleave", () => {
    over = false
    turn()
  })
  jobs.addEventListener("focusin", () => {
    focused = true
    turn()
  })
  jobs.addEventListener("focusout", (event) => {
    focused = jobs.contains(event.relatedTarget as Node | null)
    turn()
  })
  new IntersectionObserver(
    (entries) => {
      inView = entries[entries.length - 1].isIntersecting
      turn()
    },
    { threshold: 0.4 },
  ).observe(jobs)
})

document.querySelectorAll<HTMLFormElement>("[data-waitlist]").forEach((form) => {
  form.addEventListener("submit", async (event) => {
    event.preventDefault()
    form.classList.remove("is-failed")
    const button = form.querySelector("button")
    if (button) button.disabled = true
    try {
      const body = new URLSearchParams(new FormData(form) as unknown as Record<string, string>)
      const res = await fetch(form.action, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      })
      if (!res.ok) throw new Error(String(res.status))
      form.classList.add("is-done")
    } catch {
      form.classList.add("is-failed")
    } finally {
      if (button) button.disabled = false
    }
  })
})
