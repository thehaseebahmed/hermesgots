/**
 * One arrangement of a header, read from the left: the drawer control (or the caller's way back),
 * then the picture `head` names, then the title with its line under it, all left; the actions stay
 * on the right. A bar given no `head` draws no picture at all.
 * The picture's box and the row's measures are layout — a DOM without layout cannot measure them,
 * so the browser sweep proves them (ADR 0019) — and this asserts the arrangement: what is there, in
 * what order. Nothing here reads a class name, a Tailwind token or a computed style, so a restyle
 * does not fail it.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import { Bot } from "@/components/bot"
import { ChatHeader } from "@/components/chat/chat-header"
import { find, missing, mount } from "./component-kit.tsx"

const options = <button type="button" aria-label="Chat options" />
const back = <button type="button" aria-label="Back to Code" />
const wayBack = <button type="button" aria-label="Back to Mainly" />

function rowParts() {
  const header = find("header")
  const row = header?.firstElementChild
  assert.ok(row, "the header draws a row")
  return [...row.children]
}

const lines = (part: Element) =>
  [...(part.firstElementChild?.children ?? [])].map((line) => line.textContent)

test("a chat's header reads left: drawer, picture, title over its status, actions right", async () => {
  await mount(
    <ChatHeader
      title="A title long enough to need cutting"
      line={{ words: "Working" }}
      head={<Bot id="bubble" />}
      muted
      actions={options}
    />,
    async () => {
      const row = rowParts()
      assert.equal(row.length, 4, "the row is the leading control, picture, text, actions")
      const [leading, picture, text, actions] = row
      assert.ok(
        leading.contains(find('[aria-label="Open conversations"]')),
        "the drawer control leads the row",
      )
      assert.ok(picture.contains(find('[role="img"]')), "the bot's picture comes second")
      assert.deepEqual(
        lines(text),
        ["A title long enough to need cutting", "Working"],
        "the title is the line over its status",
      )
      assert.equal(
        text.children[1]?.getAttribute("aria-label"),
        "Muted",
        "the muted mark sits beside the title, centred on the block",
      )
      assert.ok(
        actions.contains(find('[aria-label="Chat options"]')),
        "the actions are the row's last part",
      )
    },
  )
})

test("no picture beside a bot pane or before a chat has started", async () => {
  await mount(
    <ChatHeader title="A thread's title" line={{ words: "3 replies" }} actions={options} />,
    async () => {
      const row = rowParts()
      assert.equal(row.length, 3, "the row is the leading control, text, actions")
      const [leading, text, actions] = row
      assert.ok(missing('[role="img"]'), "a bot pane already shows the bot")
      assert.deepEqual(
        lines(text),
        ["A thread's title", "3 replies"],
        "the title and its status still lead from the row's first part",
      )
      assert.ok(
        leading.contains(find('[aria-label="Open conversations"]')),
        "the drawer control still leads the row",
      )
      assert.ok(
        actions.contains(find('[aria-label="Chat options"]')),
        "the actions are still the row's last part",
      )
    },
  )
})

test("an unstarted chat keeps the row's middle", async () => {
  await mount(<ChatHeader title="" actions={options} />, async () => {
    const row = rowParts()
    assert.equal(row.length, 3, "the row still holds its parts without a title")
    assert.equal(row[1].textContent, "", "the middle of the row is empty")
    assert.ok(
      row[2].contains(find('[aria-label="Chat options"]')),
      "the actions are still the row's last part",
    )
  })
})

test("a session's bar reads left: back control, picture, title over its line, actions last", async () => {
  await mount(
    <ChatHeader
      title="Give a session a head"
      line={{ words: "Gots · hermesgots, gots-app +1" }}
      head={<Bot id="bubble" mood="sleepy" />}
      muted
      leading={back}
      actions={options}
    />,
    async () => {
      const row = rowParts()
      assert.equal(row.length, 4, "the row is the leading control, picture, text, actions")
      const [leading, picture, text, actions] = row
      assert.ok(
        leading.contains(find('[aria-label="Back to Code"]')),
        "the caller's back control leads the row",
      )
      assert.ok(!find('[aria-label="Open conversations"]'), "a session has no drawer to open")
      assert.ok(picture.contains(find('[role="img"]')), "the bot's picture comes second")
      assert.deepEqual(
        lines(text),
        ["Give a session a head", "Gots · hermesgots, gots-app +1"],
        "the title is the line over its line",
      )
      assert.equal(
        text.children[1]?.getAttribute("aria-label"),
        "Muted",
        "the muted mark sits in the middle, after the title block",
      )
      assert.ok(
        !actions.querySelector('[aria-label="Muted"]'),
        "and not among the actions, where it had a second home",
      )
      assert.ok(
        actions.contains(find('[aria-label="Chat options"]')),
        "the actions are the row's last part",
      )
    },
  )
})

test("a bar given no head draws no picture, and still reads left", async () => {
  await mount(
    <ChatHeader
      title="A thread's title"
      line={{ words: "3 replies" }}
      leading={back}
      actions={options}
    />,
    async () => {
      const row = rowParts()
      assert.equal(row.length, 3, "the row is the leading control, text, actions")
      const [leading, text, actions] = row
      assert.ok(leading.contains(find('[aria-label="Back to Code"]')), "the way back still leads")
      assert.ok(missing('[role="img"]'), "no head is no picture")
      assert.deepEqual(
        lines(text),
        ["A thread's title", "3 replies"],
        "the title is the line over its line",
      )
      assert.ok(
        actions.contains(find('[aria-label="Chat options"]')),
        "the actions are the row's last part",
      )
    },
  )
})

test("a caller's way back leads the bar in the drawer's place, in either form", async () => {
  await mount(
    <ChatHeader title="A chat" line={{ words: "Working" }} actions={options} leading={wayBack} />,
    async () => {
      const row = rowParts()
      const leading = row[0]
      assert.equal(
        leading.getAttribute("data-slot"),
        "header-leading",
        "the caller's control is the row's first part",
      )
      assert.ok(
        leading.contains(find('[aria-label="Back to Mainly"]')),
        "where it draws the way back the caller handed it",
      )
      assert.equal(
        missing('[aria-label="Open conversations"]'),
        true,
        "and no drawer beside it: a bar that leads back has nowhere for the app's menu",
      )
      assert.ok(
        row.at(-1)!.contains(find('[aria-label="Chat options"]')),
        "the actions are the row's last part",
      )
      assert.equal(
        missing(`[data-slot="header-actions"] [aria-label="Back to Mainly"]`),
        true,
        "the corner carrying the actions alone",
      )
    },
  )
  await mount(
    <ChatHeader title="A chat" pinned actions={options} leading={wayBack} />,
    async () => {
      const row = rowParts()
      assert.ok(
        row[0].contains(find('[aria-label="Back to Mainly"]')),
        "the pinned bar leads with it in the same place",
      )
      assert.ok(
        row.at(-1)!.contains(find('[aria-label="Chat options"]')),
        "and the actions are still the row's last part",
      )
    },
  )
})

test("a lab feature's bar draws its Labs badge beside the title", async () => {
  await mount(<ChatHeader pinned heading title="Canvas" lab />, async () => {
    const title = find('[data-slot="header-title"]')
    assert.ok(title, "the bar draws its title")
    assert.match(
      title.textContent ?? "",
      /Labs/,
      "the title wears the Labs mark the Bar draws for it",
    )
  })
})

test("a bar that is no lab feature draws no badge", async () => {
  await mount(<ChatHeader pinned heading title="Projects" />, async () => {
    const title = find('[data-slot="header-title"]')
    assert.ok(title, "the bar draws its title")
    assert.ok(!/Labs/.test(title.textContent ?? ""), "a plain feature's bar carries no Labs mark")
  })
})

test("a head given a door is the bar's own press: named once, one tab stop", async () => {
  let pressed = 0
  await mount(
    <ChatHeader
      title="Trip to Lisbon"
      line={{ words: "Online" }}
      head={<Bot id="bubble" />}
      headLabel="Open Nova's profile"
      onHeadPress={() => {
        pressed += 1
      }}
      actions={options}
    />,
    async () => {
      const door = find('[data-slot="header-head"]')
      assert.ok(door, "the bar draws its head")
      assert.equal(door.tagName, "BUTTON", "a head that answers a press is a control")
      assert.equal(door.getAttribute("type"), "button", "and a button rather than a form's submit")
      assert.equal(
        door.getAttribute("aria-label"),
        "Open Nova's profile",
        "named for the door it is, in the caller's words",
      )
      const picture = door.querySelector('[role="img"]')
      assert.ok(picture, "the picture still stands inside it")
      assert.ok(
        picture?.closest('[aria-hidden="true"]'),
        "and is not announced a second time, under the character's name",
      )
      await act(async () => (door as HTMLElement).click())
      assert.equal(pressed, 1, "the press answers the door")
    },
  )
})

test("a head with nowhere to go is no control, and announces its picture", async () => {
  await mount(
    <ChatHeader title="Trip to Lisbon" head={<Bot id="bubble" />} actions={options} />,
    async () => {
      const head = find('[data-slot="header-head"]')
      assert.ok(head, "the bar still draws its head")
      assert.notEqual(head?.tagName, "BUTTON", "a head no caller presses is no control")
      const picture = head?.querySelector('[role="img"]')
      assert.ok(picture, "its picture is drawn")
      assert.equal(
        picture?.closest('[aria-hidden="true"]'),
        null,
        "and read out, since no control speaks for it",
      )
    },
  )
})
