/**
 * The sidebar's layout rule, as the unit tier reads it: one table of the rows this build knows, one
 * record the account carries, and the answer to what the resting sidebar draws and what the mode
 * draws. No DOM, no database, no host — the rule is the whole of it.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { MODE_MS, MODE_REVEAL } from "../src/lib/motion.ts"
import {
  DEFAULT_SIDEBAR_LAYOUT,
  isDefaultLayout,
  isSidebarLayoutRecord,
  move,
  moveTo,
  restingSidebarRows,
  SIDEBAR_FEATURES,
  sidebarModeRows,
  sidebarRows,
  withHidden,
} from "../src/lib/sidebar-layout.ts"

/** The canvas the reader pinned to their foot, as the table is handed it. */
const PIN = { id: "p1", title: "A pinned timetable" }

/** Today's rows, by id, as the table draws them: the features, then the pin. */
const TODAY = [
  "home",
  "chat",
  "projects",
  "code",
  "routines",
  "research",
  "meetings",
  "canvas",
  "charm",
]
const todayWithPin = [...TODAY, "canvas:p1"]

/** The rows the resting sidebar draws, by id. */
const resting = (record, pins = []) =>
  restingSidebarRows(sidebarRows(pins), record).map((row) => row.id)

test("today's order is the catalogue's, and a pin stands under the last of it", () => {
  // The literal order the suite reads everywhere: no record draws the catalogue, and a pin the
  // record does not name lands at its foot.
  assert.deepEqual(resting(undefined), TODAY, "no record draws the catalogue's order")
  assert.deepEqual(resting(undefined, [PIN]), todayWithPin, "and a pinned canvas under the last row")
})

/** The rows the mode draws, by id, and the ones among them the reader put away. */
const mode = (record, pins = []) => sidebarModeRows(sidebarRows(pins), record)
const modeIds = (record, pins = []) => mode(record, pins).map(({ row }) => row.id)
const putAway = (record, pins = []) =>
  mode(record, pins)
    .filter(({ hidden }) => hidden)
    .map(({ row }) => row.id)

test("the Chat row ends at its own address", () => {
  // Chat's screen is the app's one list of every bot's chats and rooms; an address under `/chat` —
  // a chat itself, or a chat's own screen — is no other row of that list, so the row's link must not
  // claim to be it (ADR 0182).
  const chat = SIDEBAR_FEATURES.find((row) => row.id === "chat")
  assert.equal(chat.label, "Chat", "the screen's own name")
  assert.equal(chat.address, "/chat", "at its own address")
  assert.equal(chat.end, true, "and the address is the whole screen, so nothing under it marks it")
  assert.equal("layout" in chat, false, "under no layout gate: every row is a screen of the one app")
})

test("a row the record does not name takes its default place", () => {
  // A row the record does not name takes the catalogue's place, even where that is above the record's
  // first row: Chat leads the catalogue now, so a record naming only Meetings and Projects draws Chat
  // at its head (a Decision, not a bug).
  const record = { version: 1, order: ["meetings", "projects"], hidden: [] }
  assert.deepEqual(
    resting(record),
    ["home", "chat", "meetings", "canvas", "charm", "projects", "code", "routines", "research"],
    "the record's order first, then every row it does not name in catalogue order",
  )
  assert.deepEqual(putAway(record), [], "and nothing hidden")
})

test("an id no row carries never draws, and the next write drops it", () => {
  const record = { version: 1, order: ["projects", "chat", "retired", "code"], hidden: ["retired"] }
  assert.deepEqual(
    resting(record),
    ["home", "projects", "chat", "code", "routines", "research", "meetings", "canvas", "charm"],
    "a retired feature's id is no row, so it is no place in the list",
  )
  const next = withHidden(sidebarRows([]), record, "canvas", true)
  assert.deepEqual(
    next.order,
    ["home", "projects", "chat", "code", "routines", "research", "meetings", "canvas", "charm"],
    "and the record a hide writes names the rows this build carries, in the order it placed them",
  )
  assert.deepEqual(next.hidden, ["canvas"], "the retired id gone with the write that healed it")
})

test("an empty record is today's list", () => {
  for (const record of [undefined, DEFAULT_SIDEBAR_LAYOUT, { version: 1, hidden: [], order: [] }]) {
    assert.deepEqual(resting(record), TODAY, "no record, the default's, or an empty one")
    assert.deepEqual(putAway(record), [], "is today's rows in today's order, nothing hidden")
  }
})

test("a record that reads as today's list says Reset has nothing to clear", () => {
  // What the mode holds its foot control on: today's rows in today's order, and nothing put away.
  for (const record of [undefined, DEFAULT_SIDEBAR_LAYOUT, { version: 1, order: [], hidden: [] }]) {
    assert.equal(
      isDefaultLayout(sidebarRows([]), record),
      true,
      "no record, an empty one, the default",
    )
  }
  // A record that names every row is today's list too, so a write of today's order is not a change.
  assert.equal(
    isDefaultLayout(sidebarRows([]), { version: 1, order: TODAY, hidden: [] }),
    true,
    "the whole catalogue, named in the catalogue's own order",
  )
  assert.equal(
    isDefaultLayout(sidebarRows([]), {
      version: 1,
      order: ["meetings", ...TODAY.slice(0, -1)],
      hidden: [],
    }),
    false,
    "another order is an arrangement to clear",
  )
  assert.equal(
    isDefaultLayout(sidebarRows([]), { version: 1, order: TODAY, hidden: ["research"] }),
    false,
    "and so is a row put away",
  )
  assert.equal(
    isDefaultLayout(sidebarRows([PIN]), { version: 1, order: TODAY, hidden: [] }),
    true,
    "and a pin standing at the catalogue's foot is where the rule puts it, not an arrangement",
  )
})

test("a record this build does not know is today's list, and resolving it writes nothing", () => {
  const newer = { version: 2, order: ["meetings"], hidden: ["code"] }
  const seen = JSON.stringify(newer)
  assert.deepEqual(resting(newer), TODAY, "a newer build's order is not this build's to read")
  assert.deepEqual(putAway(newer), [], "and nothing it put away is hidden here")
  assert.equal(JSON.stringify(newer), seen, "the resolution never writes the record it was given")
})

test("the rows a record does not name follow it in catalogue order", () => {
  // A record written before Research shipped: the rows it names stand in its order, and every row it
  // does not name stands after the nearest catalogue row already placed — which is why the pin lands
  // after Charm here, with rows below it, rather than at the foot.
  const record = { version: 1, order: ["meetings", "projects"], hidden: [] }
  assert.deepEqual(
    resting(record, [PIN]),
    [
      "home",
      "chat",
      "meetings",
      "canvas",
      "charm",
      "canvas:p1",
      "projects",
      "code",
      "routines",
      "research",
    ],
    "each row the record does not name takes the place the catalogue gives it",
  )
})

test("an arrangement saved under the Charm's old id still lands on the Charm", () => {
  // The Charm's row was `day` before the screen took its true name. A record saved then names a row
  // this build calls `charm`, so its place and its hiding both apply to the one row: an order naming
  // `day` puts the Charm there, and a hidden list naming it puts the Charm away.
  const arranged = {
    version: 1,
    order: ["projects", "chat", "day", "code", "routines", "canvas", "research", "meetings"],
    hidden: [],
  }
  assert.deepEqual(
    resting(arranged),
    ["home", "projects", "chat", "charm", "code", "routines", "canvas", "research", "meetings"],
    "the row the record calls `day` is the Charm, standing in the place that record gave it",
  )
  assert.deepEqual(putAway(arranged), [], "and nothing is put away")

  const hidden = {
    version: 1,
    order: TODAY.map((id) => (id === "charm" ? "day" : id)),
    hidden: ["day"],
  }
  assert.deepEqual(
    putAway(hidden),
    ["charm"],
    "a row put away under the old id is the Charm put away",
  )
  assert.deepEqual(
    resting(hidden),
    TODAY.filter((id) => id !== "charm"),
    "so the resting sidebar leaves the Charm out, as the reader asked then",
  )
  // One row, one place: a record written across the rename could name both ids, and the Charm is
  // still one row of the list — drawn where the record first names it, and nowhere again.
  const both = { version: 1, order: ["day", ...TODAY], hidden: [] }
  assert.deepEqual(
    resting(both),
    ["charm", "home", "chat", "projects", "code", "routines", "research", "meetings", "canvas"],
    "the old id and the new one are the one row, in the first place the record names it",
  )
})

test("a row this build added takes its place between the two it was added between", () => {
  // A build that ships a feature between Routines and Research, over a record written before it
  // existed: the record names every other row, and the new one stands where the catalogue puts it
  // rather than being filed at the foot, which is what would ship a feature in the wrong place.
  const rows = sidebarRows([])
  rows.splice(5, 0, {
    kind: "feature",
    id: "search",
    label: "Search",
    address: "/search",
    lab: false,
    switch: null,
    charm: false,
    end: false,
  })
  const record = {
    version: 1,
    order: ["projects", "chat", "code", "routines", "canvas", "research", "meetings"],
    hidden: [],
  }
  assert.deepEqual(
    restingSidebarRows(rows, record).map((row) => row.id),
    ["home", "projects", "chat", "code", "routines", "search", "canvas", "charm", "research", "meetings"],
    "the new row sits between the row it follows in the catalogue and the one that follows it",
  )
})

test("a row the table adds after Code takes the place after Code in an arrangement that never named it", () => {
  // The record as a build without Routines wrote it: every row that build knew, in its order. The
  // table now carries Routines directly after Code, so an arrangement that never named it draws it at
  // Code's foot by the insert-after-the-nearest-placed-row rule — no migration, and no new version.
  const saved = {
    version: 1,
    order: ["chat", "projects", "code", "routines", "research", "meetings", "canvas", "charm"],
    hidden: [],
  }
  const seen = JSON.stringify(saved)
  assert.deepEqual(
    resting(saved),
    ["home", "chat", "projects", "code", "routines", "research", "meetings", "canvas", "charm"],
    "the saved arrangement draws Routines directly after Code",
  )
  assert.equal(JSON.stringify(saved), seen, "and the record is read, never rewritten")
  assert.equal(saved.version, 1, "the record's own version, unchanged")

  // The row itself: Code's neighbour, at the app's own screen, drawn under both layouts and asking
  // nothing of a lab switch or a charm.
  const routines = SIDEBAR_FEATURES.find((row) => row.id === "routines")
  assert.equal(routines.label, "Routines", "the screen's own name")
  assert.equal(routines.address, "/routines", "at its own address")
  assert.equal(routines.end, true, "and the address is the whole screen")
  assert.equal(routines.lab, false, "wearing no Labs pill")
  assert.equal(routines.switch, null, "and under no switch")
  assert.equal("layout" in routines, false, "and under no layout gate")
  assert.equal(routines.charm, false, "and of no charm")
})

test("a pin the record does not name lands after the pin before it", () => {
  // The reader moved their first pin to the top of the sidebar; the second, pinned since the record
  // was written, lands under it — after the row it follows in the catalogue — rather than at the foot.
  const pins = [PIN, { id: "p2", title: "Another timetable" }]
  const record = {
    version: 1,
    order: ["canvas:p1", "projects", "chat", "code", "routines", "canvas", "research", "meetings"],
    hidden: [],
  }
  assert.deepEqual(
    resting(record, pins),
    ["home", "canvas:p1", "canvas:p2", "projects", "chat", "code", "routines", "canvas", "charm", "research", "meetings"],
    "the pin follows the pin it follows in the catalogue",
  )
})

test("the table reports the switch a row is drawn under, and Canvas has none", () => {
  // The table reports a row's switch rather than applying it — the file that draws a switched-off
  // row is `test-sidebar-edit.tsx`, over the sidebar itself. Here: Meetings names the one device
  // switch this build has, and Canvas names none, since it runs always (ADR 0199).
  const rows = sidebarRows([])
  for (const row of rows) assert.equal("layout" in row, false, `${row.id} carries no layout gate`)
  assert.equal(
    rows.find((row) => row.id === "meetings").switch,
    "meetings",
    "Meetings reports the device switch it is drawn under",
  )
  assert.equal(
    rows.find((row) => row.id === "canvas").switch,
    null,
    "and Canvas reports no switch at all",

  )
})

test("hiding Canvas hides its pins in the resting sidebar and never in the mode", () => {
  const record = { version: 1, order: todayWithPin, hidden: ["canvas"] }
  assert.deepEqual(
    resting(record, [PIN]),
    ["home", "chat", "projects", "code", "routines", "research", "meetings", "charm"],
    "a pin pointing at a screen the reader just hid is no row of the resting list",
  )
  assert.deepEqual(
    modeIds(record, [PIN]),
    todayWithPin,
    "while the mode draws every pin, since the pin is the host's and only Unpin ends it",
  )
  assert.deepEqual(putAway(record, [PIN]), ["canvas"], "the pin is not itself put away")
})

test("a pin the reader hides is a hidden row like any other", () => {
  const record = { version: 1, order: todayWithPin, hidden: ["canvas:p1"] }
  assert.deepEqual(resting(record, [PIN]), TODAY, "the pin leaves the resting list")
  assert.deepEqual(modeIds(record, [PIN]), todayWithPin, "and stands in the mode's, in its place")
})

test("the Charm row asks for a linked charm, at the id its own name files it under", () => {
  // The Charm is the charm's own timeline: what the row needs is a charm on this phone, not an
  // answer from a host. The id and the address say what the screen is, since the row and the screen
  // are one name.
  const charm = SIDEBAR_FEATURES.find((row) => row.id === "charm")
  assert.equal(charm.label, "Charm", "the screen's own name")
  assert.equal(charm.address, "/charm", "at its own address")
  assert.equal(charm.charm, true, "drawn only where a charm is linked")
  assert.equal(charm.feature, undefined, "and not on the host's feature")
  for (const row of SIDEBAR_FEATURES)
    if (row.id !== "charm") assert.equal(row.charm, false, `${row.id} asks nothing of a charm`)

  // The arrangement is keyed by the id, so a row put away is found put away under its own name.
  assert.deepEqual(
    resting({ version: 1, order: ["charm", "projects"], hidden: ["charm"] }),
    ["home", "chat", "projects", "code", "routines", "research", "meetings", "canvas"],
    "the saved row keeps its place in the record",
  )
  assert.deepEqual(
    putAway({ version: 1, order: ["charm"], hidden: ["charm"] }),
    ["charm"],
    "and a reader who put the Charm away still finds it put away",
  )
})

test("moving the first row up and the last row down changes nothing", () => {
  const record = {
    version: 1,
    order: ["home", "meetings", "charm", "projects", "chat", "code", "routines", "canvas", "research"],
    hidden: ["research"],
  }
  const normalized = { ...record, order: ["home", "meetings", "charm", "projects", "chat", "code", "routines", "canvas", "research"] }
  assert.deepEqual(
    move("home", -1, record, sidebarRows([])),
    normalized,
    "the first row has nowhere up to go, and the record it answers is the one it was given",
  )
  assert.deepEqual(
    move("research", 1, record, sidebarRows([])),
    normalized,
    "nor has the last row anywhere down — hidden or not, it is the last of the list",
  )
})

test("a move names every row the catalogue knows and drops one it does not", () => {
  // A record another build left: an id this one has no row for. The move still lands, and the record
  // it writes is the whole list — the retired id gone, every known row named once.
  const record = {
    version: 1,
    order: ["meetings", "retired", "projects", "chat", "code", "routines", "canvas", "research"],
    hidden: ["canvas"],
  }
  assert.deepEqual(
    move("projects", -1, record, sidebarRows([])),
    {
      version: 1,
      order: ["home", "projects", "meetings", "chat", "code", "routines", "canvas", "charm", "research"],
      hidden: ["canvas"],
    },
    "the whole order after the move, and the hidden list untouched",
  )
})

test("a row dropped at a place lands in it, and a drop writes the record a press would", () => {
  const record = {
    version: 1,
    order: ["meetings", "projects", "chat", "code", "routines", "canvas", "research"],
    hidden: ["canvas"],
  }
  assert.deepEqual(
    moveTo("research", 0, record, sidebarRows([])),
    {
      version: 1,
      order: ["research", "home", "meetings", "projects", "chat", "code", "routines", "canvas", "charm"],
      hidden: ["canvas"],
    },
    "the last row carried to the front, every other row shifted and the hidden list kept",
  )
  assert.deepEqual(
    moveTo("projects", 2, record, sidebarRows([])),
    {
      ...record,
      order: ["home", "meetings", "projects", "chat", "code", "routines", "canvas", "charm", "research"],
    },
    "a row dropped on the place it already holds is the arrangement it found",
  )
  // One rule, so a drag and a button cannot disagree: dropping a row where the next one stands is
  // the button's own move down, and both write the same record.
  assert.deepEqual(
    moveTo("projects", 3, record, sidebarRows([])),
    move("projects", 1, record, sidebarRows([])),
    "a drop on the next row's place is the control's one move down",
  )
  assert.deepEqual(
    moveTo("meetings", 9, record, sidebarRows([])).order,
    ["home", "projects", "chat", "code", "routines", "canvas", "charm", "research", "meetings"],
    "a place past the end is the last place",
  )
  assert.deepEqual(
    moveTo("retired", 0, record, sidebarRows([])),
    { ...record, order: ["home", "meetings", "projects", "chat", "code", "routines", "canvas", "charm", "research"] },
    "an id no row carries has no place to leave or take, and writes nothing new",
  )
})

test("a first move on an empty record starts from today's order", () => {
  // Nothing written yet, so the list a move starts from is the one the sidebar draws — the row moves
  // one place in today's order, and the record written names the whole of it.
  assert.deepEqual(
    move("meetings", -1, undefined, sidebarRows([])),
    {
      version: 1,
      order: ["home", "chat", "projects", "code", "routines", "meetings", "research", "canvas", "charm"],
      hidden: [],
    },
    "today's list materialised, the row one place up",
  )
  assert.deepEqual(
    move("projects", 1, DEFAULT_SIDEBAR_LAYOUT, sidebarRows([])).order,
    ["home", "chat", "code", "projects", "routines", "research", "meetings", "canvas", "charm"],
    "the default record no different from none",
  )
})

test("a move carries the pins with the features", () => {
  const record = { version: 1, order: todayWithPin, hidden: [] }
  assert.deepEqual(
    move("canvas:p1", -1, record, sidebarRows([PIN])),
    {
      version: 1,
      order: ["home", "chat", "projects", "code", "routines", "research", "meetings", "canvas", "canvas:p1", "charm"],
      hidden: [],
    },
    "a pin is a row of the one list, so it moves past the feature it follows like any other",
  )
})

test("a press moves a row past the next row the reader can see", () => {
  // Canvas's switch off takes its row off the screen; the record still holds it between Chat and
  // Code. The drawn list is Projects, Chat, Code, Research, Meetings, so a press on Code moves it past
  // Chat — the next row the reader can see — and not past the Canvas nobody draws. A swap with the
  // row between them would take the press nowhere on screen while the live region said it had moved.
  const record = {
    version: 1,
    order: ["projects", "chat", "canvas", "code", "routines", "research", "meetings"],
    hidden: [],
  }
  const shown = ["projects", "chat", "code", "routines", "research", "meetings", "charm"]
  assert.deepEqual(
    move("code", 1, record, sidebarRows([]), shown),
    {
      version: 1,
      order: ["home", "projects", "chat", "canvas", "charm", "routines", "code", "research", "meetings"],
      hidden: [],
    },
    "Code past Routines, Canvas still where it stood",
  )
  assert.deepEqual(
    move("code", -1, record, sidebarRows([]), shown),
    {
      version: 1,
      order: ["home", "projects", "code", "chat", "canvas", "charm", "routines", "research", "meetings"],
      hidden: [],
    },
    "and one place up, past the Chat row, over the Canvas between them",
  )
  // A switch that takes the last row away holds the press where the drawn list ends, though the
  // record names a row below it: the ends are the ends of the list the reader is arranging.
  const lastOff = { version: 1, order: TODAY, hidden: [] }
  assert.deepEqual(
    move("research", 1, lastOff, sidebarRows([]), ["projects", "chat", "code", "routines", "canvas", "research"]),
    lastOff,
    "the last drawn row has nowhere down to go",
  )
  assert.deepEqual(
    move("projects", -1, lastOff, sidebarRows([]), ["projects", "chat", "code", "routines", "canvas", "research"]),
    lastOff,
    "nor the first anywhere up",
  )
})

test("a record that names a row twice draws it once, and every write names it once", () => {
  // A record another device or a hand edit left: the row appears twice, with a duplicate key, and each
  // press would keep the double. One row, one control, and a write that names it once.
  const record = {
    version: 1,
    order: ["projects", "chat", "code", "code", "canvas", "research", "meetings"],
    hidden: ["code"],
  }
  assert.deepEqual(
    resting(record),
    ["home", "projects", "chat", "routines", "canvas", "charm", "research", "meetings"],
    "the first occurrence's place, and one row for it",
  )
  assert.deepEqual(
    modeIds(record),
    ["home", "projects", "chat", "code", "routines", "canvas", "charm", "research", "meetings"],
    "the mode draws it once too, where it first stands",
  )
  assert.deepEqual(putAway(record), ["code"], "and it is put away once")
  assert.deepEqual(
    withHidden(sidebarRows([]), record, "canvas", true),
    {
      version: 1,
      order: ["home", "projects", "chat", "code", "routines", "canvas", "charm", "research", "meetings"],
      hidden: ["code", "canvas"],
    },
    "the record a press writes names every row once",
  )
  assert.deepEqual(
    move("meetings", -1, record, sidebarRows([])).order,
    ["home", "projects", "chat", "code", "routines", "canvas", "charm", "meetings", "research"],
    "and so does a move's",
  )
})

test("a record this build cannot read is today's list, and never a throw", () => {
  // The shapes that reach the rule: a value the account kept before this build read shapes (no
  // `order`), an `order` that is not a list, ids that are not ids, and values that are no record at
  // all. The sidebar is mounted on every route, so any of these throwing is an app with no nav.
  const unreadable = [
    { version: 1, hidden: ["code"] },
    { version: 1, order: "projects,code" },
    { version: 1, order: null, hidden: [] },
    { version: 1, order: [], hidden: "code" },
    { version: 1, order: [1, 2], hidden: [] },
    { version: "1", order: [], hidden: [] },
    [],
    "projects",
    null,
  ]
  for (const record of unreadable) {
    const seen = JSON.stringify(record)
    assert.equal(isSidebarLayoutRecord(record), false, `no record: ${seen}`)
    assert.deepEqual(resting(record), TODAY, `today's rows: ${seen}`)
    assert.deepEqual(putAway(record), [], `nothing put away: ${seen}`)
    assert.equal(isDefaultLayout(sidebarRows([]), record), true, `nothing for Reset: ${seen}`)
    assert.deepEqual(
      withHidden(sidebarRows([]), record, "code", true).order,
      TODAY,
      `a press writes today's order: ${seen}`,
    )
    assert.deepEqual(
      move("code", 1, record, sidebarRows([])).order,
      ["home", "chat", "projects", "routines", "code", "research", "meetings", "canvas", "charm"],
      `and so does a move: ${seen}`,
    )
    assert.equal(JSON.stringify(record), seen, "reading it wrote nothing over it")
  }
  // A newer build's record is a record — the shape is the same — that this build cannot read: today's
  // list, and never a write over it, which is what lets a later build of the app find it again.
  const newer = { version: 2, order: TODAY, hidden: ["code"] }
  assert.equal(isSidebarLayoutRecord(newer), true, "a record, in a shape this build does not read")
  assert.deepEqual(resting(newer), TODAY, "today's list, since its number is not this build's")
  assert.deepEqual(putAway(newer), [], "and none of what it put away is hidden here")
  assert.equal(
    JSON.stringify(newer),
    JSON.stringify({ version: 2, order: TODAY, hidden: ["code"] }),
  )
  // The shapes that are records, so this is a test of the shape and not of `false`.
  assert.equal(isSidebarLayoutRecord(DEFAULT_SIDEBAR_LAYOUT), true, "the default is a record")
  assert.equal(
    isSidebarLayoutRecord({ version: 1, order: TODAY, hidden: ["code"] }),
    true,
    "and so is an arrangement with a row put away",
  )
  assert.equal(isSidebarLayoutRecord(undefined), false, "and an absent value is no record at all")
})


test("the mode's duration and its class name cannot drift apart", () => {
  // The close timer reads MODE_MS while Tailwind reads the class's literal `duration-300`, so the two
  // are one fact written twice with nothing but this case holding them together.
  assert.ok(
    MODE_REVEAL.includes(`duration-${MODE_MS}`),
    "the reveal's duration is the timer's number",
  )
})
