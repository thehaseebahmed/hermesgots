/**
 * The Screens page: one feature at a time on one device at a time, and a take played in the drawn
 * dictation scenes. Without it the page is a plain list of the desktop pictures.
 */

type Size = "desktop" | "tablet" | "phone"

const gallery = document.querySelector<HTMLElement>("[data-gallery]")
const still = matchMedia("(prefers-reduced-motion: reduce)")

if (gallery) {
  const tabs = [...gallery.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
  const panels = [...gallery.querySelectorAll<HTMLElement>('[role="tabpanel"]')]
  const buttons = [...gallery.querySelectorAll<HTMLButtonElement>("[data-to]")]
  /** The device the visitor chose; dictation has no tablet, and gives the choice back after. */
  let chosen = gallery.dataset.size as Size
  let open = panels[0]!

  const show = (panel: HTMLElement, size: Size, remember = true) => {
    const dictation = panel.id === "dictation"
    const moved = panel !== open
    open = panel
    chosen = size
    const shown = dictation && size === "tablet" ? "desktop" : size
    gallery.dataset.size = shown
    for (const each of panels) each.toggleAttribute("data-active", each === panel)
    for (const tab of tabs) {
      const on = tab.getAttribute("aria-controls") === panel.id
      tab.setAttribute("aria-selected", String(on))
      tab.tabIndex = on ? 0 : -1
      if (on && moved) reveal(tab)
    }
    for (const button of buttons) {
      const to = button.dataset.to as Size
      button.setAttribute("aria-pressed", String(to === shown))
      button.hidden = dictation && to === "tablet"
      // Hold to dictate is the Mac app's and the Bubble is Android's, so those are the names here.
      const name = { desktop: "Mac", tablet: "Tablet", phone: "Android" }[to]
      button.querySelector("span")!.textContent = dictation ? name : to[0]!.toUpperCase() + to.slice(1)
    }
    if (remember) history.replaceState(null, "", `#${panel.id}-${shown}`)
    stop()
    if (dictation) play(shown === "phone" ? "phone" : "mac", 700)
  }

  /** Scrolls the row of tabs alone: scrollIntoView would take the page along. */
  const reveal = (tab: HTMLElement) => {
    const row = tab.parentElement!
    const left = tab.offsetLeft - row.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2
    row.scrollTo({ left, behavior: still.matches ? "auto" : "smooth" })
  }

  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => show(panels[i]!, chosen))
    tab.addEventListener("keydown", (event) => {
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[event.key]
      if (to === undefined) return
      event.preventDefault()
      const next = (to + tabs.length) % tabs.length
      show(panels[next]!, chosen)
      tabs[next]!.focus({ preventScroll: true })
    })
  })
  for (const button of buttons) button.addEventListener("click", () => show(open, button.dataset.to as Size))

  /** `#canvas` or `#canvas-tablet`. */
  const fromAddress = () => {
    const [id, size] = location.hash.slice(1).split("-")
    const panel = panels.find((each) => each.id === id)
    if (panel) show(panel, buttons.some((each) => each.dataset.to === size) ? (size as Size) : chosen, false)
    return Boolean(panel)
  }
  addEventListener("hashchange", fromAddress)

  // The next pictures at this size, fetched once the page is quiet, so a tab opens on its picture.
  const warm = () => {
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return
    for (const image of gallery.querySelectorAll<HTMLImageElement>(`img[data-on="${gallery.dataset.size}"]`))
      new Image().src = image.src
  }
  const quiet = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 1200))
  if (document.readyState === "complete") quiet(warm)
  else addEventListener("load", () => quiet(warm), { once: true })

  // ---- A take ----------------------------------------------------------------------------------

  const TAKES = {
    mac: "Move the standup to ten and tell the team",
    phone: "Yes, I’ll get it on the way over",
  }
  const timers: ReturnType<typeof setTimeout>[] = []
  let frame = 0

  function stop() {
    timers.splice(0).forEach(clearTimeout)
    cancelAnimationFrame(frame)
  }

  function play(device: keyof typeof TAKES, wait = 0) {
    stop()
    const scene = gallery!.querySelector<HTMLElement>(`[data-scene="${device}"]`)
    if (!scene) return
    const words = TAKES[device].split(" ")
    const typed = scene.querySelector("[data-typed]")!
    const heard = scene.querySelector("[data-heard]")
    const clock = scene.querySelector("[data-clock]")!
    const dune = scene.querySelector<HTMLCanvasElement>("[data-dune]")
    const at = (ms: number, run: () => void) => timers.push(setTimeout(run, ms))
    const phase = (name: string) => (scene.dataset.phase = name)
    const end = () => {
      typed.textContent = `${words.join(" ")}.`
      phase("done")
    }
    typed.textContent = ""
    if (heard) heard.textContent = ""
    clock.textContent = "0:00"
    phase("idle")

    if (still.matches) {
      // One picture of a take instead: the words are heard, and nothing moves.
      if (heard) heard.textContent = words.join(" ")
      clock.textContent = "0:03"
      phase("listening")
      if (dune) pile(dune, 3, 0.8)
      return
    }

    const step = 300
    const talk = words.length * step
    at(wait, () => {
      phase("listening")
      const start = performance.now()
      const draw = (now: number) => {
        const t = (now - start) / 1000
        // Speech comes in bursts, so the pile does too.
        pile(dune!, t, 0.55 + 0.35 * Math.sin(t * 5.1) * Math.sin(t * 2.3 + 1))
        frame = requestAnimationFrame(draw)
      }
      if (dune) frame = requestAnimationFrame(draw)
    })
    for (let i = 0; i < words.length; i++)
      at(wait + 500 + i * step, () => heard && (heard.textContent = words.slice(0, i + 1).join(" ")))
    for (let s = 1; s * 1000 < talk + 700; s++) at(wait + s * 1000, () => (clock.textContent = `0:0${s}`))
    at(wait + 700 + talk, () => {
      phase("writing")
      if (heard) clock.textContent = ""
    })
    at(wait + 1700 + talk, () => {
      cancelAnimationFrame(frame)
      end()
    })
    if (device === "phone") at(wait + 4300 + talk, () => phase("rest"))
  }

  for (const button of gallery.querySelectorAll<HTMLElement>("[data-play]"))
    button.addEventListener("click", () => play(gallery.dataset.size === "phone" ? "phone" : "mac"))

  if (!fromAddress()) show(open, chosen, false)
}

const RAMP = "/|()1?jtfrxnuvczYUJCLQ0OZmwqpdbkhao*#MW&8%B@$"

/** The Dune overlay's heap of letters, simplified from the app's `dictation-dune.tsx`. */
function pile(canvas: HTMLCanvasElement, t: number, level: number) {
  const box = canvas.getBoundingClientRect()
  const g = canvas.getContext("2d")
  if (!g || !box.width) return
  const dpr = Math.min(devicePixelRatio || 1, 2)
  const w = Math.round(box.width * dpr)
  const h = Math.round(box.height * dpr)
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  g.clearRect(0, 0, w, h)
  g.fillStyle = "#2b2b2b"
  const cols = 87
  const cw = w / cols
  const ch = cw * 1.68
  g.font = `600 ${cw * 1.62}px "JetBrains Mono Variable", ui-monospace, Menlo, monospace`
  g.textAlign = "center"
  g.textBaseline = "alphabetic"
  const tick = Math.floor(t * 9)
  const noise = (a: number, b: number) => {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
    return s - Math.floor(s)
  }
  for (let i = 0; i < cols; i++) {
    const u = (i - (cols - 1) / 2) / (cols * 0.25)
    const au = Math.abs(u)
    const wobble = 1 + 0.16 * Math.sin(i * 0.5 + t * 2.2) * Math.sin(i * 0.23 - t * 1.4)
    const top = au < 1 ? (h * 0.86 * Math.max(0.12, level) * (1 - au) ** 1.15 * wobble) / ch : 0
    const floor = 0.84 * (1 - Math.min(1, au / 1.5) ** 5)
    for (let j = 0; j <= Math.ceil(top); j++) {
      const v = Math.max(Math.min(1, (top - j + 0.45) / 1.6), j === 0 ? floor : 0)
      if (v <= 0.02) continue
      const pick = v * 0.79 + noise(i, j * 31 + tick) * 0.21
      g.globalAlpha = 0.2 + 0.72 * v ** 1.35
      g.fillText(RAMP[Math.min(RAMP.length - 1, Math.floor(pick * RAMP.length))]!, (i + 0.5) * cw, h - j * ch - ch * 0.25)
    }
  }
}
