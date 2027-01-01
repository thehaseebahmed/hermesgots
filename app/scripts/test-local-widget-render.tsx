import assert from "node:assert/strict"
import test from "node:test"
import { HostPicture } from "@/components/canvas-picture"
import {
  snapshotCopy,
  snapshotQuery,
  widgetSourceOf,
  type WidgetSource,
} from "@/lib/widget-snapshot"
import { forgetWidgetSource, readWidgetSource, widgetAuthKey } from "@/lib/widget-source"
import { keepAnswer, keptAnswer } from "@/lib/host-answers"
import { mediaKey } from "@/lib/media-key"
import { find, mount, until } from "./component-kit"
import { db } from "@/lib/db"
import { headFirst } from "@/lib/widget-page"

const source = {
  id: "c1",
  version: 3,
  html: "<!doctype html><html lang=en><head></head><body>Thirty minutes</body></html>",
  foreign: false,
  docs_at: 1,
  partial: false,
  documents: [
    { collection: "log", id: "a", at: 1, doc: { minutes: 20 } },
    { collection: "log", id: "b", at: 2, doc: { minutes: 10 } },
  ],
  widget: {},
}
const at = (name: string) => ({
  host: { baseUrl: `https://${name}.invalid/v1`, apiKey: "owner" },
  id: "c1",
  size: "4x2" as const,
  mode: "light" as const,
  stamp: "a",
  title: "Habits",
})
const page = () => find<HTMLIFrameElement>("[data-local-widget] iframe")?.srcdoc ?? ""
const says = (words: string) => document.body.textContent?.includes(words) === true

/** Runs `body` over a host that answers its info and `answer` for a widget's source, and nothing else. */
async function overHost(
  answer: () => Response,
  body: () => Promise<void>,
  features = ["canvas_widget_local"],
) {
  const real = globalThis.fetch
  globalThis.fetch = (async (input) => {
    const path = String(input)
    if (path.endsWith("/info")) return new Response(JSON.stringify({ features }))
    if (path.includes("/widget/source")) return answer()
    return new Response(null, { status: 404 })
  }) as typeof fetch
  try {
    await body()
  } finally {
    globalThis.fetch = real
    await db.hostAnswers.clear()
  }
}
const widget = (more: object = {}) =>
  new Response(JSON.stringify({ widget: { ...source, ...more } }))

test("a widget is drawn from its own page, and from the kept one with its host away", async () => {
  const props = at("widget-kept")
  let online = true
  await overHost(
    () => {
      if (!online) throw new TypeError("Offline")
      return widget()
    },
    async () => {
      await mount(<HostPicture {...props} />, async () => {
        await until(() => page().includes("Thirty minutes"), "its own page")
        assert.ok(!says("Saved data"))
      })
      online = false
      await mount(<HostPicture {...props} stamp="b" />, async () => {
        await until(() => says("Saved data"), "the kept source")
        await until(() => page().includes("Thirty minutes"), "the kept page")
      })
      await assert.rejects(readWidgetSource({ ...props.host, apiKey: "different-user" }, "c1"))
    },
  )
})

test("a page with markup ahead of its head is drawn too", async () => {
  await overHost(
    () => widget({ html: `<!-- made by hand -->${source.html}` }),
    () =>
      mount(<HostPicture {...at("widget-markup")} />, async () => {
        await until(() => page().includes("Thirty minutes"), "unusual markup")
      }),
  )
})

test("a widget that can't be read says it couldn't be drawn", async () => {
  const failed = () => says("Couldn’t draw Habits")
  await overHost(
    () => new Response(null, { status: 503 }),
    () =>
      mount(<HostPicture {...at("widget-refused")} />, async () => {
        await until(failed, "a source that can't be read")
      }),
  )
  await overHost(
    () => widget(),
    () =>
      mount(<HostPicture {...at("widget-old-plugin")} />, async () => {
        await until(failed, "a plugin that sends no source")
      }),
    ["canvas_widgets"],
  )
})

test("documents an older plugin cut to a layout's fields count as partial", () => {
  const layout = { version: 1 }
  assert.equal(widgetSourceOf({ ...source, widget: { layout } }, "c1")?.partial, true)
  assert.equal(widgetSourceOf({ ...source, widget: { layout }, whole: true }, "c1")?.partial, false)
  assert.equal(widgetSourceOf(source, "c1")?.partial, false)
})

test("a widget's snapshot refuses partial counts and handles complete queries", async () => {
  const s: WidgetSource = {
    id: "c1",
    version: 1,
    docsAt: 1,
    html: source.html,
    foreign: false,
    documents: source.documents,
    partial: false,
  }
  const copy = snapshotCopy(s)
  assert.equal(await copy.count("log"), 2)
  const query = {
    method: "query" as const,
    call: 1,
    collection: "log",
    where: [{ field: "minutes", op: "gt" as const, value: 10 }],
    order: { field: "minutes", dir: "desc" as const },
    limit: 10,
    offset: 0,
  }
  assert.deepEqual(await snapshotQuery(s, query), { documents: [source.documents[0]], total: 1 })
  await assert.rejects(snapshotCopy({ ...s, partial: true }).count("log"), /incomplete/)
  await assert.rejects(snapshotQuery({ ...s, partial: true }, query), /incomplete/)
})

test("a widget's page starts at its head, with nothing the page wrote ahead of it", () => {
  assert.equal(
    headFirst(`<script>early()</script><!doctype html><html><head></head></html>`),
    undefined,
  )
  assert.equal(
    headFirst(
      `<!-- note --><!doctype html><html lang="en" onload="x()" class='a b'><head data-x><title>t</title></head><body>b</body></html>`,
    ),
    `<!doctype html><html lang="en" class='a b'><head><title>t</title></head><body>b</body></html>`,
  )
  assert.equal(headFirst("<p>no head</p>"), undefined)
})

test("forgetting a widget takes what an older build kept of it, and nothing of another's", async () => {
  const { host } = at("forgotten")
  const kinds = ["canvas-widget-source", "canvas-widget-source-whole"]
  const pictureOf = async (id: string, size: string) =>
    mediaKey(host.baseUrl, `widget:${await widgetAuthKey(host, id)}:${size}:dark`)
  for (const id of ["c1", "c2"]) {
    for (const kind of kinds)
      await keepAnswer(host.baseUrl, kind, await widgetAuthKey(host, id), source)
    for (const size of ["2x2", "4x4"])
      await db.mediaCache.put({
        key: await pictureOf(id, size),
        blob: new Blob(["x"]),
        type: "image/png",
        size: 1,
        at: 1,
      })
  }
  try {
    await forgetWidgetSource(host, "c1")
    const kept = async (id: string) => {
      const rows: boolean[] = []
      for (const kind of kinds)
        rows.push(!!(await keptAnswer(host.baseUrl, kind, await widgetAuthKey(host, id))))
      for (const size of ["2x2", "4x4"])
        rows.push(!!(await db.mediaCache.get(await pictureOf(id, size))))
      return rows
    }
    assert.deepEqual(await kept("c1"), [false, false, false, false])
    assert.deepEqual(await kept("c2"), [true, true, true, true])
  } finally {
    await db.hostAnswers.clear()
    await db.mediaCache.clear()
  }
})
