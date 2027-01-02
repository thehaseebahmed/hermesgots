/**
 * Every moment in the screen specs (`docs/specs/*.md`) draws its own state, and every moment has one
 * Screens story. A Screens story is the live screen started at a moment's `start`, laid out for
 * whatever width Storybook's Viewport toolbar sets, so a start that no longer seeds its screen (a
 * renamed thread, a seed emptied by mistake) would leave a story that falls back to the screen's
 * default, or throws, in Storybook and nowhere else.
 *
 * Four checks catch that. Each frame a spec lists, drawn on the device it names, must draw something
 * no other frame of its screen draws, so a seed that falls back to another frame's state fails. The
 * frames that exist to show particular words must say them. Each moment must also draw at the widths
 * its spec never drew it at, since the Viewport toolbar can set any. And each spec's moments and its
 * screen's stories must be the same set, each story named and tagged as its moment's line: a moment
 * with no story, a story whose moment is gone, or a tag that says the wrong thing all fail here. A
 * story's `start` is typed by its screen, so `tsc` refuses a start the screen does not know.
 *
 * Every moment at every width also keeps its button text on one line. A button of a set height (a
 * pill, a tab, a tile) that let its words wrap would spill out of itself, so each one's words must be
 * kept to one line, by `whitespace-nowrap` or `truncate`, on the button or around the words.
 */
import assert from "node:assert/strict"
import test from "node:test"
import type { ReactNode } from "react"

import { THINKING_NOTES } from "@/lib/thinking-level"
import { ChatScreen } from "@/components/chat-screen"
import { chatSeed } from "@/components/chat-seed"
import { ContinuousTalkPreview } from "@/components/continuous-talk-preview"
import { CodeScreen } from "@/components/code-screen"
import { FACT_TAG } from "@/components/facts"
import { HostSttPracticePreview } from "@/components/host-stt-practice-preview"
import { SpeechSetupPreview } from "@/components/speech-setup-preview"
import { DictationScreen } from "@/components/dictation-screen"
import { HeaderRosterScreen } from "@/components/header-roster-screen"
import { HostsScreen } from "@/components/hosts-screen"
import { CommunityBoardPreview } from "@/components/community-board-preview"
import { BOARD } from "@/components/leaderboard-invite-data"
import { LeaderboardInviteScreen } from "@/components/leaderboard-invite-screen"
import { MeetingsScreen } from "@/components/meetings-screen"
import { MenuScreen } from "@/components/menu-screen"
import { ProfileScreen } from "@/components/profile-screen"
import { SetupPreview } from "@/components/setup/setup-preview"
import { ProjectsScreen } from "@/components/projects-screen"
import { ResearchScreen } from "@/components/research-screen"
import { CompareWorkspace } from "@/components/research-compare-workspace"
import { LearnWorkspace } from "@/components/research-learn-workspace"
import { ResearchSegments, ResearchSources, ResearchVersions } from "@/components/research-parts"
import { CONTENT, MISSIONS, contentOf } from "@/components/research-data"
import { CanvasScreen } from "@/components/canvas-screen"
import { phoneCols } from "@/components/canvas-parts"
import { CanvasBuildBoard } from "@/components/canvas-build-board"
import { PreviewerScreen } from "@/components/previewer-screen"
import { ShelfScreen } from "@/components/shelf-screen"
import { deviceFor, DeviceProvider, type Device } from "@/components/responsive"
import { AIDictationSetupPreview } from "@/components/ai-dictation-setup-preview"
import { AutomationsScreen } from "@/components/automations-screen"
import { AutomationView, type AutomationActions } from "@/components/automation-view"
import { ToolPicker } from "@/components/automation-tools"
import { CATALOGUE, RUNS, TRIAGE } from "@/components/automation-data"
import { RoutinesScreen } from "@/components/routines-screen"
import { RoomsScreen } from "@/components/rooms-screen"
import { MarketScreen } from "@/components/market-screen"
import { SearchScreen } from "@/components/search-screen"
import { Screen } from "@/components/screen-story"
import { ThreadsScreen } from "@/components/threads-screen"
import { UsageScreen } from "@/components/usage-screen"
import { BOTS } from "@/components/bots"
import { FaceButton } from "@/components/face-button"
import { setResearchReferences, forgetResearchReferences } from "@/lib/research-references"
import { HOLD_MS } from "@/lib/press-hold"
import { act, isValidElement, useState } from "react"

import * as chatStories from "@/components/redesign-screen-chat.stories"
import * as hostSttPracticeStories from "@/components/redesign-screen-host-stt-practice.stories"
import * as speechSetupStories from "@/components/redesign-screen-speech-setup.stories"
import * as dictationStories from "@/components/redesign-screen-dictation.stories"
import * as talkStories from "@/components/redesign-screen-continuous-talk.stories"
import * as codeStories from "@/components/redesign-screen-code.stories"
import * as headerStories from "@/components/redesign-screen-header.stories"
import * as hostsStories from "@/components/redesign-screen-hosts.stories"
import * as communityBoardStories from "@/components/redesign-screen-community-board.stories"
import * as leaderboardInviteStories from "@/components/redesign-screen-leaderboard-invite.stories"
import * as meetingsStories from "@/components/redesign-screen-meetings.stories"
import * as menuStories from "@/components/redesign-screen-menu.stories"
import * as profileStories from "@/components/redesign-screen-profile.stories"
import * as projectsStories from "@/components/redesign-screen-projects.stories"
import * as researchStories from "@/components/redesign-screen-research.stories"
import * as canvasStories from "@/components/redesign-screen-canvas.stories"
import * as automationsStories from "@/components/redesign-screen-automations.stories"
import * as canvasBuildStories from "@/components/redesign-screen-canvas-build.stories"
import * as previewerStories from "@/components/redesign-screen-previewer.stories"
import * as shelfStories from "@/components/redesign-screen-shelf.stories"
import * as routinesStories from "@/components/redesign-screen-routines.stories"
import * as roomsStories from "@/components/redesign-screen-rooms.stories"
import * as marketStories from "@/components/redesign-screen-marketplace.stories"
import * as aiDictationStories from "@/components/redesign-screen-ai-dictation-setup.stories"
import * as setupStories from "@/components/redesign-screen-setup.stories"
import * as searchStories from "@/components/redesign-screen-search.stories"
import * as threadsStories from "@/components/redesign-screen-threads.stories"
import * as usageStories from "@/components/redesign-screen-usage.stories"

import { absent, click, leave as playedOut, missing, mount, pressDown } from "./component-kit.tsx"
import { screenSpecs, type Moment, type ScreenSpec } from "./screen-specs.ts"

const DEVICES: Device[] = ["phone", "tablet", "desktop"]

const IDLE: AutomationActions = {
  change: () => {},
  turn: () => {},
  tryIt: () => {},
  stop: () => {},
  openRun: () => {},
  copy: () => {},
  remove: () => {},
  back: () => {},
}

interface Board {
  spec: ScreenSpec
  draw: (start: string, bots?: number) => ReactNode
  stories: Record<string, unknown>
}

const SPECS = screenSpecs()

/** Pairs a screen's spec with its screen and its stories. */
const board = <S extends string>(
  name: string,
  draw: (start: S, bots?: number) => ReactNode,
  stories: Record<string, unknown>,
): Board => {
  const spec = SPECS.get(name)
  assert.ok(spec, `docs/specs/${name}.md is missing`)
  return { spec, draw: draw as Board["draw"], stories }
}

const BOARDS: Board[] = [
  board("setup", (start) => <SetupPreview start={start} />, setupStories),
  board("header", (start, bots) => <HeaderRosterScreen start={start} bots={bots} />, headerStories),
  board("chat", (start) => <ChatScreen start={start} />, chatStories),
  board("threads", (start) => <ThreadsScreen start={start} />, threadsStories),
  board("profile", (start) => <ProfileScreen start={start} />, profileStories),
  board("menu", (start) => <MenuScreen start={start} />, menuStories),
  board("projects", (start) => <ProjectsScreen start={start} />, projectsStories),
  board("continuous-talk", (start) => <ContinuousTalkPreview start={start} />, talkStories),
  board("code", (start) => <CodeScreen start={start} />, codeStories),
  board("routines", (start) => <RoutinesScreen start={start} />, routinesStories),
  board("automations", (start) => <AutomationsScreen start={start} />, automationsStories),
  board("meetings", (start) => <MeetingsScreen start={start} />, meetingsStories),
  board("research", (start) => <ResearchScreen start={start} />, researchStories),
  board("canvas", (start) => <CanvasScreen start={start} />, canvasStories),
  board("canvas-build", (start) => <CanvasBuildBoard start={start} />, canvasBuildStories),
  board("previewer", (start) => <PreviewerScreen start={start} />, previewerStories),
  board("shelf", (start) => <ShelfScreen start={start} />, shelfStories),
  board("speech-setup", (start) => <SpeechSetupPreview start={start} />, speechSetupStories),
  board(
    "host-stt-practice",
    (start) => <HostSttPracticePreview start={start} />,
    hostSttPracticeStories,
  ),
  board("dictation", (start) => <DictationScreen start={start} />, dictationStories),
  board("hosts", (start) => <HostsScreen start={start} />, hostsStories),
  board(
    "ai-dictation-setup",
    (start) => <AIDictationSetupPreview start={start} />,
    aiDictationStories,
  ),
  board("rooms", (start) => <RoomsScreen start={start} />, roomsStories),
  board("search", (start) => <SearchScreen start={start} />, searchStories),
  board("marketplace", (start) => <MarketScreen start={start} />, marketStories),
  board("usage", (start) => <UsageScreen start={start} />, usageStories),
  board(
    "community-board",
    (start) => <CommunityBoardPreview start={start} />,
    communityBoardStories,
  ),
  board(
    "leaderboard-invite",
    (start) => <LeaderboardInviteScreen start={start} />,
    leaderboardInviteStories,
  ),
]

test("every screen spec belongs to a screen these tests draw", () => {
  const drawn = BOARDS.map((b) => b.spec.name)
  assert.deepEqual(
    [...SPECS.keys()].filter((name) => !drawn.includes(name)),
    [],
  )
})

/** The words a few frames exist to show, as the boards write them, by board and start. */
const SAYS = new Map<string, Record<string, string>>([
  [
    "setup",
    {
      welcome: "One app.",
      mac: "Reach it from your phone",
      linking: "Linking…",
      wrong: "The host didn’t accept that key.",
      one: "Make it yours",
      four: "Milo, offline",
      away: "homelab.local is offline.",
      synced: "Your bots are here",
      unsaved: "Skip",
    },
  ],
  [
    "chat",
    {
      copy: "restic backup ~/Pictures --limit-upload 2048",
      paused: "Discard lost turn",
      usage: "This chat’s context",
      low: "Claude has 12% left",
      switched: "On fallback OpenRouter until",
      thinking: "Deeper",
      spent: "Claude is out until",
      silent: "116k of 200k tokens left",
    },
  ],
  [
    "threads",
    {
      empty: "No threads with Hermes yet",
      readonly: "This session is read-only.",
      resolved: "This session is resolved.",
      pinfull: "Five pins is the most the app holds.",
      select: "2 selected",
      archived: "Visa photos",
    },
  ],
  [
    "profile",
    {
      nobrowser: "Hermes’s host can’t show a browser.",
      devicesnone: "Ask Hermes to set up",
      devicesjoining: "Approve on the phone",
      deviceswaiting: "Unlock the banking app with your fingerprint.",
      devicesfailed: "The phone isn’t answering",
      delete: "Delete Hermes?",
      file: "Bins go out on Tuesday evenings.",
      upcoming: "Tuesdays at 19:30",
      advanced: "Subagent limits and approvals",
      settings: "Subagent model",
      settingspick: "Applies when its Hermes restarts.",
      settingsedit: "Use default",
      settingsfailed: "Couldn’t reach Hermes’s host.",
      settingsnone: "Hermes’s host doesn’t keep delegation settings.",
    },
  ],
  [
    "projects",
    {
      loading: "Reading projects…",
      empty: "Give Hermes something to build",
      cloning: "Cloning 1 of 2 repositories",
    },
  ],
  [
    "code",
    {
      new: "gotsfather/hermesgots",
      file: "withViewport",
      approval: "Allow this command?",
      plan: "The plan is ready",
      empty: "Nothing is being built",
      "session-menu": "Resolve",
      archive: "Keeps the conversation and copies with uncommitted or unpushed work",
    },
  ],
  [
    "routines",
    {
      loading: "Reading routines…",
      failing: "Connection refused",
      empty: "Nothing runs on its own yet",
      home: "Next up: Watch Lisbon fares.",
      delete: "Delete “Watch Lisbon fares”?",
      super: "Bots",
      answer: "Cheapest direct flight",
      answered: "Open the conversation",
    },
  ],
  [
    "automations",
    {
      start: "Start with nothing",
      blank: "Manual trigger",
      way: "then back to For each issue",
      add: "Repeat until",
      tools: "Connection refused",
      step: "The repository, as owner/name",
      input: "Field, such as a.b.0",
      ask: "What to ask",
      code: "Add an input",
      nocode: "This host can’t run code",
      if: "is not empty",
      each: "100 at most",
      repeat: "Times at most",
      unfinished: "Needs title",
      when: "by the host’s clock",
      allow: "With nobody asked",
      going: "Round 2",
      failed: "HTTP 404: Not Found",
      done: "Finished in 4 min",
      said: "Cut short",
      loop: "Item 2",
      runs: "Run by the timer",
      delete: "Delete “Triage new issues”?",
    },
  ],
  [
    "meetings",
    {
      loading: "Reading meetings…",
      home: "7 to-dos from your meetings. 1 stopped, 1 being written up.",
      failed: "the speech model ran out of memory",
      ending: "Stop recording?",
      transcript: "The transcript doesn’t say who spoke.",
      empty: "No meetings yet",
      super: "Bots",
    },
  ],
  [
    "research",
    {
      loading: "Reading research…",
      empty: "No finished research yet",
      brief: "Nothing is read until you confirm it.",
      scope: "Start reading",
      failed: "Something went wrong: the web search tool didn’t answer.",
      missed: "Research these",
      share: "Read-only, for anyone with the link",
      compare: "Close call: 4 points ahead of SQLite + sync",
      shared: "Shared from Gots",
    },
  ],
  [
    "canvas",
    {
      empty: "No canvases yet.",
      plan: "Waiting for your OK",
      point: "Tap a part of the page",
      makewidget: "Add widget",
      cards: "Spending",
      arrange: "Energy use",
      picker: "Choose a widget",
      foreign: "Runs locked down until you trust it.",
      everyone: "Bots",
      widget: "Add to home screen",
      cachedloading: "Reading canvases…",
      cachedaway: "Couldn’t reach Hermes’s host",
    },
  ],
  [
    "previewer",
    {
      image: "site/assets - 2048 × 1365 - 1.8 MB",
      write: "2 lines changed",
      discard: "Discard changes?",
      file: "The app can’t show this kind of file.",
      failed: "Couldn’t reach Hermes’s host.",
    },
  ],
  [
    "shelf",
    {
      home: "Got some time?",
      saving: "Save to Shelf",
      chat: "Saved to Shelf",
      item: "Why you saved it",
      pick: "Hermes plugin guide",
      shared: "Everyone",
      ask: "Searched 7 · used 2",
      reading: "It shows up on your shelf when it’s ready.",
      failed: "Use your Chrome",
      empty: "Save it once. Your bots read it and can answer from it.",
    },
  ],
  [
    "search",
    {
      before: "Last open",
      found: "away from the neighbour’s window",
      go: "Place",
      opened: "4 of 4",
      none: "Nothing for “solar tiles”",
      "none-narrowed": "Search everything",
      "host-away": "Laptop is offline. Only what this device kept from Scout and Courier.",
      "all-away": "You’re offline.",
      "old-plugin": "Laptop needs a newer Gots plugin.",
    },
  ],
  [
    "dictation",
    {
      off: "Android needs 4 permissions",
      setup: "Step 4 of 4",
      on: "Hears your recordings",
      pick: "Transcription Bot",
      local: "Local model for transcription",
      empty: "Not selected",
      missing: "14 languages, verbatim or clean",
      models: "14 languages, verbatim or clean",
      smart: "Cleans up filler words and punctuation.",
      voice: "Set Gots Voice Typing as your keyboard",
    },
  ],
  [
    "usage",
    {
      home: "Weekly",
      ahead: "at this pace",
      logins: "work",
      menu: "Pinned",
      few: "Set up",
      spent: "is on its fallback, Claude",
      unread: "Couldn’t read this account.",
      empty: "Add a provider",
      later: "GitHub Copilot",
      many: "Show 3 more",
    },
  ],
])

test("a board's ages are distances back from the moment it is drawn, never a fixed hour", () => {
  // A story sits open on a desk for hours: an age seeded as an absolute time reads "12h ago" there,
  // while the moment it names says five minutes.
  const items = chatSeed("copy", "Hermes").items
  const ages = items.flatMap((item) => ("ago" in item && item.ago !== undefined ? [item.ago] : []))
  assert.deepEqual(
    ages,
    [6 * 60_000, 5 * 60_000],
    "the moment's two messages stay six and five minutes old",
  )
  assert.deepEqual(
    items.filter((item) => "at" in item),
    [],
    "no seed pins a moment to an absolute time",
  )
})

/** The drawn screen with React's generated ids taken out, so two mounts of one state compare equal. */
const drawn = () =>
  document.body.innerHTML
    .replace(/«[^»]*»/g, "")
    .replace(/_r_[0-9a-z]+_/g, "")
    .replace(/:r[0-9a-z]+:/g, "")

const ONE_LINE = /(^|\s)(whitespace-nowrap|text-nowrap|truncate)(\s|$)/
const SET_HEIGHT = /(^|\s)h-(\d|\[)/

/** Whether an element or anything around it, up to the page, keeps its words to one line. */
const oneLine = (el: Element | null): boolean => {
  for (let at = el; at; at = at.parentElement)
    if (ONE_LINE.test(at.getAttribute("class") ?? "")) return true
  return false
}

/** Every element inside one, however deep, with the words it holds itself, not its children's. */
const ownWords = (el: Element): [Element, string][] =>
  [
    [
      el,
      [...el.childNodes]
        .filter((n) => n.nodeType === n.TEXT_NODE)
        .map((n) => n.textContent)
        .join("")
        .trim(),
    ] as [Element, string],
  ].concat([...el.children].flatMap(ownWords))

/**
 * The buttons of a set height whose words could wrap onto a second line, named by their words. Words
 * can only wrap at a space inside one element; an element's words are safe when it, or something
 * around it, keeps to one line.
 */
const wrapping = (): string[] => {
  const found: string[] = []
  const buttons = document.body.querySelectorAll(
    "button, a, [role=button], [role=tab], [role=menuitem], [role=radio]",
  )
  for (const b of buttons) {
    if (!SET_HEIGHT.test(b.getAttribute("class") ?? "")) continue
    const loose = ownWords(b).find(([el, words]) => /\s/.test(words) && !oneLine(el))
    if (loose) found.push(`“${loose[1]}”`)
  }
  return found
}

/** A moment's screen as it lays out at one device's width. */
const at = (device: Device, screen: ReactNode) => (
  <DeviceProvider device={device}>{screen}</DeviceProvider>
)

BOARDS.forEach(({ spec, draw }) => {
  const seen = new Map<string, string>()
  for (const frame of spec.frames) {
    const { device } = frame
    const name = `${frame.start} on a ${device}`
    test(`${spec.title}: ${frame.label} on a ${device} draws its own moment`, async () => {
      await mount(at(device, draw(frame.start, frame.bots)), async () => {
        const text = document.body.textContent ?? ""
        assert.ok(text.length > 0, `${name} drew nothing`)
        const words = SAYS.get(spec.name)?.[frame.start]
        if (words) assert.ok(text.includes(words), `${name} does not say “${words}”`)
        assert.deepEqual(wrapping(), [], `${name} lets button text wrap`)
        const html = drawn()
        const twin = seen.get(html)
        assert.equal(twin, undefined, `${name} draws exactly what ${twin} draws`)
        seen.set(html, name)
      })
    })
  }
})

BOARDS.forEach(({ spec, draw }) => {
  test(`${spec.title}: every moment draws at every width`, async () => {
    for (const moment of spec.moments) {
      const drawnOn = moment.drawn.map((frame) => frame.device)
      for (const device of DEVICES.filter((d) => !drawnOn.includes(d)))
        await mount(at(device, draw(moment.start, moment.bots)), async () => {
          const text = document.body.textContent ?? ""
          assert.ok(text.length > 0, `${moment.start} on a ${device} drew nothing`)
          assert.deepEqual(wrapping(), [], `${moment.start} on a ${device} lets button text wrap`)
        })
    }
  })
})

interface StoryShape {
  name?: string
  tags?: string[]
  render?: () => unknown
}

/**
 * The moment one story draws, after checking the story is named and tagged as that moment and starts
 * its screen there with the moment's bots. Null for a story that draws no screen.
 */
const momentOfStory = (spec: ScreenSpec, key: string, story: unknown): Moment | null => {
  if (typeof story !== "object" || story === null) return null
  const { name, tags, render } = story as StoryShape
  if (typeof render !== "function") return null
  const element: unknown = render()
  assert.ok(isValidElement<{ children?: ReactNode }>(element), `${key} renders no element`)
  if (element.type !== Screen) return null
  const { children } = element.props
  assert.ok(isValidElement<{ start?: string; bots?: number }>(children), `${key} draws no screen`)
  const screen = children.props
  const moment = spec.moments.find((m) => m.start === screen.start)
  assert.ok(moment, `${key} starts at ${screen.start}, a moment docs/specs/${spec.name}.md lacks`)
  assert.equal(screen.bots, moment.bots, `${key} draws ${screen.bots} bots, not ${moment.bots}`)
  assert.equal(name, moment.label, `${key} is not named as its moment`)
  assert.deepEqual(tags, [FACT_TAG[moment.fact]], `${key} is not tagged as its moment`)
  return moment
}

BOARDS.forEach(({ spec, stories }) => {
  test(`${spec.title}: every moment has one Screens story, and every story one moment`, () => {
    const moments = spec.moments.map((m) => m.start)
    const storied: string[] = []
    for (const [key, story] of Object.entries(stories)) {
      if (key === "default") continue
      const moment = momentOfStory(spec, key, story)
      if (moment) storied.push(moment.start)
    }
    const twice = storied.filter((start, i) => storied.indexOf(start) !== i)
    assert.deepEqual(twice, [], `more than one story draws ${twice.join(", ")}`)
    assert.deepEqual(
      moments.filter((start) => !storied.includes(start)),
      [],
      "moments in the spec with no story",
    )
  })
})

/* The frames are live prototypes, so their controls do what the board says. */

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
  ) ?? null

const says = (words: string) => (document.body.textContent ?? "").includes(words)

/** Presses a tile while the grid is arranged, which puts the resize corners on it. */
const press = async (key: string) => {
  const el = document.querySelector(`[data-tile="${key}"] button`)!
  await act(async () => {
    for (const type of ["pointerdown", "pointerup", "click"])
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: 1, clientY: 1 }))
  })
}

test("Canvas's widget sheet offers the home screen in the Android app alone", async () => {
  await mount(at("phone", <CanvasScreen start="widget" />), async () => {
    assert.ok(button("Add to home screen"))
  })
  await mount(at("phone", <CanvasScreen start="makewidget" />), async () => {
    assert.ok(!button("Add to home screen"))
  })
})

test("Canvas shows a canvas as its widget where chosen, and its card elsewhere", async () => {
  await mount(at("phone", <CanvasScreen start="home" />), async () => {
    assert.equal(document.querySelector('section[aria-label="Your board"]'), null)
    const list = document.querySelector('section[aria-label="Canvases"]')
    assert.ok(list?.querySelector('[data-face="4x2"] button[aria-label="Open Energy use"]'))
    assert.ok(list?.querySelector('[data-face="2x2"]'))
    assert.ok(list?.textContent?.includes("Spending"), "a canvas not chosen keeps its card")
  })
  await mount(at("phone", <CanvasScreen start="cards" />), async () => {
    assert.equal(document.querySelector("[data-face]"), null)
  })
})

test("arranging the board: tiles open nothing, a face's handle steps its size, a tap outside ends it", async () => {
  await mount(at("tablet", <CanvasScreen start="arrange" />), async () => {
    assert.equal(button("Done"), null, "no Done button")
    assert.ok(button("Make Energy use another size"), "the first face's corners show")
    await press("hermes/plants")
    assert.equal(button("Make Energy use another size"), null, "one tile's corners at a time")
    const handle = button("Make Plant care another size")
    assert.ok(handle)
    await click(handle)
    assert.ok(document.querySelector('[data-tile="hermes/plants"][data-face="4x2"]'))
    const tile = document.querySelector<HTMLElement>('[data-tile="hermes/plants"] button')
    assert.ok(tile)
    await click(tile)
    assert.ok(
      document.querySelector('[data-tile="hermes/spend"]'),
      "a tap while arranging opens no canvas",
    )
    await act(async () => {
      document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    })
    assert.equal(button("Make Plant care another size"), null, "a tap outside ends it")
  })
})

test("arranging, a card's corner brackets step it to 2×2 and back", async () => {
  localStorage.clear()
  await mount(at("tablet", <CanvasScreen start="arrange" />), async () => {
    const card = () => document.querySelector<HTMLElement>('[data-tile="hermes/spend"]')
    assert.equal(card()?.dataset.card, "4x2", "a card starts at 4×2")
    await press("hermes/spend")
    const frame = card()?.querySelector("[data-resize]")
    assert.ok(frame, "brackets mark it resizable")
    assert.equal(frame?.querySelectorAll("[data-corner]").length, 4, "one at each corner")
    await click(button("Make Spending another size")!)
    assert.equal(card()?.dataset.card, "2x2", "made small")
    assert.equal(card()?.style.gridColumn, "span 1")
    await click(button("Make Spending another size")!)
    assert.equal(card()?.dataset.card, "4x2", "and back")
  })
  localStorage.clear()
})

test("on a phone only the held tile is arranged, and a tap on another ends it and opens nothing", async () => {
  await mount(at("phone", <CanvasScreen start="arrange" />), async () => {
    const wiggling = () =>
      [...document.querySelectorAll<HTMLElement>("[data-tile]")].filter((t) =>
        t.className.includes("wiggle"),
      )
    assert.deepEqual(
      wiggling().map((t) => t.dataset.tile),
      ["hermes/energy"],
      "one tile wiggles: the first face",
    )
    assert.equal(document.querySelectorAll("[data-resize]").length, 1, "one handle")
    const other = document.querySelector<HTMLElement>('[data-tile="hermes/spend"]')
    assert.ok(other)
    await click(other)
    assert.equal(wiggling().length, 0, "a tap on another tile ends arranging")
    assert.ok(document.querySelector('[data-tile="hermes/spend"]'), "and opens no canvas")
  })
  await mount(at("tablet", <CanvasScreen start="arrange" />), async () => {
    assert.ok(
      document.querySelectorAll('[data-tile][class*="wiggle"]').length > 1,
      "wider, every tile is arranged together",
    )
    assert.equal(document.querySelectorAll("[data-resize]").length, 1, "one tile's corners")
  })
})

test("a phone's layout draws four cells across once three 170 px cells would fit", () => {
  assert.equal(phoneCols(0, 12), 2, "unmeasured")
  assert.equal(phoneCols(358, 12), 2, "a 390 px phone")
  assert.equal(phoneCols(533, 12), 2, "just short of three cells")
  assert.equal(phoneCols(534, 12), 4, "three cells fit")
  assert.equal(phoneCols(736, 12), 4, "a 768 px tablet held upright")
})

test("dragging a held tile moves it once over the tile it lands on, and hovering on keeps it there", async () => {
  localStorage.clear()
  await mount(at("tablet", <CanvasScreen start="arrange" />), async () => {
    const tiles = () =>
      [...document.querySelectorAll<HTMLElement>("[data-tile]")].map((t) => t.dataset.tile)
    const tile = (key: string) => document.querySelector<HTMLElement>(`[data-tile="${key}"]`)!
    const before = tiles()
    const was = document.elementFromPoint
    document.elementFromPoint = () => tile("hermes/spend")
    try {
      const fire = async (el: Element, type: string) =>
        act(async () => {
          el.dispatchEvent(
            new MouseEvent(type, { bubbles: true, button: 0, clientX: 1, clientY: 1 }),
          )
        })
      await fire(tile("hermes/run").querySelector("button")!, "pointerdown")
      await fire(tile("hermes/run"), "pointermove")
      const moved = tiles()
      assert.notDeepEqual(moved, before, "the held tile moved")
      await fire(tile("hermes/run"), "pointermove")
      await fire(tile("hermes/run"), "pointermove")
      assert.deepEqual(tiles(), moved, "hovering on over the same tile keeps the order")
      await fire(tile("hermes/run"), "pointerup")
    } finally {
      document.elementFromPoint = was
      localStorage.clear()
    }
  })
})

test("on a phone only the arranged tile drags, its lift keeps arranging, and a tap in a gap ends it", async () => {
  localStorage.clear()
  await mount(at("phone", <CanvasScreen start="arrange" />), async () => {
    const tiles = () =>
      [...document.querySelectorAll<HTMLElement>("[data-tile]")].map((t) => t.dataset.tile)
    const tile = (key: string) => document.querySelector<HTMLElement>(`[data-tile="${key}"]`)!
    const grid = tile("hermes/energy").parentElement!
    const fire = async (el: Element, type: string) =>
      act(async () => {
        el.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: 1, clientY: 1 }))
      })
    const before = tiles()
    const was = document.elementFromPoint
    document.elementFromPoint = () => tile("hermes/spend")
    try {
      await fire(tile("hermes/run").querySelector("button")!, "pointerdown")
      await fire(tile("hermes/run"), "pointermove")
      await fire(tile("hermes/run"), "pointerup")
      assert.deepEqual(tiles(), before, "a tile not arranged stays put")
      await fire(tile("hermes/energy").querySelector("button")!, "pointerdown")
      await fire(tile("hermes/energy"), "pointermove")
      await fire(tile("hermes/energy"), "pointerup")
      assert.notDeepEqual(tiles(), before, "the arranged tile moved")
      await fire(grid, "click")
      assert.ok(document.querySelector("[data-resize]"), "the drag's own click keeps arranging")
      await fire(grid, "pointerdown")
      await fire(grid, "pointerup")
      await fire(grid, "click")
      assert.equal(document.querySelector("[data-resize]"), null, "a tap in a gap ends it")
    } finally {
      document.elementFromPoint = was
      localStorage.clear()
    }
  })
})

test("Canvas keeps its saved faces while loading or away", async () => {
  for (const start of ["cachedloading", "cachedaway"] as const) {
    await mount(at("phone", <CanvasScreen start={start} />), async () => {
      const faces = document.querySelector('[aria-label="Saved widgets"]')
      assert.ok(faces)
      assert.equal(faces.textContent?.split("Saved data").length, 3, "both faces say so")
      assert.ok(says(start === "cachedaway" ? "Couldn’t reach Hermes’s host" : "Reading canvases…"))
      if (start === "cachedaway") assert.equal(document.querySelector("textarea"), null)
    })
  }
})

test("a screen's width picks its layout: a tablet from 1024 px, a desktop from 1280 px", () => {
  const at = [1023, 1024, 1279, 1280].map(deviceFor)
  assert.deepEqual(at, ["phone", "tablet", "tablet", "desktop"])
})

test("on a desktop, the header's open Roster sits beside the sidebar with no notch", async () => {
  await mount(at("desktop", <HeaderRosterScreen start="open" bots={3} />), async () => {
    assert.ok(document.querySelector('[data-roster-at="side"]'), "beside the sidebar")
    assert.equal(document.querySelector("[data-roster-notch]"), null, "with no notch")
    assert.equal(
      document.querySelector('[data-live-pill="idle"]')?.textContent,
      "Hermes",
      "the wide chat face carries the bot's name pill",
    )
  })
})

test("the Chat board's status pill shows the bot name while idle and the call while working", async () => {
  await mount(at("phone", <ChatScreen start="talk" />), async () => {
    assert.equal(
      document.querySelector('[data-live-pill="idle"]')?.textContent,
      "Hermes",
      "the phone chat names the idle bot under its face",
    )
  })
  await mount(at("phone", <ChatScreen start="working" />), async () => {
    const pill = document.querySelector('[data-live-pill="working"]')!
    assert.ok(pill, "the working chat draws its live pill")
    assert.equal(pill.textContent, "Running a command", "it names the call in the continuous")
  })
  await mount(at("desktop", <ChatScreen start="talk" />), async () => {
    assert.equal(
      document.querySelector('[data-live-pill="idle"]')?.textContent,
      "Hermes",
      "the wide chat carries the pill under its face",
    )
  })
})

test("the header board's open Roster folds the bot's name pill away", async () => {
  await mount(at("phone", <HeaderRosterScreen start="open" bots={3} />), async () => {
    const fold = document.querySelector(".status-pill-away")
    assert.ok(fold?.hasAttribute("data-away"), "the open moment folds the name away under the coin")
    assert.ok(fold?.hasAttribute("inert"), "the folded name takes no press")
  })
})

test("the menu board's Roster has no profile row", async () => {
  await mount(at("desktop", <MenuScreen start="roster" />), async () => {
    const dialog = document.querySelector('[role="dialog"][aria-label="Switch bots"]')!
    assert.ok(dialog, "Roster opens from the card")
    assert.doesNotMatch(dialog.textContent ?? "", /profile/i, "no profile row above the bots")
  })
})

test("the open overflow moment keeps Shelf selected above collapsed More on both wide layouts", async () => {
  for (const device of ["tablet", "desktop"] as const) {
    await mount(at(device, <MenuScreen start="active-overflow" />), async () => {
      const nav = document.querySelector('nav[aria-label="Places"]')!
      const more = nav.querySelector("button[data-more-toggle]")!
      const shelf = nav.querySelector('[data-more-place="shelf"]')!
      assert.equal(more.getAttribute("aria-expanded"), "false")
      assert.equal(shelf.getAttribute("aria-current"), "page")
      assert.ok(shelf.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING)
      assert.equal(nav.querySelectorAll("[data-more-place]").length, 1)
      await click(more)
      assert.equal(more.getAttribute("aria-expanded"), "true")
      assert.equal(nav.querySelectorAll('[data-more-place="shelf"]').length, 1)
      assert.equal(nav.querySelectorAll("[data-more-place]").length, 7)
    })
  }
})

test("a face that goes away mid-press never opens Roster afterwards", async () => {
  let held = 0
  await mount(<FaceButton bot={BOTS[0]} others={0} onHold={() => held++} />, async () => {
    await pressDown(document.querySelector("button"))
  })
  await new Promise((done) => setTimeout(done, HOLD_MS + 100))
  assert.equal(held, 0)
})

test("Pin pins a thread while there is room, and refuses only at five", async () => {
  await mount(<ThreadsScreen start="menu" />, async () => {
    await click(button("Pin"))
    assert.ok(!says("Five pins is the most"), "Pin refused with only two pins")
    assert.ok(says("3 of 5"), "the pinned band does not count the new pin")
  })
  await mount(<ThreadsScreen start="pinfull" />, async () => {
    assert.ok(says("Five pins is the most"))
  })
})

test("the week ahead redraws every number for the moment picked, and Now brings back the real ones", async () => {
  await mount(<UsageScreen start="ahead" />, async () => {
    const codex = () => button("Show Codex’s limits")?.textContent ?? ""
    assert.match(codex(), /0%/, "two days on, Codex has nothing left")
    await click(button("Back to now"))
    assert.match(codex(), /17%/, "Now brings back today’s number")
    assert.doesNotMatch(codex(), /0%/, "and leaves the look ahead behind")
  })
})

test("a tank opens its own account, where a provider has two", async () => {
  await mount(at("desktop", <UsageScreen start="logins" />), async () => {
    const opened = () => document.querySelector("[data-account]")?.getAttribute("aria-label")
    assert.equal(opened(), "Codex (work)")
    await click(button("Show Codex (ada)’s limits"))
    assert.equal(opened(), "Codex (ada)")
  })
})

test("a bot out of usage has a row only where a fallback is set, and nothing offers to pick one", async () => {
  await mount(<UsageScreen start="spent" />, async () => {
    const rows = [...document.querySelectorAll('[aria-label="Bots with a fallback"] li')]
    assert.equal(rows.length, 1)
    assert.match(rows[0].textContent ?? "", /^Coder is on its fallback, Claude/)
    assert.equal(rows[0].querySelector("button"), null)
  })
})

test("more than ten accounts show the ten that need a look first, then the rest when asked", async () => {
  await mount(<UsageScreen start="many" />, async () => {
    const tanks = () => document.querySelectorAll("[data-tank]").length
    assert.equal(tanks(), 10)
    await click(
      [...document.querySelectorAll("button")].find((b) => b.textContent === "Show 3 more") ?? null,
    )
    assert.equal(tanks(), 13)
  })
})

test("on a wide screen a tank pressed swaps the one card below, however many there are", async () => {
  for (const start of ["home", "later"] as const)
    await mount(at("desktop", <UsageScreen start={start} />), async () => {
      const open = () =>
        [...document.querySelectorAll("[data-account]")].map((el) => el.getAttribute("aria-label"))
      assert.deepEqual(open(), ["Codex"], "it opens on the account that needs a look first")
      const claude = button("Show Claude’s limits")
      await click(claude)
      assert.deepEqual(open(), ["Claude"])
      assert.equal(claude?.getAttribute("aria-pressed"), "true")
      assert.equal(document.querySelectorAll('button[aria-pressed="true"]').length, 1)
    })
})

test("the menu puts Usage before Settings, after New", async () => {
  await mount(<UsageScreen start="menu" />, async () => {
    const usage = document.querySelector('[aria-label="Usage"][aria-current]')
    assert.equal(
      usage?.previousElementSibling?.getAttribute("aria-label"),
      "New thread or code session",
      "New stands on the left",
    )
    assert.equal(usage?.nextElementSibling?.getAttribute("aria-label"), "Settings")
  })
})

test("a chat's usage card names a fallback only where one is set", async () => {
  await mount(<ChatScreen start="spent" />, async () => {
    await click(document.querySelector('[aria-label^="Usage: Claude"]'))
    assert.ok(says("This chat’s context"), "the ring opened nothing")
    assert.ok(!says("allback"), "a fallback nobody set is offered")
  })
  await mount(<ChatScreen start="switched" />, async () => {
    await click(document.querySelector('[aria-label^="Usage: OpenRouter"]'))
    assert.ok(says("its fallback model until then"))
  })
})

test("the composer reads plus, usage, thinking, and the meter takes a level as it is reached", async () => {
  await mount(<ChatScreen start="thinking" />, async () => {
    const ring = document.querySelector('[aria-label^="Usage: "]')
    const meter = () => document.querySelector('button[aria-label^="Effort"]')
    assert.equal(ring?.nextElementSibling, meter())
    const slider = document.querySelector('[role="slider"][aria-label="Effort"]')
    assert.ok(slider, "the card has no slider")
    const press = (key: string) =>
      act(async () => {
        slider.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
      })
    await press("End")
    assert.equal(meter()?.getAttribute("aria-label"), "Effort: Ultra")
    await press("ArrowRight")
    assert.equal(slider.getAttribute("aria-valuenow"), "7", "it has an end")
    await press("Home")
    assert.equal(meter()?.getAttribute("aria-label"), "Effort: None")
    button("Reset to Medium")?.focus()
    await click(button("Reset to Medium"))
    assert.equal(meter()?.getAttribute("aria-label"), "Effort: Medium")
    assert.equal(document.activeElement, slider, "Reset took the focus with it")
    assert.equal(button("Reset to Medium"), null, "there is nothing to reset")
    assert.ok(slider.isConnected, "the card closed on the first level")
  })
})

test("effort levels are named and never described, in the sheet and in the popup", async () => {
  for (const device of ["phone", "desktop"] as const)
    await mount(at(device, <ChatScreen start="thinking" />), async () => {
      const card = document.querySelector('[role="slider"]')?.closest('[role="dialog"]')
      assert.ok(card, `${device} opened no card`)
      assert.match(card.textContent ?? "", /Effort High/)
      assert.equal(document.activeElement?.getAttribute("role"), "slider", "focus is elsewhere")
      for (const note of Object.values(THINKING_NOTES)) assert.ok(!card.textContent?.includes(note))
    })
})

test("a drag on the effort slider never moves its sheet", async () => {
  await mount(at("phone", <ChatScreen start="thinking" />), async () => {
    const slider = document.querySelector('[role="slider"]')
    assert.ok(slider?.closest("[data-base-ui-swipe-ignore]"), "the sheet takes the drag")
  })
})

test("a composer popup's own button closes it, and opens it again", async () => {
  for (const [start, name] of [
    ["thinking", "Effort"],
    ["usage", "Usage: "],
  ] as const)
    await mount(at("desktop", <ChatScreen start={start} />), async () => {
      const own = () => document.querySelector(`button[aria-label^="${name}"][aria-haspopup]`)
      // A press and the focus it takes come before the click, and a popup closes on either.
      const pressOwn = async () => {
        await act(async () => {
          own()?.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true }))
          ;(own() as HTMLElement | null)?.focus()
          await new Promise((done) => setTimeout(done, 20))
        })
        await click(own())
      }
      await act(() => new Promise((done) => setTimeout(done, 20)))
      assert.equal(own()?.getAttribute("aria-expanded"), "true")
      await pressOwn()
      assert.equal(own()?.getAttribute("aria-expanded"), "false", `${name} stays pressed`)
      await pressOwn()
      assert.equal(own()?.getAttribute("aria-expanded"), "true", `${name} won't open again`)
    })
})

test("a low note goes when dismissed, and the ring stays", async () => {
  await mount(<ChatScreen start="low" />, async () => {
    await click(button("Dismiss"))
    assert.ok(!says("Claude has 12% left"))
    assert.ok(document.querySelector('[aria-label="Usage: Claude, 12% left"]'))
  })
})

test("Delete asks once, and a room asks to disband", async () => {
  await mount(<ThreadsScreen start="menu" />, async () => {
    await click(button("Delete"))
    assert.ok(says("Delete “Car insurance renewal”?") && says("can’t be undone"))
    await click([...document.querySelectorAll('[role="alertdialog"] button')].at(-1) ?? null)
    assert.ok(!says("Delete “Car insurance renewal”?"))
  })
})

test("the empty list's box opens the blank new thread screen", async () => {
  await mount(<ThreadsScreen start="empty" />, async () => {
    const box = document.querySelector('textarea[aria-label^="Start a new thread"]')
    assert.ok(box)
    await click(box)
    assert.ok(
      document.querySelector('textarea[aria-label="Message Hermes"]'),
      "the blank new thread composer draws",
    )
    assert.ok(document.querySelector("[data-start-coin]"), "the blank new thread start draws")
  })
})

test("the pencil beside a bot's name opens the field, and Cancel and Escape close it", async () => {
  const pencil = () => document.querySelector('button[aria-label="Rename Hermes"]')
  const field = () => document.querySelector('input[aria-label="Bot name"]')
  await mount(<ProfileScreen start="top" />, async () => {
    assert.equal(field(), null, "the name is not a field at rest")
    await click(pencil())
    assert.ok(field(), "the pencil opens the field")
    await click(document.querySelector('button[aria-label="Cancel"]'))
    assert.equal(field(), null, "Cancel closes the field")

    await click(pencil())
    assert.ok(field(), "the pencil opens it again")
    await act(async () => {
      field()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    assert.equal(field(), null, "Escape closes the field")
    assert.ok(pencil(), "and the pencil is back")
  })
})

test("the profile's controls each have one owner, and Delete opens its question", async () => {
  await mount(<ProfileScreen start="rename" />, async () => {
    const saves = [...document.querySelectorAll("button")].filter(
      (b) => b.getAttribute("aria-label") === "Save name",
    )
    assert.equal(saves.length, 1, "the rename frame draws one Save, where the pencil was")
    await click(saves[0])
    assert.ok(says("Renamed"))
  })
  await mount(<ProfileScreen start="bottom" />, async () => {
    await click(button("Delete Hermes"))
    assert.ok(says("Delete Hermes?"))
  })
  await mount(<ProfileScreen start="picture" />, async () => {
    const shuffles = [...document.querySelectorAll("button")].filter((b) =>
      b.textContent?.includes("Shuffle"),
    )
    assert.equal(shuffles.length, 1, "the picture sheet draws more than one Shuffle")
  })
})

test("leaving an edited file asks to discard, and Keep editing stays", async () => {
  await mount(<ProfileScreen start="file" />, async () => {
    const box = document.querySelector("textarea")
    assert.ok(box)
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
      set?.call(box, "Bins go out on Monday evenings.")
      box.dispatchEvent(new Event("input", { bubbles: true }))
    })
    const leave = async () =>
      act(async () => {
        box.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
      })
    await leave()
    assert.ok(says("Discard changes?"))
    await click(button("Keep editing"))
    // The question leaves as every sheet does, so it is gone once its motion has played out.
    await playedOut()
    assert.ok(!says("Discard changes?") && !missing("textarea"), "Keep editing closed the file")
    await leave()
    await click(button("Discard"))
    absent("textarea", "Discard left the file open")
  })
})

test("the Code board's prototype draws its composer and opens the new screen on click", async () => {
  await mount(<CodeScreen start="home" />, async () => {
    const box = document.querySelector('textarea[aria-label="Start a code session"]')
    assert.ok(box, "the board draws the composer")
    await click(box)
    assert.ok(
      says("Opens the new code session screen"),
      "clicking the composer opens the new screen",
    )
  })
})

test("answering a prototype question draws a receipt card, not the old answer line", async () => {
  for (const screen of ["chat", "threads"] as const) {
    await mount(
      screen === "chat" ? <ChatScreen start="question" /> : <ThreadsScreen start="waiting" />,
      async () => {
        await click(button("Next"))
        await click(button("Yes, as a draft"))
        const text = document.body.textContent ?? ""
        assert.ok(document.querySelector("[data-asked-card]"), `${screen} draws a receipt card`)
        assert.doesNotMatch(text, /You picked/)
      },
    )
  }
})

test("Learn proposal: an answer leads back to its evidence and guide section", async () => {
  await mount(at("phone", <ResearchScreen start="learn-practice" />), async () => {
    const byText = (words: string) =>
      [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === words) ?? null
    await click(byText("Skip the rest of the sentence"))
    assert.match(document.body.textContent ?? "", /1 of 3 answered · 0 correct/)
    assert.match(document.body.textContent ?? "", /Not quite/)
    await click(byText("View evidence"))
    assert.match(document.body.textContent ?? "", /The Illustrated Transformer/)
    await click(byText("Read Attention"))
    assert.match(
      document.querySelector('[aria-label="Current chapter"]')?.textContent ?? "",
      /Attention/,
    )
    await click(byText("Practice"))
    assert.match(document.body.textContent ?? "", /1 of 3 answered · 0 correct/)
    await click(byText("Try again"))
    assert.match(document.body.textContent ?? "", /0 of 3 answered · 0 correct/)
  })
})

test("Learn proposal: the phone tabs span the width and guide begins with TL;DR", async () => {
  for (const device of ["phone", "tablet", "desktop"] as const) {
    await mount(at(device, <ResearchScreen start="learn-proposal" />), async () => {
      const tabs = document.querySelector('[aria-label="Learning workspace"]')
      assert.ok(tabs)
      assert.equal(tabs.classList.contains("w-full"), device === "phone")
      const items = [...tabs.querySelectorAll('[role="tab"]')]
      assert.equal(items.length, device === "phone" ? 3 : 2)
      assert.ok(items.every((tab) => tab.classList.contains("flex-1") === (device === "phone")))
      assert.ok(items.every((tab) => tab.classList.contains("h-11")))
      assert.ok(button("Key terms")?.classList.contains("min-h-11"))
      const details = document.querySelector('[aria-label="Mission details"]')
      assert.equal(details?.querySelector("h1")?.textContent, "How transformers work")
      assert.doesNotMatch(
        document.querySelector("header")?.textContent ?? "",
        /How transformers work/,
      )
      assert.match(
        details?.textContent ?? "",
        /Learn & understand.*How transformers work.*Understand attention.*Hermes/,
      )
      assert.equal(
        details?.querySelector("h1")?.nextElementSibling?.textContent,
        "Understand attention, layers and where transformers struggle.",
      )
      assert.doesNotMatch(details?.textContent ?? "", /Your learning goal/)
      assert.match(document.body.textContent ?? "", /TL;DR/)
      assert.doesNotMatch(document.body.textContent ?? "", /Start here|Put it into practice/)
      assert.match(document.body.textContent ?? "", /Go deeper/)
      if (device !== "phone") {
        const sidebar = document.querySelector('[aria-label="Sources sidebar"]')?.closest("aside")
        assert.equal(sidebar?.querySelector("h2")?.textContent, "Go deeper")
      }
      assert.equal(
        Boolean(document.querySelector('[aria-label="Sources sidebar"]')),
        device !== "phone",
      )
      await click(button("Practice"))
      assert.equal(
        Boolean(document.querySelector('[aria-label="Sources sidebar"]')),
        device !== "phone",
      )
      if (device === "phone") {
        await click(button("Sources"))
        const ledger = document.querySelector('[aria-label="Evidence ledger"]')
        assert.ok(ledger)
        assert.doesNotMatch(ledger.textContent ?? "", /Open a claim to see the passage behind it/)
        assert.ok(ledger.textContent?.includes("Research further"))
        assert.ok(ledger.querySelector("button")?.textContent?.includes("Research further"))
      }
    })
  }
})

test("shared research segments preserve punctuation and warn when nothing is sourced", async () => {
  for (const references of [false, true]) {
    const opened: string[] = []
    await mount(
      <p data-segments>
        <ResearchSegments
          segs={[
            ["Hello", "c1"],
            [", world.", "missing", ["c2", "c2"]],
            ["Uncited.", "missing"],
          ]}
          claims={{ c1: ["Hello", "s1"], c2: ["World", "s2"] }}
          references={references}
          onClaim={(id) => opened.push(id)}
        />
      </p>,
      async () => {
        const paragraph = document.querySelector("[data-segments]")!
        assert.equal(
          paragraph.textContent,
          references ? "Hello1, world.2 Uncited.No source" : "Hello, world. Uncited.No source",
        )
        assert.ok(
          paragraph.querySelector(".rounded-full.bg-warning\\/16"),
          "both layouts use the warning pill",
        )
        const chips = paragraph.querySelectorAll("button")
        assert.equal(chips.length, references ? 2 : 0)
        if (references) {
          await click(chips[1])
          assert.deepEqual(opened, ["c2"])
        }
      },
    )
  }
})

test("Learn long title story uses the page heading without truncating the navigation bar", async () => {
  for (const device of DEVICES) {
    await mount(at(device, <ResearchScreen start="learn-long-title" />), async () => {
      const title = document.querySelector('[aria-label="Mission details"] h1')
      assert.match(title?.textContent ?? "", /handle the limits of modern language models/)
      assert.ok(title?.classList.contains("wrap-anywhere"))
      assert.doesNotMatch(
        document.querySelector("header")?.textContent ?? "",
        /How transformers use attention/,
      )
    })
  }
})

test("Learn proposal: the mission menu toggles inline references independently of the sources sidebar", async () => {
  for (const device of ["phone", "desktop"] as const) {
    await mount(at(device, <ResearchScreen start="learn-proposal" />), async () => {
      assert.equal(document.querySelector('[aria-label="Claim 5"]'), null)
      await click(button("Mission options"))
      const toggle = document.querySelector('[role="menuitemcheckbox"]')
      assert.equal(toggle?.getAttribute("aria-checked"), "false")
      assert.equal(toggle?.textContent?.trim(), "Show references")
      await click(toggle)
      assert.ok(document.querySelector('[aria-label="Claim 5"]'))
      await click(button("Mission options"))
      const again = document.querySelector('[role="menuitemcheckbox"]')
      assert.equal(again?.getAttribute("aria-checked"), "true")
      await click(again)
      assert.equal(document.querySelector('[aria-label="Claim 5"]'), null)
    })
  }
})

test("the saved Research preference also controls Compare and Verify mission references", async () => {
  forgetResearchReferences()
  try {
    for (const kind of ["compare", "verify"] as const) {
      await mount(at("phone", <ResearchScreen start={kind} />), async () => {
        assert.equal(document.querySelector('button[aria-label^="Claim "]'), null)
        await act(async () => setResearchReferences(true))
        assert.ok(document.querySelector('button[aria-label^="Claim "]'))
        await act(async () => setResearchReferences(false))
        assert.equal(document.querySelector('button[aria-label^="Claim "]'), null)
      })
    }
  } finally {
    forgetResearchReferences()
  }
})

test("Learn practice retains answers while a version is pending, then clears them on delivery", async () => {
  function HostDelivery() {
    const [stage, setStage] = useState(0)
    return (
      <>
        <button onClick={() => setStage((old) => old + 1)}>Advance test host</button>
        <LearnWorkspace
          content={CONTENT.r1!}
          missionId="test"
          initialMode="Practice"
          made={["Guide", "Quiz"]}
          pending={stage === 1 ? "Reading for your questions." : undefined}
          revision={stage < 2 ? 1 : 2}
          onMake={() => {}}
          onClaim={() => {}}
        />
      </>
    )
  }
  await mount(at("phone", <HostDelivery />), async () => {
    await click(button("Skip the rest of the sentence"))
    assert.match(document.body.textContent ?? "", /1 of 3 answered/)
    await click(button("Advance test host"))
    assert.match(document.body.textContent ?? "", /1 of 3 answered/)
    await click(button("Advance test host"))
    assert.match(document.body.textContent ?? "", /0 of 3 answered/)
  })
})

test("Compare proposal reweights existing scores, keeps original verdict, opens evidence and resets", async () => {
  for (const device of ["phone", "desktop"] as const) {
    await mount(at(device, <ResearchScreen start="compare-proposal" />), async () => {
      const tabs = document.querySelector('[aria-label="Comparison workspace"]')
      assert.equal(tabs?.querySelectorAll('[role="tab"]').length, device === "phone" ? 3 : 2)
      assert.equal(tabs?.classList.contains("w-full"), device === "phone")
      assert.match(document.body.textContent ?? "", /Research recommendation.*Postgres/)
      assert.equal(document.querySelector('[aria-label="Claim 3"]'), null)
      await click(button("Mission options"))
      const toggle = document.querySelector('[role="menuitemcheckbox"]')
      assert.equal(toggle?.getAttribute("aria-checked"), "false")
      await click(toggle)
      assert.ok(document.querySelector('button[aria-label^="Claim "]'))
      assert.doesNotMatch(document.body.textContent ?? "", /Adjust priorities/)
      await click(button("Scorecard"))
      const criteria = document.querySelector('[aria-label="Criteria and scores"]')
      assert.equal(criteria?.firstElementChild?.textContent, "Criteria and scores")
      const byLabel = (label: string) => document.querySelector(`button[aria-label="${label}"]`)
      await click(byLabel("Increase Works offline importance"))
      await click(byLabel("Decrease Effort to run importance"))
      await click(byLabel("Decrease Effort to run importance"))
      await click(byLabel("Decrease Fits your stack importance"))
      assert.match(
        document.body.textContent ?? "",
        /What-if ranking · original research unchangedSQLite \+ sync/,
      )
      assert.equal(criteria?.firstElementChild?.textContent, "Criteria and scores")
      await click(byLabel("SQLite + sync, Works offline: 9 of 10"))
      assert.match(document.body.textContent ?? "", /The phone holds the main copy/)
      assert.ok(document.querySelector('[role="dialog"] button[aria-label^="Claim "]'))
      await click(button("Keeping the main copy on the device lets an app work fully offline."))
      assert.match(document.body.textContent ?? "", /Local-first software/)
      await click(byLabel("Close"))
      await click(button("Decision"))
      assert.match(document.body.textContent ?? "", /Research recommendation.*Postgres/)
      assert.match(
        document.body.textContent ?? "",
        /What-if ranking · original research unchangedSQLite \+ sync/,
      )
      await click(button("Reset"))
      assert.doesNotMatch(document.body.textContent ?? "", /What-if ranking/)
      if (device === "phone") await click(button("Sources"))
      assert.ok(document.querySelector('[aria-label="Comparison sources"]'))
    })
  }
})

test("Compare workspace shows exclusions, missing scores and all-out states without inventing a winner", async () => {
  const content = CONTENT.r2!
  const memo = structuredClone(content.memo!)
  const opened: string[] = []
  memo.out = [{ option: 2, row: 0, claim: "c2" }]
  memo.rows[0]!.cells[0]!.score = null
  await mount(
    at(
      "phone",
      <CompareWorkspace memo={memo} content={content} onClaim={(id) => opened.push(id)} />,
    ),
    async () => {
      assert.match(document.body.textContent ?? "", /Ruled out/)
      await click(button("View evidence"))
      assert.deepEqual(opened, ["c2"])
      await click(button("Scorecard"))
      await click(document.querySelector('button[aria-label="Decrease Cost importance"]'))
      assert.match(document.body.textContent ?? "", /Not enough scores to rank/)
    },
  )
  const allOut = {
    ...memo,
    best: -1,
    close: -1,
    out: memo.opts.map((_, option) => ({ option, row: 0, claim: "c2" })),
  }
  await mount(
    at("desktop", <CompareWorkspace memo={allOut} content={content} onClaim={() => {}} />),
    async () => {
      assert.match(document.body.textContent ?? "", /Every option is ruled out/)
      await click(button("Scorecard"))
      await click(document.querySelector('button[aria-label="Decrease Cost importance"]'))
      assert.match(document.body.textContent ?? "", /Every option is ruled out/)
    },
  )
})

test("Verify verdict keeps host counts, opens a part's evidence and preserves unchecked leads", async () => {
  for (const device of DEVICES) {
    forgetResearchReferences()
    await mount(at(device, <ResearchScreen start="verify" />), async () => {
      const tabs = document.querySelector('[aria-label="Verification workspace"]')
      assert.equal(tabs?.querySelectorAll('[role="tab"]').length, device === "phone" ? 3 : 2)
      assert.equal(tabs?.classList.contains("w-full"), device === "phone")
      assert.match(document.body.textContent ?? "", /Partly supported/)
      assert.match(document.body.textContent ?? "", /2 independent sources counted/)
      assert.match(document.body.textContent ?? "", /1 unchecked lead/)
      const header = document.querySelector("[data-verify-verdict-header]")
      assert.equal(header?.firstElementChild?.textContent, "TL;DR · Verdict")
      assert.equal(header?.lastElementChild?.textContent, "Partly supported")
      assert.ok(header?.lastElementChild?.classList.contains("text-xs"))
      const rows = [...document.querySelectorAll("[data-verify-part-meta]")]
      assert.equal(rows.length, 3)
      assert.equal(rows[2]?.firstElementChild?.textContent, "Thin evidence")
      assert.match(
        rows[2]?.lastElementChild?.textContent ?? "",
        /0 for 1 against independent sources/,
      )
      assert.doesNotMatch(rows[2]?.textContent ?? "", /Leans/)
      assert.equal(document.querySelector('button[aria-label^="Claim "]'), null)
      await click(button("Mission options"))
      const toggle = document.querySelector('[role="menuitemcheckbox"]')
      assert.equal(toggle?.getAttribute("aria-checked"), "false")
      await click(toggle)
      assert.ok(document.querySelector('[aria-label="Claim 2"]'))
      const part = [...document.querySelectorAll("button")].find(
        (b) => b.textContent?.includes("LCD screens.") && b.textContent.includes("Thin evidence"),
      )
      await click(part ?? null)
      assert.equal(button("Part 3")?.getAttribute("aria-pressed"), "true")
      const supports = document.querySelector('[aria-label="Supports"]')
      assert.match(supports?.textContent ?? "", /No checked evidence counted in support/)
      assert.match(
        document.querySelector('[aria-label="Refutes"]')?.textContent ?? "",
        /LCD screens light every pixel/,
      )
      const other = document.querySelector('[aria-label="Other findings"]')
      assert.match(other?.textContent ?? "", /Not checked/)
      const lead = [...(other?.querySelectorAll("button") ?? [])].find((b) =>
        b.textContent?.includes("A phone owner"),
      )
      await click(lead ?? null)
      assert.match(document.body.textContent ?? "", /Not counted toward the verdict/)
      assert.match(document.body.textContent ?? "", /couldn’t be read again/)
      await click(document.querySelector('[aria-label="Close"]'))
      await click(button("All parts"))
      assert.match(
        document.querySelector('[aria-label="Supports"]')?.textContent ?? "",
        /2 findings/,
      )
      await click(button("Verdict"))
      const search = document.querySelector('[aria-label="Search trail"]')
      assert.ok(search?.textContent?.includes("Search against the claim"))
      assert.ok(search?.textContent?.includes("LCD display dark mode power consumption"))
      assert.match(search?.textContent ?? "", /Source preference: Reputable only/)
      assert.doesNotMatch(search?.textContent ?? "", /Researcher marked|Two separate search lanes/)
      if (device === "phone") await click(button("Sources"))
      assert.ok(document.querySelector('[aria-label="Verification sources"]'))
      assert.match(
        document.querySelector('[aria-label="Versions"]')?.textContent ?? "",
        /First version/,
      )
    })
  }
})

test("Verify cannot tell when only unchecked leads exist, without treating no evidence as refutation", async () => {
  await mount(at("phone", <ResearchScreen start="verify-unchecked" />), async () => {
    assert.match(document.body.textContent ?? "", /Can’t tell/)
    assert.match(document.body.textContent ?? "", /0 independent sources counted/)
    assert.match(document.body.textContent ?? "", /none of it could be checked/)
    await click(button("Evidence"))
    assert.match(document.querySelector('[aria-label="Supports"]')?.textContent ?? "", /0 findings/)
    assert.match(document.querySelector('[aria-label="Refutes"]')?.textContent ?? "", /0 findings/)
    assert.match(
      document.querySelector('[aria-label="Other findings"]')?.textContent ?? "",
      /Not counted toward the verdict/,
    )
  })
})

test("a Verify board mission without a stored verdict has no verdict tag", () => {
  const template = MISSIONS.find((m) => m.kind === "verify")!
  assert.equal(contentOf({ ...template, id: "new-verify" }, "Hermes").verdict, undefined)
})

test("the canonical Literature review story opens the delivered Findings workspace", async () => {
  for (const device of DEVICES) {
    await mount(at(device, <ResearchScreen start="review" />), async () => {
      const tabs = document.querySelectorAll('[aria-label="Literature review workspace"]')
      assert.equal(tabs.length, 1)
      assert.equal(
        tabs[0]?.querySelector('[role="tab"][aria-selected="true"]')?.textContent,
        "Findings",
      )
      assert.match(document.body.textContent ?? "", /TL;DR/)
      await click(button("Papers"))
      assert.equal(
        tabs[0]?.querySelector('[role="tab"][aria-selected="true"]')?.textContent,
        "Papers",
      )
    })
  }
})

test("Review method keeps reading depth and versions without repeating screening totals", async () => {
  for (const device of DEVICES) {
    await mount(at(device, <ResearchScreen start="review-method" />), async () => {
      const tabs = document.querySelector('[aria-label="Literature review workspace"]')
      assert.equal(tabs?.querySelectorAll('[role="tab"]').length, 3)
      assert.equal(tabs?.classList.contains("w-full"), device === "phone")
      const headings = [...document.querySelectorAll("h2")].map((h) => h.textContent)
      assert.equal(headings.filter((h) => h === "Reading depth").length, 1)
      assert.equal(headings.filter((h) => h === "Evidence base").length, 0)
      assert.ok(headings.includes("Screening"))
      assert.ok(headings.includes("Versions"))
      assert.ok(headings.includes("References"))
    })
  }
})

test("shared research sources preserve claim counts, checked status, callbacks and versions", async () => {
  const content = structuredClone(CONTENT.r3!)
  const sourceId = Object.keys(content.src)[0]!
  const selectedClaim = Object.entries(content.cl).find(([, claim]) => claim[1] === sourceId)!
  content.src[sourceId]!.url = "https://example.invalid/source"
  selectedClaim[1][3] = true
  const opened: string[] = []
  for (const [label, noun] of [
    ["Comparison sources", "claim"],
    ["Verification sources", "finding"],
    ["Visit sources", "claim"],
  ] as const) {
    await mount(
      at(
        "phone",
        <>
          <ResearchSources
            content={content}
            label={label}
            noun={noun}
            onClaim={(id) => opened.push(id)}
            onSource={(id) => opened.push(id)}
          />
          <ResearchVersions versions={[["First version", "Today"]]} />
        </>,
      ),
      async () => {
        const ledger = document.querySelector('[aria-label="' + label + '"]')!
        const summary = ledger.querySelector("summary")!
        assert.match(summary.textContent ?? "", new RegExp(noun))
        await click(summary)
        assert.match(ledger.textContent ?? "", /Not checked/)
        await click(button("Open source"))
        const claimButton = [...ledger.querySelectorAll("button")].find((b) =>
          b.textContent?.includes(selectedClaim[1][0]),
        )
        await click(claimButton ?? null)
        assert.deepEqual(opened.slice(-2), [sourceId, selectedClaim[0]])
        assert.match(
          document.querySelector('[aria-label="Versions"]')?.textContent ?? "",
          /First version/,
        )
      },
    )
  }
})

test("a call stays up when browsing and ends only the call", async () => {
  const previous = Object.getOwnPropertyDescriptor(window, "innerWidth")
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 })
  try {
    await mount(at("phone", <ContinuousTalkPreview start="listening" />), async () => {
      const control = (label: string) => {
        const match = document.querySelector<HTMLElement>(
          `[data-talk-preview] [aria-label="${label}"]`,
        )
        assert.ok(match, label)
        return match
      }
      assert.ok(document.querySelector("[data-talk-preview] > div[inert]"))
      await click(control("Mute microphone"))
      assert.ok(says("Microphone muted"))
      await click(control("Unmute microphone"))
      assert.ok(says("Listening"))
      await click(control("Show transcript"))
      assert.ok(says("While that runs, research local LLMs."))
      await click(control("Back to call"))
      assert.ok(
        !document.querySelector('[aria-label="Float call"], [aria-label="Fullscreen call"]'),
      )
      await click(control("Minimize call"))
      assert.ok(document.querySelector("[data-talk-compact]"))
      assert.ok(!document.querySelector("[data-talk-preview] > div[inert]"))
      await click(control("Expand call"))
      assert.ok(document.querySelector("[data-talk-panel]"))
      const work = [...document.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("3 sessions working"),
      )
      assert.ok(work)
      await click(work)
      const research = [...document.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Running LLMs on a home server"),
      )
      assert.ok(research)
      await click(research)
      assert.ok(document.querySelector("[data-talk-compact]"))
      await click(control("End call"))
      assert.ok(!document.querySelector("[data-talk-panel], [data-talk-compact]"))
    })
  } finally {
    if (previous) Object.defineProperty(window, "innerWidth", previous)
  }
})
test("a call shows the latest line and stops the bot from its face", async () => {
  await mount(at("phone", <ContinuousTalkPreview start="speaking" />), async () => {
    const panel = document.querySelector("[data-talk-panel]")!
    assert.ok(!panel.querySelector('[aria-label="Toggle captions"]'))
    assert.match(
      panel.querySelector("[data-talk-caption]")?.textContent ?? "",
      /writing the Atoms stories/,
    )
    const stop = panel.querySelector<HTMLElement>('[aria-label="Stop Hermes"]')
    assert.ok(stop)
    await click(stop)
    assert.ok(says("Listening"))
    assert.ok(!document.querySelector('[data-talk-panel] [aria-label="Stop Hermes"]'))
  })
})
test("a call's Speaker is on out loud and off at the ear", async () => {
  await mount(at("phone", <ContinuousTalkPreview start="earpiece" />), async () => {
    const speaker = () =>
      document.querySelector<HTMLElement>('[data-talk-panel] [aria-label="Speaker"]')!
    assert.equal(speaker().getAttribute("aria-pressed"), "false")
    await click(speaker())
    assert.equal(speaker().getAttribute("aria-pressed"), "true")
  })
})
test("a call has exactly two width-appropriate presentations", async () => {
  const previous = Object.getOwnPropertyDescriptor(window, "innerWidth")
  try {
    for (const width of [360, 390, 768, 1024, 1280, 1536]) {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: width })
      await mount(at(deviceFor(width), <ContinuousTalkPreview start="listening" />), async () => {
        const mode = width < 768 ? "fullscreen" : "medium"
        assert.equal(
          document.querySelector("[data-talk-panel]")?.getAttribute("data-talk-panel"),
          mode,
        )
        assert.ok(
          !document.querySelector('[aria-label="Float call"], [aria-label="Fullscreen call"]'),
        )
        await click(document.querySelector('[data-talk-panel] [aria-label="Minimize call"]'))
        assert.ok(document.querySelector("[data-talk-compact]"))
        await click(document.querySelector('[data-talk-compact] [aria-label="Expand call"]'))
        assert.equal(
          document.querySelector("[data-talk-panel]")?.getAttribute("data-talk-panel"),
          mode,
        )
      })
    }
  } finally {
    if (previous) Object.defineProperty(window, "innerWidth", previous)
  }
})

const type = async (field: Element | null | undefined, value: string) => {
  assert.ok(field, "the field is there")
  const proto = field.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!.call(field, value)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
}
const choose = async (label: string, value: string) => {
  const select = document.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`)
  assert.ok(select, label)
  await act(async () => {
    select.value = value
    select.dispatchEvent(new Event("change", { bubbles: true }))
  })
}
const starting = (words: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith(words))!
const turnedOn = () => document.querySelector('[aria-label="Turned on"]') as HTMLElement

test("Automations: a new step goes where its + stands, says what it needs, and holds Try it back", async () => {
  await mount(at("desktop", <AutomationsScreen start="blank" />), async () => {
    const tryIt = () => button("Try it") as HTMLButtonElement
    assert.ok(tryIt().disabled, "nothing to try yet")
    await click(button("Add a step after this"))
    await click(starting("Run code"))
    await click(button("Close"))
    assert.ok(says("Needs code"))
    assert.ok(says("1 step isn’t finished"))
    assert.ok(tryIt().disabled, "a step that needs something holds it back")
  })
})

test("Automations: a tool is found by name, and its form names what is missing", async () => {
  await mount(at("desktop", <AutomationsScreen start="blank" />), async () => {
    await click(button("Add a step after this"))
    await click(starting("Use a tool"))
    await type(document.querySelector('[aria-label="Search tools"]'), "create")
    assert.ok(!says("list_issues"), "the search leaves only what matches")
    await click(starting("create_issue"))
    assert.ok(says("Needs repo"))
    await type(document.querySelector('[aria-label="repo"]'), "gotsfather/hermesgots")
    assert.ok(says("Needs title"))
    await type(document.querySelector('[aria-label="title"]'), "Flaky test")
    assert.ok(!says("Needs title"))
    assert.ok(!says("1 step isn’t finished"))
  })
})

test("Automations: an input takes an earlier step's result, with a field of it", async () => {
  await mount(at("desktop", <AutomationsScreen start="step" />), async () => {
    assert.ok(!document.querySelector('[aria-label="repo, field"]'))
    await click(button("Close"))
    await click(starting("Count the answers"))
    await choose("answers, from", "step:list")
    assert.ok(document.querySelector('[aria-label="answers, field"]'))
  })
})

test("Automations: turning on says what it allows, and Try it on one that is off asks first", async () => {
  await mount(at("phone", <AutomationsScreen start="allow" />), async () => {
    await click(button("Keep off"))
    await click(starting("Try it"))
    assert.ok(says("With nobody asked"))
    assert.ok(says("Every tool on github"))
    assert.ok(says("terminal"))
    await click(button("Turn on and try"))
    assert.ok(says("Running"))
    assert.ok(button("Stop"))
  })
  await mount(at("desktop", <AutomationsScreen start="allow" />), async () => {
    await click(button("Keep off"))
    await click(turnedOn())
    assert.equal(turnedOn().getAttribute("aria-checked"), "false", "not before it is said")
    await click(button("Turn on"))
    assert.equal(turnedOn().getAttribute("aria-checked"), "true")
  })
})

test("Automations: a server that isn't read loads its tools when asked", async () => {
  await mount(at("phone", <AutomationsScreen start="tools" />), async () => {
    assert.ok(says("Tools not read yet"))
    await click(button("Load tools from linear"))
    assert.ok(says("create_ticket"))
    assert.ok(!says("Tools not read yet"))
  })
})

test("Automations: a server's tools show as loading until they are read", async () => {
  let answer = () => {}
  const asked: string[] = []
  const load = (bot: string, server: string) => {
    asked.push(`${bot}/${server}`)
    return new Promise<void>((done) => (answer = done))
  }
  await mount(
    at(
      "phone",
      <ToolPicker tools={CATALOGUE} onPick={() => {}} onLoadTools={load} onClose={() => {}} />,
    ),
    async () => {
      const read = () => button("Load tools from linear") as HTMLButtonElement
      await click(read())
      assert.deepEqual(asked, ["coder/linear"])
      assert.ok(read().disabled)
      assert.ok(says("Loading tools…"))
      await act(async () => answer())
      assert.ok(!says("Loading tools…"))
    },
  )
})

test("Automations: a step's result is shown as text, never as markup", async () => {
  const words = '<img src="x" onerror="alert(1)">'
  const run = { ...RUNS.done, steps: [{ ...RUNS.done.steps[0], result: words }] }
  await mount(
    at(
      "phone",
      <AutomationView
        automation={TRIAGE}
        bot={BOTS[0]}
        bots={BOTS}
        tools={CATALOGUE}
        run={run}
        runs={[]}
        actions={IDLE}
        onLoadTools={async () => {}}
        opens={{ picked: "list" }}
      />,
    ),
    async () => {
      assert.ok(says(words))
      assert.ok(!document.querySelector("img[src='x']"))
    },
  )
})

test("Automations: a failed run stops at its step, and Back leaves the run for the steps", async () => {
  await mount(at("phone", <AutomationsScreen start="failed" />), async () => {
    assert.ok(says("HTTP 404: Not Found"))
    await click(button("Back to Triage new issues"))
    assert.ok(button("Try it"))
  })
})

test("Automations: a way out points at another step, and one left out is still shown", async () => {
  await mount(at("phone", <AutomationsScreen start="if" />), async () => {
    await choose("After Yes, go to", "")
    assert.ok(says("Nothing leads here yet"))
  })
})

const climbing = () => document.querySelector("h2[tabindex]")?.textContent ?? ""

test("Leaderboard invitation: looking joins nothing until Join is pressed", async () => {
  for (const device of DEVICES)
    await mount(at(device, <LeaderboardInviteScreen />), async () => {
      await click(button("Take a look"))
      await click(button("See who’s on it"))
      await click(button("Take your place"))
      assert.ok(says("Your GitHub username"), "the name that goes public is the sign-in's own kind")
      assert.ok(document.querySelector('[aria-label="Never shared"]'))
      assert.ok(!says("You’re in"))
      await click(button("Join"))
      assert.ok(says("You’re in"))
      await click(button("Done"))
      assert.equal(button("Take a look"), null, "the card is gone once the reader has joined")
    })
})

test("Leaderboard invitation: the board is climbed by button and by key, and stops at its ends", async () => {
  await mount(at("phone", <LeaderboardInviteScreen start="board" />), async () => {
    const people = BOARD.week.people.map((p) => p.login)
    const last = people.length - 1
    assert.ok(climbing().includes(people[last]), "it starts at the last row")
    await click(button("No one further"))
    assert.ok(climbing().includes(people[last]))
    await click(button(`Up to number ${last}`))
    assert.ok(climbing().includes(people[last - 1]))
    const press = (key: string) =>
      act(async () => {
        document
          .querySelector("h2[tabindex]")!
          .dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
      })
    for (let i = 0; i < people.length + 2; i += 1) await press("ArrowRight")
    assert.ok(climbing().includes(people[0]), "it stops at the leader")
    await press("ArrowLeft")
    assert.ok(climbing().includes(people[1]))
  })
})

test("Leaderboard invitation: a change of period keeps the person the bot is on", async () => {
  await mount(at("phone", <LeaderboardInviteScreen start="board" />), async () => {
    const was = BOARD.week.people.at(-1)!.login
    await click(button("30 days"))
    const rank = BOARD.month.people.findIndex((p) => p.login === was) + 1
    assert.equal(climbing(), `Number ${rank}: ${was}`)
  })
})

test("Leaderboard invitation: Not now puts the card away", async () => {
  await mount(at("phone", <LeaderboardInviteScreen />), async () => {
    await click(button("Not now"))
    assert.equal(button("Take a look"), null)
    assert.ok(says("You can join later in Settings › Community"))
  })
})

const boardScale = () =>
  document
    .querySelector('[aria-label="Token chart"]')
    ?.textContent?.match(/Scale: 0–[\d.]+[KMB]?/)?.[0]

test("Community leaderboard: with others on it, the scale fits each period", async () => {
  await mount(at("phone", <CommunityBoardPreview />), async () => {
    const weeklyScale = boardScale()
    assert.ok(weeklyScale)
    await click(button("30 days"))
    assert.notEqual(boardScale(), weeklyScale)
  })
})

test("Community leaderboard: periods and list share selection without inventing solo ranks", async () => {
  await mount(at("phone", <CommunityBoardPreview start="solo" />), async () => {
    assert.equal(document.querySelectorAll("[data-login]").length, 1)
    assert.ok(!says("Rank 1"))
    const details = () => document.querySelector('[aria-label="Model breakdown"]')?.textContent
    const before = details()
    const weeklyScale = boardScale()
    assert.ok(weeklyScale)
    const weekly = BOARD.week.people.find(({ login }) => login === "marlowe")!
    const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })
    assert.ok(before?.includes(compact.format(weekly.parts.reduce((sum, n) => sum + n, 0))))
    await click(button("30 days"))
    assert.notEqual(details(), before)
    assert.equal(boardScale(), weeklyScale, "alone, a tower's height compares across periods")
    await click(button("List"))
    assert.equal(document.querySelectorAll('ol[aria-label="Token totals"] li').length, 1)
  })
})

test("Community leaderboard: browse from You, return, and keep pending unranked", async () => {
  const name = () => document.querySelector('[aria-label="Model breakdown"] h2')?.textContent
  await mount(at("phone", <CommunityBoardPreview />), async () => {
    assert.equal(name(), "You")
    await click(button("kestrel"))
    assert.equal(name(), "kestrel")
    await click(button("List"))
    assert.equal(name(), "kestrel")
    await click(button("Back to me"))
    assert.equal(name(), "You")
  })
  await mount(at("phone", <CommunityBoardPreview start="pending" />), async () => {
    assert.ok(says("Awaiting your first report"))
    assert.equal(document.querySelector('[data-login="marlowe"]'), null)
    assert.equal(button("Back to me"), null)
  })
})

test("Community leaderboard: a long board draws seven towers and lists everyone", async () => {
  await mount(at("phone", <CommunityBoardPreview start="crowd" />), async () => {
    const towers = () => document.querySelectorAll("[data-login]").length
    assert.equal(towers(), 7)
    await click(button("List"))
    const rows = [...document.querySelectorAll('ol[aria-label="Token totals"] button')]
    assert.equal(rows.length, 50)
    await click(rows[49])
    await click(button("Towers"))
    assert.equal(towers(), 7, "the towers follow the person picked in the list")
    assert.ok(says("Rank 50 of 50"))
  })
})

test("Community leaderboard: a lone tower turns with a sideways scroll, and not an upright one", async () => {
  await mount(at("phone", <CommunityBoardPreview start="solo" />), async () => {
    const turned = () =>
      Number(
        /rotateY\((-?[\d.]+)/.exec(
          document.querySelector<HTMLElement>("[data-login]")?.style.transform ?? "",
        )?.[1],
      )
    const scroll = async (deltaX: number, deltaY: number) => {
      const event = Object.assign(new Event("wheel", { bubbles: true, cancelable: true }), {
        deltaX,
        deltaY,
      })
      await act(async () => {
        document.querySelector(".climb-view")!.dispatchEvent(event)
        await new Promise((done) => setTimeout(done, 1500))
      })
      return event.defaultPrevented
    }
    assert.equal(button("Rotate tower"), null)
    assert.equal(await scroll(0, 80), false, "the page keeps its own scroll")
    const before = turned()
    assert.equal(await scroll(100, 4), true)
    assert.ok(Math.abs(turned() - before) > 30, `it turned from ${before} to ${turned()}`)
  })
})
