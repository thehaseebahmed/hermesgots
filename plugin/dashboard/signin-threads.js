/*
 * The cable of the app's first run (`app/src/lib/setup-threads.ts`), drawn behind the sign-in page so
 * it reads as the next step of linking a host. `data-link` on the card says where the link stands:
 * idle stops short of the card, linking and linked plug in, failed springs back in red.
 *
 * Decoration only: the page works the same where this file doesn't load.
 */
;(() => {
  const canvas = document.getElementById('threads')
  const card = document.getElementById('card')
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return

  const TAU = Math.PI * 2
  const POINTS = 56
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const dark = matchMedia('(prefers-color-scheme: dark)')

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
  const mix = (a, b, t) => a + (b - a) * t
  const smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a))
    return t * t * (3 - 2 * t)
  }
  const ease = (t) => {
    const v = clamp(t)
    return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2
  }
  const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], t))
  const paint = (rgb, alpha = 1) =>
    `rgb(${rgb.map(Math.round).join(' ')} / ${clamp(alpha).toFixed(3)})`

  const dab = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const read = (colour, under) => {
    for (const fill of [under, colour]) {
      dab.fillStyle = fill
      dab.fillRect(0, 0, 1, 1)
    }
    return [...dab.getImageData(0, 0, 1, 1).data].slice(0, 3)
  }

  let inks = {}
  let w = 0
  let h = 0
  let scale = 1
  let t = 0
  let shook = 0
  let plugged = 0
  let speed = 0
  let last = 0
  let raf = 0

  const readInks = () => {
    const styles = getComputedStyle(document.documentElement)
    const page = styles.getPropertyValue('--background')
    for (const name of ['background', 'thread-from', 'thread-mid', 'thread-to', 'destructive', 'primary', 'input', 'thread-light'])
      inks[name] = read(styles.getPropertyValue(`--${name}`), page)
  }
  const sweep = (v) =>
    v < 0.55
      ? blend(inks['thread-from'], inks['thread-mid'], v / 0.55)
      : blend(inks['thread-mid'], inks['thread-to'], (v - 0.55) / 0.45)

  function draw(dt, still) {
    const link = card.dataset.link
    const wide = w >= 1024
    const n = wide ? 96 : 52
    const wave = still ? 0 : 1
    const goal = link === 'linking' || link === 'linked' ? 1 : 0
    if (still) plugged = goal
    for (let left = still ? 0 : dt; left > 0; left -= 1 / 120) {
      const step = Math.min(left, 1 / 120)
      speed += ((goal - plugged) * 150 - speed * Math.sqrt(150)) * step
      plugged += speed * step
    }
    t += dt
    shook = Math.max(0, shook - dt * 0.8)

    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.fillStyle = paint(inks.background)
    ctx.fillRect(0, 0, w, h)
    const glow = ctx.createRadialGradient(w / 2, h * 0.4, 42, w / 2, h * 0.4, Math.hypot(w, h) * 0.62)
    glow.addColorStop(0, paint(sweep(0.5), dark.matches ? 0.34 : 0.2))
    glow.addColorStop(0.5, paint(sweep(dark.matches ? 0.9 : 0.1), dark.matches ? 0.12 : 0.09))
    glow.addColorStop(1, paint(sweep(0.5), dark.matches ? 0.02 : 0.04))
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)

    const at = canvas.getBoundingClientRect()
    const edge = card.getBoundingClientRect()
    const box = { x: edge.left - at.left, y: edge.top - at.top, w: edge.width, h: edge.height }
    const socket = wide
      ? { x: box.x, y: box.y + Math.min(118, box.h * 0.4) }
      : { x: box.x + box.w / 2, y: box.y }
    const slack = 1 - clamp(plugged, -0.6, 1.2)
    const wobble = shook * shook

    const place = (i, k) => {
      const g = ((i / n + 1.15 / TAU + 0.5) % 1) - 0.5
      const e = ease(k * 1.25)
      const sway = wave * (1 - e * 0.55) * Math.sin(t * 0.9 + i * 0.5 + k * 4)
      const knot = wobble * Math.sin(k * 14 + i * 2.1) * k
      if (!wide) {
        const side = socket.y * 0.74
        const p = (g + 0.5) * (w + 2 * side)
        const sx = p < side ? -30 : p > side + w ? w + 30 : p - side
        const sy = p < side ? side - p : p > side + w ? p - side - w : -30
        return [
          mix(sx, socket.x + g * 54, e) + sway * 9 + knot * 34,
          mix(sy, socket.y - 30 * slack - wobble * 60 * k, k) + sway * 3,
        ]
      }
      const right = g > 0
      const f = Math.abs(g) * 2 - 0.5
      const run = w / 2 - 12
      const p = (f + 0.5) * (h + 2 * run)
      const out = p < run ? run - p : p > run + h ? p - run - h : -40
      const sy = p < run ? -40 : p > run + h ? h + 40 : p - run
      const side = box.x - 46 * slack
      const round = smooth(side - 120, side + 40, out)
      const ex = mix(k, ease(k * 1.2), round)
      const ey = mix(e, k, round)
      const end = (right ? w - side : side) + (right ? 90 : -90) * wobble * k
      return [
        mix(right ? w - out : out, end, ex) + sway * 3,
        mix(sy, socket.y + f * 78, ey) + sway * mix(13, 5, round) + knot * 46,
      ]
    }

    ctx.lineCap = ctx.lineJoin = 'round'
    ctx.lineWidth = wide ? 2.6 : 2
    for (let i = 0; i < n; i++) {
      const line = Array.from({ length: POINTS }, (_, m) => place(i, m / (POINTS - 1)))
      const ink = sweep(Math.abs((2 * i) / n - 1))
      ctx.strokeStyle = paint(link === 'failed' ? blend(ink, inks.destructive, 0.75) : ink, 0.92)
      ctx.beginPath()
      ctx.moveTo(...line[0])
      for (let m = 1; m < POINTS - 1; m++)
        ctx.quadraticCurveTo(
          ...line[m],
          (line[m][0] + line[m + 1][0]) / 2,
          (line[m][1] + line[m + 1][1]) / 2,
        )
      ctx.lineTo(...line[POINTS - 1])
      ctx.stroke()
      if (still || link !== 'linking') continue
      const m = Math.floor(((t * 0.95 + i * 0.381) % 1) * (POINTS - 3))
      ctx.strokeStyle = paint(inks['thread-light'])
      ctx.beginPath()
      ctx.moveTo(...line[m])
      ctx.lineTo(...line[m + 1])
      ctx.lineTo(...line[m + 2])
      ctx.stroke()
    }

    ctx.fillStyle = paint(
      link === 'failed' ? inks.destructive : blend(inks.input, inks.primary, clamp(plugged)),
    )
    ctx.beginPath()
    if (wide) {
      ctx.roundRect(box.x - 5, socket.y - 48, 10, 96, 5)
      ctx.roundRect(box.x + box.w - 5, socket.y - 48, 10, 96, 5)
    } else ctx.roundRect(socket.x - 36, box.y - 5, 72, 10, 5)
    ctx.fill()
  }

  function frame(now) {
    raf = requestAnimationFrame(frame)
    draw(Math.min(0.05, (now - last) / 1000), false)
    last = now
  }
  function run() {
    cancelAnimationFrame(raf)
    if (document.hidden) return
    if (reduced.matches) return draw(0, true)
    last = performance.now()
    raf = requestAnimationFrame(frame)
  }
  function size() {
    w = canvas.clientWidth
    h = canvas.clientHeight
    scale = Math.min(w >= 1024 ? 1.5 : 2, devicePixelRatio || 1)
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    run()
  }

  readInks()
  const sized = new ResizeObserver(size)
  sized.observe(canvas)
  sized.observe(card)
  new MutationObserver(() => {
    if (card.dataset.link === 'failed') {
      shook = 1
      speed = -9
    }
    if (reduced.matches) run()
  }).observe(card, { attributeFilter: ['data-link'] })
  dark.addEventListener('change', () => {
    readInks()
    run()
  })
  reduced.addEventListener('change', run)
  card.addEventListener('animationend', run)
  document.addEventListener('visibilitychange', run)
})()
