/**
 * Settings › Dictation's Model row: the model name and chevron above the footer when Local
 * Transcription is on, the sheet that picks and manages models, and its copy on newer and older
 * phones.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act } from "react"

import { BubbleSettings } from "@/components/bubble-settings"
import { saveSettings } from "@/lib/device-settings"
import { Toaster } from "sonner"
import type { BubbleBridge } from "@/lib/bubble-bridge"
import type { BubbleState } from "@/lib/bubble-setup"
import type { LocalModelBridge } from "@/lib/local-model-bridge"
import { SMART_ENGINES, smartEngine, smartModelFor, type LocalModelsState } from "@/lib/local-model"
import { db } from "@/lib/db"
import { useLocalModels } from "@/lib/use-local-models"
import { click, find, leave, mount, settle, until } from "./component-kit"

afterEach(async () => {
  await db.profiles.clear()
  await db.settings.clear()
})

const ON: BubbleState = {
  enabled: true,
  running: true,
  localTranscription: true,
  microphone: true,
  overlay: true,
  accessibility: true,
  battery: true,
}

function fakeBubble(initial: BubbleState = ON) {
  const state = { ...initial }
  const bridge: BubbleBridge = {
    available: () => true,
    state: async () => ({ ...state }),
    frame: async () => undefined,
    setFrame: async () => undefined,
    setLocalTranscription: async (on: boolean) => {
      state.localTranscription = on
    },
    requestMicrophone: async () => state.microphone,
    enable: async () => {
      state.enabled = true
      return { started: true }
    },
    disable: async () => {
      state.enabled = false
    },
    openOverlay: async () => undefined,
    openAccessibility: async () => undefined,
    openBattery: async () => undefined,
    setBot: async () => undefined,
    onReturn: () => () => undefined,
  }
  return bridge
}

function fakeBridge(initial: LocalModelsState, available = true) {
  let state: LocalModelsState = structuredClone(initial)
  const calls: string[] = []
  const bridge: LocalModelBridge = {
    available: () => available,
    state: async () => (available ? structuredClone(state) : undefined),
    download: async (id) => {
      calls.push(`download:${id}`)
      state = {
        ...state,
        models: state.models.map((one) => (one.id === id ? { id, phase: "ready" } : one)),
      }
    },
    remove: async (id) => {
      calls.push(`remove:${id}`)
      state = {
        ...state,
        models: state.models.map((one) => (one.id === id ? { id, phase: "missing" } : one)),
      }
    },
    select: async (id) => {
      calls.push(`select:${id}`)
      state = { ...state, selected: id }
    },
    transcribe: async () => ({ text: "" }),
    clean: async (text: string) => ({ text }),
    setCleanup: async (mode) => {
      calls.push(`cleanup:${mode}`)
      state = { ...state, cleanup: mode }
    },
  }
  return { bridge, calls, state: () => state }
}

const MISSING: LocalModelsState = {
  recommended: "full",
  selected: null,
  models: [
    { id: "full", phase: "missing" },
    { id: "lite", phase: "missing" },
    { id: "peel", phase: "missing" },
    { id: "smart", phase: "missing" },
  ],
  cleanup: "normal",
}

const button = (label: string) =>
  [...document.querySelectorAll("button")].find(
    (one) => one.getAttribute("aria-label") === label || one.textContent?.trim() === label,
  )

const row = () => document.querySelector('button[aria-label^="Model,"]')

test("no model is chosen until one is downloaded and chosen", async () => {
  await saveSettings({ developer: true, smartCleanup: true })
  const models = fakeBridge(MISSING)
  await mount(<BubbleSettings bridge={fakeBubble()} modelBridge={models.bridge} />, async () => {
    await until(() => Boolean(row()), "the Model row draws once the phone answers")
    const words = document.body.textContent ?? ""
    assert.match(words, /Model/)
    assert.match(words, /Local model for transcription/)
    assert.match(words, /Not selected/, "a phone with no model chosen says so")
    assert.equal(
      row()?.textContent?.includes("Fluid Speech Pro"),
      false,
      "the card never names an undownloaded model",
    )
    assert.equal(
      words.includes("Bot"),
      false,
      "the Bot row is removed when local transcription is on",
    )
    assert.equal(
      words.includes("Recommended"),
      false,
      "the card leaves the recommendation to the picker",
    )
    assert.equal(words.includes("Downloaded"), false, "the row has no Downloaded label")
    assert.equal(words.includes("Not downloaded"), false, "the row has no not-downloaded label")
    assert.equal(words.includes("1.2 GB"), false, "the row leaves the size to the picker")
    await click(row())
    const sheet = find('[role="dialog"][aria-label="Model"]')
    assert.ok(sheet, "tapping the row opens the model picker")
    assert.ok(
      button("Choose Normal")?.querySelector('[aria-label="Chosen"]'),
      "Normal cleanup is chosen by default",
    )
    assert.equal(
      button("Choose Fluid Speech Pro"),
      undefined,
      "an undownloaded model has no choose press",
    )
    const download = button("Download Fluid Speech Pro") as HTMLButtonElement | undefined
    assert.ok(download, "the whole row is the Download control")
    assert.match(
      download?.textContent ?? "",
      /Fluid Speech Pro/,
      "the row carries the model's name",
    )
    assert.ok(
      download?.querySelector("svg.lucide-download"),
      "the row's end carries the download icon",
    )
    assert.equal(download?.disabled, false, "a missing model can be downloaded")
    await click(download ?? null)
    // Pressing an undownloaded model chooses it: the sheet closes as a pick does, the phone fetches
    // it, and the choice is made on the phone once the download lands.
    await until(
      () => models.calls.includes("download:full"),
      "Download asks the phone to fetch the model",
    )
    await until(
      () => models.calls.includes("select:full"),
      "the downloaded model is chosen without a second press",
    )
    assert.ok(
      models.calls.indexOf("download:full") < models.calls.indexOf("select:full"),
      "the phone only selects a model it holds",
    )
    await leave()
    assert.equal(find('[role="dialog"][aria-label="Model"]'), null, "the sheet closes")
    await settle()
    await until(
      () => Boolean(row()?.textContent?.includes("Fluid Speech Pro")),
      "the row draws the model that was chosen",
    )
    await click(row())
    await click(button("Delete Fluid Speech Pro"))
    await until(
      () => models.calls.includes("remove:full"),
      "Delete asks the phone to remove the model",
    )
    await until(
      () => Boolean(button("Download Fluid Speech Pro")),
      "a removed model offers Download again",
    )
  })
})

test("the model sheet lists every model with a static line each and chooses the other one", async () => {
  const models = fakeBridge({
    recommended: "lite",
    selected: "lite",
    models: [
      { id: "full", phase: "ready" },
      { id: "lite", phase: "ready" },
      { id: "peel", phase: "ready" },
      { id: "smart", phase: "missing" },
    ],
    cleanup: "normal",
  })
  await mount(<BubbleSettings bridge={fakeBubble()} modelBridge={models.bridge} />, async () => {
    await until(
      () => Boolean(row()?.textContent?.includes("Fluid Speech Pro Lite")),
      "the row draws the phone's lite pick",
    )
    assert.equal(
      document.body.textContent?.includes("Recommended"),
      false,
      "the card leaves the recommendation to the picker",
    )
    await click(row())
    const sheet = find('[role="dialog"][aria-label="Model"]')
    assert.ok(sheet, "the model sheet opens")
    await until(
      () => Boolean(sheet.textContent?.includes("Fluid Speech Pro Lite")),
      "the sheet lists the models",
    )
    assert.match(sheet?.textContent ?? "", /0\.7 GB · Faster, good for everyday use/)
    assert.match(sheet?.textContent ?? "", /1\.2 GB · Slower, more accurate transcription/)
    // The experimental model is a row of its own: its size first, then what it is.
    assert.match(sheet?.textContent ?? "", /71 MB · Experimental: quick, English only/)
    assert.equal(
      sheet.textContent?.includes("This phone only"),
      false,
      "the sheet carries no extra explanatory line",
    )
    assert.equal(sheet.textContent?.includes("Recommended for this phone"), false)
    await click(button("Choose Fluid Speech Pro"))
    await until(
      () => models.calls.includes("select:full"),
      "picking a model selects it on the phone",
    )
    await leave()
    assert.equal(find('[role="dialog"][aria-label="Model"]'), null, "the sheet closes")
    await settle()
    await until(
      () => Boolean(row()?.textContent?.includes("Fluid Speech Pro")),
      "the row draws the model that was chosen",
    )
  })
})

test("a device that does not report the experimental model draws no row for it", async () => {
  // The Mac's shell runs the Fluid sets and Apple's model; its state names no `peel`, so the shared
  // sheet must not offer a download the shell would refuse as an unknown model.
  const models = fakeBridge({
    recommended: "full",
    selected: null,
    models: [
      { id: "full", phase: "missing" },
      { id: "lite", phase: "ready" },
      { id: "smart", phase: "missing" },
    ],
    cleanup: "normal",
  })
  await mount(<BubbleSettings bridge={fakeBubble()} modelBridge={models.bridge} />, async () => {
    await until(() => Boolean(row()), "the Model row draws once the device answers")
    await click(row())
    const sheet = find('[role="dialog"][aria-label="Model"]')
    assert.ok(sheet, "the model sheet opens")
    await until(
      () => Boolean(sheet?.textContent?.includes("Fluid Speech Pro Lite")),
      "the sheet lists the models the device reports",
    )
    assert.equal(
      sheet?.textContent?.includes("Peel Listen 1"),
      false,
      "a model the device does not report has no row",
    )
    assert.equal(button("Download Peel Listen 1"), undefined, "and no download for it")
  })
})

test("the experimental Peel model downloads, is chosen, and the card names it", async () => {
  const models = fakeBridge(MISSING)
  await mount(<BubbleSettings bridge={fakeBubble()} modelBridge={models.bridge} />, async () => {
    await until(() => Boolean(row()), "the Model row draws once the phone answers")
    await click(row())
    const sheet = find('[role="dialog"][aria-label="Model"]')
    assert.ok(sheet, "the model sheet opens")
    const download = button("Download Peel Listen 1") as HTMLButtonElement | undefined
    assert.ok(download, "the experimental model starts its own download")
    assert.match(download?.textContent ?? "", /71 MB · Experimental: quick, English only/)
    await click(download ?? null)
    await until(
      () => models.calls.includes("download:peel"),
      "Download asks the phone to fetch Peel Listen 1",
    )
    // Pressing a missing model's row chooses it and downloads it: the sheet closes, and the choice
    // lands by itself once the phone reports the model ready.
    await until(
      () => models.calls.includes("select:peel"),
      "the download landing chooses the experimental model",
    )
    await settle()
    await until(
      () => Boolean(row()?.textContent?.includes("Peel Listen 1")),
      "the card names the model it hears takes with",
    )
  })
})

test("the model sheet shows the same lines whichever model this phone recommends", async () => {
  const models = fakeBridge(MISSING)
  await mount(<BubbleSettings bridge={fakeBubble()} modelBridge={models.bridge} />, async () => {
    await until(() => Boolean(row()), "the row draws")
    await click(row())
    const sheet = find('[role="dialog"][aria-label="Model"]')
    assert.ok(sheet)
    await until(
      () => Boolean(sheet?.textContent?.includes("1.2 GB · Slower, more accurate transcription")),
      "the Full model carries its static line",
    )
    assert.match(sheet?.textContent ?? "", /0\.7 GB · Faster, good for everyday use/)
    assert.match(sheet?.textContent ?? "", /71 MB · Experimental: quick, English only/)
    assert.equal(sheet?.textContent?.includes("Recommended"), false)
    assert.equal(sheet?.textContent?.includes("newer phones"), false)
    assert.equal(sheet?.textContent?.includes("older phones"), false)
  })
})

test("a downloading model shows its progress, offers no second download, and stops", async () => {
  const models = fakeBridge({
    recommended: "full",
    selected: null,
    models: [
      { id: "full", phase: "downloading", progress: 42 },
      { id: "lite", phase: "missing" },
      { id: "smart", phase: "missing" },
    ],
    cleanup: "normal",
  })
  await mount(<BubbleSettings bridge={fakeBubble()} modelBridge={models.bridge} />, async () => {
    await until(() => Boolean(row()), "the row draws")
    assert.match(row()?.textContent ?? "", /Not selected/)
    await click(row())
    const sheet = find('[role="dialog"][aria-label="Model"]')
    assert.ok(sheet, "the model sheet opens")
    await until(() => Boolean(sheet.textContent?.includes("42%")), "progress lands")
    assert.equal(
      button("Download Fluid Speech Pro"),
      undefined,
      "no second Download while fetching",
    )
    assert.equal(
      button("Choose Fluid Speech Pro"),
      undefined,
      "a downloading model has no choose press",
    )
    const other = button("Download Fluid Speech Pro Lite") as HTMLButtonElement | undefined
    assert.equal(other?.disabled, true, "one download at a time")
    await click(button("Stop downloading Fluid Speech Pro") ?? null)
    await until(() => models.calls.includes("remove:full"), "Stop asks the phone to stop it")
    await until(
      () => Boolean(button("Download Fluid Speech Pro")),
      "a stopped model offers Download again",
    )
  })
})

test("Smart chosen before it is downloaded shows its percent on the card, then turns on", async () => {
  await saveSettings({ developer: true, smartCleanup: true })
  let state: LocalModelsState = {
    recommended: "full",
    selected: "lite",
    models: [
      { id: "full", phase: "missing" },
      { id: "lite", phase: "ready" },
      { id: "smart", phase: "missing" },
    ],
    cleanup: "normal",
  }
  let reads = 0
  const calls: string[] = []
  const bridge: LocalModelBridge = {
    available: () => true,
    state: async () => {
      // The first poll after the download began finds it landed.
      if (state.models[2].phase === "downloading" && (reads += 1) > 1) {
        state = {
          ...state,
          models: state.models.map((one) =>
            one.id === "smart" ? { id: "smart", phase: "ready" } : one,
          ),
        }
      }
      return structuredClone(state)
    },
    download: async (id) => {
      calls.push(`download:${id}`)
      state = {
        ...state,
        models: state.models.map((one) =>
          one.id === id ? { id, phase: "downloading", progress: 37 } : one,
        ),
      }
    },
    remove: async () => undefined,
    select: async () => undefined,
    transcribe: async () => ({ text: "" }),
    clean: async (text: string) => ({ text }),
    setCleanup: async (mode) => {
      calls.push(`cleanup:${mode}`)
      state = { ...state, cleanup: mode }
    },
  }
  await mount(<BubbleSettings bridge={fakeBubble()} modelBridge={bridge} />, async () => {
    await until(() => Boolean(row()), "the Model row draws")
    await click(row())
    await until(() => Boolean(button("Download Smart")), "Smart offers its download")
    await click(button("Download Smart") ?? null)
    const cleanup = () => document.querySelector('button[aria-label^="Cleanup,"]')
    await until(
      () => Boolean(cleanup()?.textContent?.includes("Smart · 37%")),
      "the card's Cleanup row carries the percent",
    )
    await until(() => calls.includes("cleanup:smart"), "Smart turns on once it lands")
  })
})

test("a download whose first state answer still says missing keeps showing progress", async () => {
  let state: LocalModelsState = structuredClone(MISSING)
  let reads = 0
  const bridge: LocalModelBridge = {
    available: () => true,
    state: async () => {
      reads += 1
      if (reads >= 3) {
        state = {
          ...state,
          models: state.models.map((one) =>
            one.id === "full" ? { id: "full", phase: "ready" } : one,
          ),
        }
      }
      return structuredClone(state)
    },
    download: async () => undefined,
    remove: async () => undefined,
    select: async () => undefined,
    transcribe: async () => ({ text: "" }),
    clean: async (text: string) => ({ text }),
    setCleanup: async () => undefined,
  }
  await mount(<BubbleSettings bridge={fakeBubble()} modelBridge={bridge} />, async () => {
    await until(() => Boolean(row()), "the Model row draws")
    await click(row())
    const sheet = find('[role="dialog"][aria-label="Model"]')
    assert.ok(sheet, "the model sheet opens")
    await click(button("Download Fluid Speech Pro"))
    // The sheet closes on the choice; the card's Model row carries the percent meanwhile.
    await until(
      () => Boolean(row()?.textContent?.includes("Fluid Speech Pro · 0%")),
      "the row stays downloading before the phone reports progress",
    )
    await until(
      () => row()?.textContent?.includes("%") === false,
      "the poll picks up the finished download",
    )
  })
})

test("a phone that cannot answer the model plugin shows no chosen model and no dead actions", async () => {
  const models = fakeBridge(MISSING, false)
  await mount(<BubbleSettings bridge={fakeBubble()} modelBridge={models.bridge} />, async () => {
    await until(() => Boolean(row()), "the Model row still draws")
    assert.match(row()?.textContent ?? "", /Not selected/)
    await click(row())
    const sheet = find('[role="dialog"][aria-label="Model"]')
    assert.ok(sheet, "the model sheet opens")
    assert.equal(button("Choose Fluid Speech Pro"), undefined, "nothing is shown as chosen")
    assert.equal(button("Choose Smart"), undefined, "Smart offers no choose control while missing")
    const download = button("Download Fluid Speech Pro") as HTMLButtonElement | undefined
    assert.ok(download, "the missing model offers Download")
    assert.equal(
      download.disabled,
      true,
      "Download is not offered when the phone can't manage models",
    )
  })
})

test("a chosen model that is no longer downloaded is not shown as chosen", async () => {
  const models = fakeBridge({
    recommended: "full",
    selected: "full",
    models: [
      { id: "full", phase: "missing" },
      { id: "lite", phase: "missing" },
      { id: "smart", phase: "missing" },
    ],
    cleanup: "normal",
  })
  await mount(<BubbleSettings bridge={fakeBubble()} modelBridge={models.bridge} />, async () => {
    await until(() => Boolean(row()), "the row draws")
    assert.match(row()?.textContent ?? "", /Not selected/)
    await click(row())
    const sheet = find('[role="dialog"][aria-label="Model"]')
    assert.ok(sheet, "the model sheet opens")
    assert.equal(button("Choose Fluid Speech Pro"), undefined, "no tick on an undownloaded row")
    assert.ok(button("Download Fluid Speech Pro"), "the undownloaded model offers Download")
  })
})
test("Cleanup offers Normal and Smart, and Smart needs its model downloaded first", async () => {
  await saveSettings({ developer: true, smartCleanup: true })
  const models = fakeBridge(MISSING)
  await mount(<BubbleSettings bridge={fakeBubble()} modelBridge={models.bridge} />, async () => {
    await until(() => Boolean(row()), "the row draws")
    const cleanupRow = () => document.querySelector('button[aria-label^="Cleanup,"]')
    await until(() => Boolean(cleanupRow()), "the Cleanup row draws with local transcription on")
    assert.match(cleanupRow()?.textContent ?? "", /Normal/)
    await click(cleanupRow())
    const sheet = find('[role="dialog"][aria-label="Model"]')
    assert.ok(sheet, "the sheet opens")
    await until(
      () => Boolean(sheet.textContent?.includes("Cleanup")),
      "the Cleanup section is drawn",
    )
    const smartDownload = button("Download Smart") as HTMLButtonElement | undefined
    assert.ok(smartDownload, "Smart is listed with its download row")
    assert.equal(
      button("Choose Smart"),
      undefined,
      "Smart cannot be chosen before its model is downloaded",
    )
    await click(smartDownload ?? null)
    await until(() => models.calls.includes("download:smart"), "Download fetches the Smart model")
    await until(() => Boolean(button("Choose Smart")), "the downloaded Smart model can be chosen")
    await click(button("Choose Smart"))
    await until(
      () => models.calls.includes("cleanup:smart"),
      "choosing Smart sets the cleanup mode",
    )
    await leave()
    await settle()
    await until(
      () => Boolean(cleanupRow()?.textContent?.includes("Smart")),
      "the Cleanup row reads Smart",
    )
    await click(cleanupRow())
    await click(button("Choose Normal"))
    await until(() => models.calls.includes("cleanup:normal"), "choosing Normal turns cleanup off")
    await click(button("Delete Smart"))
    await until(() => models.calls.includes("remove:smart"), "Delete removes the Smart model")
  })
})

test("a refused Smart choice shows the phone's own reason", async () => {
  await saveSettings({ developer: true, smartCleanup: true })
  const models = fakeBridge({
    recommended: "full",
    selected: "full",
    models: [
      { id: "full", phase: "ready" },
      { id: "lite", phase: "missing" },
      { id: "smart", phase: "ready" },
    ],
    cleanup: "normal",
  })
  models.bridge.setCleanup = async () => {
    throw new Error("Smart cleanup is off.")
  }
  await mount(
    <>
      <Toaster />
      <BubbleSettings bridge={fakeBubble()} modelBridge={models.bridge} />
    </>,
    async () => {
      await until(() => Boolean(row()), "the Model row draws")
      await click(row())
      const sheet = find('[role="dialog"][aria-label="Model"]')
      assert.ok(sheet, "the model sheet opens")
      await until(() => Boolean(button("Choose Smart")), "Smart can be chosen")
      await click(button("Choose Smart") ?? null)
      await until(
        () => Boolean(document.body.textContent?.includes("Smart cleanup is off.")),
        "the refusal's own words are shown",
      )
    },
  )
})

test("Smart Cleanup off hides the Cleanup row and the Smart row", async () => {
  await saveSettings({ developer: true, smartCleanup: false })
  const models = fakeBridge({
    recommended: "full",
    selected: "full",
    models: [
      { id: "full", phase: "ready" },
      { id: "lite", phase: "missing" },
      { id: "smart", phase: "ready" },
    ],
    cleanup: "smart",
  })
  await mount(<BubbleSettings bridge={fakeBubble()} modelBridge={models.bridge} />, async () => {
    await until(() => Boolean(row()), "the Model row draws")
    await settle()
    assert.equal(
      document.querySelector('button[aria-label^="Cleanup,"]'),
      null,
      "the Cleanup row is hidden while Smart Cleanup is off",
    )
    await click(row())
    const sheet = find('[role="dialog"][aria-label="Model"]')
    assert.ok(sheet, "the model sheet opens")
    await until(
      () => Boolean(sheet.textContent?.includes("Fluid Speech Pro")),
      "the transcription models still list",
    )
    const words = sheet.textContent ?? ""
    assert.equal(words.includes("Cleanup"), false, "the Cleanup section is hidden")
    assert.equal(button("Choose Normal"), undefined, "Normal has no cleanup choice to offer alone")
    assert.equal(button("Choose Smart"), undefined, "the Smart row is hidden")
    assert.equal(button("Download Smart"), undefined, "the Smart row is hidden")
    assert.equal(button("Delete Smart"), undefined, "the Smart row is hidden")
  })
})

test("Apple Speech is listed only where the Mac's state offers it, and has nothing to delete", async () => {
  const { LocalModelSheet } = await import("@/components/local-model-sheet")
  const base: LocalModelsState = {
    recommended: "full",
    selected: "lite",
    models: [
      { id: "full", phase: "missing" },
      { id: "lite", phase: "ready" },
      { id: "smart", phase: "missing" },
    ],
    cleanup: "normal",
  }
  const picked: string[] = []
  const downloaded: string[] = []
  const sheet = (state: LocalModelsState) => (
    <LocalModelSheet
      state={state}
      onPick={(id) => picked.push(id)}
      onCleanup={() => {}}
      onDownload={(id) => downloaded.push(id)}
      onDelete={() => {}}
      onClose={() => {}}
    />
  )
  await mount(sheet(base), async () => {
    assert.equal(document.body.textContent?.includes("Apple Speech"), false, "the phone's sheet")
  })
  await mount(
    sheet({ ...base, models: [...base.models, { id: "apple", phase: "missing" }] }),
    async () => {
      assert.match(document.body.textContent ?? "", /On this Mac · Built into macOS/)
      await click(button("Download Apple Speech"))
      assert.deepEqual(downloaded, ["apple"])
    },
  )
  await mount(
    sheet({
      ...base,
      selected: "apple",
      models: [...base.models, { id: "apple", phase: "ready" }],
    }),
    async () => {
      assert.ok(find('[aria-label="Choose Apple Speech"][aria-pressed="true"]'))
      assert.equal(find('[aria-label="Delete Apple Speech"]'), null, "macOS keeps its model")
      assert.ok(find('[aria-label="Delete Fluid Speech Pro Lite"]'))
      await click(button("Choose Fluid Speech Pro Lite"))
      assert.deepEqual(picked, ["lite"])
    },
  )
})

test("Smart stays one row whose size follows the engine the device reports behind it", () => {
  assert.deepEqual(
    SMART_ENGINES.map((one) => one.id),
    ["muesli", "coot", "emberon", "speakoflow"],
  )
  assert.equal(smartEngine(undefined).id, "muesli")
  assert.equal(smartEngine("nope").id, "muesli")
  const base: LocalModelsState = {
    recommended: "full",
    selected: null,
    models: [],
    cleanup: "normal",
  }
  assert.equal(smartModelFor(base)?.title, "Smart")
  assert.equal(
    smartModelFor(base)?.sizeLabel,
    "0.5 GB",
    "no engine reported is the default's size",
  )
  const emberon = smartModelFor({ ...base, smartEngine: "emberon" })
  assert.equal(emberon?.title, "Smart")
  assert.equal(emberon?.sizeLabel, "0.2 GB")
})

test("an older ready model is not guide-ready while downloads or selection are unsettled", async () => {
  const state: LocalModelsState = {
    ...MISSING,
    selected: "lite",
    models: MISSING.models.map((one) => (one.id === "lite" ? { id: "lite", phase: "ready" } : one)),
  }
  let releaseSelect: (() => void) | undefined
  const calls: string[] = []
  const models = fakeBridge(state)
  models.bridge.state = async () => structuredClone(state)
  models.bridge.download = async (id) => {
    calls.push(`download:${id}`)
    state.models = state.models.map((one) =>
      one.id === id ? { id, phase: "downloading", progress: 10 } : one,
    )
  }
  models.bridge.select = async (id) => {
    calls.push(`select:${id}`)
    await new Promise<void>((resolve) => {
      releaseSelect = resolve
    })
    state.selected = id as LocalModelsState["selected"]
  }
  let latest!: ReturnType<typeof useLocalModels>
  function Harness() {
    latest = useLocalModels(models.bridge)
    return null
  }
  await mount(<Harness />, async () => {
    await until(() => Boolean(latest.state) && !latest.isBusy(), "model initialization")
    await act(async () => latest.download("full"))
    assert.equal(latest.isBusy(), false, "background download is not a native mutation")
    assert.equal(latest.isSettling(), true, "previous model must not masquerade as the new choice")
    assert.equal(latest.pending.speech, "full")
    // Explicitly choosing a ready model while another downloads cancels its pending *choice*;
    // the download itself continues.
    await act(async () => {
      void latest.choose("lite")
      assert.equal(latest.isBusy(), true, "lock is acquired before React commits")
      assert.equal(latest.isSettling(), true)
      void latest.chooseCleanup("smart")
    })
    await until(() => Boolean(releaseSelect), "select is being applied")
    assert.deepEqual(calls, ["download:full", "select:lite"])
    await act(async () => releaseSelect?.())
    await until(() => !latest.isSettling(), "native selection has finished")
    assert.equal(latest.pending.speech, undefined)
    assert.equal(latest.state?.selected, "lite")
  })
})

test("resumed pending choice stays unsettled until ready model selection actually lands", async () => {
  await saveSettings({ pendingModel: "full" })
  const models = fakeBridge({
    ...MISSING,
    selected: "lite",
    models: MISSING.models.map((one) =>
      one.id === "lite" || one.id === "full" ? { id: one.id, phase: "ready" } : one,
    ),
  })
  const select = models.bridge.select
  let releaseSelect: (() => void) | undefined
  models.bridge.select = async (id) => {
    await new Promise<void>((resolve) => {
      releaseSelect = resolve
    })
    await select(id)
  }
  let latest!: ReturnType<typeof useLocalModels>
  function Harness() {
    latest = useLocalModels(models.bridge)
    return null
  }
  await mount(<Harness />, async () => {
    await until(() => Boolean(releaseSelect), "saved pending choice is applied")
    assert.equal(latest.isSettling(), true)
    assert.equal(latest.isBusy(), true)
    assert.equal(latest.state?.selected, "lite")
    assert.equal(latest.pending.speech, "full")
    await act(async () => releaseSelect?.())
    await until(() => !latest.isSettling(), "pending choice has landed")
    assert.equal(latest.state?.selected, "full")
    assert.equal(latest.pending.speech, undefined)
    assert.deepEqual(models.calls, ["select:full"])
  })
})

test("Stop cancels a Mac-style download whose native command has not yet returned", async () => {
  const state: LocalModelsState = {
    ...MISSING,
    models: structuredClone(MISSING.models),
  }
  const models = fakeBridge(state)
  models.bridge.state = async () => structuredClone(state)
  let finishDownload: (() => void) | undefined
  models.bridge.download = async (id) => {
    models.calls.push(`download:${id}`)
    state.models = state.models.map((one) =>
      one.id === id ? { id, phase: "downloading", progress: 5 } : one,
    )
    await new Promise<void>((resolve) => {
      finishDownload = resolve
    })
    throw new Error("Download cancelled")
  }
  models.bridge.remove = async (id) => {
    models.calls.push(`remove:${id}`)
    state.models = state.models.map((one) => (one.id === id ? { id, phase: "missing" } : one))
  }
  let latest!: ReturnType<typeof useLocalModels>
  function Harness() {
    latest = useLocalModels(models.bridge)
    return null
  }
  await mount(<Harness />, async () => {
    await until(() => Boolean(latest.state) && !latest.isBusy(), "model initialization")
    await act(async () => {
      void latest.download("full")
    })
    await until(() => Boolean(finishDownload), "native download waits")
    assert.equal(latest.isBusy(), false, "transfer must not block Stop or another ready choice")
    assert.equal(latest.isSettling(), true)
    await act(async () => latest.remove("full"))
    assert.deepEqual(models.calls, ["download:full", "remove:full"])
    assert.equal(latest.pending.speech, undefined)
    assert.equal(latest.state?.models.find((one) => one.id === "full")?.phase, "missing")
    await act(async () => finishDownload?.())
    await settle()
    assert.equal(latest.isBusy(), false)
    assert.equal(latest.isSettling(), false)
    assert.equal(latest.state?.models.find((one) => one.id === "full")?.phase, "missing")
    assert.deepEqual(models.calls, ["download:full", "remove:full"])
  })
})

test("reopening the picker immediately invalidates a late close from the retained old sheet", async () => {
  const models = fakeBridge(MISSING)
  let latest!: ReturnType<typeof useLocalModels>
  function Harness() {
    latest = useLocalModels(models.bridge)
    return null
  }
  await mount(<Harness />, async () => {
    await act(async () => latest.setPicking(true))
    const previous = latest.pickerId
    assert.ok(latest.picking)
    await act(async () => {
      latest.closePicker(previous)
      latest.setPicking(true)
      latest.closePicker(previous)
    })
    assert.ok(latest.picking, "late close must not dismiss the new picker")
    assert.equal(latest.pickerId, previous + 1)
    await act(async () => latest.closePicker(previous + 1))
    assert.equal(latest.picking, false)
  })
})
