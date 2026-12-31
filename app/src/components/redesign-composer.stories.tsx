import type { Meta, StoryObj } from "@storybook/react-vite"
import {
  AudioLinesIcon,
  BookmarkIcon,
  BookOpenTextIcon,
  BotIcon,
  CalendarDaysIcon,
  FileIcon,
  FolderIcon,
  LayoutGridIcon,
  MessageSquareIcon,
  MicIcon,
  PanelTopIcon,
  PlusIcon,
  ScaleIcon,
  SearchIcon,
  ServerIcon,
  SparklesIcon,
  SquareIcon,
  UploadIcon,
  XIcon,
} from "lucide-react"
import { useState, type ReactNode } from "react"

import { BOTS, botById } from "./bots"
import { landDictation, oldWordsOf, planDictation } from "@/chat-next/composer-dictation"
import { ChangeBox } from "./canvas-parts"
import { CoinFace } from "./coin-face"
import { COMPOSER_SINGLE_ROW, Composer, EdgeNote, MadeChip, SendChoice } from "./composer"
import { EffortPicker } from "./thinking-meter"
import { ThinkingMeter } from "./thinking-meter"
import { ThinkingSlider } from "./thinking-slider"
import { THINKING_LEVELS, type Thinking as ThinkingLevel } from "@/lib/thinking-level"
import { HubScope } from "./hub-scope"
import { LocalVoiceBar } from "./local-voice-bar"
import { ModeBadge } from "./mode-badge"
import { ModelPill } from "./model-picker"
import { AskBox, PillButton } from "./page-frame"
import { PickMenu } from "./pick-menu"
import { ProviderMark } from "./provider-marks"
import { Responsive } from "./responsive"
import { StartBox, StartButton, StartSend, type StartChoice } from "./start-box"
import { VoiceBar, type VoiceState } from "./voice-bar"

const STORY_NOW = Date.now()

const meta = {
  title: "Redesign/Molecules/Composer and places",
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <Responsive className="flex min-h-[560px] flex-col justify-end pb-4">
        <HubScope bot={BOTS[0]} className="flex w-full max-w-[420px] flex-col gap-4">
          <Story />
        </HubScope>
      </Responsive>
    ),
  ],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** A place's main screen on a phone: its box rests as one roomy row, + only where the full box has one, the field and the full box's end control, and the field opens the place's start page with the words focused. */
export const CompactPhone: Story = {
  render: () => <CompactPhoneDemo />,
}
function CompactPhoneDemo() {
  const [open, setOpen] = useState(false)
  const [words, setWords] = useState("")
  return open ? (
    <>
      <StartBox
        choices={[
          { id: "quick", label: "Quick", icon: SearchIcon },
          { id: "deep", label: "Deep", icon: BookOpenTextIcon },
        ]}
        value="quick"
        text={words}
        onText={setWords}
        placeholder="What should Hermes look into?"
        after={(typed) => <StartSend label="Start research" typed={typed} />}
      />
      <button className="min-h-11 rounded-full border border-border" onClick={() => setOpen(false)}>
        Back
      </button>
    </>
  ) : (
    <StartBox
      choices={[
        { id: "quick", label: "Quick", icon: SearchIcon },
        { id: "deep", label: "Deep", icon: BookOpenTextIcon },
      ]}
      value="quick"
      text={words}
      placeholder="What should Hermes look into?"
      launcher={{ label: "Open Research composer", onOpen: () => setOpen(true) }}
      after={(typed) => <StartSend label="Start research" typed={typed} />}
    />
  )
}

/** The row as a way in: + (where the full box has one), the field and the end control, here a ready mic while Send is muted. Each press says what it was for, and the full box does it once the page is open: the field focuses the words, + opens the + menu, the mic starts talking. */
export const CompactPhoneIntents: Story = {
  render: () => <CompactPhoneIntentsDemo />,
}
function CompactPhoneIntentsDemo() {
  const [opened, setOpened] = useState<string>()
  const [words, setWords] = useState("")
  const plus = (
    <button
      type="button"
      aria-label="Add to your message"
      className="inline-flex size-11 items-center justify-center rounded-full text-muted-foreground"
    >
      <PlusIcon className="size-5" />
    </button>
  )
  const box = (launcher?: { label: string; onOpen: (intent?: string) => void }) => (
    <StartBox
      value="page"
      text={words}
      onText={setWords}
      placeholder="Describe a page or a widget"
      before={plus}
      onTalk={() => setOpened("talking")}
      launcher={launcher}
      after={(typed) => <StartSend label="Send" typed={typed} />}
    />
  )
  return opened ? (
    <>
      <p className="text-sm text-muted-foreground">The full box opened for: {opened}</p>
      {box()}
      <button
        className="min-h-11 rounded-full border border-border"
        onClick={() => setOpened(undefined)}
      >
        Back
      </button>
    </>
  ) : (
    box({ label: "Open Canvas composer", onOpen: (intent = "focus") => setOpened(intent) })
  )
}

/** Two-row Chat composer: message on top, + and effort meter on bottom-left, mic and Send on bottom-right. Tap the mic to test the in-box voice switch. */
export const Empty: Story = {
  render: () => <ChatInteractiveDemo />,
}
/** Main chat with Calls enabled: the waveform opens a live conversation, while the mic remains dictation. */
export const ContinuousTalk: Story = {
  name: "Call",
  render: () => <Composer botName="Hermes" value="" onContinuousTalk={() => undefined} />,
}
/** The chip on the box's edge counts the files this chat has made (distinct from staged attachments inside the box). */
export const ChatFiles: Story = {
  render: () => <ChatInteractiveDemo edge={<MadeChip label="2 files" />} />,
}
/** A message's files stand as the topmost row inside the box, above the words, and stay put while dictating. */
export const Staged: Story = {
  render: () => <StagedDemo />,
}
/** While the bot works the right button is Stop, and typing shows Next / Right now on the edge. */
export const Busy: Story = {
  render: () => <BusyDemo />,
}
export const Offline: Story = {
  render: () => (
    <Composer botName="Hermes" value="" edge={<EdgeNote>Hermes is offline</EdgeNote>} />
  ),
}
/** With Developer's Model selector switch on, the model pill stands beside + in the controls row in place of the effort meter, with its provider mark and no score. */
export const ModelSelector: Story = {
  render: () => (
    <Composer
      botName="Hermes"
      value=""
      tools={
        <ModelPill
          model="deepseek-v3.2"
          provider="deepseek"
          providerName="DeepSeek"
          open={false}
          onClick={() => undefined}
        />
      }
    />
  ),
}
/** A mic the host can't hear says why in a note on the box's edge, in the host's own words. */
export const MicOff: Story = {
  render: () => (
    <Composer
      botName="Hermes"
      value=""
      micOff
      edge={<EdgeNote>Hermes’s host can’t turn speech into words yet.</EdgeNote>}
    />
  ),
}

/** A coding session's box: the mode badge sits on its + button, with the effort meter beside it. */
export const WithMode: Story = {
  render: () => <ToolDemo start="" />,
}
/** Multiline words grow inside the top row up to eight lines, keeping the bottom controls anchored. */
export const Wrapped: Story = {
  render: () => (
    <ToolDemo start="Check the failing tests on the sync branch and fix what they show." />
  ),
}
/** How hard it thinks: the effort meter beside + in the box, and the slider it opens. */
export const Thinking: Story = {
  render: () => <ThinkingDemo />,
}
/** Matched `/` skills and `@` references wear the bot's accent in the words; the menu stays plain. */
export const Skills: Story = {
  render: () => <SkillsDemo />,
}

/** Hosted speech-to-text inside the same two-row box: tap the mic or switch states to check there is zero height jump. */
export const VoiceHosted: Story = {
  render: () => <VoiceHostedDemo />,
}

/** Local speech-to-text (Dictation Dune) inside the same box: tap the mic or switch states (listening, writing, tidying) to watch it glide open from the two-row height. */
export const VoiceLocal: Story = {
  render: () => <VoiceLocalDemo />,
}

/** A take begun on words already in the box: the field stays, the old words are tinted and the new words stream at the caret. */
export const VoiceOnTypedWords: Story = {
  render: () => <VoiceWithWordsDemo />,
}

/** A local take over typed words: Dune draws the old words muted before and after the streamed words. */
export const VoiceDuneOnTypedWords: Story = {
  render: () => <VoiceDuneWithWordsDemo />,
}

/** Threads composer: one way in with no choice row, staged files inside top, + and effort meter bottom-left, mic and Send bottom-right. */
export const Threads: Story = {
  render: () => <ThreadsDemo />,
}

/** Research composer: kind choices above, send icon button bottom-right (muted until typed). */
export const Research: Story = {
  render: () => <ResearchDemo />,
}

/** Meetings composer: Record / Upload / Ask choices and target chip above; single-row until multiline, with single-row recording and in-box error states. */
export const Meetings: Story = {
  render: () => <MeetingsDemo />,
}

/** Open meeting detail composer (AskBox): single-row until multiline, with the answers pill and Send on the right. */
export const MeetingDetail: Story = {
  render: () => <MeetingDetailDemo />,
}

/** Shelf composer: Ask / Save / Upload choices above, send icon button for Ask / Save and Choose for Upload. */
export const Shelf: Story = {
  render: () => <ShelfDemo />,
}

/** Canvas home composer: Page / Widget choices above, staged files inside top, + bottom-left, Send bottom-right. */
export const Canvas: Story = {
  render: () => <CanvasDemo />,
}

/** Canvas changes composer (ChangeBox): pointed-element chip inside top, crosshair bottom-left, Send bottom-right. */
export const CanvasChanges: Story = {
  render: () => <CanvasChangesDemo />,
}

/** Code composer: same Threads composer with Code session preselected and hidden, leaving only the project selector above the box. */
export const Code: Story = {
  render: () => <CodeDemo />,
}

const DEMO_LEVELS = [0.15, 0.35, 0.65, 0.9, 0.5, 0.25, 0.75, 0.4, 0.2, 0.55, 0.8, 0.3]

function ChatInteractiveDemo({ edge }: { edge?: ReactNode }) {
  const [text, setText] = useState("")
  const [level, setLevel] = useState<ThinkingLevel>("medium")
  const [voice, setVoice] = useState<VoiceState | null>(null)
  return (
    <Composer
      botName="Hermes"
      value={text}
      onChange={setText}
      onSend={() => setText("")}
      onTalk={() => setVoice("listening")}
      edge={edge}
      tools={<EffortPicker level={level} own="medium" onPick={setLevel} />}
      voice={
        voice ? (
          <VoiceBar
            state={voice}
            levels={DEMO_LEVELS}
            startedAt={STORY_NOW - 8000}
            onCancel={() => setVoice(null)}
            onStop={() => {
              setText((was) => (was ? `${was} Check the deploy logs` : "Check the deploy logs"))
              setVoice(null)
            }}
            onSend={() => {
              setText("")
              setVoice(null)
            }}
            onRetry={() => setVoice("listening")}
          />
        ) : undefined
      }
    />
  )
}

function StagedDemo() {
  const [text, setText] = useState("")
  const [level, setLevel] = useState<ThinkingLevel>("medium")
  const [held, setHeld] = useState(["brief.pdf", "pricing-hero.png"])
  const [voice, setVoice] = useState<VoiceState | null>(null)
  return (
    <Composer
      botName="Hermes"
      value={text}
      onChange={setText}
      ready={held.length > 0}
      onTalk={() => setVoice("listening")}
      tools={<EffortPicker level={level} own="medium" onPick={setLevel} />}
      voice={
        voice ? (
          <VoiceBar
            state={voice}
            levels={DEMO_LEVELS}
            startedAt={STORY_NOW - 5000}
            onCancel={() => setVoice(null)}
            onStop={() => setVoice(null)}
            onSend={() => setVoice(null)}
            onRetry={() => setVoice("listening")}
          />
        ) : undefined
      }
      files={
        held.length > 0 ? (
          <ul aria-label="Files in your message" className="flex flex-wrap gap-1.5">
            {held.map((name) => (
              <li
                key={name}
                className="inline-flex h-9 max-w-[220px] items-center gap-1.5 rounded-full bg-background pr-1 pl-3 text-xs font-medium shadow-sm"
              >
                <FileIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate">{name}</span>
                <button
                  type="button"
                  aria-label={`Take ${name} out`}
                  onClick={() => setHeld(held.filter((one) => one !== name))}
                  className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-full before:absolute before:-inset-2 before:content-[''] hover:bg-accent"
                >
                  <XIcon className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : undefined
      }
    />
  )
}

function ThinkingDemo() {
  const [level, setLevel] = useState<ThinkingLevel>("medium")
  return (
    <Composer
      botName="Hermes"
      value=""
      tools={<EffortPicker level={level} own="medium" onPick={setLevel} />}
    />
  )
}

function BusyDemo() {
  const [text, setText] = useState("Also check the hallway")
  const [now, setNow] = useState(false)
  const [level, setLevel] = useState<ThinkingLevel>("medium")
  return (
    <Composer
      botName="Hermes"
      value={text}
      onChange={setText}
      busy
      steer={now}
      tools={<EffortPicker level={level} own="medium" onPick={setLevel} />}
      edge={text.trim() ? <SendChoice botName="Hermes" now={now} onChange={setNow} /> : undefined}
    />
  )
}

function ToolDemo({ start }: { start: string }) {
  const [text, setText] = useState(start)
  const [level, setLevel] = useState<ThinkingLevel>("high")
  return (
    <Composer
      botName="Hermes"
      value={text}
      onChange={setText}
      mode="auto"
      tools={<EffortPicker level={level} own="medium" onPick={setLevel} />}
    />
  )
}

function SkillsDemo() {
  const [text, setText] = useState("/plan and ask @Scout")
  const [level, setLevel] = useState<ThinkingLevel>("medium")
  return (
    <div className="pt-[280px]">
      <Composer
        botName="Hermes"
        value={text}
        onChange={setText}
        tools={<EffortPicker level={level} own="medium" onPick={setLevel} />}
        marks={[
          { start: 0, end: 5 },
          { start: 14, end: 20 },
        ]}
        menu={
          <PickMenu
            label="Skills and commands"
            active={0}
            items={[
              {
                key: "skill:plan",
                name: "plan",
                sub: "Plans the work first",
                icon: SparklesIcon,
              },
              {
                key: "skill:sync",
                name: "sync",
                sub: "Keeps the device in step",
                icon: SparklesIcon,
              },
              { key: "bot:scout", name: "Scout", sub: "Bot", icon: BotIcon },
            ]}
            onPick={() => {}}
          />
        }
      />
    </div>
  )
}

function VoiceWithWordsDemo() {
  const [mode, setMode] = useState<"listening" | "writing" | "tidying">("listening")
  const base = "Before the meeting "
  const after = "after lunch"
  const plan = planDictation(`${base}${after}`, base.length)
  const words = mode === "listening" ? "" : "move the design review"
  const landed = landDictation(plan, words)
  const old = oldWordsOf(plan, words)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5 px-4">
        {(["listening", "writing", "tidying"] as const).map((next) => (
          <button
            key={next}
            type="button"
            onClick={() => setMode(next)}
            className={`h-8 rounded-full px-3 text-xs font-medium capitalize ${
              mode === next
                ? "bg-(--hub) text-primary-foreground"
                : "bg-muted text-muted-foreground"
            }`}
          >
            {next}
          </button>
        ))}
      </div>
      <Composer
        botName="Hermes"
        value={landed.text}
        onChange={() => {}}
        onTalk={() => setMode("listening")}
        voiceField={{ keep: true, old }}
        voice={
          <VoiceBar
            under
            state={mode === "listening" ? "listening" : "hearing"}
            levels={DEMO_LEVELS}
            startedAt={STORY_NOW - 9000}
            writing={mode === "tidying" ? "Tidying" : "Writing"}
            onCancel={() => setMode("listening")}
            onStop={() => setMode("writing")}
            onSend={() => setMode("listening")}
            onRetry={() => setMode("listening")}
          />
        }
      />
    </div>
  )
}

function VoiceDuneWithWordsDemo() {
  const [mode, setMode] = useState<"listening" | "writing" | "tidying">("listening")
  const base = "Before the meeting "
  const after = "after lunch"
  const plan = planDictation(`${base}${after}`, base.length)
  const words = mode === "listening" ? [] : ["move", "the", "design", "review"]
  const beforeWords = plan.before.split(/\s+/).filter(Boolean)
  const afterWords = plan.after.split(/\s+/).filter(Boolean)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5 px-4">
        {(["listening", "writing", "tidying"] as const).map((next) => (
          <button
            key={next}
            type="button"
            onClick={() => setMode(next)}
            className={`h-8 rounded-full px-3 text-xs font-medium capitalize ${
              mode === next
                ? "bg-(--hub) text-primary-foreground"
                : "bg-muted text-muted-foreground"
            }`}
          >
            {next}
          </button>
        ))}
      </div>
      <Composer
        botName="Hermes"
        value={`${plan.before}${plan.after}`}
        onChange={() => {}}
        onTalk={() => setMode("listening")}
        voice={
          <LocalVoiceBar
            state={mode === "listening" ? "listening" : "hearing"}
            words={words}
            beforeWords={beforeWords}
            afterWords={afterWords}
            levels={DEMO_LEVELS}
            cleaning={mode === "tidying"}
            onCancel={() => setMode("listening")}
            onStop={() => setMode("writing")}
            onSend={() => setMode("listening")}
          />
        }
      />
    </div>
  )
}

function VoiceHostedDemo() {
  const [mode, setMode] = useState<"typing" | VoiceState>("typing")
  const [text, setText] = useState("")
  const [level, setLevel] = useState<ThinkingLevel>("medium")
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5 px-4">
        {(["typing", "listening", "hearing", "failed"] as const).map((next) => (
          <button
            key={next}
            type="button"
            onClick={() => setMode(next)}
            className={`h-8 rounded-full px-3 text-xs font-medium capitalize ${
              mode === next
                ? "bg-(--hub) text-primary-foreground"
                : "bg-muted text-muted-foreground"
            }`}
          >
            {next}
          </button>
        ))}
      </div>
      <Composer
        botName="Hermes"
        value={text}
        onChange={setText}
        onTalk={() => setMode("listening")}
        tools={<EffortPicker level={level} own="medium" onPick={setLevel} />}
        voice={
          mode !== "typing" ? (
            <VoiceBar
              state={mode}
              levels={DEMO_LEVELS}
              startedAt={STORY_NOW - 12000}
              failure="Couldn’t reach the host to transcribe that."
              onCancel={() => setMode("typing")}
              onStop={() => {
                setText("Deploy the staging build after the tests pass")
                setMode("typing")
              }}
              onSend={() => {
                setText("")
                setMode("typing")
              }}
              onRetry={() => setMode("listening")}
            />
          ) : undefined
        }
      />
    </div>
  )
}

function VoiceLocalDemo() {
  const [mode, setMode] = useState<"typing" | "listening" | "writing" | "tidying">("typing")
  const [text, setText] = useState("")
  const [level, setLevel] = useState<ThinkingLevel>("medium")
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5 px-4">
        {(["typing", "listening", "writing", "tidying"] as const).map((next) => (
          <button
            key={next}
            type="button"
            onClick={() => setMode(next)}
            className={`h-8 rounded-full px-3 text-xs font-medium capitalize ${
              mode === next
                ? "bg-(--hub) text-primary-foreground"
                : "bg-muted text-muted-foreground"
            }`}
          >
            {next}
          </button>
        ))}
      </div>
      <Composer
        botName="Hermes"
        value={text}
        onChange={setText}
        onTalk={() => setMode("listening")}
        tools={<EffortPicker level={level} own="medium" onPick={setLevel} />}
        voice={
          mode !== "typing" ? (
            <LocalVoiceBar
              state={mode === "listening" ? "listening" : "hearing"}
              cleaning={mode === "tidying"}
              words={["Pack", "the", "tent", "and", "the", "blue", "kettle"]}
              levels={[0.35, 0.7]}
              onCancel={() => setMode("typing")}
              onStop={() => {
                setText("Pack the tent and the blue kettle")
                setMode("typing")
              }}
              onSend={() => {
                setText("")
                setMode("typing")
              }}
            />
          ) : undefined
        }
      />
    </div>
  )
}

function ThreadsDemo() {
  const [text, setText] = useState("")
  const [level, setLevel] = useState<ThinkingLevel>("medium")
  const [files, setFiles] = useState(["spec.md"])
  return (
    <StartBox
      choices={[]}
      value="thread"
      text={text}
      onText={setText}
      ready={files.length > 0}
      files={files.map((name) => ({
        name,
        onRemove: () => setFiles((all) => all.filter((one) => one !== name)),
      }))}
      placeholder="Start a new thread with Hermes"
      before={
        <>
          <button
            type="button"
            aria-label="Add a photo, file or skill"
            className="relative inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
          >
            <PlusIcon className="size-5" />
          </button>
          <span className="mr-1 -ml-1.5 flex shrink-0 items-center">
            <EffortPicker level={level} own="medium" onPick={setLevel} />
          </span>
        </>
      }
      onTalk={() => undefined}
      after={(typed) => <StartSend typed={typed} />}
    />
  )
}

const RESEARCH_CHOICES: StartChoice[] = [
  { id: "learn", label: "Learn", icon: BookOpenTextIcon },
  { id: "compare", label: "Compare", icon: ScaleIcon },
  { id: "decide", label: "Decide", icon: SparklesIcon },
  { id: "explore", label: "Explore", icon: SearchIcon },
]

function ResearchDemo() {
  const [choice, setChoice] = useState("learn")
  const [text, setText] = useState("")
  return (
    <StartBox
      choices={RESEARCH_CHOICES}
      value={choice}
      onChoice={setChoice}
      text={text}
      onText={setText}
      placeholder="How does SQLite WAL handle concurrent readers?"
      label="Start research"
      after={(typed) => <StartSend label="Start research" typed={typed} />}
    />
  )
}

const MEETING_CHOICES: StartChoice[] = [
  { id: "record", label: "Record", icon: MicIcon, tone: "red", target: true },
  { id: "upload", label: "Upload", icon: UploadIcon, target: true },
  { id: "ask", label: "Ask", icon: AudioLinesIcon, target: true },
]

function MeetingsDemo() {
  const [choice, setChoice] = useState("record")
  const [text, setText] = useState("")
  const [recording, setRecording] = useState(false)
  const [canHear, setCanHear] = useState(true)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5 px-4">
        <button
          type="button"
          onClick={() => {
            setCanHear((was) => !was)
            setRecording(false)
          }}
          className="h-8 rounded-full bg-muted px-3 text-xs font-medium text-muted-foreground"
        >
          {canHear ? "Simulate no speech model" : "Restore speech model"}
        </button>
      </div>
      <StartBox
        choices={MEETING_CHOICES.map((c) => (c.id === "record" ? { ...c, off: !canHear } : c))}
        targetAlways
        value={choice}
        onChoice={(id) => {
          if (!recording) setChoice(id)
        }}
        text={text}
        onText={setText}
        placeholder={
          choice === "record"
            ? "Hermes writes it up"
            : choice === "upload"
              ? "A recording or a transcript"
              : "Ask about this meeting"
        }
        target={
          choice === "ask" ? (
            <StartBox.Target
              icon={CalendarDaysIcon}
              name="Sprint review"
              label="Meeting: Sprint review"
            />
          ) : (
            <StartBox.Target icon={FolderIcon} name="No project" label="Project: No project" />
          )
        }
        after={(typed) => {
          if (choice === "record")
            return (
              <StartButton
                tone="destructive"
                round
                label="Start recording"
                off={!canHear}
                onClick={() => canHear && setRecording(true)}
              >
                <span aria-hidden className="size-2.5 rounded-full bg-background" />
              </StartButton>
            )
          if (choice === "upload") return <StartButton tone="foreground">Choose</StartButton>
          return (
            <StartButton type="submit" disabled={!typed}>
              Ask
            </StartButton>
          )
        }}
      >
        {recording ? (
          <div className={COMPOSER_SINGLE_ROW}>
            <span
              aria-hidden
              className="size-2 shrink-0 rounded-full bg-destructive motion-safe:animate-pulse"
            />
            <span className="min-w-0 flex-1 text-base leading-6 font-medium tabular-nums">
              Recording 0:14
            </span>
            <button
              type="button"
              aria-label="Stop recording"
              onClick={() => setRecording(false)}
              className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-foreground px-4 text-sm font-semibold text-background"
            >
              <SquareIcon aria-hidden className="size-3.5 fill-current" />
              Stop
            </button>
          </div>
        ) : choice === "record" && !canHear ? (
          <div className={COMPOSER_SINGLE_ROW}>
            <p role="alert" className="min-w-0 flex-1 text-sm leading-snug text-destructive-ink">
              Hermes can’t transcribe audio. Upload a transcript instead.
            </p>
            <StartButton tone="destructive" round label="Start recording" off>
              <span aria-hidden className="size-2.5 rounded-full bg-background" />
            </StartButton>
          </div>
        ) : undefined}
      </StartBox>
    </div>
  )
}

function MeetingDetailDemo() {
  const [text, setText] = useState("")
  return (
    <AskBox
      className="px-4 py-0"
      label="Ask about this meeting"
      value={text}
      onChange={setText}
      after={<PillButton size={38}>2 answers</PillButton>}
    />
  )
}

const SHELF_CHOICES: StartChoice[] = [
  { id: "ask", label: "Ask", icon: SearchIcon },
  { id: "save", label: "Save", icon: BookmarkIcon },
  { id: "upload", label: "Upload", icon: UploadIcon },
]

function ShelfDemo() {
  const [choice, setChoice] = useState("ask")
  const [text, setText] = useState("")
  return (
    <StartBox
      choices={SHELF_CHOICES}
      value={choice}
      onChoice={setChoice}
      text={text}
      onText={setText}
      placeholder={
        choice === "ask"
          ? "Ask what you saved…"
          : choice === "upload"
            ? "A file, up to 10 MB"
            : "Paste a link or some words"
      }
      after={(typed) =>
        choice === "upload" ? (
          <StartButton tone="foreground">Choose</StartButton>
        ) : choice === "save" ? (
          <StartSend label="Save to Shelf" typed={typed} />
        ) : (
          <StartSend label="Ask your shelf" typed={typed} />
        )
      }
    />
  )
}

const CANVAS_CHOICES: StartChoice[] = [
  { id: "page", label: "Page", icon: PanelTopIcon },
  { id: "widget", label: "Widget", icon: LayoutGridIcon },
]

function CanvasDemo() {
  const [choice, setChoice] = useState("page")
  const [text, setText] = useState("")
  const [files, setFiles] = useState(["wireframe.png"])
  return (
    <StartBox
      choices={CANVAS_CHOICES}
      value={choice}
      onChoice={setChoice}
      text={text}
      onText={setText}
      placeholder={choice === "widget" ? "What should the widget show?" : "Make something…"}
      files={files.map((name) => ({
        name,
        onRemove: () => setFiles((all) => all.filter((one) => one !== name)),
      }))}
      before={
        <button
          type="button"
          aria-label="Add files"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
        >
          <PlusIcon className="size-5" />
        </button>
      }
      after={(typed) => <StartSend typed={typed} />}
    />
  )
}

function CanvasChangesDemo() {
  const [text, setText] = useState("")
  const [pointAt, setPointAt] = useState<string | undefined>("Header card")
  return (
    <div className="px-4">
      <ChangeBox
        value={text}
        onChange={setText}
        pointAt={pointAt}
        onPoint={() => setPointAt("Header card")}
        onUnpoint={() => setPointAt(undefined)}
        onSend={() => setText("")}
      />
    </div>
  )
}

function CodeDemo() {
  const [text, setText] = useState("")
  const [level, setLevel] = useState<ThinkingLevel>("medium")
  const [project, setProject] = useState("Gots")
  return (
    <StartBox
      choices={[]}
      value="code"
      text={text}
      onText={setText}
      placeholder="What should it build?"
      target={
        <StartBox.Target
          icon={FolderIcon}
          name={project}
          label={`Project: ${project}`}
          onClick={() => setProject((was) => (was === "Gots" ? "Hermes" : "Gots"))}
        />
      }
      before={
        <>
          <button
            type="button"
            aria-label="Add a photo, file or skill. Mode: Accept edits"
            className="relative inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
          >
            <PlusIcon className="size-5" />
            <ModeBadge mode="accept_edits" />
          </button>
          <span className="mr-1 -ml-1.5 flex shrink-0 items-center">
            <EffortPicker level={level} own="medium" onPick={setLevel} />
          </span>
        </>
      }
      onTalk={() => undefined}
      after={(typed) => <StartSend typed={typed} />}
    />
  )
}

/** Typing `@` lists bots with their coin, Hermes peers, external agents with their vendor mark, and threads. */
export const MentionAgents: Story = {
  name: "Mention bots and agents",
  render: () => <MentionAgentsDemo />,
}

function MentionAgentsDemo() {
  const [text, setText] = useState("Ask @")
  const scout = botById("scout")
  const chef = botById("chef")
  return (
    <div className="pt-[300px]">
      <Composer
        botName="Hermes"
        value={text}
        onChange={setText}
        menu={
          <PickMenu
            label="Mention a bot, agent or thread"
            items={[
              {
                key: "bot:scout",
                name: scout.name,
                sub: "Bot",
                leading: <CoinFace coin={scout} size={24} />,
              },
              {
                key: "bot:chef",
                name: chef.name,
                sub: "Bot",
                leading: <CoinFace coin={chef} size={24} />,
              },
              {
                key: "peer:mac-mini/ops",
                name: "ops",
                sub: "Mac Mini · Hermes peer",
                icon: ServerIcon,
              },
              {
                key: "external:claude",
                name: "Claude",
                sub: "External · Anthropic",
                leading: <ProviderMark slug="anthropic" name="Claude" className="size-4.5" />,
              },
              {
                key: "external:chatgpt",
                name: "ChatGPT",
                sub: "External · OpenAI",
                leading: <ProviderMark slug="openai" name="ChatGPT" className="size-4.5" />,
              },
              {
                key: "external:antigravity",
                name: "Antigravity",
                sub: "External · MCP",
                leading: <ProviderMark name="Antigravity" className="size-4.5" />,
              },
              {
                key: "session:s1",
                name: "Car insurance renewal",
                sub: "Thread",
                icon: MessageSquareIcon,
              },
            ]}
            onPick={(item) => setText(`Ask @${item.name} `)}
          />
        }
      />
    </div>
  )
}

/** The effort meter: every level at button size, and the slider it opens. */
export const Meter: Story = {
  name: "Effort meter",
  render: () => <MeterDemo />,
}

function MeterDemo() {
  const [level, setLevel] = useState<ThinkingLevel>("medium")
  return (
    <div className="flex max-w-[380px] flex-col gap-8">
      <ThinkingSlider level={level} own="medium" onPick={setLevel} />
      <div className="w-60">
        <ThinkingSlider compact level={level} own="medium" onPick={setLevel} />
      </div>
      <div className="flex flex-wrap">
        {THINKING_LEVELS.map((one) => (
          <ThinkingMeter key={one} level={one} onOpen={() => setLevel(one)} />
        ))}
      </div>
    </div>
  )
}
