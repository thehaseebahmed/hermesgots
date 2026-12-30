/**
 * A bot's AI Dictation group, on its profile's Settings tab: the words its speech leans towards, and
 * the model and level a take is tidied at — the settings its host's `stt` tab cannot hold, since none
 * of them is a `config.yaml` key (ADR 0063, ADR 0234). Recovered from the Speech-to-text page's own
 * tests, cut to the group this profile keeps and the screen the vocabulary opens.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  add,
  addField,
  here,
  lines,
  modelRow,
  off,
  openAdd,
  openCleanup,
  removeButton,
  routedEditor,
  row,
  seed,
  seedCache,
  sheetButton,
  speech,
  speechOption,
  speechOptions,
  speechProvider,
  speechProviders,
  speechReads,
  STT,
  switchIn,
  titleOf,
  valueColour,
  valueOf,
  vocabulary,
  writes,
} from "./dictation-page-kit.tsx"
import { click, find, findAll, missing, mount, type, until, wordsOf } from "./component-kit.tsx"
import { db } from "@/lib/db"

/** The profile's Settings tab, and the AI Dictation group inside it. */
const profile = () => find("[data-profile-profile]")
const caption = () => findAll("[data-profile-profile] > p").find((one) => wordsOf(one) === "AI Dictation")
/** The group's rows, in the order the profile draws them. */
const rows = () =>
  findAll("[data-profile-profile] [data-setting]").map((one) => one.getAttribute("data-setting"))
/** The rows of the AI Dictation group alone: the model the bot thinks with sits above them. */
const groupRows = () =>
  rows().filter(
    (name) =>
      (name ?? "").startsWith("cleanup") ||
      ["dictation-enabled", "speech-model", "vocabulary"].includes(name ?? ""),
  )
/** The four cards the level picker draws, and which of them the host says is in play. */
const levelCards = () => findAll("[data-cleanup-level]")
const pressed = (level: string) =>
  findAll(`[data-cleanup-level="${level}"]`)[0]?.getAttribute("aria-pressed")
/**
 * The title of the sheet standing over the page. A provider's models stack a second sheet on the
 * first, so the last title is the one the reader is looking at.
 */
const sheetTitle = () => wordsOf(findAll('[data-slot="sheet-title"]').at(-1) ?? null) || undefined

test("the profile's Settings tab carries an AI Dictation group: the switch, the model, then the words", async () => {
  await seed(
    "group",
    ["dictation", "speech_model", "cleanup_level", "stt_settings"],
    { vocabulary: ["Ada"] },
    { speech: speech({ stt: STT() }) },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(caption()), "the group's caption")
    assert.ok(profile(), "the profile's own tab is what draws it")
    assert.deepEqual(
      groupRows(),
      ["dictation-enabled", "speech-model", "cleanup-model", "cleanup-level", "vocabulary"],
      "the switch first, the model under it, then the cleanup's two rows and the words",
    )
    assert.equal(
      findAll("[data-profile-profile] > p").filter((node) => wordsOf(node) === "AI Dictation").length,
      1,
      "under one caption of its own",
    )
    assert.equal(
      titleOf(find('[data-setting="dictation-enabled"]')),
      "Enabled",
      "the switch under the caption reads as the group switched on or off",
    )
    assert.equal(
      switchIn("dictation-enabled")?.getAttribute("aria-checked"),
      "true",
      "on, as Hermes defaults it",
    )
    assert.deepEqual(
      lines(find('[data-setting="speech-model"]')),
      ["Speech model", "The model this bot's takes are heard on", "local/small"],
      "the model the host hears on",
    )
    assert.deepEqual(
      lines(find('[data-setting="cleanup-model"]')),
      ["Cleanup model", "The model that tidies a take's finished words", "Default"],
      "the model's row, its value the default",
    )
    assert.deepEqual(
      lines(find('[data-setting="cleanup-level"]')),
      ["Cleanup level", "How much the tidying changes in a take", "Light"],
      "the level the host runs",
    )
    assert.deepEqual(
      lines(find('[data-setting="vocabulary"]')),
      ["Vocabulary", "The words this bot's speech leans towards", "1 word"],
      "and the count of the bot's words",
    )
    assert.equal(
      findAll("[data-profile-profile] input").filter(
        // The switch keeps a hidden checkbox of its own; a text box is what the rule forbids.
        (one) => (one.getAttribute("type") ?? "text") !== "checkbox",
      ).length,
      0,
      "no text box sits inside a settings card",
    )
  })
})

test("the AI Dictation switch is written to the host, and reads back off", async () => {
  const calls = await seed(
    "dictation-switch",
    ["dictation", "speech_model", "stt_settings"],
    {},
    { speech: speech({ stt: STT() }), nextStt: STT({ values: { "stt.enabled": false } }) },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(switchIn("dictation-enabled")), "the switch")
    await click(switchIn("dictation-enabled"))
    assert.deepEqual(
      writes(calls)[0]?.body,
      { key: "stt.enabled", value: false },
      "one switch, written to the key the host's own tab writes",
    )
    assert.ok(
      writes(calls)[0]?.path.endsWith("/api/plugins/gots/stt"),
      "and to the route that writes it",
    )
    await until(
      async () => switchIn("dictation-enabled")?.getAttribute("aria-checked") === "false",
      "the switch reading back off",
    )
  })
})

test("a host with no stt block draws no switch, and its model row still picks", async () => {
  const calls = await seed(
    "no-stt-block",
    ["dictation", "speech_model"],
    {},
    { speech: speech(), next: speech({ model: "base" }) },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("speech-model")), "the model's row")
    assert.equal(row("dictation-enabled"), null, "no switch a host with no stt block cannot write")
    assert.ok(row("cleanup-model"), "while the rest of the group is the bot's own")
    // `POST stt` has no keys to write on this host: the pick is the record's own model field.
    await click(row("speech-model"))
    await until(async () => speechOptions().length > 0, "the one provider it can hear on")
    await click(speechOption("base"))
    assert.deepEqual(
      writes(calls).map((one) => [one.path, one.body]),
      [["/api/plugins/gots/speech", { model: "base" }]],
      "written through the route such a host has, not the block it lacks",
    )
    await until(async () => valueOf(row("speech-model")) === "local/base", "the row naming the pick")
  })
})

test("a speech model picked from the host is written, and the row names it", async () => {
  const calls = await seed(
    "speech-model-pick",
    ["dictation", "speech_model"],
    {},
    { speech: speech({ stt: STT() }), afterStt: speech({ stt: STT(), model: "base" }) },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("speech-model")), "the model's row")
    assert.equal(valueOf(row("speech-model")), "local/small", "who hears the take, and on what")
    await click(row("speech-model"))
    await until(async () => speechProviders().length === 4, "the host's speech providers")
    assert.equal(
      sheetTitle(),
      "Speech model",
      "the sheet is titled for the row it opened from",
    )
    assert.deepEqual(
      speechProviders().map(titleOf),
      ["Local", "Groq", "OpenAI", "ElevenLabs"],
      "every provider the host offers, the local one first",
    )
    assert.deepEqual(
      lines(speechProviders()[0]),
      ["Local", "3 models · in use"],
      "a provider says how many models it has, and the one in play says so",
    )
    assert.equal(
      speechProvider("Local")?.getAttribute("aria-label"),
      "Local, in use",
      "and the one in play says so, since a tick alone says nothing to a screen reader",
    )
    assert.equal(
      speechProvider("Groq")?.getAttribute("aria-label"),
      null,
      "while a provider that is not in play is named by its name alone",
    )
    await click(speechProvider("Local"))
    await until(async () => speechOptions().length === 3, "the local provider's models")
    assert.equal(sheetTitle(), "Local", "the provider's own sheet")
    assert.deepEqual(
      speechOptions().map(titleOf),
      ["base", "small", "large-v3"],
      "every model the host lists, in its order",
    )
    assert.equal(
      speechOption("base")?.getAttribute("aria-checked"),
      "false",
      "the pick marks the row in play",
    )
    assert.equal(speechOption("small")?.getAttribute("aria-checked"), "true", "and not the others")
    assert.deepEqual(
      lines(speechOption("small")),
      ["small", "In use", "484 MB · 3.2× realtime"],
      "a row says what its download costs, how this host timed it, and what it is in",
    )
    assert.deepEqual(
      lines(speechOption("large-v3")),
      ["large-v3", "3.0 GB · Not measured"],
      "and a model nobody timed says so rather than quoting a factor",
    )
    await click(speechOption("base"))
    assert.deepEqual(
      writes(calls).map((one) => one.body),
      [{ key: "stt.local.model", value: "base" }],
      "the provider already hearing needs only its model written",
    )
    await until(async () => valueOf(row("speech-model")) === "local/base", "the row naming the pick")
    assert.equal(speechOptions().length, 0, "and the sheet closed behind it")
  })
})

test("a provider picked writes itself, then the model under it", async () => {
  const calls = await seed(
    "speech-provider-pick",
    ["dictation", "speech_model"],
    {},
    {
      speech: speech({ stt: STT() }),
      // What the host answers once its file holds the pick: the provider, and the model under it.
      afterStt: speech({
        stt: STT({
          values: { "stt.provider": "groq", "stt.groq.model": "whisper-large-v3" },
          provider: { name: "groq", explicit: "groq", reason: null },
        }),
        provider: { name: "groq", cloud: true, backend: "groq" },
      }),
    },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("speech-model")), "the model's row")
    await click(row("speech-model"))
    await until(async () => speechProviders().length === 4, "the host's speech providers")
    await click(speechProvider("Groq"))
    await until(async () => speechOptions("Groq").length === 2, "Groq's models")
    assert.deepEqual(
      speechOptions("Groq").map(titleOf),
      ["whisper-large-v3-turbo", "whisper-large-v3"],
      "the vendor's own catalogue",
    )
    await click(speechOption("whisper-large-v3", "Groq"))
    assert.deepEqual(
      writes(calls).map((one) => one.body),
      [
        { key: "stt.provider", value: "groq" },
        { key: "stt.groq.model", value: "whisper-large-v3" },
      ],
      "the provider first, because the model key belongs to it",
    )
    await until(
      async () => valueOf(row("speech-model")) === "groq/whisper-large-v3",
      "the row naming who hears now",
    )
  })
})

test("a provider with one model is picked by its own press, and a keyless one takes none", async () => {
  const calls = await seed(
    "speech-single-model",
    ["dictation", "speech_model"],
    {},
    {
      speech: speech({
        stt: STT({
          choices: [
            { name: "local" },
            { name: "groq", key_set: true },
            { name: "mistral", key_set: true },
            { name: "openai", key_set: false },
          ],
        }),
      }),
      afterStt: speech({
        stt: STT({
          provider: { name: "mistral", explicit: "mistral", reason: null },
          choices: [
            { name: "local" },
            { name: "groq", key_set: true },
            { name: "mistral", key_set: true },
            { name: "openai", key_set: false },
          ],
        }),
        provider: { name: "mistral", cloud: true, backend: "mistral" },
      }),
    },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("speech-model")), "the model's row")
    await click(row("speech-model"))
    await until(async () => speechProviders().length === 4, "the host's speech providers")
    assert.deepEqual(
      lines(speechProvider("OpenAI")),
      ["OpenAI", "No key on this host"],
      "a provider the host holds no key for says so, in the room a row's line has",
    )
    assert.equal(
      speechProvider("OpenAI")?.hasAttribute("disabled"),
      true,
      "and takes no press",
    )
    assert.deepEqual(
      lines(speechProvider("Mistral")),
      ["Mistral", "1 model"],
      "a provider with one model offers no second list",
    )
    await click(speechProvider("Mistral"))
    assert.deepEqual(
      writes(calls).map((one) => one.body),
      [
        { key: "stt.provider", value: "mistral" },
        { key: "stt.mistral.model", value: "voxtral-mini-latest" },
      ],
      "its press takes the one model it has",
    )
    await until(
      async () => valueOf(row("speech-model")) === "mistral/voxtral-mini-latest",
      "the row naming who hears now",
    )
    assert.equal(sheetTitle(), undefined, "and no sheet is left open behind it")
  })
})

test("a search looks through every provider's models, the way the bot's own models are", async () => {
  await seed(
    "speech-search-every",
    ["dictation", "speech_model"],
    {},
    { speech: speech({ stt: STT() }) },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("speech-model")), "the model's row")
    await click(row("speech-model"))
    await until(async () => speechProviders().length === 4, "the host's speech providers")
    const search = find('input[type="search"]')
    assert.ok(search, "the providers list carries the picker's own search")
    await type(search, "whisper")
    assert.equal(speechProviders().length, 0, "the providers give way to the models the words match")
    assert.deepEqual(
      speechOptions("Groq").map(titleOf),
      ["whisper-large-v3-turbo", "whisper-large-v3"],
      "and Groq's rows are drawn under its own heading",
    )
    assert.ok(
      findAll("h3").some((one) => wordsOf(one) === "Groq"),
      "which is what names the provider above them",
    )
    assert.equal(
      speechOptions("Local").length,
      0,
      "a provider whose models the words don't match keeps no list",
    )
    assert.equal(
      speechOptions("OpenAI").length,
      0,
      "and one the host holds no key for is not offered by a search either",
    )
    await type(search, "nothing-matches-this")
    assert.ok(
      findAll("p").some((one) => wordsOf(one) === "No models match."),
      "and a search nothing matches says so",
    )
  })
})

test("a long model list is searched, the way the bot's own models are", async () => {
  const models = [
    "tiny",
    "base",
    "small",
    "distil-small.en",
    "medium",
    "large-v3-turbo",
    "large-v3",
  ].map((name) => ({
    name,
    size_mb: 500,
    measured: null,
    keeps_up: null,
    recommended: false,
    downloaded: false,
    in_use: name === "base",
    downloading: false,
  }))
  await seed(
    "speech-search",
    ["dictation", "speech_model"],
    {},
    { speech: speech({ stt: STT(), models }) },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("speech-model")), "the model's row")
    await click(row("speech-model"))
    await until(async () => speechProviders().length === 4, "the host's speech providers")
    await click(speechProvider("Local"))
    await until(async () => speechOptions().length === 7, "the local provider's models")
    const search = find('input[type="search"]')
    assert.ok(search, "a list this long is searchable")
    await type(search, "large")
    assert.deepEqual(
      speechOptions().map(titleOf),
      ["large-v3-turbo", "large-v3"],
      "only the rows the words match",
    )
    assert.equal(
      speechOptions().filter((one) => one.getAttribute("aria-checked") === "true").length,
      0,
      "and the row in play is not among them",
    )
  })
})

test("a host that can't hear a take draws no AI Dictation group", async () => {
  await seed("no-dictation", ["general_page", "speech_model"])
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(find("[data-profile-profile]")), "the profile")
    assert.equal(caption(), undefined, "no caption for a group the host hasn't got")
    assert.ok(missing('[data-setting="vocabulary"]'), "and no vocabulary row")
    assert.ok(missing('[data-setting="cleanup-model"]'), "nor the cleanup's")
  })
})

test("Vocabulary reads Not set where the bot holds none, and its row opens the words", async () => {
  await seed("vocabulary-none", ["dictation", "speech_model"], {}, { speech: speech() })
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(find('[data-setting="vocabulary"]')), "the row")
    assert.equal(valueOf(find('[data-setting="vocabulary"]')), "Not set", "a row holding nothing says so")
    assert.equal(valueColour(find('[data-setting="vocabulary"]')), "muted", "muted, not accented")
    await click(find('[data-setting="vocabulary"]'))
    await until(async () => here() === "/settings/bots/bot-1/bot/vocabulary", "the words themselves")
    assert.ok(vocabulary(), "and the words are what is drawn")
    assert.ok(!profile(), "in the profile's place")
  })
})

test("the Vocabulary screen lists the bot's words, each with a way to remove it", async () => {
  await seed("vocabulary-detail", ["dictation"], { vocabulary: ["Gots", "Ada"] })
  await mount(routedEditor("/settings/bots/bot-1/bot/vocabulary"), async () => {
    await until(async () => Boolean(vocabulary()), "the words")
    const body = vocabulary()?.textContent ?? ""
    assert.match(body, /Gots/, "the bot's first word")
    assert.match(body, /Ada/, "and the second")
    assert.ok(removeButton("Ada"), "each word has a button that names the word it removes")
    assert.equal(findAll("[data-vocabulary] h2").length, 0, "no heading over the list")
    assert.equal(addField(), null, "and no add field on the list: the bar's + opens one")
    assert.doesNotMatch(body, /No words yet\./, "the empty line stays away while words are held")
  })
})

test("the Vocabulary screen says No words yet. as a line of text, not a card", async () => {
  await seed("vocabulary-empty", ["dictation"])
  await mount(routedEditor("/settings/bots/bot-1/bot/vocabulary"), async () => {
    await until(async () => Boolean(vocabulary()), "the screen")
    assert.match(vocabulary()?.textContent ?? "", /No words yet\./, "the empty list says so")
    assert.ok(!removeButton("Gots"), "with no word to remove")
    assert.equal(
      vocabulary()?.querySelector("[data-settings-group]"),
      null,
      "and no card around a list holding nothing",
    )
  })
})

test("the bar's + opens the word sheet, and Add writes it into the bot's record", async () => {
  await seed("adding", ["dictation"])
  await mount(routedEditor("/settings/bots/bot-1/bot/vocabulary"), async () => {
    await until(async () => Boolean(vocabulary()), "the screen")
    assert.equal(addField(), null, "no field on the screen itself")
    await openAdd()
    assert.equal(
      find('[data-slot="sheet-title"]')?.textContent,
      "Add a word",
      "the sheet says what it adds",
    )
    assert.equal(
      find("[data-vocabulary-add]")?.getAttribute("aria-label"),
      "Add a word",
      "and the + names it too",
    )
    assert.equal(sheetButton("Add")?.hasAttribute("disabled"), true, "Add waits for a word")
    await type(addField(), "Gots")
    assert.equal(sheetButton("Add")?.hasAttribute("disabled"), false, "and opens once one is typed")
    await add()
    await until(async () => Boolean(removeButton("Gots")), "the word on the list")
    const saved = await db.profiles.get("bot-1")
    assert.deepEqual(saved?.vocabulary, ["Gots"], "and in the bot's record")
    assert.ok((saved?.updatedAt ?? 0) > 1, "the record is stamped as changed")
    assert.equal(addField(), null, "the sheet closes on the write")
  })
})

test("a word the list already holds is not added again", async () => {
  await seed("repeated", ["dictation"], { vocabulary: ["Gots"] })
  await mount(routedEditor("/settings/bots/bot-1/bot/vocabulary"), async () => {
    await until(async () => Boolean(vocabulary()), "the words")
    await openAdd()
    await type(addField(), "gots")
    await add()
    assert.equal((await db.profiles.get("bot-1"))?.vocabulary?.length, 1, "the list keeps one")
    assert.ok(!removeButton("gots"), "the spelling it already has stands")
    assert.ok(removeButton("Gots"), "and the word it holds is untouched")
  })
})

test("a word removed from the screen leaves the record", async () => {
  await seed("removing", ["dictation"], { vocabulary: ["Gots", "Ada"] })
  await mount(routedEditor("/settings/bots/bot-1/bot/vocabulary"), async () => {
    await until(async () => Boolean(vocabulary()), "the words")
    await click(removeButton("Ada"))
    await until(async () => !removeButton("Ada"), "the word to leave the screen")
    assert.deepEqual((await db.profiles.get("bot-1"))?.vocabulary, ["Gots"])
    assert.ok(removeButton("Gots"), "the words beside it stay")
  })
})

test("the Vocabulary screen's back returns to the profile the row stands on", async () => {
  await seed("vocabulary-back", ["dictation", "speech_model"], { vocabulary: ["Gots"] }, { speech: speech() })
  await mount(routedEditor("/settings/bots/bot-1/bot/vocabulary"), async () => {
    await until(async () => Boolean(vocabulary()), "the words")
    await click(find('button[aria-label="Back"]'))
    await until(async () => Boolean(find('[data-setting="vocabulary"]')), "the profile's group")
    assert.equal(here(), "/settings/bots/bot-1/profile", "its own address")
    assert.ok(!vocabulary(), "with the list gone")
  })
})

test("Cleanup model reads Default where nothing is picked, and opens the bot's own models", async () => {
  await seed("cleanup-allowed", ["dictation", "speech_model"], {}, { speech: speech() })
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("cleanup-model")), "the model's row")
    assert.equal(valueOf(row("cleanup-model")), "Default", "nothing picked reads as the default")
    assert.equal(valueColour(row("cleanup-model")), "accent", "and the default is what is in play")
    await openCleanup()
    assert.equal(
      find('[data-slot="sheet-title"]')?.textContent,
      "Cleanup model",
      "the pick's sheet is titled Cleanup model",
    )
    assert.equal(
      modelRow("Default")?.getAttribute("aria-checked"),
      "true",
      "Default is the pick holding nothing means",
    )
    assert.equal(
      modelRow("Default")
        ?.querySelector("[data-provider-mark]")
        ?.getAttribute("data-provider-mark"),
      "openrouter",
      "and it wears the mark of the provider that would run it",
    )
    assert.ok(modelRow("Anthropic"), "and the bot's own providers sit under it")
  })
})

test("a cleanup model picked from a provider is written to the host, and the row names it", async () => {
  const calls = await seed(
    "cleanup-pick",
    ["dictation", "speech_model"],
    {},
    {
      speech: speech(),
      next: speech({
        cleanup: {
          model: { provider: "anthropic", model: "claude-x" },
          allowed: true,
          reason: null,
          level: "light",
        },
      }),
    },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("cleanup-model")), "the model's row")
    await openCleanup()
    await click(modelRow("Anthropic"))
    await until(async () => Boolean(modelRow("claude-x")), "the provider's models")
    await click(modelRow("claude-x"))
    assert.deepEqual(
      writes(calls)[0]?.body,
      { cleanup_model: { provider: "anthropic", model: "claude-x" } },
      "one pick, the cleanup model that moved",
    )
    assert.equal(valueOf(row("cleanup-model")), "anthropic/claude-x", "the row names the pick")
    await until(async () => !modelRow("claude-x"), "the sheet to close behind the pick")
  })
})

test("the pick's Default row clears the cleanup model the bot had", async () => {
  const calls = await seed(
    "cleanup-clear",
    ["dictation", "speech_model"],
    {},
    {
      speech: speech({
        cleanup: {
          model: { provider: "anthropic", model: "claude-x" },
          allowed: true,
          reason: null,
          level: "light",
        },
      }),
      next: speech(),
    },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("cleanup-model")), "the model's row")
    assert.equal(valueOf(row("cleanup-model")), "anthropic/claude-x", "the pick the bot holds")
    await openCleanup()
    assert.equal(modelRow("Default")?.getAttribute("aria-checked"), "false", "Default is not in play")
    await click(modelRow("Default"))
    assert.deepEqual(writes(calls)[0]?.body, { cleanup_model: null }, "clearing writes null, alone")
    assert.equal(valueOf(row("cleanup-model")), "Default", "and the row is back to the default")
  })
})

test("a host that withholds the model-override permission says so instead of offering it", async () => {
  const reason =
    "This host doesn't let Gots pick the model. Allow it with `hermes plugins enable gots`."
  await seed(
    "cleanup-denied",
    ["dictation", "speech_model"],
    {},
    { speech: speech({ cleanup: { model: null, allowed: false, reason, level: "light" } }) },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("cleanup-model")), "the row")
    const refused = row("cleanup-model")
    assert.deepEqual(
      lines(refused),
      ["Cleanup model", reason, "Default"],
      "its purpose line is the host's own sentence, word for word",
    )
    assert.notEqual(refused?.tagName, "BUTTON", "with no pick behind it: a tap the host ignores")
    await click(refused)
    assert.equal(findAll("[data-pick-list]").length, 0, "so no sheet opens")
  })
})

test("Cleanup level is one row that names the level, and its sheet offers all four", async () => {
  const calls = await seed(
    "cleanup-levels",
    ["dictation", "speech_model", "cleanup_level"],
    {},
    {
      speech: speech(),
      next: speech({ cleanup: { model: null, allowed: true, reason: null, level: "high" } }),
    },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("cleanup-level")), "the level's row")
    assert.ok(missing("[data-cleanup-level]"), "no cards on the profile: they live in the sheet")
    await click(row("cleanup-level"))
    await until(async () => levelCards().length === 4, "the four levels")
    assert.equal(
      find('[data-slot="sheet-title"]')?.textContent,
      "Cleanup level",
      "the sheet is titled for the row it opened from",
    )
    assert.deepEqual(
      levelCards().map((card) => card.getAttribute("data-cleanup-level")),
      ["none", "light", "medium", "high"],
      "every level, weakest first",
    )
    assert.equal(pressed("light"), "true", "the one in play is marked")
    assert.equal(pressed("high"), "false", "and only one card is")
    assert.ok(
      levelCards().every((card) => (card.textContent ?? "").length > 40),
      "each card says what it changes and shows the same sentence at its level",
    )
    await click(find('[data-cleanup-level="high"]'))
    assert.deepEqual(writes(calls)[0]?.body, { cleanup_level: "high" }, "one level, written to the host")
    await until(
      async () => lines(row("cleanup-level")).at(-1) === "High",
      "the row naming the level the host now runs",
    )
    assert.ok(missing("[data-cleanup-level]"), "and the sheet closed behind the pick")
  })
})

test("a host that still advertises a Hearing prompt draws no row for it", async () => {
  // A plugin from before ADR 0255 advertises the feature and answers the field: the app draws no row
  // for either, because a take is always prompted now.
  await seed(
    "no-hearing-row",
    ["dictation", "speech_model", "cleanup_level", "hearing_prompt"],
    {},
    { speech: speech({ hearing: { sent: false } }) },
  )
  await db.settings.update("settings", { developer: true })
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("cleanup-model")), "the cleanup's rows")
    assert.equal(
      row("hearing-prompt"),
      null,
      "a take is always prompted, so no row offers to turn the prompt off",
    )
    assert.equal(switchIn("hearing-prompt"), null, "not even under Developer")
  })
})

test("a host too old to take a level offers the cleanup model alone", async () => {
  await seed("levels-absent", ["dictation", "speech_model"], {}, { speech: speech() })
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("cleanup-model")), "the model's row")
    assert.equal(row("cleanup-level"), null, "and no level the host would refuse to store")
    assert.ok(row("vocabulary"), "while the words are still the bot's")
  })
})

test("a bot whose takes leave the host keeps the cleanup live", async () => {
  const calls = await seed(
    "cleanup-cloud",
    ["dictation", "speech_model", "cleanup_level", "stt_settings"],
    {},
    {
      speech: speech({
        stt: STT({ provider: { name: "groq", explicit: "groq", reason: null } }),
        provider: { name: "groq", backend: null, cloud: true },
        cleanup: { model: null, allowed: true, reason: null, level: "high" },
      }),
    },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("cleanup-level")), "the cleanup's rows")
    for (const name of ["cleanup-level", "cleanup-model"])
      assert.equal(off(row(name)), false, `a take a vendor heard is tidied here too, ${name} takes a press`)
    assert.deepEqual(
      groupRows(),
      ["dictation-enabled", "speech-model", "cleanup-model", "cleanup-level", "vocabulary"],
      "and the group draws the same rows a local bot's does",
    )
    await click(row("cleanup-level"))
    await until(async () => levelCards().length === 4, "the level's own cards")
    assert.equal(pressed("high"), "true", "the level the bot holds is the one marked")
    await click(find('[data-cleanup-level="medium"]'))
    assert.deepEqual(
      writes(calls)[0]?.body,
      { cleanup_level: "medium" },
      "and the pick is written to the host",
    )
  })
})

test("a bot that hears on its own host keeps the cleanup live", async () => {
  await seed(
    "cleanup-local",
    ["dictation", "speech_model", "cleanup_level"],
    {},
    { speech: speech({ provider: { name: "local", backend: "local", cloud: false } }) },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("cleanup-level")), "the cleanup's rows")
    assert.equal(off(row("cleanup-level")), false, "the level takes taps")
    assert.equal(off(row("cleanup-model")), false, "and so does the model")
    await click(row("cleanup-level"))
    await until(async () => Boolean(find("[data-cleanup-levels]")), "the level's own cards")
  })
})

test("a host that carries no level keeps the group it had, cloud route or not", async () => {
  await seed(
    "cleanup-old-host",
    ["dictation", "speech_model"],
    {},
    { speech: speech({ provider: { name: "groq", backend: null, cloud: true } }) },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("cleanup-model")), "the model's row")
    assert.equal(off(row("cleanup-model")), false, "and it stays as it was")
  })
})

test("the group opens on the last answer this device read, its cleanup rows muted until one lands", async () => {
  const calls = await seed(
    "cached-group",
    ["dictation", "speech_model", "cleanup_level"],
    {},
    { speech: speech(), stallSpeech: true },
  )
  await seedCache()
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("cleanup-level")), "the rows the cached copy holds")
    for (const name of ["cleanup-level", "cleanup-model"])
      assert.equal(off(row(name)), true, `${name} takes no taps until the host answers`)
    await click(row("cleanup-level"))
    assert.equal(findAll("[data-cleanup-levels]").length, 0, "so a tap on it opens nothing")
    assert.deepEqual(writes(calls), [], "and nothing is written from a value that may be stale")
    assert.equal(off(row("vocabulary")), false, "while the bot's own words stay the bot's")
  })
})

test("a failed read leaves the cached copy muted, under the host's own sentence", async () => {
  await seed(
    "cached-failed",
    ["dictation", "speech_model", "cleanup_level"],
    {},
    { refuseSpeech: "Speech-to-text is turned off on this host." },
  )
  await seedCache()
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    // The slot carries the plugin's own asks too — an update, and a bot whose changes arrive on a
    // timer — so the refusal is read by its words rather than by being the slot's first alert.
    const notice = () =>
      findAll('[data-profile-alerts] [role="alert"]').find((one) =>
        /turned off on this host/.test(one.textContent ?? ""),
      ) ?? null
    await until(async () => Boolean(notice()), "the sentence")
    assert.match(
      notice()?.textContent ?? "",
      /turned off on this host/,
      "the reason the copy may be old",
    )
    await until(async () => Boolean(row("cleanup-level")), "the cached rows")
    assert.equal(valueOf(row("cleanup-level")), "Light", "the cached answer stays under it")
    assert.equal(off(row("cleanup-level")), true, "muted, not trusted")
  })
})

test("a read the host refused says so, with a way to ask again, and the tap draws the rows", async () => {
  const calls = await seed(
    "refused-read",
    ["dictation", "speech_model", "cleanup_level"],
    {},
    { speech: speech(), speechRefusals: 1 },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    // Read by its words, as above: the slot may also carry the update ask and the polling warning.
    const notice = () =>
      findAll('[data-profile-alerts] [role="alert"]').find((one) =>
        /turned off on this host/.test(one.textContent ?? ""),
      ) ?? null
    await until(async () => Boolean(notice()), "the refusal to be said")
    assert.equal(
      notice()?.textContent?.trim(),
      "Speech-to-text is turned off on this host.",
      "the notice holds the host's own sentence",
    )
    // The page says it, above the bot's face, with the plugin's own alerts: not the group, where a
    // reader met it halfway down the profile.
    const alerts = find("[data-profile-alerts]")
    const face = find("[data-bot-profile-name]")
    assert.equal(
      alerts && face
        ? Boolean(alerts.compareDocumentPosition(face) & Node.DOCUMENT_POSITION_FOLLOWING)
        : false,
      true,
      "the notice stands above the bot's name",
    )
    assert.equal(
      findAll('[data-profile-profile] [role="alert"]').length,
      0,
      "and the group draws none of its own",
    )
    const retry = notice()?.querySelector("button") ?? null
    assert.ok(retry, "and one control offering to ask the same read again")
    assert.equal(speechReads(calls).length, 1, "the group asked its speech read once, and was refused")

    await click(retry)
    await until(async () => Boolean(row("cleanup-level")), "the host's own answer")

    assert.equal(speechReads(calls).length, 2, "the tap asked the same route again, once")
    assert.equal(notice(), null, "the notice goes with it")
  })
})

test("a cleanup pick the host refuses leaves the old model in place, under its own sentence", async () => {
  const sentence = "That model can't tidy a take on this host."
  const calls = await seed(
    "cleanup-refused",
    ["dictation", "speech_model"],
    {},
    { speech: speech(), refuse: sentence },
  )
  await mount(routedEditor("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(row("cleanup-model")), "the model's row")
    await openCleanup()
    await click(modelRow("Anthropic"))
    await until(async () => Boolean(modelRow("claude-x")), "the provider's models")
    await click(modelRow("claude-x"))
    const notice = '[data-profile-profile] [role="alert"]'
    await until(async () => Boolean(find(notice)), "the host's sentence")
    assert.deepEqual(
      writes(calls)[0]?.body,
      { cleanup_model: { provider: "anthropic", model: "claude-x" } },
      "the pick was written",
    )
    assert.equal(valueOf(row("cleanup-model")), "Default", "the old model stays in place")
    assert.equal(
      find(notice)?.textContent?.trim(),
      sentence,
      "and the host's own sentence, in full, leads the group",
    )
    assert.equal(
      findAll(`${notice} button`).length,
      0,
      "with no control: a write has nothing a retry could re-run",
    )
  })
})
