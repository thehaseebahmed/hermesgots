import type { Meta, StoryObj } from "@storybook/react-vite"
import { ArchiveIcon, PinIcon, Trash2Icon } from "lucide-react"
import { useRef, useState } from "react"

import { BOTS } from "./bots"
import { BotCoin } from "./bot-coin"
import { HubScope } from "./hub-scope"
import { ModelChooser } from "./model-picker"
import { OptionsMenu } from "./options-menu"
import { DeviceProvider } from "./responsive"
import { PlusSheet, ProjectSheet, SheetRow } from "./sheets"
import { speechDetail, speechMenu, speechOf, speechPick } from "@/lib/speech-host"

const meta = {
  title: "Redesign/Molecules/Sheets",
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <HubScope
        bot={BOTS[0]}
        className="relative h-[600px] w-[390px] overflow-hidden rounded-3xl bg-background ring-1 ring-border"
      >
        <Story />
      </HubScope>
    ),
  ],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** Camera, photos and files, then skills and pointing at a session or a bot. */
export const Plus: Story = { render: () => <PlusSheet botName="Hermes" /> }
/** Each provider row wears its own logo in the leading tile, with a neutral glyph for an endpoint. */
export const ModelPicker: Story = {
  name: "Model picker",
  render: () => (
    <ModelChooser
      botName="Hermes"
      face={<BotCoin face={BOTS[0].face} label="Hermes" size={32} still />}
      menu={{
        model: "anthropic/claude-sonnet-4-5",
        providers: [
          {
            slug: "anthropic",
            name: "Anthropic",
            models: ["claude-sonnet-4-5", "claude-opus-4-5"],
          },
          { slug: "openai", name: "OpenAI", models: ["gpt-5", "gpt-4o"] },
          { slug: "google", name: "Google", models: ["gemini-2.5-pro"] },
          { slug: "custom:my-router", name: "My Router", models: ["local-llama"] },
        ],
      }}
      recent={[{ provider: "anthropic", model: "claude-sonnet-4-5" }]}
      onPick={() => undefined}
      onRefresh={() => undefined}
      onClose={() => undefined}
    />
  ),
}
/** The chat's selector carries the thinking levels and drops the model scores, as the pill carries no score either. */
export const ComposerModelSelector: Story = {
  name: "Model picker, composer",
  render: () => (
    <ModelChooser
      botName="Hermes"
      face={<BotCoin face={BOTS[0].face} label="Hermes" size={32} still />}
      menu={{
        model: "anthropic/claude-sonnet-4-5",
        providers: [
          {
            slug: "anthropic",
            name: "Anthropic",
            models: ["claude-sonnet-4-5", "claude-opus-4-5"],
          },
          { slug: "openai", name: "OpenAI", models: ["gpt-5"] },
        ],
      }}
      recent={[{ provider: "anthropic", model: "claude-sonnet-4-5" }]}
      scores={false}
      thinking={{ level: "medium", onPick: () => undefined }}
      onPick={() => undefined}
      onRefresh={() => undefined}
      onClose={() => undefined}
    />
  ),
}
/**
 * The same picker as Model, over the host's speech models: the provider first, then its catalogue.
 * Drawn bare like the model picker above, since a static board cannot play a drawer's entry — the
 * app raises it in the same sheet as Model.
 */
export const SpeechModels: Story = {
  name: "Speech picker",
  render: () => <SpeechPickerDemo />,
}
function SpeechPickerDemo() {
  const read = speechOf({
    speech: {
      model: "base",
      models: [
        { name: "tiny", size_mb: 75, in_use: false, measured: { realtime: 21.4 } },
        { name: "base", size_mb: 145, in_use: true, measured: { realtime: 12.5 } },
        { name: "small", size_mb: 484, in_use: false, measured: { realtime: 4.8 } },
        { name: "large-v3", size_mb: 3090, in_use: false, keeps_up: false },
      ],
      provider: { name: "local", cloud: false },
      stt: {
        values: { "stt.groq.model": "whisper-large-v3-turbo" },
        defaults: {},
        provider: { name: "local", explicit: null, reason: null },
        providers: [],
        choices: [{ name: "local" }, { name: "groq", key_set: true }],
        models: { local: [], groq: ["whisper-large-v3", "whisper-large-v3-turbo"] },
      },
    },
  })
  return (
    <ModelChooser
      botName="Hermes"
      face={<BotCoin face={BOTS[0].face} label="Hermes" size={32} still />}
      title="Speech to text"
      menu={speechMenu(read)}
      none={null}
      recent={[]}
      chosen={speechPick(read)}
      detail={(provider, model) => speechDetail(read, provider, model)}
      ranked={false}
      onPick={() => undefined}
      onRefresh={() => undefined}
      onClose={() => undefined}
    />
  )
}
/** On a tablet or desktop the + menu stands beside its + button, not as a centred sheet. */
export const PlusBesideItsButton: Story = {
  name: "Plus, beside its button",
  render: () => <PlusBesideDemo />,
}
function PlusBesideDemo() {
  const anchor = useRef<HTMLButtonElement>(null)
  return (
    <DeviceProvider device="desktop">
      <div className="flex h-full items-end p-4">
        <button
          ref={anchor}
          type="button"
          aria-label="Add a photo, file or skill"
          className="inline-flex size-11 items-center justify-center rounded-full bg-muted text-xl"
        >
          +
        </button>
      </div>
      <PlusSheet botName="Hermes" anchor={anchor} />
    </DeviceProvider>
  )
}
/** On a tablet or desktop the project picker drops from its button, rising above it near the foot. */
export const ProjectPicker: Story = {
  name: "Project picker, desktop",
  render: () => <ProjectPickerDemo />,
}
function ProjectPickerDemo() {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(true)
  return (
    <DeviceProvider device="desktop">
      <div className="flex h-full items-end p-4">
        <button
          ref={anchor}
          type="button"
          aria-label="Add a photo, file or skill"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex size-11 items-center justify-center rounded-full bg-muted text-xl"
        >
          +
        </button>
      </div>
      {open && (
        <ProjectSheet
          anchor={anchor}
          projects={[
            { id: "gots", name: "Gots" },
            { id: "site", name: "Website" },
            { id: "homelab", name: "Homelab" },
          ]}
          onPick={() => setOpen(false)}
          onProjects={() => setOpen(false)}
          onClose={() => setOpen(false)}
        />
      )}
    </DeviceProvider>
  )
}
const rows = (
  <>
    <SheetRow icon={PinIcon} title="Pin" />
    <SheetRow icon={ArchiveIcon} title="Archive" />
    <SheetRow icon={Trash2Icon} title="Delete" danger />
  </>
)

/** The … menu below a desktop: a sheet from the bottom edge, on a tablet too. */
export const RowMenu: Story = {
  render: () => (
    <DeviceProvider device="phone">
      <OptionsMenu label="Thread options" title="Car insurance renewal" onClose={() => {}}>
        {rows}
      </OptionsMenu>
    </DeviceProvider>
  ),
}
/** The same menu on a desktop, dropped from its … button. */
export const RowMenuDesktop: Story = {
  name: "Row menu, desktop",
  render: () => (
    <DeviceProvider device="desktop">
      <OptionsMenu label="Thread options" title="Car insurance renewal" onClose={() => {}}>
        {rows}
      </OptionsMenu>
    </DeviceProvider>
  ),
}
