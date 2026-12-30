import type { Meta, StoryObj } from "@storybook/react-vite"
import { BellOffIcon, BrainIcon, CpuIcon, HeartIcon, Trash2Icon, UserIcon } from "lucide-react"
import { useState } from "react"

import { faceOf } from "@/lib/face"

import { BOTS } from "./bots"
import { FaceMaker } from "./face-maker"
import { HubScope } from "./hub-scope"
import {
  FileTiles,
  ProfileTabs,
  ProfileTop,
  RightNow,
  SettingsRow,
  SettingsSection,
  type ProfileTab,
} from "./profile-parts"

const hermes = BOTS[0]

const meta = {
  title: "Redesign/Molecules/Profile parts",
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <HubScope bot={hermes} className="flex w-[390px] flex-col gap-4">
        <Story />
      </HubScope>
    ),
  ],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Top: Story = { render: () => <ProfileTop bot={hermes} /> }
export const Renaming: Story = {
  render: () => <RenamingDemo />,
}
/** Three labelled tabs in place of today's five icons. */
export const Tabs: Story = {
  render: () => <TabsDemo />,
}
export const RightNowTiles: Story = { render: () => <RightNow waiting={1} working={2} later={3} /> }
export const Files: Story = {
  render: () => (
    <FileTiles
      files={[
        { title: "Soul", sub: "Who Hermes is", when: "2 days ago", icon: HeartIcon },
        { title: "User", sub: "What it knows about you", when: "Today", icon: UserIcon },
        { title: "Memory", sub: "What it keeps", when: "Today", icon: BrainIcon },
      ]}
    />
  ),
}
export const Settings: Story = {
  render: () => <SettingsDemo />,
}
/** Make its face: a colour, eyes, a finish, a shape and a tone (no shape for a Claude or Codex bot). */
export const FaceMakerSheet: Story = {
  render: () => (
    <FaceMaker
      name={hermes.name}
      face={hermes.face}
      others={BOTS.slice(1)}
      onSave={() => undefined}
      onCancel={() => undefined}
    />
  ),
}

/** A Claude or Codex bot wears its agent's outline, so its maker offers no shape. */
export const FaceMakerAgentSheet: Story = {
  render: () => (
    <FaceMaker
      name="Claude"
      face={faceOf(hermes.face, "claude", "claude")}
      others={BOTS.slice(1)}
      onSave={() => undefined}
      onCancel={() => undefined}
    />
  ),
}

function RenamingDemo() {
  const [draft, setDraft] = useState("Hermes")
  return <ProfileTop bot={hermes} renaming draft={draft} onDraft={setDraft} />
}

function TabsDemo() {
  const [tab, setTab] = useState<ProfileTab>("profile")
  return <ProfileTabs tab={tab} upcoming={4} onTab={setTab} />
}

function SettingsDemo() {
  const [mute, setMute] = useState(false)
  return (
    <SettingsSection title="Settings" note="Rows the host doesn’t offer aren’t listed">
      <SettingsRow icon={CpuIcon} title="Thinks with" value="claude-sonnet" />
      <SettingsRow
        icon={BellOffIcon}
        title="Mute Hermes"
        checked={mute}
        onCheckedChange={setMute}
      />
      <SettingsRow icon={Trash2Icon} title="Delete Hermes" danger />
    </SettingsSection>
  )
}
