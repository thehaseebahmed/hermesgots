/**
 * Settings → Charm's update screen, over a stand-in for the radio and a faked host, because a
 * browser has neither: the offer and its gate, the walk's steps and bars, the end and the failure,
 * the cable sheet, the notes, and both widths and modes.
 */
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import test from "node:test"
import { type ComponentProps, type ReactElement, act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { CharmUpdateScreen } from "@/components/charm-update"
import { resetCharmUpdateWalk, walk } from "@/lib/charm-update-walk"
import { CHARM_SLOT_BYTES, CharmUpdateReason } from "@/lib/charm-protocol"
import { db } from "@/lib/db"
import {
  PHONE_AND_TABLET_IN_BOTH_MODES,
  Nav,
  atMode,
  click,
  findAll,
  find,
  missing,
  mount,
  nav,
  seedSettings,
  serveFirmware,
  settle,
  text,
  until,
  watchNotes,
  wordsOf,
} from "./component-kit.tsx"

test.beforeEach(async () => {
  // The walk outlives a screen, so each test's screens start where a fresh load would.
  resetCharmUpdateWalk()
  await db.delete()
  await db.open()
  await seedSettings()
})

/** The screen as its route mounts it, the URL carrying the mode, as the row's buttons write it. */
const at = (entry: string, screen: ReactElement) => (
  <MemoryRouter initialEntries={[entry]}>
    <Routes>
      <Route path="/settings/charm-firmware" element={screen} />
    </Routes>
  </MemoryRouter>
)

/** The screen with the charm's own page behind it, so a door that leaves for it is read by its URL. */
const atBoth = (entry: string, screen: ReactElement) => (
  <MemoryRouter initialEntries={[entry]}>
    <Nav />
    <Routes>
      <Route path="/settings/charm-firmware" element={screen} />
      <Route path="/settings/charm" element={<p>the charm page</p>} />
    </Routes>
  </MemoryRouter>
)

/**
 * The screen's own asks of the charm, as the phone's radio would answer them. The build the charm
 * runs is modelled as the charm keeps it: 0.1.0 until the upload lands it on 0.2.0, so a retry
 * re-reads what it started on.
 */
function radio(overrides: Partial<ComponentProps<typeof CharmUpdateScreen>["api"]> = {}) {
  let rebooted = false
  const { upload, ...rest } = overrides
  return {
    version: async () => (rebooted ? "0.2.0" : "0.1.0"),
    // Over the gate's 20% and off the charger, so the doors are open unless a case says otherwise.
    battery: async () => ({ percent: 80, charging: false }),
    upload: async (
      image: Uint8Array,
      _sha256Hex: string,
      onProgress?: (progress: { sent: number; total: number; percent?: number }) => void,
    ) => {
      const done = upload
        ? await upload(image, _sha256Hex, onProgress)
        : (() => {
            const landed = { sent: image.length, total: image.length, percent: 100 }
            onProgress?.(landed)
            return landed
          })()
      rebooted = true
      return done
    },
    ...rest,
  }
}

/** Every bar on screen, in the DOM's order: the value each was last drawn at. */
const bars = () =>
  findAll('[role="progressbar"]').map((bar) => Number(bar.getAttribute("aria-valuenow")))

/** The screen's foot: the last thing it draws, where the keep-close line stands. */
const foot = () => wordsOf(document.body.lastElementChild?.lastElementChild ?? null)

/** Hands the screen a file the way the WebView hands it one: the input's change, with the file on it. */
async function pick(name: string, size: number) {
  const input = find("#charm-update-file") as HTMLInputElement | null
  assert.ok(input, "the file picker is on screen")
  const file = new File([new Uint8Array(size)], name, { type: "application/octet-stream" })
  Object.defineProperty(input, "files", { value: [file], configurable: true })
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }))
  })
  await settle()
}

/** A stream's second half, held until the test lets it land. */
function gate() {
  let release: (() => void) | undefined
  const hold = new Promise<void>((done) => (release = done))
  return { hold, release: () => release?.() }
}

/** The offer's own `Install`, tapped once it has drawn: a case waits here, not on its first step. */
async function installFromOffer() {
  await until(async () => Boolean(find("#charm-update-install")), "the offer")
  await click(find("#charm-update-install"))
  await until(async () => walk.running || walk.end !== null, "the walk to start")
}

const PUBLISHED = { version: "0.2.0", size: 4, sha256: "cd".repeat(32) }

/** An image the screen can publish, and the hash of its bytes as this phone computes it. */
const IMAGE = new Uint8Array([9, 9, 9, 9])
const IMAGE_SHA = createHash("sha256").update(IMAGE).digest("hex")
const IMAGE_PUBLISHED = { version: "0.2.0", size: IMAGE.length, sha256: IMAGE_SHA }

test("the screen opens on the offer, asks the battery as it draws, and sends nothing until Install", async () => {
  let batteries = 0
  let uploads = 0
  const api = radio({
    battery: async () => {
      batteries += 1
      return { percent: 64, charging: false }
    },
    upload: async (image: Uint8Array) => {
      uploads += 1
      return { sent: image.length, total: image.length, percent: 100 }
    },
  })
  const host = serveFirmware("update-offer", IMAGE_PUBLISHED, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await until(async () => Boolean(find("#charm-update-install")), "the offer")
      await until(async () => batteries === 1, "the one battery ask")
      await settle()

      assert.equal(batteries, 1, "the battery was asked once, when the offer drew")
      assert.ok(text().includes("64%"), "the charm's charge, in the offer")
      assert.ok(
        foot().includes("Keep the phone near the charm"),
        "and the instruction the link needs, at the screen's foot",
      )
      assert.ok(
        !wordsOf(find("[data-settings-group]")).includes("Keep the phone near the charm"),
        "not a row inside the offer's group",
      )
      assert.equal(
        find("#charm-update-install")?.textContent,
        "Install 0.2.0",
        "the published build is named on the door",
      )
      assert.deepEqual([uploads, host.imageReads()], [0, 0], "nothing left the phone before a tap")
      assert.ok(!text().includes("Downloading"), "no walk drew its steps before the tap")

      await click(find("#charm-update-install"))
      await until(async () => text().includes("Updated to 0.2.0 from 0.1.0."), "the walk the tap began")
      assert.equal(uploads, 1, "the tap is what sent the image")
      assert.equal(batteries, 2, "the second ask is the tap's own reading of the charge")
    },
  )
})

/**
 * The gate is about the charm, so the charge is asked as the screen opens rather than after the
 * host's own read: a registry slow to answer must not leave the offer's charge row blank, nor hold
 * the gate back until it does. Only `Install`'s label waits on the published record.
 */
test("the charge is asked as the screen opens, not after the host's read", async () => {
  let batteries = 0
  const api = radio({
    battery: async () => {
      batteries += 1
      return { percent: 64, charging: false }
    },
  })
  const host = serveFirmware("update-charge-early", IMAGE_PUBLISHED, IMAGE)
  // The host's record held open, as a slow registry holds it: everything else answers at once.
  const served = globalThis.fetch
  let release: (() => void) | undefined
  const held = new Promise<void>((done) => (release = done))
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (url.pathname.endsWith("/charm/firmware")) await held
    return served(input, init)
  }) as typeof fetch
  try {
    await mount(
      at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
      async () => {
        await until(async () => batteries === 1, "the charm's charge, asked before the host answered")
        assert.ok(
          missing("#charm-update-install"),
          "the host's read is still out, so no door is named yet",
        )

        release?.()
        await until(
          async () => Boolean(find("#charm-update-install")),
          "the offer, once it answered",
        )
        assert.ok(text().includes("64%"), "and the charge it asked for is already in the row")
        assert.equal(batteries, 1, "the host's own answer asks it no second time")
      },
    )
  } finally {
    release?.()
  }
})

/**
 * The same screen at the phone's width and the tablet's, each in both modes — the convention
 * `AGENTS.md` asks of every screen. A DOM lays nothing out and paints nothing, so this reads
 * structure, never a pixel: the colour and the contrast are the stories' and the device's.
 */
test("the offer and the walk's steps draw at 390 and at 768, in light and in dark", async () => {
  for (const { width, dark, said } of PHONE_AND_TABLET_IN_BOTH_MODES) {
    // The walk outlives a screen, so each combination opens on the offer it is about.
    resetCharmUpdateWalk()
    const room = `${width}-${dark ? "dark" : "light"}`
    const host = serveFirmware(`update-modes-${room}`, IMAGE_PUBLISHED, IMAGE)
    const api = radio({ battery: async () => ({ percent: 38, charging: false }) })
    await atMode(width, dark, async () => {
      await mount(
        at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
        async () => {
          await until(async () => Boolean(find("#charm-update-install")), `${said}: the offer`)
          await settle()
          assert.equal(
            document.documentElement.classList.contains("dark"),
            dark,
            `${said}: the mode this case reads the screen under`,
          )
          const offer = wordsOf(find("[data-settings-group]"))
          assert.ok(offer.includes("Battery"), `${said}: the charge the gate reads`)
          assert.ok(offer.includes("38%"), `${said}: at the level the charm gave`)
          assert.ok(!offer.includes("Link"), `${said}: no link row, since the phone is the link`)
          assert.ok(
            foot().includes("Keep the phone near the charm"),
            `${said}: the one instruction the link needs, at the screen's foot`,
          )
          assert.equal(
            find("#charm-update-install")?.textContent,
            "Install 0.2.0",
            `${said}: the published build, named on its door`,
          )
          assert.equal(
            find("#charm-update-choose")?.textContent,
            "Choose a file…",
            `${said}: and the file door beside it`,
          )
          assert.ok(find("#charm-update-file"), `${said}: with the input the door opens`)

          await installFromOffer()
          await until(
            async () => text().includes("Updated to 0.2.0 from 0.1.0."),
            `${said}: the walk's end`,
            10_000,
          )
          const steps = wordsOf(find("[data-settings-group]"))
          assert.ok(steps.includes("Downloading"), `${said}: the download step, drawn as it ran`)
          assert.ok(steps.includes("Transferring"), `${said}: the transfer step`)
          assert.ok(steps.includes("Restarting"), `${said}: and the restart over the reboot`)
          assert.ok(
            findAll('[role="progressbar"]').length >= 2,
            `${said}: a bar for each step that reported one`,
          )
        },
      )
    })
  }
})

/**
 * The gate's own cases, from SwitchBot's rule: under 20% and off the charger shuts both doors, and
 * nothing else does — charging passes at the same 12%, a charm that answered -1 never read its own
 * charge, and an ask that did not land is no fact at all.
 */
const GATE_CASES = [
  { said: "12% not charging", battery: { percent: 12, charging: false }, shut: true },
  { said: "12% charging", battery: { percent: 12, charging: true }, shut: false },
  { said: "−1, the charge unknown", battery: { percent: -1, charging: false }, shut: false },
  { said: "an ask the charm refused", battery: null, shut: false },
] as const

/** Every case's doors, drawn once at `entry`: the published offer's, or the file door alone. */
async function gateDoors(entry: string) {
  for (const [index, gateCase] of GATE_CASES.entries()) {
    let asked = 0
    const api = radio({
      battery: async () => {
        asked += 1
        if (!gateCase.battery) throw new Error("the charm didn't answer")
        return gateCase.battery
      },
    })
    const host = serveFirmware(`update-gate-${index}`, IMAGE_PUBLISHED, IMAGE)
    await mount(
      at(entry, <CharmUpdateScreen api={api} profile={host.profile} />),
      async () => {
        await until(async () => Boolean(find("#charm-update-choose")), "the offer")
        await until(async () => asked === 1, "the one battery ask")
        await settle()
        const install = find("#charm-update-install") as HTMLButtonElement | null
        const choose = find("#charm-update-choose") as HTMLButtonElement
        assert.equal(choose.disabled, gateCase.shut, `${gateCase.said}: the file door`)
        if (entry.includes("file=1")) {
          assert.equal(install, null, `${gateCase.said}: the file door draws no Install`)
        } else {
          assert.ok(install, `${gateCase.said}: Install is drawn`)
          assert.equal(install.disabled, gateCase.shut, `${gateCase.said}: Install`)
        }
        assert.equal(
          text().includes("Charge the charm above 20% before updating."),
          gateCase.shut,
          `${gateCase.said}: the line under the group says to charge it`,
        )
        assert.equal(asked, 1, `${gateCase.said}: the battery was asked once`)
      },
    )
  }
}

test("the 20% gate shuts the published offer's doors, and only under 20% off the charger", async () => {
  await gateDoors("/settings/charm-firmware")
})

test("the 20% gate shuts the file door the same way, and the file door offers no Install", async () => {
  await gateDoors("/settings/charm-firmware?file=1")
})

/**
 * The third place the file door is drawn: a host with nothing published still offers a file, and a
 * charge under 20% off the charger shuts that door as it shuts the other two. It is the same rule,
 * so a reader who meets the door here meets the same sentence with it.
 */
test("a host with nothing published shuts its file door on the same charge", async () => {
  const said = "GitHub refused this server's token for the charm firmware."
  const host = serveFirmware("update-none-gated", said)
  const api = radio({ battery: async () => ({ percent: 12, charging: false }) })
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await until(async () => text().includes(said), "the host's own sentence")
      await until(async () => Boolean(find("#charm-update-choose")), "the picker")
      const choose = find("#charm-update-choose") as HTMLButtonElement
      assert.equal(choose.disabled, true, "12% off the charger shuts this door too")
      assert.ok(
        text().includes("Charge the charm above 20% before updating."),
        "and the line beside it says what opens it",
      )
    },
  )
})

/**
 * The tap's own ask: the offer draws on a charge read as it opened, and the door is pressed later —
 * a charm that has fallen under 20% in between must not install on the reading it was offered
 * under. The tap asks again, so what it refuses leaves the offer standing with the line, no step
 * drawn and no walk begun.
 */
test("a charge that lands under 20% after the offer draws shuts the tap, and no walk begins", async () => {
  let asked = 0
  let uploads = 0
  const api = radio({
    battery: async () => {
      asked += 1
      return asked === 1 ? { percent: 80, charging: false } : { percent: 12, charging: false }
    },
    upload: async (image: Uint8Array) => {
      uploads += 1
      return { sent: image.length, total: image.length, percent: 100 }
    },
  })
  const host = serveFirmware("update-tap-install", IMAGE_PUBLISHED, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await until(async () => Boolean(find("#charm-update-install")), "the offer")
      await until(async () => asked === 1, "the charge the offer drew")
      assert.ok(
        !text().includes("Charge the charm above 20% before updating."),
        "the offer's own reading opened the door",
      )

      await click(find("#charm-update-install"))
      await until(async () => asked === 2, "the charge read again at the tap")
      await settle()

      assert.equal(uploads, 0, "nothing went: the tap's own reading shut the door")
      assert.equal(host.imageReads(), 0, "and no image was read for it")
      assert.equal(walk.running, false, "no walk began")
      assert.equal(walk.started, null, "so this visit has begun no walk to join")
      assert.deepEqual(walk.steps, [], "and no step was drawn")
      assert.ok(!missing("#charm-update-install"), "the offer is still on screen")
      assert.ok(
        text().includes("Charge the charm above 20% before updating."),
        "with the line that says what opens the door",
      )
    },
  )
})

/** The same tap, on the file door: a package the phone holds is held to the same reading. */
test("a file picked after the offer is held to the charge the tap reads", async () => {
  let asked = 0
  let uploads = 0
  const api = radio({
    battery: async () => {
      asked += 1
      return asked === 1 ? { percent: 80, charging: false } : { percent: 12, charging: false }
    },
    upload: async (image: Uint8Array) => {
      uploads += 1
      return { sent: image.length, total: image.length, percent: 100 }
    },
  })
  const host = serveFirmware("update-tap-file", IMAGE_PUBLISHED, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await until(async () => Boolean(find("#charm-update-choose")), "the offer")
      await until(async () => asked === 1, "the charge the offer drew")

      await pick("charm-0.2.0.bin", 8)
      await until(async () => asked === 2, "the charge read again at the pick")
      await settle()

      assert.equal(uploads, 0, "the file did not go")
      assert.equal(walk.running, false, "no walk began")
      assert.equal(walk.started, null, "and nothing was begun for a later visit to join")
      assert.deepEqual(walk.steps, [], "no step was drawn")
      assert.ok(!missing("#charm-update-choose"), "the file door is still on screen")
      assert.ok(
        text().includes("Charge the charm above 20% before updating."),
        "with the line that says what opens it",
      )
    },
  )
})

/**
 * The failure's own tap is a send like any other: `Try again` asks the charge before it re-runs the
 * hand, and a charm that has fallen under 20% leaves the failure card standing with the line.
 */
test("a failure's Try again is held by the charge the tap reads", async () => {
  let asked = 0
  let uploads = 0
  const api = radio({
    battery: async () => {
      asked += 1
      return asked <= 2 ? { percent: 80, charging: false } : { percent: 12, charging: false }
    },
    upload: async () => {
      uploads += 1
      throw new Error("The update failed: it was cancelled")
    },
  })
  const host = serveFirmware("update-tap-retry", IMAGE_PUBLISHED, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await installFromOffer()
      await until(
        async () => text().includes("The update failed: it was cancelled"),
        "the walk's end",
      )
      await click(find("#charm-update-retry"))
      await until(async () => asked === 3, "the charge read again at the retry")
      await settle()

      assert.equal(uploads, 1, "the hand was not run again")
      assert.equal(walk.running, false, "and no walk began")
      assert.ok(
        text().includes("Charge the charm above 20% before updating."),
        "with the line that says what opens the door",
      )
    },
  )
})

/**
 * The tap's ask is a confirmation, so it shuts only what the rule shuts: a charm charging at 12%,
 * one that answered -1 and an ask that did not land all go on to send, on both doors.
 */
const TAP_PASSES = [
  { said: "12% while charging", battery: { percent: 12, charging: true } },
  { said: "−1, the charge unknown", battery: { percent: -1, charging: false } },
  { said: "an ask that did not land", battery: null },
] as const

test("a charge that still passes the rule at the tap sends, on both doors", async () => {
  const doors: [string, string][] = [
    ["install", "/settings/charm-firmware"],
    ["file", "/settings/charm-firmware?file=1"],
  ]
  for (const [door, entry] of doors) {
    for (const [index, tapCase] of TAP_PASSES.entries()) {
      resetCharmUpdateWalk()
      let asked = 0
      let uploads = 0
      const api = radio({
        battery: async () => {
          asked += 1
          if (asked === 1) return { percent: 80, charging: false }
          if (!tapCase.battery) throw new Error("the charm didn't answer")
          return tapCase.battery
        },
        upload: async (image: Uint8Array) => {
          uploads += 1
          return { sent: image.length, total: image.length, percent: 100 }
        },
      })
      const host = serveFirmware(`update-tap-pass-${door}-${index}`, IMAGE_PUBLISHED, IMAGE)
      await mount(
        at(entry, <CharmUpdateScreen api={api} profile={host.profile} />),
        async () => {
          await until(async () => Boolean(find("#charm-update-choose")), "the offer")
          await until(async () => asked === 1, "the charge the offer drew")
          if (door === "file") await pick("charm-0.2.0.bin", 8)
          else await click(find("#charm-update-install"))
          await until(async () => uploads === 1, `${tapCase.said}: the ${door} door sent`)
          await until(
            async () => walk.end?.kind === "done",
            `${tapCase.said}: the walk the ${door} door began`,
          )
          assert.equal(
            text().includes("Charge the charm above 20% before updating."),
            false,
            `${tapCase.said}: no line, since nothing was shut`,
          )
        },
      )
    }
  }
})

/**
 * The file door drawn alone after a failed walk: this visit read no charge, so the door is open —
 * and the tap is what holds it, drawing the same sentence beside it. A shut door with no word next
 * to it is a door a reader presses and cannot understand.
 */
test("the file door left after a walk is held by the tap, and says what shuts it", async () => {
  let uploads = 0
  const failed = radio({
    upload: async () => {
      uploads += 1
      throw new Error("The update failed: it was cancelled")
    },
  })
  const host = serveFirmware("update-ended-door", IMAGE_PUBLISHED, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={failed} profile={host.profile} />),
    async () => {
      await installFromOffer()
      await until(
        async () => text().includes("The update failed: it was cancelled"),
        "the walk's end",
      )
    },
  )
  // The reader comes back to the file door with the failed end still standing, on a charm that has
  // fallen under 20% since: nothing has read the charge on this visit, so the tap is the gate.
  const shut = radio({ battery: async () => ({ percent: 12, charging: false }) })
  await mount(
    at("/settings/charm-firmware?file=1", <CharmUpdateScreen api={shut} profile={host.profile} />),
    async () => {
      await until(async () => Boolean(find("#charm-update-choose")), "the picker")
      await pick("charm-0.2.0.bin", 8)
      await until(
        async () => text().includes("Charge the charm above 20% before updating."),
        "the tap's own line",
      )
      assert.equal(uploads, 1, "the file did not go: the tap's reading shut the door")
    },
  )
})

test("a returning visit joins the running walk and draws no offer", async () => {
  let releaseUpload: (() => void) | undefined
  let uploads = 0
  let batteries = 0
  const api = radio({
    battery: async () => {
      batteries += 1
      return { percent: 80, charging: false }
    },
    upload: async (image: Uint8Array) => {
      uploads += 1
      await new Promise<void>((done) => (releaseUpload = done))
      return { sent: image.length, total: image.length, percent: 100 }
    },
  })
  const host = serveFirmware("update-offer-join", IMAGE_PUBLISHED, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await installFromOffer()
      await until(async () => text().includes("Transferring"), "the walk started", 10_000)
    },
  )
  // The reader comes back while the upload is still held: the walk is the screen, not an offer.
  const askedBeforeReturn = batteries
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      assert.ok(text().includes("Transferring"), "the walk in flight is drawn")
      assert.ok(missing("#charm-update-install"), "and no offer is drawn over it")
      await act(async () => {
        await new Promise((done) => setTimeout(done, 300))
      })
      assert.equal(
        batteries,
        askedBeforeReturn,
        "the return asks the battery nothing: there is no offer to draw",
      )
      assert.equal(uploads, 1, "no second send")
      releaseUpload?.()
      await until(async () => text().includes("Updated to 0.2.0 from 0.1.0."), "the one walk's end", 10_000)
    },
  )
})

/**
 * The release's own words, over the offer: what changed, how big it is, when it was built. Each
 * string is spelled here rather than read off `charm-words`, so a rewording that reaches the screen
 * without this test is a rewording the test sees — and the date is the house's format written out,
 * not rebuilt from the options the screen builds it with.
 */
const NOTES_ROW = "What's new"
const NOTES = "The pet blinks again, and the clock keeps time."
const BUILT = "2026-03-03T09:30:00Z"
const BUILT_LINE = "Built Mar 3, 2026"
const EVERYDAY_BUILD =
  "The published image is the everyday build, not a sealed one: it installs over the air on any charm whose flash isn't sealed. A sealed charm refuses it, and says so in its own words."
/** What the charm does with the bytes before it keeps them, said in the same sheet. */
const SAVED_BY_HASH =
  "The charm checks the image against the SHA-256 it was given before it writes the slot."
/** A package's own size, as a release names it: a megabyte and a half of firmware. */
const RELEASE = { ...IMAGE_PUBLISHED, size: 1_572_864 }
/** A host's own sentence for a release whose notes it would not draw: the app repeats it as given. */
const NOTES_REFUSED =
  "The release's notes are longer than the 2,000 characters this app draws, so they aren't shown."

test("the sheet draws the notes, the size and the date, and no row without notes", async () => {
  const notesRow = () => findAll("button").find((one) => wordsOf(one) === NOTES_ROW)

  // A release that says what changed and when it was built: a row on the offer, one sheet behind it.
  const said = serveFirmware("update-notes", { ...RELEASE, notes: NOTES, built: BUILT }, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={radio()} profile={said.profile} />),
    async () => {
      await until(async () => Boolean(find("#charm-update-install")), "the offer")
      assert.ok(missing("[role='dialog']"), "nothing is drawn until the reader asks")
      const row = notesRow()
      assert.ok(row, "the row that says what is new")
      await click(row)

      const sheet = find("[role='dialog']")
      assert.ok(sheet, "the sheet opened")
      const words = wordsOf(sheet)
      assert.ok(words.includes(NOTES), "the release's notes, as they arrived")
      assert.ok(words.includes("Size 1.5 MB"), "the image's size, in the app's own bytes")
      assert.ok(words.includes(BUILT_LINE), `the build date: ${BUILT_LINE}`)
      assert.ok(words.includes(EVERYDAY_BUILD), "and the everyday build's caveat, said once here")
      assert.ok(words.includes(SAVED_BY_HASH), "and the hash the charm checks before it writes")
    },
  )

  // A release from before the date annotation: the notes and the size, no date line.
  resetCharmUpdateWalk()
  const undated = serveFirmware("update-notes-undated", { ...RELEASE, notes: NOTES }, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={radio()} profile={undated.profile} />),
    async () => {
      await until(async () => Boolean(find("#charm-update-install")), "the offer")
      const row = notesRow()
      assert.ok(row, "a release with notes draws the row")
      await click(row)
      const words = wordsOf(find("[role='dialog']"))
      assert.ok(words.includes(NOTES), "its notes")
      assert.ok(words.includes("Size 1.5 MB"), "its size")
      assert.ok(!words.includes("Built"), "and no date line where the release names none")
    },
  )

  // A release whose notes the host refused to draw: the row is still drawn, and the host's own
  // sentence is what the sheet says — the record around it was never in question.
  resetCharmUpdateWalk()
  const refused = serveFirmware("update-notes-refused", { ...RELEASE, notesRefusal: NOTES_REFUSED }, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={radio()} profile={refused.profile} />),
    async () => {
      await until(async () => Boolean(find("#charm-update-install")), "the offer")
      const row = notesRow()
      assert.ok(row, "a refused release draws the row too, so the reader learns why")
      await click(row)
      const words = wordsOf(find("[role='dialog']"))
      assert.ok(words.includes(NOTES_REFUSED), "the host's sentence, as it was given")
      assert.ok(words.includes("Size 1.5 MB"), "and the record still answers its size")
    },
  )

  // A release that names no notes: no row, and no sheet to open.
  resetCharmUpdateWalk()
  const quiet = serveFirmware("update-notes-none", RELEASE, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={radio()} profile={quiet.profile} />),
    async () => {
      await until(async () => Boolean(find("#charm-update-install")), "the offer")
      await settle()
      assert.equal(notesRow(), undefined, "no row where the release names no notes")
      assert.ok(missing("[role='dialog']"), "and nothing to open")
    },
  )
})











test("stepping back mid-walk and returning joins the walk already running", async () => {
  // The send is driven by its own promise, not by the screen, so leaving changes nothing — and
  // the reader who steps back mid-walk and returns finds the same walk on screen rather than
  // a second, unrequested one started beside it.
  let releaseUpload: (() => void) | undefined
  let uploads = 0
  const api = radio({
    upload: async (image: Uint8Array) => {
      uploads += 1
      await new Promise<void>((done) => (releaseUpload = done))
      return { sent: image.length, total: image.length, percent: 100 }
    },
  })
  const host = serveFirmware("update-remount", IMAGE_PUBLISHED, IMAGE)
  // The reader opens the screen; the published walk starts on its own.
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await installFromOffer()
      await until(async () => text().includes("Transferring"), "the walk started", 10_000)
    },
  ) // <- the screen unmounts; the send's promise stays alive
  // The reader comes back while the first upload is still held.
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      assert.ok(text().includes("Transferring"), "the returned screen shows the walk in flight")
      // Long enough for the returned screen's own reads to land: it had every chance to
      // start a walk of its own, and must not have.
      await act(async () => {
        await new Promise((done) => setTimeout(done, 300))
      })
      assert.equal(uploads, 1, "no second send was started by the return")
      releaseUpload?.()
      await until(async () => text().includes("Updated to 0.2.0 from 0.1.0."), "the one walk's end", 10_000)
      assert.equal(uploads, 1, "one update asked for, one update run")
    },
  )
})

test("re-flashing the build the charm already runs ends Done on the build it answered", async () => {
  // The classic fix-a-sick-charm move: the file IS the build the charm runs. The transfer
  // succeeds and the charm comes back on that same build — an unchanged version is the walk
  // landing, not failing, since a reader's file names no newer build.
  const api = radio({
    version: async () => "0.2.0",
    upload: async (image: Uint8Array) => ({ sent: image.length, total: image.length, percent: 100 }),
  })
  const host = serveFirmware("update-reflash", IMAGE_PUBLISHED, IMAGE)
  await mount(
    at("/settings/charm-firmware?file=1", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await until(async () => Boolean(find("#charm-update-choose")), "the picker", 10_000)
      await pick("charm-0.2.0.bin", 8)
      await until(async () => text().includes("Restarting"), "the transfer taken", 10_000)
      // The reboot window is the screen's own four asks, 3 s apart.
      await act(async () => {
        await new Promise((done) => setTimeout(done, 12_500))
      })
      await settle()
      const page = text()
      assert.ok(page.includes("The charm runs 0.2.0"), "the charm came back on the build it was sent")
      assert.ok(
        !page.includes("didn't come back on the new build"),
        "a same-build re-flash is not drawn as the failure it wasn't",
      )
    },
  )
})
test("a walk that could not name its start still says the build changed", async () => {
  let asked = 0
  const api = radio({
    // The ask before the send never opened the link; the charm answers after the reboot.
    version: async () => {
      asked += 1
      if (asked === 1) throw new Error("the charm's link never opened")
      return "0.2.2"
    },
    upload: async (image: Uint8Array) => ({
      sent: image.length,
      total: image.length,
      percent: 100,
    }),
  })
  const host = serveFirmware("update-unknown-start", { ...IMAGE_PUBLISHED, version: "0.2.2" }, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await installFromOffer()
      await until(async () => text().includes("Updated to 0.2.2."), "the end's words", 15_000)
      assert.ok(
        !text().includes("The charm runs 0.2.2."),
        "a build that changed is not said as a re-flash",
      )
    },
  )
})

test("Done reads the build it came from and the one it runs", async () => {
  // A walk that started on 0.1.0 and landed on 0.2.1: the end names both builds, so the reader
  // reads what changed rather than only what the charm now holds.
  let booted = false
  const api = radio({
    version: async () => (booted ? "0.2.1" : "0.1.0"),
    upload: async (image: Uint8Array) => {
      booted = true
      return { sent: image.length, total: image.length, percent: 100 }
    },
  })
  const host = serveFirmware(
    "update-done-both-builds",
    { ...IMAGE_PUBLISHED, version: "0.2.1" },
    IMAGE,
  )
  await mount(
    atBoth("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await installFromOffer()
      await until(
        async () => text().includes("Updated to 0.2.1 from 0.1.0."),
        "the end, naming both builds",
        10_000,
      )
      // The end's own next step: the charm's page, asking it to sync once.
      await click(find("#charm-update-sync"))
      await settle()
      assert.equal(
        nav(),
        "PUSH:/settings/charm?sync=1",
        "Sync your bots pushes the charm's page with one sync asked for",
      )
    },
  )

  // A re-flash of the build the charm already runs names one build: there is no change to read.
  const same = radio({
    version: async () => "0.2.1",
    upload: async (image: Uint8Array) => ({
      sent: image.length,
      total: image.length,
      percent: 100,
    }),
  })
  await mount(at("/settings/charm-firmware?file=1", <CharmUpdateScreen api={same} />), async () => {
    await until(async () => Boolean(find("#charm-update-choose")), "the picker", 10_000)
    await pick("charm-0.2.1.bin", 8)
    await until(async () => text().includes("The charm runs 0.2.1."), "the one build it runs", 20_000)
    assert.ok(!text().includes("Updated to"), "a re-flash says one build, not a change")
  })
})
test("a picked file skips the download and walks the rest, with the hash the phone computes", async () => {
  const sent: { sha256: string }[] = []
  const api = radio({
    upload: async (_image: Uint8Array, sha256: string) => {
      sent.push({ sha256 })
      return { sent: 8, total: 8, percent: 100 }
    },
  })
  await mount(at("/settings/charm-firmware?file=1", <CharmUpdateScreen api={api} />), async () => {
    await until(async () => Boolean(find("#charm-update-choose")), "the screen's picker")
    await pick("charm.bin", 8)
    await until(async () => text().includes("Updated to 0.2.0 from 0.1.0."), "the end of the walk")
    assert.ok(!text().includes("Downloading"), "a file the phone already holds is not downloaded")
    assert.equal(sent.length, 1, "one image went")
    // The hash of eight zero bytes, computed here rather than trusted from the picker.
    assert.equal(
      sent[0].sha256,
      "af5570f5a1810b7af78caf4bc70a660f0df51e42baf91d4de5b2328de0e83dfc",
      "the SHA-256 of the file itself",
    )
  })
})

test("an image that is not the one the version names is refused before it goes", async () => {
  const uploads: Uint8Array[] = []
  const api = radio({
    upload: async (image: Uint8Array) => {
      uploads.push(image)
      return { sent: image.length, total: image.length, percent: 100 }
    },
  })
  // A truncated body, an error page, or a tag that moved: not the bytes the version described.
  const host = serveFirmware("update-mismatch", IMAGE_PUBLISHED, new Uint8Array([1, 2, 3, 4]))
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await installFromOffer()
      await until(async () => text().includes("isn't the one the version names"), "the screen says why")
      assert.deepEqual(uploads, [], "no UpdateBegin reached the charm")
      assert.ok(text().includes("Try again"), "the way to try again")
      assert.ok(text().includes("cable"), "and the sure path beside it")
    },
  )
})

test("a version that moved between the read and the image is read again, and its image goes", async () => {
  const sent: { sha256: string }[] = []
  const api = radio({
    upload: async (_image: Uint8Array, sha256: string) => {
      sent.push({ sha256 })
      return { sent: IMAGE.length, total: IMAGE.length, percent: 100 }
    },
  })
  // The screen read the old version on opening; a merge published a new one before its fetch.
  const host = serveFirmware(
    "update-moved",
    (reads) => (reads === 1 ? PUBLISHED : IMAGE_PUBLISHED),
    IMAGE,
  )
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await installFromOffer()
      await until(async () => sent.length === 1, "the image that arrived")
      assert.equal(sent[0].sha256, IMAGE_SHA, "with the hash computed over it")
      assert.ok(host.reads() >= 2, "the tag was read again before it went")
    },
  )
})

test("a file over the slot the host publishes is refused before a byte goes; under it goes", async () => {
  // The package names its own partition, which is smaller than this phone's constant: what the
  // host says wins, since the slot is the board's and only its build knows it.
  const asked: number[] = []
  const api = radio({
    upload: async (image: Uint8Array) => {
      asked.push(image.length)
      return { sent: image.length, total: image.length, percent: 100 }
    },
  })
  const host = serveFirmware("update-slot", { ...PUBLISHED, version: "0.1.0", slot: 8 })
  await mount(
    at("/settings/charm-firmware?file=1", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await until(async () => Boolean(find("#charm-update-choose")), "the screen's picker")
      await pick("over-slot.bin", 9)
      assert.ok(text().includes("larger than a slot"), "a byte over the published slot is refused")
      assert.deepEqual(asked, [], "and nothing went over the link")
      await pick("fits.bin", 8)
      assert.deepEqual(asked, [8], "the file the slot holds is sent")
    },
  )
})

test("the phone's own slot bound holds where the host names none", async () => {
  const asked: number[] = []
  const api = radio({
    upload: async (image: Uint8Array) => {
      asked.push(image.length)
      return { sent: image.length, total: image.length, percent: 100 }
    },
  })
  // A package from before the slot annotation names none: the phone's own constant is the bound.
  const host = serveFirmware("update-no-slot", PUBLISHED)
  await mount(
    at("/settings/charm-firmware?file=1", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await until(async () => Boolean(find("#charm-update-choose")), "the screen's picker")
      await pick("too-big.bin", CHARM_SLOT_BYTES + 1)
      assert.ok(text().includes("larger than a slot"), "the row refuses it in words")
      assert.deepEqual(asked, [], "and no control write reached the charm")
    },
  )
})

test("the same file can be picked again after a failed upload", async () => {
  let uploads = 0
  const api = radio({
    version: async () => "0.1.0",
    upload: async () => {
      uploads += 1
      throw new Error("The update failed: it was cancelled")
    },
  })
  await mount(at("/settings/charm-firmware?file=1", <CharmUpdateScreen api={api} />), async () => {
    await until(async () => Boolean(find("#charm-update-choose")), "the screen's picker")
    await pick("charm.bin", 8)
    await until(async () => uploads === 1, "the upload")
    const input = find("#charm-update-file") as HTMLInputElement | null
    assert.equal(input?.value, "", "the field is cleared, so the same file fires change again")
    await until(async () => text().includes("The update failed: it was cancelled"), "the failure's words")
    await pick("charm.bin", 8)
    assert.equal(uploads, 2, "the second try at a failed upload is exactly what a cleared field is for")
  })
})

test("a failed upload is drawn with the reason the charm gave, the cable sentence and a retry", async () => {
  let uploads = 0
  const api = radio({
    version: async () => "0.1.0",
    upload: async () => {
      uploads += 1
      throw new Error("The update failed: it was cancelled")
    },
  })
  const host = serveFirmware("update-failed", IMAGE_PUBLISHED, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await installFromOffer()
      await until(
        async () => text().includes("The update failed: it was cancelled"),
        "the reason the charm gave",
      )
      assert.ok(text().includes("Flash it by cable"), "the sure path is said beside it")
      await click(find("#charm-update-retry"))
      await until(async () => uploads === 2, "the retry re-ran the send")
    },
  )
})

/**
 * The failure card's own words, spelled here rather than read off `charm-words`, so a rewording
 * that reaches the screen without this test is a rewording the test sees — as the leaving line's
 * are. The repository is the firmware's own root: the sheet sends a reader there to flash by cable.
 */
const CABLE_TITLE = "Flash it by cable"
const CABLE_WORDS = [
  "When the charm cancels, it stopped the write itself: the new image never reached the slot, so the charm still runs the build it came on.",
  "This way needs neither Bluetooth nor this app — a cable and a computer are all it takes.",
  "The flasher, the port it listens on and the steps live in the charm firmware's repository, which the row below opens.",
]
const REPO_ROW = "Open the firmware repository"
const FIRMWARE_REPO = "https://github.com/gotsfather/hermesgots-charm"
/** The restart step's own line while the charm comes back, and the sentence under a step that stopped. */
const FIRMWARE_SENT = "Sent. The charm is restarting on it."
const STEP_STOPPED = "The update stopped here."
const LOG_ROW = "Read the charm's log"

/** A walk whose upload the charm cancels: the failure every case around here starts from. */
const cancelled = () =>
  radio({
    upload: async () => {
      throw new Error("The update failed: it was cancelled")
    },
  })

test("the transfer step is marked when it fails", async () => {
  const host = serveFirmware("update-marked-step", IMAGE_PUBLISHED, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={cancelled()} profile={host.profile} />),
    async () => {
      await installFromOffer()
      await until(
        async () => text().includes("The update failed: it was cancelled"),
        "the failure's words",
      )
      const marked = findAll("[data-stopped]")
      assert.equal(marked.length, 1, "one step of the walk is marked")
      assert.ok(
        wordsOf(marked[0]).includes("Transferring"),
        "the transfer is the step it stopped at",
      )
      assert.ok(wordsOf(marked[0]).includes(STEP_STOPPED), "and the line under it says so")
      assert.ok(text().includes("Downloading"), "the download behind it is drawn")
      assert.ok(!wordsOf(marked[0]).includes("Downloading"), "and it is not the marked one")
      assert.ok(!text().includes("Restarting"), "the restart never began, so it is not drawn")
    },
  )
})

/**
 * A host that refuses the image before a byte lands: the walk stopped in the download, so the
 * download is drawn and marked. A failure with no step beside it leaves a reader guessing where the
 * walk stopped, and an empty group is the one shape the failure card never draws.
 */
test("a failure before a byte still draws and marks the step the walk was in", async () => {
  const host = serveFirmware("update-image-refused", IMAGE_PUBLISHED, IMAGE, { imageStatus: 502 })
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={radio()} profile={host.profile} />),
    async () => {
      await installFromOffer()
      await until(
        async () => text().includes("GitHub Packages answered 502."),
        "the host's refusal",
      )
      const marked = findAll("[data-stopped]")
      assert.equal(marked.length, 1, "one step of the walk is marked")
      assert.ok(wordsOf(marked[0]).includes("Downloading"), "the step the walk was in")
      assert.ok(wordsOf(marked[0]).includes(STEP_STOPPED), "and the line saying it stopped")
      assert.ok(!text().includes("Restarting"), "the restart never began, so it is not drawn")
    },
  )
})

test("the cable sheet says what the cable path is, and opens the firmware repository", async () => {
  // The tab a row opens is stubbed: nothing here opens a real one.
  const real = window.open
  const opened: string[] = []
  window.open = ((url: string | URL) => {
    opened.push(String(url))
    return null
  }) as typeof window.open
  const host = serveFirmware("update-cable-sheet", IMAGE_PUBLISHED, IMAGE)
  try {
    await mount(
      at("/settings/charm-firmware", <CharmUpdateScreen api={cancelled()} profile={host.profile} />),
      async () => {
        await installFromOffer()
        await until(
          async () => text().includes("The update failed: it was cancelled"),
          "the failure's words",
        )
        assert.deepEqual(opened, [], "nothing is opened until the reader asks")

        const cable = findAll("button").find((one) => wordsOf(one) === CABLE_TITLE)
        assert.ok(cable, "the row that leads to the cable")
        await click(cable)

        const sheet = find("[role='dialog']")
        assert.ok(sheet, "the sheet opened")
        const said = wordsOf(sheet)
        for (const sentence of CABLE_WORDS)
          assert.ok(said.includes(sentence), `the sheet says: ${sentence}`)

        const repo = findAll("[role='dialog'] button").find((one) => wordsOf(one) === REPO_ROW)
        assert.ok(repo, "the row that opens the repository")
        await click(repo)
        assert.deepEqual(opened, [FIRMWARE_REPO], "the firmware repository, opened outside the app")
      },
    )
  } finally {
    window.open = real
  }
})

test("the log row is absent with Developer off and present with it", async () => {
  const host = serveFirmware("update-log-row", IMAGE_PUBLISHED, IMAGE)
  const logRow = () => find('a[href="/settings/debug-charm"]')
  const failing = async () =>
    until(async () => text().includes("The update failed: it was cancelled"), "the failure's words")

  // The seed's own settings: Developer off, which is every device out of the box.
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={cancelled()} profile={host.profile} />),
    async () => {
      await installFromOffer()
      await failing()
      await settle()
      assert.equal(logRow(), null, "no way into the charm's log with Developer off")
      assert.ok(!text().includes(LOG_ROW), "and not even its words")
    },
  )

  await seedSettings({ developer: true })
  resetCharmUpdateWalk()
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={cancelled()} profile={host.profile} />),
    async () => {
      await installFromOffer()
      await failing()
      await until(async () => Boolean(logRow()), "the log row")
      assert.ok(
        wordsOf(logRow()).includes(LOG_ROW),
        "the row into the charm's log, worded as it is",
      )
    },
  )
})

test("an image the charm refuses for its build is drawn in the charm's own reason", async () => {
  // 7 on the wire is the charm's `WrongScheme`: the image was built for the other kind of board, so
  // the screen draws that reason rather than "the charm didn't say why".
  const api = radio({
    version: async () => "0.1.0",
    upload: async () => {
      throw new Error("The update failed: that image was built for a different kind of charm")
    },
  })
  const host = serveFirmware("update-wrong-kind", IMAGE_PUBLISHED, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await installFromOffer()
      await until(
        async () => text().includes("The update failed: that image was built for a different kind of charm"),
        "the charm's reason in words",
      )
      assert.ok(!text().includes("didn't say why"), "the reason is named, not left unnamed")
    },
  )
})

test("a charm that does not come back on the new build is said, and what is published is read again", async () => {
  const api = radio({
    // The charm answers the build it started on, however often it is asked.
    version: async () => "0.1.0",
    upload: async () => ({ sent: IMAGE.length, total: IMAGE.length, percent: 100 }),
  })
  const host = serveFirmware("update-not-back", IMAGE_PUBLISHED, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await installFromOffer()
      // The screen's four asks, 3 s apart: the charm never answers on the new build.
      await act(async () => {
        await new Promise((done) => setTimeout(done, 12_500))
      })
      await settle()
      assert.ok(
        text().includes("didn't come back on the new build"),
        "the success sentence is revised rather than left standing",
      )
      assert.ok(text().includes("cable"), "and what to do instead is said beside it")
      assert.ok(host.reads() >= 2, "and what is published is read again")
      // The step it stopped at keeps the line it was saying — the reader had already seen the
      // charm sent and restarting — and the sentence saying it stopped follows it.
      const marked = findAll("[data-stopped]")
      assert.equal(marked.length, 1, "one step is marked, the one the walk was in")
      assert.ok(wordsOf(marked[0]).includes("Restarting"), "the restart")
      assert.ok(wordsOf(marked[0]).includes(FIRMWARE_SENT), "its own line, kept")
      assert.ok(wordsOf(marked[0]).includes(STEP_STOPPED), "and the line saying it stopped there")
    },
  )
})

test("a screen that opens with nothing published says so, and takes a file", async () => {
  const said = "GitHub refused this server's token for the charm firmware."
  const host = serveFirmware("update-none", said)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={radio()} profile={host.profile} />),
    async () => {
      await until(async () => text().includes(said), "the host's own sentence")
      assert.ok(Boolean(find("#charm-update-choose")), "the picker is the way through")
      assert.ok(!find("#charm-update-retry"), "nothing ran, so nothing is offered to re-run")
    },
  )
})

test("an update goes over the link the phone already holds and offers no other door", async () => {
  // The screen keeps no address, no fetch token and no link to pick a door on: it reads the published
  // record over the host, reads its bytes, and writes them to the charm over the one link it holds.
  let uploads = 0
  const api = radio({
    upload: async (image: Uint8Array, _sha256Hex: string, onProgress?: (progress: any) => void) => {
      uploads += 1
      const landed = { sent: image.length, total: image.length, percent: 100 }
      onProgress?.(landed)
      return landed
    },
  })
  const host = serveFirmware("update-one-door", IMAGE_PUBLISHED, IMAGE)
  await mount(
    at("/settings/charm-firmware", <CharmUpdateScreen api={api} profile={host.profile} />),
    async () => {
      await installFromOffer()
      await until(async () => text().includes("Updated to 0.2.0 from 0.1.0."), "the walk's end")
      assert.equal(uploads, 1, "the image went over the phone's own link")
      assert.equal(host.imageReads(), 1, "the phone read the image itself, and sent it")
      assert.ok(!text().includes("Wi-Fi"), "the offer names no link, because there is none to pick")
      // The steps are the phone's own: the bytes read from the host, then written over the link.
      assert.ok(text().includes("Downloading"), "the read from the host")
      assert.ok(text().includes("Transferring"), "and the write over the link the phone holds")
    },
  )
})
