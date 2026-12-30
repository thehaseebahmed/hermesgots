/**
 * A bot's files, on screens of their own: the file's name in the bar, its words drawn as the markdown
 * it is, a pencil that turns them into the text behind them with Save in its place, and a `…` that
 * downloads or deletes the file.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { db } from "@/lib/db"
import { saveProfileFile, useProfileFiles } from "@/lib/profile-files"
import { SettingsPage } from "@/routes/settings"
import {
  Path,
  botProfile,
  click,
  find,
  findAll,
  json,
  missing,
  mount,
  path,
  seedSettings,
  text,
  type,
  until,
  withToasts,
  wordsOf,
} from "./component-kit.tsx"

const settings = (entry: string) => (
  <MemoryRouter initialEntries={[entry]}>
    <Path />
    <Routes>
      <Route path="/settings/:section?/:botId?/:tab?/:sub?" element={<SettingsPage />} />
    </Routes>
  </MemoryRouter>
)

/** A bot whose host answers the profile's files, and records what a save and a removal sent it. */
async function seedWithFiles() {
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.clear()
  await db.profiles.put(botProfile("files", { id: "bot-1", seenAt: Date.now() }))
  const sent: { id: string; text?: string }[] = []
  let files = [
    {
      id: "soul",
      path: "SOUL.md",
      text: "# Soul\n\nYou are **Verity**.",
      modified: Date.UTC(2026, 10, 16),
    },
    { id: "user", path: "memories/USER.md", text: "The reader is Jack.", modified: null },
    { id: "memory", path: "memories/MEMORY.md", text: "", modified: null },
  ]
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (!url.pathname.includes("/plugins/gots/profile-files"))
      return json({ error: { message: "no route" } }, 404)
    if (init?.method === "POST" && url.pathname.endsWith("/remove")) {
      const body = JSON.parse(String(init.body)) as { id: string }
      sent.push(body)
      files = files.map((one) => (one.id === body.id ? { ...one, text: "", modified: null } : one))
      return json({ files })
    }
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { id: string; text: string }
      sent.push(body)
      files = files.map((one) =>
        one.id === body.id ? { ...one, text: body.text, modified: Date.UTC(2026, 11, 7) } : one,
      )
      return json({ files })
    }
    return json({ files })
  }) as unknown as typeof fetch
  return { sent }
}

/** The bar's one control of a name, as its `aria-label` says it. */
const control = (label: string) =>
  findAll("button").find((one) => one.getAttribute("aria-label") === label) ?? null
const field = () => find("#profile-file-soul") as HTMLTextAreaElement | null
const barTitle = () => find("[data-slot='header-title']")?.textContent?.trim() ?? ""

test("a file's card opens the file on a screen of its own, drawn as the markdown it is", async () => {
  await seedWithFiles()
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => findAll("[data-profile-file-card]").length === 3, "the three cards")
    assert.deepEqual(
      findAll("[data-profile-file-card]").map((one) => one.getAttribute("data-profile-file-card")),
      ["soul", "user", "memory"],
      "soul, user and memory, in the order the host lists them",
    )
    assert.match(wordsOf(find('[data-profile-file-card="soul"]')), /11\/16\/2026/)
    assert.match(wordsOf(find('[data-profile-file-card="user"]')), /Not written yet/)

    await click(find('[data-profile-file-card="soul"]'))
    assert.equal(path(), "/settings/bots/bot-1/bot/soul", "the file has an address of its own")
    await until(async () => Boolean(find("[data-profile-file-screen='soul']")), "the file's screen")
    assert.equal(barTitle(), "SOUL.md", "the file's name heads it")
    assert.ok(find("[data-slot='markdown']"), "and its words are drawn as markdown")
    assert.ok(
      find("[data-profile-file-screen='soul'] [data-slot='note']"),
      "through the one note body the Previewer draws a note with",
    )
    await until(
      async () => /You are Verity\./.test(text()) && !text().includes("**"),
      "the markdown read as text, not as asterisks",
    )
    assert.ok(!field(), "and nothing typed into until the reader asks to edit")
  })
})

test("a file nobody wrote reads as an empty state, and the bar's pencil is its one way in", async () => {
  await seedWithFiles()
  await mount(settings("/settings/bots/bot-1/bot/memory"), async () => {
    await until(
      async () => Boolean(find("[data-profile-file-screen='memory']")),
      "the file's screen",
    )
    await until(async () => Boolean(find("[data-slot='profile-file-empty']")), "the empty state")
    assert.equal(
      wordsOf(find("[data-slot='profile-file-empty']")),
      "Nothing written here yet.",
      "one sentence, saying the file holds nothing",
    )
    assert.ok(
      find("[data-slot='profile-file-empty'] svg"),
      "wearing the mark its card on the profile wears",
    )
    assert.ok(!find("[data-slot='note']"), "with no note drawn over words that aren't there")
    assert.ok(
      !findAll("button").some((one) => wordsOf(one) === "Write it"),
      "and no second CTA repeating the pencil the bar already holds",
    )
    assert.ok(control("Edit"), "the pencil is the way in")

    await click(control("Edit"))
    await until(async () => Boolean(find("#profile-file-memory")), "the editor it opens")
    assert.ok(!find("[data-slot='profile-file-empty']"), "with the empty state gone")
    assert.equal(
      (find("#profile-file-memory") as HTMLTextAreaElement).value,
      "",
      "on the nothing the file holds",
    )
  })
})

test("the pencil shows the text behind the markdown, and Save writes the file", async () => {
  const { sent } = await seedWithFiles()
  await mount(settings("/settings/bots/bot-1/bot/soul"), async () => {
    await until(async () => Boolean(control("Edit")), "the pencil")
    await click(control("Edit"))
    await until(async () => Boolean(field()), "the field")
    assert.equal(field()!.value, "# Soul\n\nYou are **Verity**.", "the text it was written in")
    await type(field()!, "# Soul\n\nYou are Verity, and you are kind.")
    await click(control("Save"))
    await until(async () => sent.length === 1, "the write")
    assert.deepEqual(sent[0], { id: "soul", text: "# Soul\n\nYou are Verity, and you are kind." })
    await until(async () => Boolean(find("[data-slot='markdown']")), "the file, drawn again")
    await until(async () => !field(), "with the word behind the markdown no longer on screen")
  })
})

test("a back that would throw unsaved words away asks first, and discarding leaves", async () => {
  await seedWithFiles()
  await mount(settings("/settings/bots/bot-1/bot/soul"), async () => {
    await until(async () => Boolean(control("Edit")), "the pencil")
    await click(control("Edit"))
    await until(async () => Boolean(field()), "the field")
    await type(field()!, "Half a thought")
    await click(control("Leave the editor"))
    assert.ok(find("[role='alertdialog']"), "the back asks")
    await click(
      findAll("[role='alertdialog'] button").find((one) => wordsOf(one) === "Keep editing") ?? null,
    )
    assert.ok(Boolean(field()), "keeping the edit stays in it")

    await click(control("Leave the editor"))
    await click(
      findAll("[role='alertdialog'] button").find((one) => wordsOf(one) === "Discard") ?? null,
    )
    await until(async () => Boolean(find("[data-profile-files]")), "the profile's cards")
  })
})

test("an edit nothing was typed in leaves without a word", async () => {
  await seedWithFiles()
  await mount(settings("/settings/bots/bot-1/bot/soul"), async () => {
    await until(async () => Boolean(control("Edit")), "the pencil")
    await click(control("Edit"))
    await until(async () => Boolean(field()), "the field")
    await click(control("Leave the editor"))
    assert.ok(!field(), "the screen goes back to reading the file")
    assert.ok(find("[data-slot='markdown']"), "drawn as markdown again")
    assert.ok(missing("[role='alertdialog']"), "with nothing asked")
  })
})

test("the file's menu offers a download and a deletion", async () => {
  const { sent } = await seedWithFiles()
  await mount(settings("/settings/bots/bot-1/bot/soul"), async () => {
    await until(async () => Boolean(find('button[aria-label="File options"]')), "the menu")
    await click(find('button[aria-label="File options"]'))
    await until(async () => Boolean(find('[data-file-action="download"]')), "the menu's rows")
    assert.match(wordsOf(find('[data-file-action="download"]')), /Download/)
    await click(find('[data-file-action="delete"]'))
    assert.ok(find("[role='alertdialog']"), "deleting asks first")
    await click(
      findAll("[role='alertdialog'] button").find((one) => wordsOf(one) === "Delete") ?? null,
    )
    await until(async () => sent.length === 1, "the removal")
    assert.deepEqual(sent[0], { id: "soul" })
  })
})

test("a host that can't read the files still draws the three tiles, and a press says why", async () => {
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.clear()
  await db.profiles.put(botProfile("files-away", { id: "bot-1" }))
  globalThis.fetch = (async () =>
    json({ error: { message: "no route" } }, 404)) as unknown as typeof fetch
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(
      async () => findAll("[data-profile-file-card]").length === 3,
      "the bot's three tiles",
    )
    assert.deepEqual(
      findAll("[data-profile-file-card]").map((one) => one.getAttribute("data-profile-file-card")),
      ["soul", "user", "memory"],
      "soul, user and memory, whatever the host answered",
    )
    assert.match(
      wordsOf(find('[data-profile-file-card="soul"]')),
      /Couldn't read/,
      "the tile says the host didn't answer",
    )
    await withToasts(async (said) => {
      await click(find('[data-profile-file-card="soul"]'))
      await until(
        async () => said.some((one) => /Couldn't read this bot's files/.test(one)),
        "the toast a press on a dead host says",
      )
    })
    assert.equal(path(), "/settings/bots/bot-1/profile", "and no file screen opens")
  })
})

test("a read that lands after a save leaves the saved words in place", async () => {
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.clear()
  await db.profiles.put(botProfile("stale-read", { id: "bot-1" }))
  const old = [
    { id: "soul", path: "SOUL.md", text: "# Soul\n\nOld words.", modified: 1 },
    { id: "user", path: "memories/USER.md", text: "", modified: null },
    { id: "memory", path: "memories/MEMORY.md", text: "", modified: null },
  ]
  const saved = [
    { id: "soul", path: "SOUL.md", text: "# Soul\n\nNew words.", modified: 2 },
    old[1],
    old[2],
  ]
  let release = () => {}
  const gate = new Promise<void>((done) => {
    release = done
  })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (!url.pathname.includes("/plugins/gots/profile-files")) return json({})
    if (init?.method === "POST") return json({ files: saved })
    // The read the probe opened with is held until the save has landed.
    await gate
    return json({ files: old })
  }) as unknown as typeof fetch
  const profile = botProfile("stale-read", { id: "bot-1" })
  // The rule's own answer, drawn by a probe: what the store holds for the soul is the whole of what
  // the file screen would read.
  const Probe = () => {
    const files = useProfileFiles(profile)
    return <p data-soul>{files?.find((one) => one.id === "soul")?.text ?? ""}</p>
  }
  await mount(<Probe />, async () => {
    await until(async () => Boolean(find("[data-soul]")), "the probe")
    await saveProfileFile(profile, "soul", "# Soul\n\nNew words.")
    await act(async () => {
      release()
    })
    assert.match(wordsOf(find("[data-soul]")), /New words\./, "the saved words stand")
  })
})

test("a save the host refuses keeps the editor open, with the words it was refused", async () => {
  const files = [
    { id: "soul", path: "SOUL.md", text: "# Soul\n\nYou are **Verity**.", modified: 1 },
    { id: "user", path: "memories/USER.md", text: "The reader is Jack.", modified: null },
    { id: "memory", path: "memories/MEMORY.md", text: "", modified: null },
  ]
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.clear()
  await db.profiles.put(botProfile("refused-save", { id: "bot-1" }))
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (!url.pathname.includes("/plugins/gots/profile-files"))
      return json({ error: { message: "no route" } }, 404)
    if (init?.method === "POST")
      return json({ error: { message: "That file is larger than 256 KB." } }, 400)
    return json({ files })
  }) as unknown as typeof fetch
  await mount(settings("/settings/bots/bot-1/bot/soul"), async () => {
    await until(async () => Boolean(control("Edit")), "the pencil")
    await click(control("Edit"))
    const field = () => find("#profile-file-soul") as HTMLTextAreaElement | null
    await until(async () => Boolean(field()), "the field")
    await type(field()!, "# Soul\n\nToo much to take")

    // The profile is not a `Screen`, so the file screen's hold has nowhere to draw a refusal and
    // says it in passing instead — but the draft is the editor's, and a refused write keeps it.
    await withToasts(async (said) => {
      await click(control("Save"))
      await until(
        async () => said.some((one) => /larger than 256 KB/.test(one)),
        "the host's refusal",
      )
      assert.ok(field(), "the editor stays open")
      assert.equal(field()?.value, "# Soul\n\nToo much to take", "with the words it could not save")
    })
  })
})
