import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter } from "react-router"
import { BOTS } from "@/components/bots"
import { ContinuousTalkProvider, useTalkContext } from "@/components/continuous-talk-provider"
import { SettingsList } from "@/screens/settings-place"
import { GuidesCard } from "@/components/settings-guides"
import { TalkController } from "@/lib/continuous-talk-controller"
import { db } from "@/lib/db"
import { orderRecord } from "@/lib/canvas-order"
import { writeSyncServer } from "@/lib/link-host"
import { syncAppSettings } from "@/lib/place-order-sync"
import { startSync } from "@/lib/sync"
import {
  finishTalkOnboarding,
  TALK_ONBOARDING_KEY,
  talkOnboardingEntry,
} from "@/lib/talk-onboarding-state"
import type { DocTransport } from "@/lib/doc-transport"
import { click, find, mount, until } from "./component-kit"

const button = (words: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === words) ?? null
const control = (label: string) => find(`[aria-label="${label}"]`)
const active = () => Boolean(find("[data-talk-tour-layer]"))
const host = { baseUrl: "https://test.invalid/v1", apiKey: "fixture" }
function Launches() {
  const talk = useTalkContext()!
  return (
    <>
      <button
        disabled={!talk.available}
        onClick={() => talk.launch(BOTS[0], host, { ready: true, mode: "gpt-live" })}
      >
        First bot
      </button>
      <button
        disabled={!talk.available}
        onClick={() => talk.launch(BOTS[1], host, { ready: true, mode: "chained" })}
      >
        Second bot
      </button>
    </>
  )
}

test("the guide card presents alphabetized, actionable Calls and Speech-to-text rows", async () => {
  const actions: string[] = []
  await mount(
    <GuidesCard onTalk={() => actions.push("calls")} onHostStt={() => actions.push("stt")} />,
    async () => {
      const rows = [...document.querySelectorAll("button")]
      assert.equal(rows.length, 2)
      assert.match(rows[0].textContent ?? "", /^Calls/)
      assert.match(rows[1].textContent ?? "", /^Speech-to-text/)
      await click(rows[0])
      await click(rows[1])
      assert.deepEqual(actions, ["calls", "stt"])
    },
  )
})

test("first launch practices actual call controls with no host or microphone; only Start call launches", async () => {
  await db.settings.delete(TALK_ONBOARDING_KEY)
  writeSyncServer(null)
  let starts = 0
  let realBot: string | undefined
  const original = TalkController.prototype.start
  const previous = globalThis.fetch
  let requests = 0
  globalThis.fetch = async () => {
    requests++
    throw new Error("practice never requests a host")
  }
  TalkController.prototype.start = async function () {
    starts++
    realBot = (this as unknown as { botId: string }).botId
    ;(this as unknown as { state(s: string): void }).state("listening")
  }
  try {
    await mount(
      <MemoryRouter>
        <ContinuousTalkProvider>
          <Launches />
        </ContinuousTalkProvider>
      </MemoryRouter>,
      async () => {
        await click(button("First bot"))
        await until(() => Boolean(find('[data-talk-tour="welcome"]')), "first run opens the tour")
        assert.match(document.body.textContent ?? "", /GPT-Live/)
        await click(button("Not now"))
        assert.equal(await talkOnboardingEntry(), undefined)
        assert.equal(starts, 0)
        await click(button("First bot"))
        await until(active, "dismissal did not complete")
        assert.ok(
          find('[role="alertdialog"][aria-label="Try a call?"]'),
          "same neutral start dialog as Host STT",
        )
        await click(button("Guide me"))
        await click(button("Try a request"))
        assert.ok(
          find('[data-setup-anchor="talk-guide-mute"]')?.getAttribute("aria-describedby"),
          "coach describes the actual mute control",
        )
        assert.match(document.body.textContent ?? "", /Try mute/)
        await click(control("Mute microphone"))
        await click(control("Unmute microphone"))
        assert.equal(control("Toggle captions"), null, "current call shows captions automatically")
        assert.match(document.body.textContent ?? "", /clear morning/)
        await click(control("Show transcript"))
        assert.match(document.body.textContent ?? "", /agenda today/)
        await click(control("Back to call"))
        await click(button("Try a work request"))
        const work = [...document.querySelectorAll("button")].find((b) =>
          b.textContent?.includes("3 sessions working"),
        )
        await click(work ?? null)
        const job = [...document.querySelectorAll("button")].find((b) =>
          b.textContent?.includes("Caching options"),
        )
        await click(job ?? null)
        assert.ok(find("[data-talk-compact]"))
        await click(control("Expand call"))
        await click(control("End call"))
        assert.ok(find('[data-talk-tour="complete"]'))
        assert.equal(starts, 0)
        assert.equal(requests, 0)
        assert.equal(await talkOnboardingEntry(), undefined)
        await click(button("Start call"))
        await until(() => starts === 1 && !active(), "explicit live launch")
        assert.equal(realBot, BOTS[0].id)
        assert.ok(await talkOnboardingEntry())
      },
    )
    // Another bot does not reopen the onboarding and the pinned target is the second bot.
    await mount(
      <MemoryRouter>
        <ContinuousTalkProvider>
          <Launches />
        </ContinuousTalkProvider>
      </MemoryRouter>,
      async () => {
        await click(button("Second bot"))
        await until(() => starts === 2, "returning app launches another bot directly")
        assert.equal(realBot, BOTS[1].id)
        assert.equal(active(), false)
      },
    )
  } finally {
    TalkController.prototype.start = original
    globalThis.fetch = previous
    await db.settings.delete(TALK_ONBOARDING_KEY)
  }
})

test("deliberate skip completes across bots; Settings replay does not erase the completion", async () => {
  await db.settings.delete(TALK_ONBOARDING_KEY)
  try {
    await mount(
      <MemoryRouter>
        <ContinuousTalkProvider>
          <Launches />
          <SettingsList
            onOpen={() => undefined}
            onHostStt={() => assert.fail("Talk is not bot-scoped")}
          />
        </ContinuousTalkProvider>
      </MemoryRouter>,
      async () => {
        await click(button("First bot"))
        await until(active, "tour opens")
        await click(button("Guide me"))
        await click(button("Skip tour"))
        await until(() => !active(), "skip closes it")
        const entry = await talkOnboardingEntry()
        assert.ok(entry)
        const replay = [...document.querySelectorAll("button")].find(
          (b) => b.textContent?.includes("Calls") && b.textContent?.includes("Try a practice call"),
        )
        await click(replay ?? null)
        await until(active, "Settings opens the same tour")
        await click(button("Guide me"))
        await click(control("End call"))
        assert.equal(button("Start call"), null, "replay has no target for a real call")
        await click(button("Done"))
        await until(() => !active(), "replay is closed")
        assert.deepEqual(
          await talkOnboardingEntry(),
          entry,
          "replay has not rewritten or cleared completion",
        )
      },
    )
  } finally {
    await db.settings.delete(TALK_ONBOARDING_KEY)
  }
})

test("one settings document shares completion across devices, binds its group, and respects forget", async () => {
  const groups = new Map<string, Record<string, unknown>>()
  const server = (group: string) => ({ url: "https://sync.invalid", key: "test", group })
  function transport(group: string): DocTransport {
    return {
      async getDoc<T>(name: string) {
        assert.equal(name, "settings")
        return { etag: "1", data: structuredClone(groups.get(group) ?? {}) as T }
      },
      async putDoc(name, data) {
        assert.equal(name, "settings")
        groups.set(group, structuredClone(data) as Record<string, unknown>)
        return true
      },
      async deleteDoc() {
        assert.fail("must not delete settings")
      },
    }
  }
  try {
    await db.settings.delete(TALK_ONBOARDING_KEY)
    writeSyncServer(null)
    await finishTalkOnboarding()
    writeSyncServer(server("one"))
    await syncAppSettings(transport("one"), () => true, "one")
    const entry = await talkOnboardingEntry("one")
    assert.ok(entry)
    assert.deepEqual(groups.get("one")?.[TALK_ONBOARDING_KEY], entry)
    // A clean second device learns the app-wide answer while unrelated records survive.
    await db.settings.delete(TALK_ONBOARDING_KEY)
    groups.get("one")!.unrelated = { at: 2, value: true }
    await syncAppSettings(transport("one"), () => true, "one")
    assert.deepEqual(await talkOnboardingEntry("one"), entry)
    assert.deepEqual(groups.get("one")!.unrelated, { at: 2, value: true })
    writeSyncServer(server("two"))
    await syncAppSettings(transport("two"), () => true, "two")
    assert.equal(await talkOnboardingEntry("two"), undefined)
    assert.equal(groups.get("two")?.[TALK_ONBOARDING_KEY], undefined)
    assert.equal(
      await finishTalkOnboarding("one"),
      false,
      "stale tour cannot complete another group's onboarding",
    )
    await db.settings.delete(TALK_ONBOARDING_KEY)
    await syncAppSettings(transport("one"), () => false, "one")
    assert.equal(
      await talkOnboardingEntry("one"),
      undefined,
      "late sync after forget cannot recreate the record",
    )
  } finally {
    writeSyncServer(null)
    await db.settings.delete(TALK_ONBOARDING_KEY)
  }
})

test("a fresh device's first launch reads the synced completion, with no settings write", async () => {
  const previous = globalThis.fetch
  const original = TalkController.prototype.start
  let starts = 0
  let reads = 0
  writeSyncServer({ url: "https://sync.invalid", key: "fixture", group: "shared" })
  await db.settings.delete(TALK_ONBOARDING_KEY)
  TalkController.prototype.start = async function () {
    starts++
    ;(this as unknown as { state(s: string): void }).state("listening")
  }
  globalThis.fetch = async (input, init) => {
    assert.match(String(input), /\/sync\/docs\/settings$/)
    assert.equal(init?.method, "GET")
    reads++
    return new Response(
      JSON.stringify({ etag: "v1", data: { [TALK_ONBOARDING_KEY]: { at: 1, value: 1 } } }),
      { headers: { "Content-Type": "application/json" } },
    )
  }
  try {
    await mount(
      <MemoryRouter>
        <ContinuousTalkProvider>
          <Launches />
        </ContinuousTalkProvider>
      </MemoryRouter>,
      async () => {
        await click(button("First bot"))
        await until(
          () => starts === 1,
          "the already-completed tour does not appear on another device",
        )
        assert.equal(reads, 1)
        assert.equal(active(), false)
        assert.deepEqual(await talkOnboardingEntry("shared"), { at: 1, value: 1 })
      },
    )
  } finally {
    globalThis.fetch = previous
    TalkController.prototype.start = original
    writeSyncServer(null)
    await db.settings.delete(TALK_ONBOARDING_KEY)
  }
})

test("deferring practice rechecks remote completion; completed devices need no extra settings read", async () => {
  const request = globalThis.fetch
  const start = TalkController.prototype.start
  const group = "another-device"
  const entry = { at: 5, value: 1 }
  let reads = 0
  let starts = 0
  let finishedElsewhere = false
  writeSyncServer({ url: "https://sync.invalid", key: "fixture", group })
  await db.settings.delete(TALK_ONBOARDING_KEY)
  TalkController.prototype.start = async function () {
    starts++
    ;(this as unknown as { state(s: string): void }).state("listening")
  }
  globalThis.fetch = async (input, init) => {
    assert.match(String(input), /\/sync\/docs\/settings$/)
    assert.equal(init?.method, "GET")
    reads++
    return new Response(
      JSON.stringify({
        etag: "v1",
        data: finishedElsewhere ? { [TALK_ONBOARDING_KEY]: entry } : {},
      }),
      { headers: { "Content-Type": "application/json" } },
    )
  }
  try {
    await mount(
      <MemoryRouter>
        <ContinuousTalkProvider>
          <Launches />
        </ContinuousTalkProvider>
      </MemoryRouter>,
      async () => {
        await click(button("First bot"))
        await until(active, "the first tap offers practice")
        await click(button("Not now"))
        assert.equal(await talkOnboardingEntry(group), undefined)
        assert.equal(reads, 1)
        assert.equal(starts, 0)
        finishedElsewhere = true
        await click(button("First bot"))
        await until(() => starts === 1, "the second tap learns another device completed it")
        assert.equal(active(), false)
        assert.equal(reads, 2)
        assert.deepEqual(await talkOnboardingEntry(group), entry)
      },
    )
    await mount(
      <MemoryRouter>
        <ContinuousTalkProvider>
          <Launches />
        </ContinuousTalkProvider>
      </MemoryRouter>,
      async () => {
        await click(button("Second bot"))
        await until(() => starts === 2, "subsequent calls start directly")
        assert.equal(active(), false)
        assert.equal(reads, 2, "the local completion is enough")
      },
    )
  } finally {
    writeSyncServer(null)
    await db.settings.delete(TALK_ONBOARDING_KEY)
    globalThis.fetch = request
    TalkController.prototype.start = start
  }
})

test("a stale first-tap response cannot start a call after switching sync groups; offline newcomers can practice", async () => {
  const request = globalThis.fetch
  const start = TalkController.prototype.start
  let release: ((response: Response) => void) | undefined
  let starts = 0
  TalkController.prototype.start = async function () {
    starts++
  }
  globalThis.fetch = () =>
    new Promise<Response>((resolve) => {
      release = resolve
    })
  const server = (group: string) => ({ url: "https://sync.invalid", key: "fixture", group })
  try {
    await db.settings.delete(TALK_ONBOARDING_KEY)
    writeSyncServer(server("old"))
    await mount(
      <MemoryRouter>
        <ContinuousTalkProvider>
          <Launches />
        </ContinuousTalkProvider>
      </MemoryRouter>,
      async () => {
        await click(button("First bot"))
        await until(() => !!release, "first tap is reading the original group")
        writeSyncServer(server("new"))
        release!(
          new Response(JSON.stringify({ data: { [TALK_ONBOARDING_KEY]: { at: 4, value: 1 } } })),
        )
        await until(() => !button("First bot")?.disabled, "stale launch released")
        assert.equal(starts, 0)
        assert.equal(active(), false)
        assert.equal(await talkOnboardingEntry("new"), undefined)
        globalThis.fetch = async () => {
          throw new Error("offline")
        }
        await click(button("First bot"))
        await until(active, "offline first-time launch offers local practice")
        await click(button("Not now"))
        assert.equal(starts, 0)
        assert.equal(await talkOnboardingEntry("new"), undefined)
      },
    )
  } finally {
    writeSyncServer(null)
    await db.settings.delete(TALK_ONBOARDING_KEY)
    globalThis.fetch = request
    TalkController.prototype.start = start
  }
})

test("the foreground small-document poll adopts Calls completion and Canvas layout together", async () => {
  const request = globalThis.fetch
  const timer = window.setInterval
  let poll: (() => void) | undefined
  const reads = new Set<string>()
  const group = "both-documents"
  try {
    writeSyncServer(null)
    await db.settings.delete(TALK_ONBOARDING_KEY)
    orderRecord.reset()
    window.setInterval = ((callback: TimerHandler, delay?: number) => {
      if (delay === 30_000 && typeof callback === "function") poll = callback as () => void
      return 1
    }) as typeof window.setInterval
    startSync()
    assert.ok(poll, "the periodic settings and appearance pass was installed")
    writeSyncServer({ url: "https://sync.invalid", key: "fixture", group })
    globalThis.fetch = async (input, init) => {
      const match = /\/sync\/docs\/(settings|appearance)$/.exec(String(input))
      assert.ok(match, "the small pass reads only settings and appearance")
      assert.equal(init?.method, "GET")
      reads.add(match[1])
      return new Response(
        JSON.stringify({
          etag: "v1",
          data:
            match[1] === "settings"
              ? { [TALK_ONBOARDING_KEY]: { at: 9, value: 1 } }
              : {
                  theme: { at: 9, value: "amoled" },
                  canvasOrder: { at: 9, value: ["bot/canvas"] },
                },
        }),
        { headers: { "Content-Type": "application/json" } },
      )
    }
    poll()
    await until(
      () => reads.size === 2 && orderRecord.read()[0] === "bot/canvas",
      "the small pass adopted the remote canvas layout",
    )
    for (let attempt = 0; attempt < 20 && !(await talkOnboardingEntry(group)); attempt++)
      await new Promise((resolve) => setTimeout(resolve, 10))
    assert.deepEqual(await talkOnboardingEntry(group), { at: 9, value: 1 })
    assert.deepEqual([...reads].sort(), ["appearance", "settings"])
  } finally {
    writeSyncServer(null)
    await db.settings.delete(TALK_ONBOARDING_KEY)
    localStorage.removeItem("gots-next:canvas-order")
    localStorage.removeItem("gots-next:canvas-order-at")
    orderRecord.reset()
    window.setInterval = timer
    globalThis.fetch = request
  }
})
