/**
 * The start box: one row of choices, the composer's box under it, the target chip, files, and the
 * choice each place and bot remembers.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"
import { BookOpenTextIcon, FolderIcon, ScaleIcon } from "lucide-react"

import { BOTS } from "@/components/bots"
import { HubScope } from "@/components/hub-scope"
import { StartBox, StartButton, useStartChoice, type StartChoice } from "@/components/start-box"
import { click, find, mount, settle } from "./component-kit"

const CHOICES: StartChoice[] = [
  { id: "learn", label: "Learn", icon: BookOpenTextIcon },
  { id: "compare", label: "Compare", icon: ScaleIcon, tone: "red" },
]

const TARGETED: StartChoice[] = [
  { id: "learn", label: "Learn", icon: BookOpenTextIcon },
  { id: "compare", label: "Compare", icon: ScaleIcon, target: true },
]

const ONE: StartChoice[] = [{ id: "learn", label: "Learn", icon: BookOpenTextIcon }]

function Demo({
  choices = CHOICES,
  bot = "p1",
  place = "research",
  off,
}: {
  choices?: StartChoice[]
  bot?: string
  place?: string
  off?: boolean
}) {
  const [choice, setChoice] = useStartChoice(bot, place, choices)
  const [text, setText] = useState("")
  return (
    <HubScope bot={BOTS[0]}>
      <StartBox
        choices={choices}
        value={choice}
        onChoice={setChoice}
        choicesOff={off}
        text={text}
        onText={setText}
        placeholder="Say"
        after={(typed) => (typed ? <StartButton>Start</StartButton> : null)}
      />
    </HubScope>
  )
}

async function type(text: string) {
  const input = find("textarea") as HTMLTextAreaElement
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
    set?.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

const radios = () => [...document.querySelectorAll('[role="radiogroup"] [role="radio"]')]

test("one choice draws no row, two choices draw the row", async () => {
  await mount(<Demo choices={ONE} />, async () => {
    assert.equal(find('[role="radiogroup"]'), null)
  })
  await mount(<Demo />, async () => {
    assert.equal(radios().length, 2)
    assert.equal(find('[role="radiogroup"]')?.getAttribute("aria-label"), "What to start")
    assert.equal(radios()[0].getAttribute("aria-checked"), "true")
  })
})

test("both chips keep an opaque surface under a picked tint", async () => {
  await mount(<Demo />, async () => {
    const chip = (i: number) => radios()[i].firstElementChild as HTMLElement
    const tint = (i: number) => chip(i).querySelector("span[aria-hidden]")
    assert.ok(chip(0).classList.contains("bg-background"), "the picked chip has an opaque surface")
    assert.match(tint(0)?.className ?? "", /bg-\(--hub-soft\)/, "the hub tint sits over that surface")
    assert.ok(chip(1).classList.contains("bg-background"), "the other chip has an opaque surface")

    await click(radios()[1])
    assert.ok(chip(1).classList.contains("bg-background"), "the picked chip has an opaque surface")
    assert.match(tint(1)?.className ?? "", /bg-destructive\/12/, "the red tint sits over that surface")
    assert.ok(chip(0).classList.contains("bg-background"), "the other chip has an opaque surface")
    assert.equal(tint(0), null, "the unpicked chip carries no tint layer")
  })
})

test("a press picks a choice and arrow keys move and pick", async () => {
  await mount(<Demo />, async () => {
    await click(radios()[1])
    assert.equal(radios()[1].getAttribute("aria-checked"), "true")
    assert.equal(radios()[0].getAttribute("aria-checked"), "false")

    await act(async () => {
      radios()[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))
    })
    await settle()
    assert.equal(radios()[0].getAttribute("aria-checked"), "true")
    assert.equal(document.activeElement, radios()[0])

    await act(async () => {
      radios()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    await settle()
    assert.equal(radios()[1].getAttribute("aria-checked"), "true")
    assert.equal(document.activeElement, radios()[1])
  })
})

test("the typed words stay when the choice switches", async () => {
  await mount(<Demo />, async () => {
    await type("Rust or Go?")
    assert.equal((find("textarea") as HTMLTextAreaElement).value, "Rust or Go?")
    await click(radios()[1])
    assert.equal((find("textarea") as HTMLTextAreaElement).value, "Rust or Go?")
  })
})

test("the choice is remembered per bot and place", async () => {
  localStorage.clear()
  try {
    await mount(<Demo />, async () => {
      await click(radios()[1])
      assert.equal(localStorage.getItem("gots:start:p1:research"), "compare")
    })
    await mount(<Demo />, async () => {
      assert.equal(radios()[1].getAttribute("aria-checked"), "true")
    })
    await mount(<Demo bot="p2" />, async () => {
      assert.equal(radios()[0].getAttribute("aria-checked"), "true")
    })
  } finally {
    localStorage.clear()
  }
})

test("a faded row takes no press, and the note stays in words", async () => {
  await mount(
    <HubScope bot={BOTS[0]}>
      <StartBox
        choices={CHOICES}
        value="learn"
        onChoice={() => assert.fail("a selection was taken")}
        choicesOff
        note="Hermes can’t research yet: no key"
        text=""
        placeholder="Say"
      />
    </HubScope>,
    async () => {
      assert.equal(find('[role="radiogroup"]')?.getAttribute("aria-disabled"), "true")
      await click(radios()[1])
      assert.equal(radios()[0].getAttribute("aria-checked"), "true")
      assert.match(document.body.textContent ?? "", /Hermes can’t research yet: no key/)
    },
  )
})

test("files and a target chip sit in the row, and the file's remove presses", async () => {
  let removed = 0
  await mount(
    <HubScope bot={BOTS[0]}>
      <StartBox
        choices={TARGETED}
        value="compare"
        targetAlways
        text="Make a list"
        placeholder="Say"
        files={[{ name: "notes.txt", onRemove: () => removed++ }]}
        target={<StartBox.Target icon={FolderIcon} name="Gots" label="Project: Gots" />}
      />
    </HubScope>,
    async () => {
      assert.match(document.body.textContent ?? "", /notes\.txt/)
      const target = find('button[aria-label="Project: Gots"]')
      if (!target) assert.fail("the target chip is in the row")
      assert.equal(target.parentElement?.getAttribute("aria-hidden"), null, "the target shows")
      await click(find('button[aria-label="Remove notes.txt"]'))
      assert.equal(removed, 1)
    },
  )
})

test("the target chip and an unpicked chip draw their border inside the clipped row", async () => {
  await mount(
    <HubScope bot={BOTS[0]}>
      <StartBox
        choices={TARGETED}
        value="compare"
        targetAlways
        text=""
        placeholder="Say"
        target={<StartBox.Target icon={FolderIcon} name="Gots" label="Project: Gots" />}
      />
    </HubScope>,
    async () => {
      const target = find('button[aria-label="Project: Gots"]') as HTMLElement
      assert.ok(target.classList.contains("h-11"), "the project chip is 44px to a finger")
      const drawn = target.firstElementChild as HTMLElement
      assert.ok(drawn.classList.contains("ring-inset"), "the project chip keeps its whole border")
      const other = radios()[0].firstElementChild as HTMLElement
      assert.ok(other.classList.contains("ring-inset"), "the unpicked chip keeps its whole border")
    },
  )
})

test("a choice with a target drills the row in, and picking it again backs out", async () => {
  let picked = ""
  const Demo = () => {
    const [choice, setChoice] = useState("learn")
    return (
      <HubScope bot={BOTS[0]}>
        <StartBox
          choices={TARGETED}
          value={choice}
          onChoice={(id: string) => {
            picked = id
            setChoice(id)
          }}
          text=""
          placeholder="Say"
          target={<StartBox.Target icon={FolderIcon} name="Gots" label="Project: Gots" />}
        />
      </HubScope>
    )
  }
  await mount(<Demo />, async () => {
    const target = () => find('button[aria-label="Project: Gots"]')
    const hidden = (el: Element | null) =>
      el?.parentElement?.getAttribute("aria-hidden") === "true"
    assert.equal(hidden(target()), true, "the target waits for the second step")
    assert.equal(
      target()?.parentElement?.hasAttribute("data-in"),
      false,
      "its chip starts faded out before the row widens it",
    )

    await click(radios()[1])
    assert.equal(radios()[1].getAttribute("aria-checked"), "true")
    assert.equal(radios()[0].getAttribute("aria-hidden"), "true", "the other choice leaves")
    assert.equal(hidden(target()), false, "the target joins the row")
    assert.ok(
      target()?.parentElement?.classList.contains("start-choice") &&
        target()?.parentElement?.hasAttribute("data-in"),
      "the target fades in after its room is there",
    )

    await click(radios()[1])
    assert.equal(picked, "learn", "picking it again backs out to the first choice")
    assert.equal(radios()[0].getAttribute("aria-checked"), "true")
    assert.equal(radios()[0].getAttribute("aria-hidden"), null, "the other choice returns")
    assert.equal(hidden(target()), true, "the target leaves")
  })
})

test("a targeted choice already picked shows its target without a second press", async () => {
  await mount(
    <HubScope bot={BOTS[0]}>
      <StartBox
        choices={TARGETED}
        value="compare"
        text=""
        placeholder="What should it do?"
        target={<StartBox.Target icon={FolderIcon} name="Gots" label="Project: Gots" />}
      />
    </HubScope>,
    async () => {
      const target = find('button[aria-label="Project: Gots"]')
      assert.equal(radios()[0].getAttribute("aria-hidden"), "true", "the other choice is away")
      assert.equal(target?.parentElement?.getAttribute("aria-hidden"), null, "the target shows")
    },
  )
})

test("the words sit on the box's top row, the controls on the row under them", async () => {
  await mount(
    <HubScope bot={BOTS[0]}>
      <StartBox
        choices={CHOICES}
        value="learn"
        text=""
        placeholder="Say"
        before={<button type="button">+</button>}
      />
    </HubScope>,
    async () => {
      const field = find('[data-slot="composer-field"]')
      const controls = find('[data-slot="composer-controls"]')
      assert.ok(field?.querySelector("textarea"), "the words on the top row")
      assert.ok(controls?.textContent?.includes("+"), "the + on the row under them")
      assert.equal(field?.nextElementSibling, controls, "the controls come straight after the words")
    },
  )
})

test("the end button appears only once there are words", async () => {
  await mount(<Demo />, async () => {
    assert.equal(
      [...document.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Start"),
      false,
    )
    await type("Find out")
    assert.ok([...document.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Start"))
  })
})
