/**
 * Menu and sidebar: one story per moment, the live screen started at that moment, filling the
 * canvas and laid out for the width the Viewport toolbar sets. Each story is named and tagged as
 * its moment in `docs/specs/menu.md`, which holds what the moment shows; the tests hold the two
 * together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { MenuScreen } from "./menu-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Menu and sidebar",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Closed: Story = {
  name: "The menu button",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <MenuScreen start="closed" />
    </Screen>
  ),
}

export const Open: Story = {
  name: "The menu",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MenuScreen start="open" />
    </Screen>
  ),
}

export const PushUpMore: Story = {
  name: "More and Less",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MenuScreen start="push" />
    </Screen>
  ),
}

export const EditPlaces: Story = {
  name: "Edit the places",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MenuScreen start="edit" />
    </Screen>
  ),
}

export const Settings: Story = {
  name: "Settings",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <MenuScreen start="settings" />
    </Screen>
  ),
}

export const SettingsOnAMac: Story = {
  name: "Settings on a Mac",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MenuScreen start="settings-mac" />
    </Screen>
  ),
}

export const SettingsOnAndroid: Story = {
  name: "Settings on Android",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MenuScreen start="settings-android" />
    </Screen>
  ),
}

export const SettingsSignedOut: Story = {
  name: "Settings signed out",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <MenuScreen start="signin" />
    </Screen>
  ),
}

export const Full: Story = {
  name: "The sidebar",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MenuScreen start="full" />
    </Screen>
  ),
}

export const MoreOnRail: Story = {
  name: "More on the rail",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MenuScreen start="more" />
    </Screen>
  ),
}

export const ActiveOverflow: Story = {
  name: "An open place above More",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MenuScreen start="active-overflow" />
    </Screen>
  ),
}

export const Offline: Story = {
  name: "The bot is offline",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MenuScreen start="offline" />
    </Screen>
  ),
}

export const Others: Story = {
  name: "Other bots need you",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MenuScreen start="others" />
    </Screen>
  ),
}

export const Roster: Story = {
  name: "Roster from the card",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MenuScreen start="roster" />
    </Screen>
  ),
}

export const Rail: Story = {
  name: "The rail",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MenuScreen start="rail" />
    </Screen>
  ),
}

export const DesktopSuper: Story = {
  name: "A super agent",
  tags: ["future"],
  render: () => (
    <Screen>
      <MenuScreen start="desktop-super" />
    </Screen>
  ),
}

export const PhoneSuper: Story = {
  name: "The same, on a phone",
  tags: ["future"],
  render: () => (
    <Screen>
      <MenuScreen start="phone-super" />
    </Screen>
  ),
}
