#!/usr/bin/env node
/** Real CSS/browser regression, no host writes. Usage: CHROME_PATH=/path/to/chrome node scripts/bench-compact-composer.mjs */
import assert from "node:assert/strict"
import { rmSync } from "node:fs"
import { build, launchChrome, openPage, serve, sleep, until } from "./bench-kit.mjs"

const NAME = "compact-composer"
const SELECTOR = "[data-compact-launcher]"
const row = `document.querySelector('${SELECTOR}')`
const field = `${row}?.querySelector('[data-slot="composer-field"],textarea')`
const same = (v, expected, message) =>
  assert.ok(Math.abs(v - expected) < 0.75, `${message}: ${v}; expected ${expected}`)
const cases = [
  [360, 740, "light", "spotlight", "/bot/p1/threads", "off"],
  [390, 844, "dark", "spotlight", "/bot/p1/code", "on"],
]
const metrics = `(() => {
  const row=${row}; if (!row) return null;
  const rect = e => { const r=e.getBoundingClientRect();return {w:r.width,h:r.height,x:r.x,y:r.y}; };
  const buttons = [...row.querySelectorAll('button')].map(e=>({...rect(e), label:e.getAttribute('aria-label'),disabled:e.disabled,field:e.matches('[data-slot="composer-field"]')}));
  const f=row.querySelector('[data-slot="composer-field"],textarea');
  return {row:rect(row),buttons,field:f&&rect(f),context:!!document.querySelector('[data-start-row]'),overflow:document.documentElement.scrollWidth>innerWidth};
})()`
const checkGeometry = (m, title) => {
  assert.ok(m, `${title} has a launcher`)
  same(m.row.h, 52, `${title} launcher height`)
  assert.ok(m.field, `${title} field exists`)
  same(m.field.h, 44, `${title} field height`)
  for (const button of m.buttons) same(button.h, 44, `${title} ${button.label} tap height`)
  for (const button of m.buttons.filter((b) => !b.field))
    same(button.w, 44, `${title} ${button.label} tap width`)
  assert.equal(m.context, false, `${title} no context row`)
  assert.equal(m.overflow, false, `${title} no horizontal overflow`)
}
const select = (expr) => `Boolean(${expr})`
const click = async (cdp, expr) => {
  const p = await cdp.evaluate(
    `(() => {const e=${expr};if(!e)throw new Error('no target');const b=e.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2};})()`,
  )
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    button: "left",
    clickCount: 1,
    ...p,
  })
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    button: "left",
    clickCount: 1,
    ...p,
  })
}
if (!process.argv.includes("--skip-build")) build(NAME)
const { server, port } = await serve(NAME)
const report = []
let chrome, cdp
try {
  chrome = await launchChrome({ width: 390, height: 844 })
  cdp = await openPage(chrome.page)
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 })
  const navigate = async (width, height, theme, layout, path, stt, work = "off") => {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 768,
    })
    await cdp.send("Page.navigate", {
      url: `http://127.0.0.1:${port}/bench/${NAME}.html?${new URLSearchParams({ path, theme, layout, stt, work })}`,
    })
    await until(
      cdp,
      `window.__compactComposer && location.pathname===${JSON.stringify(path)}`,
      "fixture route",
    )
    await sleep(350)
  }
  for (const [w, h, theme, layout, path, stt] of cases) {
    const title = `${w}px ${theme} ${layout} ${path}`
    await navigate(w, h, theme, layout, path, stt)
    await until(cdp, row, "compact launcher")
    await until(
      cdp,
      stt === "on"
        ? `${row}?.querySelector('button[aria-label="Talk"]')`
        : `${row}?.querySelector('button[aria-label="Send"]:disabled')`,
      `${stt} readiness action`,
    )
    const m = await cdp.evaluate(metrics)
    checkGeometry(m, title)
    const expanded = `${path}/new`
    await click(cdp, field)
    await until(
      cdp,
      `location.pathname+location.search===${JSON.stringify(expanded)}`,
      `native editor ${expanded}`,
    )
    await until(cdp, `document.activeElement?.tagName==='TEXTAREA'`, "editor receives focus")
    assert.equal(
      await cdp.evaluate(select(row)),
      false,
      `${title} expanded writer is not another launcher`,
    )
    assert.equal(
      await cdp.evaluate(
        `window.__compactComposer.requests.filter(r=>r.method==='POST'&&(r.path.endsWith('/v1/runs')||r.path.endsWith('/workspace'))).length`,
      ),
      0,
      "opening composer did not start a host run",
    )
    report.push({ title, geometry: m, expanded })
    console.log(`PASS ${title}: 52px row / 44px controls → ${expanded}`)
  }
  await navigate(390, 844, "light", "spotlight", "/bot/p1/threads", "off")
  await until(cdp, row, "Threads launcher")
  await click(cdp, `${row}?.querySelector('button[aria-label^="Add a photo"]')`)
  await until(
    cdp,
    `document.querySelector('[aria-label="Add to your message"] input[type=file]')`,
    "attachment chooser",
  )
  await cdp.evaluate(
    `(() => {const f=[...document.querySelectorAll('[aria-label="Add to your message"] label')].find(l=>l.textContent.trim()==='Files')?.querySelector('input');if(!f)throw Error('missing Files input');const dt=new DataTransfer();dt.items.add(new File(['hi'],'fixture.txt',{type:'text/plain'}));f.files=dt.files;f.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  )
  await until(
    cdp,
    `${row}?.querySelector('button[aria-label="Review and send"]')`,
    "staged attachment review action",
  )
  await sleep(350) // The Plus press animation must finish before measuring physical geometry.
  const attachment = await cdp.evaluate(metrics)
  checkGeometry(attachment, "Threads attachment")
  assert.equal(
    await cdp.evaluate(
      `Boolean(${row}?.querySelector('[aria-label="1 file attached"]')) || ${row}?.textContent.includes('1')`,
    ),
    true,
    "attachment count remains visible",
  )
  await click(cdp, `${row}?.querySelector('button[aria-label="Review and send"]')`)
  await until(
    cdp,
    `location.pathname==='/bot/p1/threads/new' && document.querySelector('[aria-label="Take fixture.txt out"]')`,
    "existing writer retains the attachment",
  )
  assert.equal(
    await cdp.evaluate(
      `window.__compactComposer.requests.filter(r=>r.method==='POST'&&(r.path.endsWith('/attachments')||r.path.endsWith('/v1/runs'))).length`,
    ),
    0,
    "review neither uploads nor sends",
  )
  report.push({ title: "Threads attachment", geometry: attachment })
  console.log("PASS attachment count, review, no upload or run")
  // Inside a chat or a thread the box is always the full one, on a phone too.
  for (const path of ["/bot/p1/chat", "/bot/p1/threads/thread1"]) {
    await navigate(390, 844, "light", "spotlight", path, "on", "on")
    await until(cdp, `document.querySelector('form textarea')`, `${path} full composer`)
    assert.equal(await cdp.evaluate(select(row)), false, `${path} draws no single row`)
    report.push({ title: `390px ${path}`, standard: true })
    console.log(`PASS 390px ${path}: full composer`)
  }
  await navigate(390, 844, "dark", "spotlight", "/bot/p1/research", "off")
  await until(cdp, row, "Research launcher")
  const research = await cdp.evaluate(metrics)
  checkGeometry(research, "Research")
  assert.ok(
    research.buttons.some((b) => b.label === "Start research"),
    "the row carries the full box's own Start research",
  )
  assert.ok(
    !research.buttons.some((b) => (b.label ?? "").startsWith("Add")),
    "and no + the full box doesn't have",
  )
  await click(cdp, field)
  await until(
    cdp,
    `location.pathname==='/bot/p1/research/new' && document.querySelector('[data-start-coin]')`,
    "Research's start page, with the bot's coin",
  )
  await until(
    cdp,
    `document.activeElement?.tagName==='TEXTAREA'`,
    "Research textarea receives focus",
  )
  await cdp.send("Input.insertText", { text: "Retain this research draft" })
  await click(cdp, `document.querySelector('button[aria-label="Back to Research"]')`)
  await until(
    cdp,
    `${row}?.textContent.includes('Retain this research draft')`,
    "Research Back restores its draft",
  )
  assert.equal(
    await cdp.evaluate(
      `window.__compactComposer.requests.filter(r=>r.method==='POST'&&r.path.includes('/research')).length`,
    ),
    0,
    "opening/typing/closing starts no mission",
  )
  report.push({ title: "Research place", geometry: research, expanded: "/bot/p1/research/new" })
  console.log("PASS Research start page, coin, draft survives Back, no mission started")
  for (const w of [768, 1024, 1280, 1536]) {
    for (const path of ["/bot/p1/chat", "/bot/p1/code"]) {
      await navigate(w, 900, "light", "spotlight", path, "off")
      await until(cdp, `document.querySelector('textarea')`, "standard writer")
      assert.equal(await cdp.evaluate(select(row)), false, `${w}px ${path} stays standard`)
      if (path.endsWith("/code"))
        await until(cdp, `document.querySelector('[data-start-row]')`, "wide board retains context")
      report.push({ title: `${w}px ${path}`, standard: true })
      console.log(`PASS ${w}px ${path}: standard composer`)
    }
  }
  console.log(JSON.stringify({ browser: chrome.browser, verified: report }, null, 2))
} finally {
  cdp?.ws.close()
  chrome?.child.kill()
  server.close()
  if (chrome) rmSync(chrome.profile, { recursive: true, force: true })
}
