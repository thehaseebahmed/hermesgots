/**
 * Settings → Charm on the web: there is no radio to reach a Gots Charm with outside the Android
 * app, so the menu offers no row and the section's own address is the menu — and a switch in the
 * settings cannot put either back, which is the difference from `test-charm-switch-android.tsx`.
 * The paired page is mounted from facts alone, so its cards and the Firmware row inside them are
 * read without a radio at all.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { type ComponentProps, act, useState } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { CharmSections, FirmwareRow } from "@/components/settings/charm"
import {
  useCharmFirmware,
  useReturnSync,
  type CharmFirmwareApi,
  type CharmFirmwareFacts,
} from "@/lib/charm"
import { CharmUpdateState } from "@/lib/charm-protocol"
import { db } from "@/lib/db"
import { SettingsPage } from "@/routes/settings"
import { WakingGroup } from "@/components/settings/charm"
import {
  PHONE_AND_TABLET_IN_BOTH_MODES,
  Nav,
  Path,
  atMode,
  botProfile,
  click,
  findAll,
  find,
  findText,
  missing,
  mount,
  nav,
  seedSettings,
  serveFirmware,
  settle,
  text,
  until,
} from "./component-kit.tsx"

const at = (entry: string) => (
  <MemoryRouter initialEntries={[entry]}>
    <Path />
    <Routes>
      <Route path="/settings/:section?/:botId?/:tab?/:sub?" element={<SettingsPage />} />
    </Routes>
  </MemoryRouter>
)

test.beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedSettings()
})

test("the web's menu offers no charm row, and the section's address is the menu", async () => {
  await mount(at("/settings"), async () => {
    await settle()
    assert.ok(text().includes("Appearance"), "the menu drew")
    assert.ok(!text().includes("Not paired"), "no charm row on the web")
  })
  // The switch is a developer's, and it cannot give a browser a radio: the section is the menu even
  // where the settings say the charm is on.
  await seedSettings({ developer: true, charm: true })
  await mount(at("/settings/charm"), async () => {
    await settle()
    assert.ok(text().includes("Appearance"), "the charm's address drew the menu")
    assert.ok(!text().includes("pairs with the Android app"), "and not the section")
  })
})

test("the web's Developer page draws no charm rows, whatever the switch says", async () => {
  await seedSettings({ developer: true, charm: true })
  await mount(at("/settings/developer"), async () => {
    await settle()
    assert.ok(text().includes("Charm"), "the switch is drawn: a developer reads what it does")
    assert.ok(!text().includes("Debug Charm"), "no Debug Charm row without a radio")
    assert.ok(!text().includes("Charm tests"), "and no charm tests")
  })
})

/** The first button whose words contain `label`: the sheet's rows and the page's rows are buttons. */
const rowButton = (label: string) => findText("button", label)

/**
 * The page as the phone draws it, from facts alone: no radio, no store and no effect, so a case
 * reads only what the sections do with what they are handed.
 */
function sections(overrides: Partial<ComponentProps<typeof CharmSections>> = {}) {
  const nothing = () => {}
  return (
    <MemoryRouter>
      <CharmSections
        charm={{ deviceId: "charm-1", name: "Desk charm" }}
        firmware={firmwareFacts()}
        takeBot={botProfile("pocket")}
        labels={new Map()}
        busy={null}
        progress={null}
        wake={{ doubleTap: true, quietSeconds: 15 }}
        onSync={nothing}
        onTogglePet={nothing}
        onPickTakeBot={nothing}
        onWake={nothing}
        onForget={nothing}
        onOpenFirmware={nothing}
        {...overrides}
      />
    </MemoryRouter>
  )
}

/** Each card on the page, in the order the page draws it, as the words inside it. */
const cards = () => findAll("[data-settings-group]").map((card) => card.textContent ?? "")

test("the sections run Device, Bots, Waking, Forget", async () => {
  await mount(sections(), async () => {
    await settle()
    const drawn = cards()
    assert.equal(drawn.length, 4, "four cards: the device first, then each thing about it")
    const [device, bots, waking, forget] = drawn
    /** A card's rows, in the order the reader meets them. */
    const rows = (card: string, ...names: string[]) => {
      let seen = -1
      for (const name of names) {
        const at = card.indexOf(name)
        assert.ok(at > seen, `"${name}" is drawn after the row before it`)
        seen = at
      }
    }
    rows(device, "Desk charm", "Firmware")
    rows(bots, "Sync", "Pet mode")
    rows(waking, "Double tap to wake", "Stays lit for")
    assert.ok(forget.includes("Forget this charm"), "the page ends on the way out")
  })
})

test("the sync row's spinner stops for a reader who asked for less motion", async () => {
  await mount(sections({ busy: "sync" }), async () => {
    await settle()
    const moving = findAll("svg").filter(
      (one) => one.classList.contains("animate-spin") || one.classList.contains("motion-safe:animate-spin"),
    )
    assert.equal(moving.length, 1, "one mark on the page says the sync is running")
    assert.ok(
      moving[0].classList.contains("motion-safe:animate-spin"),
      "and it is drawn for a reader who did not ask for less motion",
    )
  })
})

const PUBLISHED = { version: "0.2.0", size: 4, sha256: "cd".repeat(32) }

/**
 * The facts the page hands the row: the charm's own answer, the host's record of what it publishes,
 * and where this charm's download has got to. Drawn from these alone, the row asks the charm
 * nothing, so a case states each fact it means to read.
 */
function firmwareFacts(overrides: Partial<CharmFirmwareFacts> = {}): CharmFirmwareFacts {
  return {
    running: { state: "says", version: "0.1.0" },
    published: PUBLISHED.version,
    answered: true,
    checkSaid: null,
    update: { state: "read", value: { state: CharmUpdateState.Idle, percent: 0, reason: 0 } },
    read: async () => undefined,
    ...overrides,
  }
}

/**
 * The firmware's facts are the page's one read, and one link's: the build the charm runs and its
 * download's progress ride the same ask, because the charm holds one connection at a time and two
 * asks would be two of them. Read here as the hook a page calls, and then as the row handed what it
 * read — the hook asks once, and the row asks nothing at all.
 */
test("the firmware's facts are asked once on one link, and a row handed them asks nothing", async () => {
  let links = 0
  let downloads = 0
  const api: CharmFirmwareApi = {
    snapshot: async () => {
      links += 1
      return { version: "0.1.0", update: { state: CharmUpdateState.Idle, percent: 0, reason: 0 } }
    },
    updateStatus: async () => {
      downloads += 1
      return { state: CharmUpdateState.Idle, percent: 0, reason: 0 }
    },
  }
  const host = serveFirmware("charm-firmware-once", PUBLISHED)
  let held: CharmFirmwareFacts | undefined
  function Page() {
    const facts = useCharmFirmware(api, host.profile)
    held = facts
    return <FirmwareRow facts={facts} busy={false} onOpenFirmware={() => {}} />
  }
  await mount(<Page />, async () => {
    await until(async () => text().includes("Charm 0.1.0 · 0.2.0 available"), "the row's line")
    assert.deepEqual(
      [links, downloads],
      [1, 0],
      "one ask carrying both answers — and not one per render",
    )
  })

  const facts = held
  assert.ok(facts, "the hook answered the page its facts")
  await mount(<FirmwareRow facts={facts} busy={false} onOpenFirmware={() => {}} />, async () => {
    await settle()
    assert.deepEqual([links, downloads], [1, 0], "a row handed the facts asks the charm nothing")
  })
})

test("the firmware row offers the published one when the charm is older", async () => {
  let opened = 0
  await mount(sections({ onOpenFirmware: () => opened++ }), async () => {
    await settle()
    assert.ok(text().includes("Charm 0.1.0 · 0.2.0 available"), "the host's answer, in the row")
    assert.equal(
      find('[data-tag="Update"]')?.textContent,
      "Update",
      "and the row is marked as an offer",
    )
    await click(rowButton("Firmware"))
    assert.equal(opened, 1, "the row opens the update's own screen, where a file is taken")
  })
})

test("the firmware row says the charm is up to date when the versions match", async () => {
  await mount(sections({ firmware: firmwareFacts({ published: "0.1.0" }) }), async () => {
    await settle()
    assert.ok(text().includes("Charm 0.1.0 · up to date"), "the host's answer, in the row")
    assert.ok(missing('[data-tag="Update"]'), "nothing to offer")
  })
})

test("a charm ahead of the package is said, and never offered a downgrade", async () => {
  await mount(
    sections({ firmware: firmwareFacts({ running: { state: "says", version: "0.3.0" } }) }),
    async () => {
      await settle()
      assert.ok(
        text().includes("Charm 0.3.0 · newer than 0.2.0"),
        "the two versions, in the row",
      )
      assert.ok(missing('[data-tag="Update"]'), "and offers no update")
    },
  )
})

test("a charm too old to say its version is not compared with the package", async () => {
  await mount(sections({ firmware: firmwareFacts({ running: { state: "too-old" } }) }), async () => {
    await settle()
    assert.ok(text().includes("can't say which version it runs"), "the row's line")
    assert.ok(text().includes("cable"), "and how the first one gets there")
    assert.ok(missing('[data-tag="Update"]'), "nothing is offered over the air")
  })
})

test("a host that can't answer says it couldn't check, in its own words", async () => {
  const said = "GitHub refused this server's token for the charm firmware."
  await mount(
    sections({ firmware: firmwareFacts({ published: undefined, checkSaid: said }) }),
    async () => {
      await settle()
      assert.ok(text().includes(said), "the host's sentence")
      assert.ok(text().includes("couldn't check for a newer one"), "the row says the check failed")
      assert.ok(
        text().indexOf(said) > text().indexOf("Firmware"),
        "and the sentence stands under the row it is about, not at the page's foot",
      )
    },
  )
})

test("an image the charm refuses for its build is drawn in the charm's own reason", async () => {
  // 7 on the wire is the charm's `WrongScheme`: the image was built for the other kind of board, so
  // the row draws that reason rather than "the charm didn't say why".
  const update = { state: CharmUpdateState.Failed, percent: 0, reason: 7 }
  await mount(sections({ firmware: firmwareFacts({ update: { state: "read", value: update } }) }), async () => {
    await settle()
    assert.ok(
      text().includes("Update failed: that image was built for a different kind of charm"),
      "the charm's reason in words",
    )
    assert.ok(!text().includes("didn't say why"), "the reason is named, not left unnamed")
  })
})

test("a download running is the row's own line, over the versions", async () => {
  const update = { state: CharmUpdateState.Downloading, percent: 42, reason: 0 }
  await mount(sections({ firmware: firmwareFacts({ update: { state: "read", value: update } }) }), async () => {
    await settle()
    assert.ok(text().includes("Downloading… 42%"), "where the charm's download has got to")
    assert.ok(!text().includes("0.2.0 available"), "said in place of the versions while one runs")
  })
})

test("a charm that cannot be reached is not a charm that didn't say", async () => {
  await mount(sections({ firmware: firmwareFacts({ running: { state: "unreachable" } }) }), async () => {
    await settle()
    assert.ok(
      text().includes("0.2.0 published · couldn't reach the charm"),
      "the link's own sentence",
    )
    assert.ok(!text().includes("didn't say"), "not blamed on the charm's firmware")
    assert.ok(missing('[data-tag="Update"]'), "and nothing is offered on a version nobody read")
  })
})

test("a busy page opens no screen from the firmware row", async () => {
  let opened = 0
  await mount(sections({ busy: "sync", onOpenFirmware: () => opened++ }), async () => {
    await settle()
    await click(rowButton("Firmware"))
    assert.equal(opened, 0, "a send under way is never left for the update's screen")
  })
})

/**
 * The convention `AGENTS.md` asks of every screen, read here for this page: the phone and the tablet,
 * light and dark. A DOM lays nothing out and paints nothing, so this is the page's own structure at
 * each of the four combinations — every card in its place, the Firmware row and its tag — and not
 * one pixel of it: the colour and the contrast are the stories' to show and the device's to judge.
 */
test("the sections draw at 390 and at 768, in light and in dark", async () => {
  for (const { width, dark, said } of PHONE_AND_TABLET_IN_BOTH_MODES) {
    await atMode(width, dark, async () => {
      await mount(sections(), async () => {
        await settle()
        assert.equal(
          document.documentElement.classList.contains("dark"),
          dark,
          `${said}: the mode this case reads the page under`,
        )
        const drawn = cards()
        assert.equal(drawn.length, 4, `${said}: four cards, Device first and Forget last`)
        const [device, bots, waking, forget] = drawn
        assert.ok(device.includes("Desk charm"), `${said}: the charm, named in the Device card`)
        assert.ok(
          device.includes("Charm 0.1.0 · 0.2.0 available"),
          `${said}: the build and the one published ahead of it`,
        )
        assert.equal(
          find('[data-tag="Update"]')?.textContent,
          "Update",
          `${said}: and the row is tagged, since the host offers one`,
        )
        assert.ok(bots.includes("Sync"), `${said}: the Bots card's sync`)
        assert.ok(bots.includes("Pet mode"), `${said}: its pet switch`)
        assert.ok(
          waking.includes("Double tap to wake") && waking.includes("Stays lit for"),
          `${said}: the Waking card`,
        )
        assert.ok(forget.includes("Forget this charm"), `${said}: the page ends on the way out`)
      })
    })
  }
})

test("the charm page names the one bot it holds, and a tap is the row's", async () => {
  const opened: number[] = []
  await mount(
    sections({
      takeBot: botProfile("pocket", { name: "Pocket bot" }),
      onPickTakeBot: () => opened.push(1),
    }),
    async () => {
      await settle()
      assert.ok(text().includes("Takes"), "the row is named")
      assert.ok(text().includes("The bot on your charm"), "and says what it picks")
      assert.ok(text().includes("Pocket bot"), "the bot the charm holds is the row's value")
      await click(rowButton("Takes"))
      assert.equal(opened.length, 1, "the tap opens the picker")
    },
  )
})

test("the page draws one bot and no pet picker", async () => {
  await mount(
    sections({
      charm: {
        deviceId: "charm-1",
        name: "Desk charm",
        pet: { enabled: true, botId: "bot-1" },
      },
      takeBot: botProfile("pocket", { name: "Pocket bot" }),
    }),
    async () => {
      await settle()
      const [, bots] = cards()
      assert.ok(bots.includes("Pet mode"), "the switch stays: the pet is that same bot")
      assert.ok(!bots.includes("The pet"), "no second bot is offered")
      assert.equal(
        bots.split("Pocket bot").length - 1,
        1,
        "one row names the bot, and it is the one the charm holds",
      )
    },
  )
})

test("the waking group offers the switch, the three windows and what off leaves", async () => {
  const changes: CharmWake[] = []
  await mount(
    <WakingGroup
      wake={{ doubleTap: true, quietSeconds: 15 }}
      busy={false}
      onChange={(next) => changes.push(next)}
    />,
    async () => {
      await settle()
      assert.ok(text().includes("Double tap to wake"))
      assert.ok(text().includes("Two taps on the glass wake it"))
      assert.ok(text().includes("15 seconds"))

      // The row opens the picker, and the window the reader picks is the whole change.
      await click(rowButton("15 seconds"))
      await click(rowButton("60 seconds"))
      assert.deepEqual(changes, [{ doubleTap: true, quietSeconds: 60 }])
    },
  )

  // With the switch off the row says what is left rather than repeating the switch.
  await mount(
    <WakingGroup wake={{ doubleTap: false, quietSeconds: 30 }} busy={false} onChange={() => {}} />,
    async () => {
      await settle()
      assert.ok(text().includes("Only the buttons wake it"))
      assert.ok(text().includes("30 seconds"))
    },
  )
})







test("the page asks the charm for no network, and draws no link row", async () => {
  // The phone is the charm's only network, so the page has nothing to ask a link about and no row to
  // draw one in: the status row is the charm's name and its charge, and the group that named the
  // Wi-Fi and the tailnet is gone.
  await mount(sections(), async () => {
    await settle()
    assert.ok(!text().includes("Tailnet"), "no tailnet row")
    assert.ok(!text().includes("Wi-Fi"), "and no Wi-Fi row")
    assert.ok(missing("#charm-wifi-ssid"), "nor a network name to type")
    assert.ok(missing("#charm-tailnet-key"), "nor an auth key")
    assert.ok(missing("#charm-node-key-copy"), "nor a node key to sign")
  })
})

/**
 * The update screen's Done hands this page a sync through the URL: `?sync=1` says a build just
 * landed and the bot and the pet are owed again. The shell cannot be mounted
 * in the web build, so this probe is the hook itself: the address it leaves, read through the kit's
 * own probe, and a redraw button — and nothing else that could sync.
 */
function ReturnProbe({
  ready,
  busy,
  onSync,
}: {
  ready: boolean
  busy?: boolean
  onSync: () => void
}) {
  useReturnSync({ ready, busy, onSync })
  const [, redraw] = useState(0)
  return (
    <>
      <Nav />
      <button type="button" data-redraw onClick={() => redraw((n) => n + 1)}>
        redraw
      </button>
    </>
  )
}

test("Sync your bots lands on /settings/charm?sync=1, syncs once, and leaves the URL without the parameter", async () => {
  /** The probe at `entry`, its `ready` flipped once it has drawn: the page's charm and bots reads. */
  async function returned(entry: string) {
    const syncs: number[] = []
    let ready: (() => void) | undefined
    function Probe() {
      const [on, setOn] = useState(false)
      ready = () => setOn(true)
      return <ReturnProbe ready={on} onSync={() => syncs.push(1)} />
    }
    let afterReady = 0
    let where = ""
    await mount(
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/settings/charm" element={<Probe />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        assert.equal(syncs.length, 0, "nothing runs before the page is ready")
        await act(async () => ready?.())
        await settle()
        afterReady = syncs.length
        where = nav()
        await click(find("[data-redraw]"))
        await settle()
      },
    )
    return { afterReady, afterRedraw: syncs.length, where }
  }

  const asked = await returned("/settings/charm?sync=1")
  assert.equal(asked.afterReady, 1, "the parameter runs the sync once the page is ready")
  assert.equal(asked.afterRedraw, 1, "a redraw syncs nothing more: the parameter is gone")
  assert.equal(asked.where, "REPLACE:/settings/charm", "and the URL no longer carries it")

  // The page's own address may carry something else: the return clears the parameter it read and
  // leaves the rest of the URL as it found it.
  const kept = await returned("/settings/charm?sync=1&keep=1")
  assert.equal(kept.afterReady, 1, "the parameter still runs the sync")
  assert.equal(kept.where, "REPLACE:/settings/charm?keep=1", "and only the sync parameter goes")

  const plain = await returned("/settings/charm")
  assert.equal(plain.afterReady, 0, "no parameter, no sync")
})

/**
 * The page's own send is not doubled by a return: a `?sync=1` that arrives while the page is busy
 * waits, with the parameter still in the URL, for the moment the send it would have doubled is over
 * — rather than being dropped and promising a sync nobody runs.
 */
test("a returned sync waits for the page to be free instead of landing in its own send", async () => {
  const syncs: number[] = []
  let ready: (() => void) | undefined
  let free: ((busy: boolean) => void) | undefined
  function Probe() {
    const [isReady, setReady] = useState(false)
    const [busy, setBusyState] = useState(true)
    ready = () => setReady(true)
    free = setBusyState
    return <ReturnProbe ready={isReady} busy={busy} onSync={() => syncs.push(1)} />
  }
  await mount(
    <MemoryRouter initialEntries={["/settings/charm?sync=1"]}>
      <Routes>
        <Route path="/settings/charm" element={<Probe />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await act(async () => ready?.())
      await settle()
      assert.equal(syncs.length, 0, "a page already sending takes no second send")
      assert.equal(nav(), "POP:/settings/charm?sync=1", "and keeps the parameter for when it can")

      await act(async () => free?.(false))
      await settle()
      assert.equal(syncs.length, 1, "the sync runs once the page is free")
      assert.equal(nav(), "REPLACE:/settings/charm", "and the parameter goes with it")
    },
  )
})
