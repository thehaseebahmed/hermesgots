import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from "react-router"
import { LineupScreen } from "@/screens/lineup-hub"
import { forgetPluginInfo } from "@/lib/plugin-info"
import { BotHubScreen } from "@/screens/bot-hub"
import { db, speechSetupKey, deleteProfile } from "@/lib/db"
import { setLayout } from "@/lib/layout-choice"
import { click, find, mount, settle, until } from "./component-kit"

setLayout("spotlight")
const host = { baseUrl: "https://speech-setup.invalid/v1", apiKey: "test-host-key" }
const botId = "speech-setup-test"
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
const button = (text: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) ?? null
const matching = (text: string, context: ParentNode = document) =>
  [...context.querySelectorAll("button")].find((b) => b.textContent?.includes(text)) ?? null
const anchored = (anchor: string) => find(`[data-setup-anchor="${anchor}"]`)
const toggle = () => find('[role="switch"][aria-label="Host STT"]')
const tip = () => find("[data-setup-tip]")?.textContent ?? ""
const stt = (on: boolean) => ({
  config: {
    fields: [{ key: "stt.enabled", kind: "boolean", section: "" }],
    values: { "stt.enabled": on },
    defaults: {},
  },
})

function fakeHost(configured = false) {
  let enabled = configured
  let provider = configured ? "local" : "none"
  let groq = false
  let localModel = "base"
  const values: Record<string, string> = {}
  const writes: { url: string; body: Record<string, unknown> }[] = []
  const before = globalThis.fetch
  let pendingRead:
    { signal?: AbortSignal | null; resolve: (response: Response) => void } | undefined
  let holdNextInfo = false
  let infoReads = 0
  const infoResponse = () =>
    json({
      features: ["speech_model", "stt_page", "stt_settings", "stt_keys"],
      dictation: { ready: enabled, provider: { name: provider } },
    })
  const answer = () => ({
    speech: {
      model: localModel,
      models: [{ name: "base" }, { name: "small" }],
      provider: { name: enabled ? provider : "none", cloud: enabled && provider !== "local" },
      stt: {
        choices: [
          { name: "local" },
          { name: "openai", key_set: true },
          { name: "groq", key_set: groq },
        ],
        values: { "stt.provider": provider, ...values },
        defaults: { "stt.openai.model": "gpt-4o-transcribe", "stt.groq.model": "whisper-large-v3" },
        models: { openai: ["gpt-4o-transcribe"], groq: ["whisper-large-v3"] },
        providers: [
          {
            name: "openai",
            env: "OPENAI_API_KEY",
            masked: "sk-t***demo",
            key_set: true,
            base_url: "",
          },
          { name: "groq", env: "GROQ_API_KEY", key_set: groq, masked: groq ? "***demo" : null },
        ],
      },
    },
  })
  globalThis.fetch = (async (input, init) => {
    const url = String(input)
    if (url.startsWith("https://older-guide.invalid/") && url.endsWith("/info"))
      return json({ features: [] })
    if (!url.startsWith("https://speech-setup.invalid/")) return new Promise(() => undefined)
    if (init?.method === "POST" && /\/(speech|stt(?:\/key|\/base-url)?|config\/stt)$/.test(url)) {
      const body = JSON.parse(String(init.body))
      writes.push({ url, body })
      if (url.endsWith("/stt")) {
        if (body.key === "stt.provider") provider = body.value
        else values[body.key] = body.value
      }
      if (url.endsWith("/stt/key") && body.provider === "groq") groq = true
      if (url.endsWith("/config/stt")) {
        enabled = body.value === true
        return json(stt(enabled))
      }
      if (url.endsWith("/speech")) {
        localModel = body.model
        return json(answer())
      }
      return json({ stt: answer().speech.stt })
    }
    if (url.endsWith("/info")) {
      infoReads++
      if (holdNextInfo) {
        holdNextInfo = false
        // Deliberately ignore cancellation until the test releases this response; even a late
        // response must never route to a new thread after the guide has been dismissed.
        return new Promise<Response>((resolve) => {
          pendingRead = { signal: init?.signal, resolve }
        })
      }
      return infoResponse()
    }
    if (url.endsWith("/config/stt")) return json(stt(enabled))
    if (url.endsWith("/speech")) return json(answer())
    return json({ error: "not found" }, 404)
  }) as typeof fetch
  return {
    writes,
    holdInfo: () => {
      holdNextInfo = true
    },
    pending: () => pendingRead,
    resolveInfo: () => {
      pendingRead?.resolve(infoResponse())
      pendingRead = undefined
    },
    infoReads: () => infoReads,
    restore: () => {
      globalThis.fetch = before
    },
  }
}
function HistoryControls() {
  const navigate = useNavigate()
  const location = useLocation()
  return (
    <>
      <button data-history-back onClick={() => navigate(-1)}>
        Browser Back
      </button>
      <button data-leave-profile onClick={() => navigate(`/bot/${botId}/threads`)}>
        Leave profile
      </button>
      <output data-route>{location.pathname}</output>
    </>
  )
}
async function profile(
  run: (mock: ReturnType<typeof fakeHost>) => Promise<void>,
  options: { settings?: boolean; configured?: boolean; seen?: boolean; lineup?: boolean } = {},
) {
  forgetPluginInfo()
  setLayout(options.lineup ? "lineup" : "spotlight")
  await db.profiles.put({
    id: botId,
    botId,
    name: "Hermes",
    ...host,
    model: "",
    createdAt: 1,
    updatedAt: 1,
  })
  if (options.seen) await db.settings.put({ key: speechSetupKey(botId), value: true })
  if (options.lineup) {
    for (const [id, name, disabled] of [
      ["older-guide", "Older bot", false],
      ["hidden-guide", "Hidden bot", true],
    ] as const) {
      await db.profiles.put({
        id,
        botId: id,
        name,
        disabled,
        baseUrl: "https://older-guide.invalid/v1",
        apiKey: "",
        model: "",
        createdAt: 2,
        updatedAt: 2,
      })
    }
  }
  const mock = fakeHost(options.configured)
  try {
    await mount(
      <MemoryRouter
        initialEntries={[
          options.lineup
            ? "/all/settings"
            : `/bot/${botId}/${options.settings ? "settings" : "profile"}`,
        ]}
      >
        <HistoryControls />
        <Routes>
          <Route path="/all/*" element={<LineupScreen />} />
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        if (options.settings)
          await until(
            () => !!matching("Speech-to-text") && !matching("Speech-to-text")?.disabled,
            "Settings guide",
          )
        else await until(() => !!toggle(), "actual Host STT switch")
        await run(mock)
      },
    )
  } finally {
    mock.restore()
    await deleteProfile(botId)
    if (options.lineup) {
      await deleteProfile("older-guide")
      await deleteProfile("hidden-guide")
    }
    setLayout("spotlight")
  }
  assert.equal(await db.settings.get(speechSetupKey(botId)), undefined)
}
async function start(mock: ReturnType<typeof fakeHost>, route: "Hermes host" | "Cloud provider") {
  await click(toggle())
  await until(() => !!button("Guide me"), "offer of help")
  assert.ok(
    find('[role="alertdialog"][aria-label="Set up speech-to-text?"]'),
    "first help is a real dialog",
  )
  assert.equal(mock.writes.length, 0)
  assert.equal(toggle()?.getAttribute("aria-checked"), "false")
  await click(button("Guide me"))
  await until(() => !!button(route), "branch choice")
  assert.equal(button("OpenAI"), null, "there is no duplicate individual-provider picker")
  await click(button(route))
}
async function pick(provider: string, model: string) {
  await until(() => tip().includes("Select a speech model"), "model coach")
  await click(anchored("host-stt-model"))
  await until(() => !!find('[role="dialog"][aria-label="Speech to text"]'), "actual model sheet")
  const dialog = () => find('[role="dialog"][aria-label="Speech to text"]')!
  await click(matching(provider, dialog()))
  await until(() => !!matching(model, dialog()), "actual model row")
  await click(matching(model, dialog()))
  await until(() => tip().includes("Enable Host STT"), "real enable switch is next")
}
async function enable(mock: ReturnType<typeof fakeHost>, provider: string) {
  assert.equal(toggle()?.getAttribute("aria-checked"), "false")
  assert.equal(
    mock.writes.some((w) => w.url.endsWith("/config/stt")),
    false,
  )
  await click(toggle())
  await until(() => !!button("Try in new thread"), "optional practice offer")
  assert.equal(toggle()?.getAttribute("aria-checked"), "true")
  assert.ok(mock.writes.some((w) => w.body.key === "stt.provider" && w.body.value === provider))
  assert.equal((await db.settings.get(speechSetupKey(botId)))?.value, true)
}
test("Host STT local guide uses real model picker and explicit host switch", async () =>
  profile(async (mock) => {
    await start(mock, "Hermes host")
    assert.match(tip(), /faster-whisper/)
    await pick("Local", "small")
    await enable(mock, "local")
    await click(button("Not now"))
    await until(() => !tip(), "exit guide")
    assert.equal(mock.writes.filter((w) => w.url.endsWith("/stt/key")).length, 0)
    await click(toggle())
    await until(() => toggle()?.getAttribute("aria-checked") === "false", "normal toggle off")
    await click(toggle())
    await until(() => toggle()?.getAttribute("aria-checked") === "true", "normal toggle on")
    assert.equal(button("Guide me"), null)
  }))
test("Cloud guide opens actual Add new provider and keeps a configured key", async () =>
  profile(async (mock) => {
    await start(mock, "Cloud provider")
    await click(anchored("host-stt-add-provider"))
    await until(() => !!anchored("host-stt-provider-list"), "real provider page")
    await click(matching("OpenAI", anchored("host-stt-provider-list")!))
    await until(() => !!button("Use saved key"), "saved key guide inside real editor")
    await click(button("Use saved key"))
    await until(() => tip().includes("Provider ready"), "return coach")
    assert.equal(mock.writes.length, 0, "saved key is not rewritten")
    await click(anchored("profile-back"))
    await pick("OpenAI", "gpt-4o-transcribe")
    await enable(mock, "openai")
    await click(button("Try in new thread"))
    await until(
      () =>
        !!find('[data-setup-anchor="host-stt-practice-mic"]') ||
        document.body.textContent?.includes("Try dictation") === true,
      "new unsent thread",
    )
  }))
test("Cloud guide uses real provider key save for a new service", async () =>
  profile(async (mock) => {
    await start(mock, "Cloud provider")
    await click(anchored("host-stt-add-provider"))
    await until(() => !!anchored("host-stt-provider-list"), "real provider page")
    await click(matching("Groq", anchored("host-stt-provider-list")!))
    await until(() => !!find('input[type="password"]'), "key input")
    const field = find('input[type="password"]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
        field,
        "fixture-key",
      )
      field.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await settle()
    await click(button("Save"))
    await until(() => tip().includes("Provider ready"), "confirmed key save")
    assert.deepEqual(
      mock.writes.map((w) => w.body),
      [{ provider: "groq", key: "fixture-key" }],
    )
    await click(anchored("profile-back"))
    await pick("Groq", "whisper-large-v3")
    await enable(mock, "groq")
  }))
test("User can decline help and ordinary settings remain usable", async () =>
  profile(async (mock) => {
    await click(toggle())
    await until(() => !!button("Set up myself"), "offer")
    await click(button("Set up myself"))
    await until(() => !tip(), "decline")
    assert.equal(mock.writes.length, 0)
    await click(toggle())
    await until(() => toggle()?.getAttribute("aria-checked") === "true", "normal switch")
    assert.equal(button("Guide me"), null)
  }))

test("Provider coaching follows history back before and after a saved key", async () =>
  profile(async (mock) => {
    await start(mock, "Cloud provider")
    // The existing saved provider row is a natural alternative to Add new provider.
    await until(() => !!matching("OpenAI"), "saved provider row on profile")
    await click(matching("OpenAI"))
    await until(() => tip().includes("Choose any speech provider"), "provider coach from saved row")
    await click(find("[data-history-back]"))
    await until(() => tip().includes("Choose a speech provider"), "coach returns to add provider")
    await click(anchored("host-stt-add-provider"))
    await until(() => !!anchored("host-stt-provider-list"), "real provider page again")
    await click(matching("OpenAI", anchored("host-stt-provider-list")!))
    await until(() => !!button("Use saved key"), "saved key")
    await click(button("Use saved key"))
    await until(() => tip().includes("Provider ready"), "provider saved")
    await click(find("[data-history-back]"))
    await pick("OpenAI", "gpt-4o-transcribe")
    await enable(mock, "openai")
  }))

test("The speech model row opens its original chooser before any guide offer", async () =>
  profile(async () => {
    await until(
      () =>
        !!anchored("host-stt-model") && !(anchored("host-stt-model") as HTMLButtonElement).disabled,
      "real speech row",
    )
    await click(anchored("host-stt-model"))
    await until(() => !!find('[role="dialog"][aria-label="Speech to text"]'), "direct chooser")
    assert.equal(button("Guide me"), null)
    assert.equal(await db.settings.get(speechSetupKey(botId)), undefined)
  }))

test("Dismissing a pending practice readiness cancels it and ignores a late answer", async () =>
  profile(async (mock) => {
    await start(mock, "Hermes host")
    await pick("Local", "small")
    await enable(mock, "local")
    mock.holdInfo()
    const count = mock.infoReads()
    await click(button("Try in new thread"))
    await until(
      () => !!mock.pending() && !!button("Checking…"),
      "in-flight readiness with busy button",
    )
    assert.ok(button("Checking…")?.disabled)
    await click(button("Checking…"))
    assert.equal(mock.infoReads(), count + 1, "no duplicate readiness read")
    await click(find('[aria-label="Exit setup guide"]'))
    await until(() => !tip(), "guide dismissed")
    assert.equal(mock.pending()?.signal?.aborted, true, "request cancelled")
    await act(async () => mock.resolveInfo())
    await settle()
    assert.ok(toggle(), "the actual profile is still open")
    assert.equal(anchored("host-stt-practice-mic"), null)
  }))

test("Leaving the profile while readiness is checking aborts the request and ignores its result", async () =>
  profile(async (mock) => {
    await start(mock, "Hermes host")
    await pick("Local", "small")
    await enable(mock, "local")
    mock.holdInfo()
    await click(button("Try in new thread"))
    await until(() => !!mock.pending(), "readiness pending")
    await click(find("[data-leave-profile]"))
    await until(() => find("[data-route]")?.textContent === `/bot/${botId}/threads`, "route change")
    await until(() => mock.pending()?.signal?.aborted === true, "request aborted on scope change")
    await act(async () => mock.resolveInfo())
    await settle()
    assert.equal(find("[data-route]")?.textContent, `/bot/${botId}/threads`)
    assert.equal(anchored("host-stt-practice-mic"), null)
  }))

test("Settings replays a declined guide without toggling or clearing a marker; Back does not resurrect it", async () =>
  profile(
    async (mock) => {
      await click(matching("Speech-to-text"))
      await until(() => !!button("Guide me"), "real profile coach from Settings")
      assert.equal(find('[role="dialog"][aria-label="Choose a bot"]'), null)
      assert.equal(toggle()?.getAttribute("aria-checked"), "false")
      await click(button("Not now"))
      assert.equal((await db.settings.get(speechSetupKey(botId)))?.value, true)
      assert.deepEqual(mock.writes, [])
      await click(find("[data-history-back]"))
      await until(() => !!matching("Speech-to-text"), "back to Settings")
      await click(matching("Speech-to-text"))
      await until(() => !!button("Guide me"), "second voluntary replay")
      await click(button("Guide me"))
      await until(() => !!button("Cloud provider"), "real provider route")
      assert.deepEqual(mock.writes, [])
    },
    { settings: true, seen: true },
  ))

test("Settings in Lineup chooses a bot, rejects an older host, and practices with configured STT without writes", async () =>
  profile(
    async (mock) => {
      await click(matching("Speech-to-text"))
      const picker = () => find('[role="dialog"][aria-label="Choose a bot"]')
      await until(() => !!picker(), "Lineup bot selector")
      assert.equal(matching("Hidden bot", picker()!), null)
      await click(matching("Older bot", picker()!))
      await until(
        () => !!find('[role="status"]')?.textContent?.includes("doesn’t offer"),
        "unsupported explanation",
      )
      assert.equal(find("[data-route]")?.textContent, "/all/settings")
      await click(matching("Speech-to-text"))
      await until(() => !!picker(), "choose another bot")
      await click(matching("Hermes", picker()!))
      await until(() => !!button("Use current setup"), "configured replay")
      assert.equal(find("[data-route]")?.textContent, `/bot/${botId}/profile`)
      await click(button("Use current setup"))
      await until(() => !!button("Try in new thread"), "practice offer")
      await click(button("Try in new thread"))
      await until(
        () => find("[data-route]")?.textContent === `/bot/${botId}/threads/new`,
        "real unsent practice thread",
      )
      assert.deepEqual(mock.writes, [])
    },
    { settings: true, configured: true, seen: true, lineup: true },
  ))
