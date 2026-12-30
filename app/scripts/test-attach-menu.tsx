/**
 * The `+` menu's Files entry is offered where the bot's host advertises the plugin's `attachments`
 * feature, and refused there, with the reason, where it doesn't — so a host whose plugin predates
 * the upload route refuses at the menu instead of failing at send. The answer follows the plugin
 * features rule (`src/lib/features.ts`): a real answer is remembered for its connection, and a host
 * that was away is asked again rather than read as a no. The host is faked at the HTTP boundary and
 * the menu is read off the screen, never out of its internals.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { useState } from "react"

import { AttachMenu } from "@/components/chat/attach-menu"
import { DEFAULT_MODE, type SessionMode } from "@/lib/db"

import { fakeHost } from "./chat-next-host.ts"
import {
  botProfile,
  chatScreen,
  click,
  findAll,
  json,
  missing,
  mount,
  seedChat,
  text,
  until,
  withToasts,
} from "./component-kit.tsx"

const CHAT = "chat-attachments"

/** A host that answers its plugin's `info` with `features`, or doesn't answer at all ("away"). */
function host(features: string[] | "away", _name: string, asked: string[]) {
  // chat-next reads the session's transcript too, so the fake host answers that and the plugin's
  // info is the one read this test overrides.
  fakeHost(`chat-attachments-hermes`, { plugin: true })
  const base = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (url.pathname.includes("/plugins/gots/info")) {
      asked.push(url.pathname)
      return features === "away"
        ? json({ error: { message: "The host is away." } }, 503)
        : json({ name: "gots", version: "0.79.0", features })
    }
    return base(input as RequestInfo)
  }) as typeof fetch
  return asked
}

const infoReads = (asked: string[]) => asked.filter((path) => path.endsWith("/info")).length

const seed = (name: string) =>
  seedChat({ id: CHAT, profile: botProfile(name, { id: "bot-1", apiKey: "test-key" }) })

const CONTEXT_LABEL = "Add context"
const plus = () => document.querySelector(`[aria-label^="${CONTEXT_LABEL}"]`)
const addContext = () => document.querySelector(`[aria-label="${CONTEXT_LABEL}"]`)
const source = (label: string) =>
  findAll("button").find((button) => button.textContent?.trim() === label) ?? null

/** `disabled` would eat the tap, so a source nothing can carry is marked unavailable and stays live. */
const shut = (label: string) => source(label)?.getAttribute("aria-disabled") === "true"

const modeRows = () => findAll('[role="radiogroup"][aria-label="Mode"] [role="radio"]')
const modeRow = (name: string) => modeRows().find((row) => row.textContent?.trim() === name) ?? null
/** Each row's text is its name and nothing else, in the order the modes are listed. */
const namesOnly = () =>
  assert.deepEqual(
    modeRows().map((row) => row.textContent?.trim()),
    ["Accept edits", "Auto", "Plan"],
    "each row is its name and nothing else",
  )
const badge = () => plus()?.querySelector(":scope > span") ?? null

function ProjectMenu({
  initial = DEFAULT_MODE,
  autoAvailable,
  onMode,
}: {
  initial?: SessionMode
  autoAvailable: boolean
  onMode?: (mode: SessionMode) => void
}) {
  const [mode, setMode] = useState<SessionMode>(initial)
  return (
    <AttachMenu
      filesFeature="yes"
      imagesAvailable
      onAdd={() => {}}
      session={{
        mode,
        autoAvailable,
        onMode: (next) => {
          setMode(next)
          onMode?.(next)
        },
      }}
    />
  )
}

async function openMenu(button = addContext) {
  await until(async () => Boolean(button()), "the + button")
  await click(button())
  await until(async () => Boolean(source("Files")), "the menu's sources")
}

test("a host that advertises no attachments refuses Files at the menu, in passing", async () => {
  await seed("attach-menu-old")
  const asked: string[] = []
  host(["media"], "attach-menu-old", asked)
  await withToasts(async (said) => {
    await mount(chatScreen(CHAT), async () => {
      await openMenu()
      assert.equal(source("Files")?.hasAttribute("disabled"), false, "Files stays tappable")
      assert.equal(shut("Files"), true, "and reads as unavailable")
      assert.equal(shut("Camera"), false, "Camera is untouched")
      await click(source("Files"))
      await until(async () => said.length > 0, "the rule's own sentence, said in passing")
      assert.deepEqual(
        said,
        ["File uploads need a newer Gots plugin."],
        "a tap says why, in the rule's own sentence",
      )
      assert.ok(missing('[role="alert"]'), "and nothing is held as though the host had written it")
      assert.ok(source("Files"), "and the sheet is still open")
    })
  })
})

test("a host that advertises attachments offers Files as it always has", async () => {
  await seed("attach-menu-new")
  host(["attachments", "media"], "attach-menu-new", [])
  await mount(chatScreen(CHAT), async () => {
    await openMenu()
    assert.equal(shut("Files"), false, "Files is offered")
    assert.doesNotMatch(text(), /File uploads need/, "and there is nothing to explain")
  })
})

test("a host that was away is asked again, not remembered as a no", async () => {
  await seed("attach-menu-away")
  const asked: string[] = []
  host("away", "attach-menu-away", asked)
  await mount(chatScreen(CHAT), async () => {
    await openMenu()
    assert.equal(shut("Files"), true, "no answer, so nothing is offered")
    assert.equal(shut("Camera"), false, "a photo is still tried")
  })
  const askedWhileAway = infoReads(asked)
  assert.ok(askedWhileAway > 0, "the host was asked")
  host(["attachments"], "attach-menu-away", asked)
  await mount(chatScreen(CHAT), async () => {
    await until(async () => infoReads(asked) > askedWhileAway, "a second ask")
    await openMenu()
    assert.equal(shut("Files"), false, "the real answer fills it")
  })
})

test("the gallery picker offers clips as well as photos, and the camera stays a still", async () => {
  await seed("attach-menu-clips")
  host(["attachments", "media"], "attach-menu-clips", [])
  await mount(chatScreen(CHAT), async () => {
    await openMenu()
    const photos = document.querySelector('input[name="photos"]')
    assert.ok(photos, "the gallery's own picker")
    assert.match(photos.getAttribute("accept") ?? "", /image\/\*/, "photos")
    assert.match(photos.getAttribute("accept") ?? "", /video\/\*/, "and clips")
    assert.equal(photos.hasAttribute("multiple"), true, "as many as the message can hold")
    const camera = document.querySelector('input[name="camera"]')
    assert.equal(camera?.getAttribute("accept"), "image/*", "the camera takes a still, not a clip")
    assert.equal(camera?.hasAttribute("capture"), true)
  })
})

test("a project session's three modes read as one list of rows", async () => {
  const picked: SessionMode[] = []
  await mount(<ProjectMenu autoAvailable onMode={(mode) => picked.push(mode)} />, async () => {
    await openMenu(plus)
    await until(async () => modeRows().length === 3, "the Mode group")
    namesOnly()
    assert.equal(modeRow("Auto")?.getAttribute("aria-checked"), "true", "Auto is the mode")
    assert.equal(badge(), null, "and the + needs no badge for the default")

    await click(modeRow("Plan"))
    await until(
      async () => plus()?.getAttribute("aria-label") === "Add context, mode: Plan",
      "the + to wear Plan",
    )
    assert.deepEqual(picked, ["plan"], "the pick reaches the session")
    assert.ok(badge()?.querySelector("svg.lucide-map"), "with Plan's own mark on it")
  })
})

test("a record holding a name older builds wrote still draws, as Auto", async () => {
  // The wire can put any word on a record: sync copies what a host sends. The sheet reads it.
  await mount(<ProjectMenu initial={"theseus" as unknown as SessionMode} autoAvailable />, async () => {
    await openMenu(plus)
    await until(async () => modeRows().length === 3, "the Mode group")
    namesOnly()
    assert.equal(modeRow("Auto")?.getAttribute("aria-checked"), "true", "the sheet reads it as Auto")
    assert.equal(badge(), null, "and the + needs no badge for it")
  })
})

test("a bot without the plugin has Auto out of reach, Accept edits chosen, and no row saying why", async () => {
  const picked: SessionMode[] = []
  await mount(<ProjectMenu autoAvailable={false} onMode={(mode) => picked.push(mode)} />, async () => {
    await openMenu(plus)
    await until(async () => modeRows().length === 3, "the Mode group")
    namesOnly()
    assert.equal(modeRow("Auto")?.hasAttribute("disabled"), true, "Auto cannot be picked")
    assert.equal(
      modeRow("Auto")?.getAttribute("aria-checked"),
      "false",
      "so it is not the one shown",
    )
    assert.equal(
      modeRow("Accept edits")?.getAttribute("aria-checked"),
      "true",
      "the mode the session runs in shows instead",
    )
    assert.equal(badge(), null, "the + wears no badge for it")
    assert.equal(plus()?.getAttribute("aria-label"), "Add context", "and its label is plain")

    await click(modeRow("Accept edits"))
    await until(async () => picked.length === 1, "the pick")
    assert.deepEqual(picked, ["accept_edits"], "and the row it shows is still the reader's to pick")
  })
})
