/**
 * Renders the Face mark (`assets/face/*.svg`) into every icon the web app, the Android app and the Mac
 * app ship.
 * The outputs are committed; run this again only when the mark changes: `pnpm build:icons`.
 *
 * Sizes follow the plan's export spec. A "box" below is the mark's whole 48-unit square, eyes and
 * all, drawn at that many pixels and centred on its canvas.
 */
import { execFileSync } from "node:child_process"
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { Resvg } from "@resvg/resvg-js"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const face = await readFile(join(root, "assets/face/face.svg"), "utf8")
const small = await readFile(join(root, "assets/face/face-small.svg"), "utf8")
const mono = await readFile(join(root, "assets/face/face-mono.svg"), "utf8")

/** The inside of an SVG: everything between its root element's tags. */
const inner = (svg) => svg.slice(svg.indexOf(">") + 1, svg.lastIndexOf("</svg>"))

/**
 * One square PNG of `size` px: an optional plate (a colour, square or round) under the mark drawn
 * `box` px wide in its centre.
 */
function render(svg, { size, box, plate, round = false, radius = 0 }) {
  const at = (size - box) / 2
  const scale = box / 48
  const under = !plate
    ? ""
    : round
      ? `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="${plate}"/>`
      : `<rect width="${size}" height="${size}" rx="${radius}" fill="${plate}"/>`
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${under}<g transform="translate(${at} ${at}) scale(${scale})">${inner(svg)}</g></svg>`
  return new Resvg(doc, { fitTo: { mode: "width", value: size } }).render().asPng()
}

async function write(path, png) {
  const file = join(root, path)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, png)
}

const WHITE = "#FFFFFF"

// The web app.
await copyFile(join(root, "assets/face/face-small.svg"), join(root, "public/favicon.svg"))
await copyFile(join(root, "assets/face/face.svg"), join(root, "public/mark.svg"))
await write("public/favicon-48.png", render(small, { size: 48, box: 48 }))
await write("public/favicon-96.png", render(face, { size: 96, box: 96 }))
await write("public/apple-touch-icon.png", render(face, { size: 180, box: 132, plate: WHITE }))
await write("public/pwa-192x192.png", render(face, { size: 192, box: 192 }))
await write("public/pwa-512x512.png", render(face, { size: 512, box: 512 }))
// A maskable icon keeps its middle 80% circle, so the mark sits well inside it.
await write("public/maskable-512x512.png", render(face, { size: 512, box: 300, plate: WHITE }))

// The Android app, at each density.
const res = "android/app/src/main/res"
const DENSITIES = { ldpi: 0.75, mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
for (const [name, k] of Object.entries(DENSITIES)) {
  const dp = (n) => Math.round(n * k)
  // Adaptive launcher layers: 108dp, the mark 60dp across. The background is a colour resource.
  await write(
    `${res}/mipmap-${name}/ic_launcher_foreground.png`,
    render(face, { size: dp(108), box: dp(60) }),
  )
  await write(
    `${res}/mipmap-${name}/ic_launcher_monochrome.png`,
    render(mono, { size: dp(108), box: dp(60) }),
  )
  // Launchers before adaptive icons: 48dp, the mark on a white plate.
  await write(
    `${res}/mipmap-${name}/ic_launcher.png`,
    render(face, { size: dp(48), box: dp(30), plate: WHITE, radius: dp(10) }),
  )
  await write(
    `${res}/mipmap-${name}/ic_launcher_round.png`,
    render(face, { size: dp(48), box: dp(30), plate: WHITE, round: true }),
  )
  await rm(join(root, `${res}/mipmap-${name}/ic_launcher_background.png`), { force: true })
  // The system splash's icon: 288dp, the mark 168dp inside the 192dp circle Android keeps.
  await write(
    `${res}/drawable-${name}/splash_icon.png`,
    render(face, { size: dp(288), box: dp(168) }),
  )
  // What stands in a home screen widget while it is drawn again after a resize.
  await write(
    `${res}/drawable-${name}/widget_mark.png`,
    render(face, { size: dp(56), box: dp(56) }),
  )
  // The status bar's notification icon: one colour on see-through.
  await write(
    `${res}/drawable-${name}/ic_stat_notice.png`,
    render(mono, { size: dp(24), box: dp(24) }),
  )
}

// The Mac app: Tauri's own generator writes the .icns and .ico its bundler reads, from the mark the
// web app ships. Its desktop set is kept — the five `tauri.conf.json` bundles, plus `icon.png` and
// `64x64.png` it writes beside them — and its Windows Store, iOS and Android sets are dropped.
const tauriOut = await mkdtemp(join(tmpdir(), "gots-tauri-icons-"))
try {
  execFileSync(
    join(root, "node_modules/.bin/tauri"),
    ["icon", join(root, "public/mark.svg"), "-o", tauriOut],
    { stdio: "ignore" },
  )
  const kept = [
    "32x32.png",
    "64x64.png",
    "128x128.png",
    "128x128@2x.png",
    "icon.png",
    "icon.icns",
    "icon.ico",
  ]
  for (const name of kept) {
    await copyFile(join(tauriOut, name), join(root, "src-tauri/icons", name))
  }
} finally {
  await rm(tauriOut, { recursive: true, force: true })
}
