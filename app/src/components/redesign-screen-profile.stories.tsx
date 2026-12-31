/**
 * Bot profile: one story per moment, the live screen started at that moment, filling the canvas
 * and laid out for the width the Viewport toolbar sets. Each story is named and tagged as its
 * moment in `docs/specs/profile.md`, which holds what the moment shows; the tests hold the two
 * together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { ProfileScreen } from "./profile-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Bot profile",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Top: Story = {
  name: "The top",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="top" />
    </Screen>
  ),
}

export const Picture: Story = {
  name: "Its picture",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="picture" />
    </Screen>
  ),
}

export const Rename: Story = {
  name: "Rename",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProfileScreen start="rename" />
    </Screen>
  ),
}

export const Outdated: Story = {
  name: "When something’s off",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProfileScreen start="outdated" />
    </Screen>
  ),
}

export const Middle: Story = {
  name: "Skills, voice and keys",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProfileScreen start="middle" />
    </Screen>
  ),
}

export const Bottom: Story = {
  name: "Notifications and the rest",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="bottom" />
    </Screen>
  ),
}

export const Advanced: Story = {
  name: "Advanced settings",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProfileScreen start="advanced" />
    </Screen>
  ),
}

export const Connection: Story = {
  name: "Its connection",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="connection" />
    </Screen>
  ),
}

export const Delete: Story = {
  name: "Delete, asked once",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProfileScreen start="delete" />
    </Screen>
  ),
}

export const Settings: Story = {
  name: "A settings page",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProfileScreen start="settings" />
    </Screen>
  ),
}

export const SettingsPick: Story = {
  name: "A long pick, searched",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProfileScreen start="settingspick" />
    </Screen>
  ),
}

export const SettingsEdit: Story = {
  name: "Typing a value",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProfileScreen start="settingsedit" />
    </Screen>
  ),
}

export const SettingsReading: Story = {
  name: "Reading it",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProfileScreen start="settingsreading" />
    </Screen>
  ),
}

export const SettingsFailed: Story = {
  name: "When it can’t be read",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProfileScreen start="settingsfailed" />
    </Screen>
  ),
}

export const SettingsNone: Story = {
  name: "A page the host doesn’t keep",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProfileScreen start="settingsnone" />
    </Screen>
  ),
}

export const Upcoming: Story = {
  name: "Upcoming",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="upcoming" />
    </Screen>
  ),
}

export const UpcomingReading: Story = {
  name: "Upcoming, reading",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="upcomingreading" />
    </Screen>
  ),
}

export const Devices: Story = {
  name: "Devices",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="devices" />
    </Screen>
  ),
}

export const DevicesNone: Story = {
  name: "Devices, not joined",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="devicesnone" />
    </Screen>
  ),
}

export const DevicesJoining: Story = {
  name: "Devices, joining",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="devicesjoining" />
    </Screen>
  ),
}

export const DevicesWaiting: Story = {
  name: "Devices, waiting on you",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="deviceswaiting" />
    </Screen>
  ),
}

export const DevicesFailed: Story = {
  name: "Devices, not answering",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="devicesfailed" />
    </Screen>
  ),
}

export const Tabs: Story = {
  name: "Open tabs",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="tabs" />
    </Screen>
  ),
}

export const Tab: Story = {
  name: "A tab it is stuck in",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="tab" />
    </Screen>
  ),
}

export const Taken: Story = {
  name: "A tab you took over",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="taken" />
    </Screen>
  ),
}

export const PhoneStuck: Story = {
  name: "Its phone, stuck",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="phonestuck" />
    </Screen>
  ),
}

export const PhoneTaken: Story = {
  name: "The phone you took over",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProfileScreen start="phonetaken" />
    </Screen>
  ),
}

export const Nobrowser: Story = {
  name: "No browser on this host",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProfileScreen start="nobrowser" />
    </Screen>
  ),
}

export const File: Story = {
  name: "One of its files",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProfileScreen start="file" />
    </Screen>
  ),
}
