/**
 * Rooms, one story per moment, in the order a reader meets them. Each story is named and tagged as
 * its moment in `docs/specs/rooms.md`, which holds what the moment shows; the tests hold the two
 * together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { RoomsScreen } from "./rooms-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Rooms",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const List: Story = {
  name: "Rooms",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="list" />
    </Screen>
  ),
}

export const Loading: Story = {
  name: "Loading rooms",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="loading" />
    </Screen>
  ),
}

export const Empty: Story = {
  name: "No rooms yet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="empty" />
    </Screen>
  ),
}

export const Needs: Story = {
  name: "A room needs you",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="needs" />
    </Screen>
  ),
}

export const Norooms: Story = {
  name: "Host without rooms",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <RoomsScreen start="norooms" />
    </Screen>
  ),
}

export const Created: Story = {
  name: "Just created",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="created" />
    </Screen>
  ),
}

export const Room: Story = {
  name: "Transcript",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="room" />
    </Screen>
  ),
}

export const Working: Story = {
  name: "A member is answering",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="working" />
    </Screen>
  ),
}

export const Stopped: Story = {
  name: "Stopped",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="stopped" />
    </Screen>
  ),
}

export const Files: Story = {
  name: "Files",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="files" />
    </Screen>
  ),
}

export const Closed: Story = {
  name: "Can't send",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <RoomsScreen start="closed" />
    </Screen>
  ),
}

export const Offline: Story = {
  name: "Offline",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="offline" />
    </Screen>
  ),
}

export const Approval: Story = {
  name: "An approval",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="approval" />
    </Screen>
  ),
}

export const Question: Story = {
  name: "A question",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <RoomsScreen start="question" />
    </Screen>
  ),
}

export const New: Story = {
  name: "New room",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="new" />
    </Screen>
  ),
}

export const NewOne: Story = {
  name: "One bot picked",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="new-one" />
    </Screen>
  ),
}

export const NewPicks: Story = {
  name: "Who's in the room",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="new-picks" />
    </Screen>
  ),
}

export const NewSetup: Story = {
  name: "Host gets set up",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <RoomsScreen start="new-setup" />
    </Screen>
  ),
}

export const NewRefused: Story = {
  name: "Create refused",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="new-refused" />
    </Screen>
  ),
}

export const Menu: Story = {
  name: "Room options",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <RoomsScreen start="menu" />
    </Screen>
  ),
}

export const Disband: Story = {
  name: "Disband",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <RoomsScreen start="disband" />
    </Screen>
  ),
}

export const Select: Story = {
  name: "Hold to select",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoomsScreen start="select" />
    </Screen>
  ),
}
