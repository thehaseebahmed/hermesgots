/**
 * A note in the Previewer: the markdown is read from the URL the host signed for the file and drawn
 * as the thread draws a reply, Download is in the bar for a note alone, a note has no pencil, no Save
 * and no Delete, and a read that failed says so in the app's words and reads again on Try again. A
 * library's folder steps its notes with its photos.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { LibraryTree } from "@/components/library"
import type { HermesConfig, LibraryFolder } from "@/lib/hermes"

import {
  click,
  find,
  findText,
  labelled,
  mediaHost,
  mediaReads,
  missing,
  mountMarkdown,
  spyOpen,
  text,
  until,
  withNotes,
} from "./component-kit.tsx"

const KEY = "k"
const config: HermesConfig = { baseUrl: "http://bot.test", apiKey: KEY }

const NOTE = "# Cleanup report\n\n- freed 2 GB\n- nothing lost\n"

const FOLDER = "/home/h/.hermes/library/library-tab"

/** A folder of a note and a photo, the note newest, so the tree draws it first. */
const folders: LibraryFolder[] = [
  {
    name: "library-tab",
    files: [
      {
        name: "cleanup-report.md",
        path: `${FOLDER}/cleanup-report.md`,
        folder: "library-tab",
        worktree: "a-session",
        size: NOTE.length,
        at: 2,
      },
      {
        name: "chart.png",
        path: `${FOLDER}/chart.png`,
        folder: "library-tab",
        worktree: "a-session",
        size: 2048,
        at: 1,
      },
    ],
  },
]

const tree = () => (
  <LibraryTree config={config} folders={folders} order={{ key: "date", dir: "desc" }} />
)

const row = (name: string) => findText("button", name)
const panel = () => find('[role="dialog"]')
const panelText = () => (panel()?.textContent ?? "").replace(/\s+/g, " ")

/** Opens the folder and taps the note, waiting until its markdown is drawn. */
async function openNote() {
  await click(row("library-tab"))
  await until(async () => row("cleanup-report.md") !== null, "the folder's files")
  await click(row("cleanup-report.md"))
  await until(async () => find('[data-slot="note"] h1') !== null, "the note, drawn as markdown")
}

test("a note the app lists opens in the Previewer, drawn as the markdown it is", async () => {
  const asked = mediaHost({ bytes: () => NOTE })
  const browser = spyOpen()
  try {
    await mountMarkdown(tree(), async () => {
      await openNote()
      assert.equal(find('[data-slot="note"] h1')?.textContent, "Cleanup report", "its heading")
      assert.deepEqual(
        [...document.querySelectorAll('[data-slot="note"] li')].map((one) => one.textContent),
        ["freed 2 GB", "nothing lost"],
        "and its list",
      )
      assert.equal(browser.opened.length, 0, "a note stays in the app")
      assert.ok(labelled("button", "Download"), "the bar offers Download")
      assert.equal(missing("[data-file-edit]"), true, "no pencil")
      assert.equal(missing('[aria-label="Save"]'), true, "no Save")
      assert.equal(missing('[aria-label="Delete"]'), true, "no Delete")
      assert.deepEqual(
        mediaReads(asked).map((path) => path.split("/").pop()),
        ["cleanup-report.md"],
        "the tap signs the note's URL, and nothing else",
      )
    })
  } finally {
    browser.restore()
    mediaHost()
  }
})

test("Download hands over the note's own words, under its own name", async () => {
  mediaHost({ bytes: () => NOTE })
  const real = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
  const clicked: { name: string; href: string }[] = []
  const Anchor = document.createElement("a").constructor as typeof HTMLAnchorElement
  const realClick = Anchor.prototype.click
  URL.createObjectURL = () => "blob:note"
  URL.revokeObjectURL = () => {}
  Anchor.prototype.click = function click(this: HTMLAnchorElement) {
    clicked.push({ name: this.download, href: this.href })
  }
  try {
    await withNotes(async (said) => {
      await mountMarkdown(tree(), async () => {
        await openNote()
        await click(labelled("button", "Download"))
        assert.deepEqual(
          clicked.map((one) => [one.name, one.href]),
          [["cleanup-report.md", "blob:note"]],
          "the note is saved under its own name, from the words it holds",
        )
        await until(async () => said.includes("Saved cleanup-report.md"), "the app's word that it went")
      })
    })
  } finally {
    Anchor.prototype.click = realClick
    URL.createObjectURL = real.create
    URL.revokeObjectURL = real.revoke
    mediaHost()
  }
})

test("a note that failed to read says so, and Try again reads it again", async () => {
  mediaHost({ bytes: () => NOTE })
  const serving = globalThis.fetch
  let refusing = true
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost")
    if (refusing && url.pathname.endsWith("/plugins/gots/media"))
      return new Response("no", { status: 404 })
    return serving(input as RequestInfo, init)
  }) as typeof fetch
  try {
    await mountMarkdown(tree(), async () => {
      await click(row("library-tab"))
      await until(async () => row("cleanup-report.md") !== null, "the folder's files")
      await click(row("cleanup-report.md"))
      await until(
        async () => panelText().includes("The host answered 404."),
        "the host's own sentence for a file it couldn't serve",
      )
      assert.equal(missing('[data-slot="note"] h1'), true, "no half-drawn document")

      refusing = false
      await click(findText("button", "Try again"))
      await until(async () => find('[data-slot="note"] h1') !== null, "the note, read again")
      assert.equal(panelText().includes("The host answered 404."), false, "the sentence went with it")
    })
  } finally {
    globalThis.fetch = serving
    mediaHost()
  }
})

test("a folder's notes step with its photos, and a photo still opens where it did", async () => {
  mediaHost({ bytes: () => NOTE })
  try {
    await mountMarkdown(tree(), async () => {
      await click(row("library-tab"))
      await until(async () => row("chart.png") !== null, "the folder's files")
      await click(row("chart.png"))
      await until(async () => find("img[alt='chart.png']") !== null, "the photo in the Previewer")
      // The tree draws the note first, newest first: the photo is the second of the folder's two.
      assert.equal(panelText().includes("2 of 2"), true, "the photo is second of the folder's two")

      await click(labelled("button", "Previous"))
      await until(async () => find('[data-slot="note"] h1') !== null, "the note, stepped onto")
      assert.equal(panelText().includes("1 of 2"), true, "and the note before it")
      assert.equal(text().includes("# Cleanup report"), false, "drawn as markdown, not as its source")
    })
  } finally {
    mediaHost()
  }
})
