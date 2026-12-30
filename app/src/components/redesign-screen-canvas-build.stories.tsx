/**
 * Canvas build and edit, as a storyboard: one story per moment, in the order a reader meets them,
 * each the board started at that moment. Each story is named and tagged as its moment in
 * `docs/specs/canvas-build.md`, which holds what the moment shows; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { CanvasBuildBoard } from "./canvas-build-board"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Canvas build",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Ask: Story = {
  name: "1 Ask for it",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="ask" />
    </Screen>
  ),
}

export const FirstRun: Story = {
  name: "2 It opens on its run",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="first-run" />
    </Screen>
  ),
}

export const FirstWait: Story = {
  name: "3 The plan waits",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="first-wait" />
    </Screen>
  ),
}

export const FirstLive: Story = {
  name: "4 Version 1",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="first-live" />
    </Screen>
  ),
}

export const FirstFailed: Story = {
  name: "5 It didn't build",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="first-failed" />
    </Screen>
  ),
}

export const Away: Story = {
  name: "6 Left while it builds",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="away" />
    </Screen>
  ),
}

export const Page: Story = {
  name: "7 A canvas",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="page" />
    </Screen>
  ),
}

export const Compose: Story = {
  name: "8 The box comes out",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="compose" />
    </Screen>
  ),
}

export const Typing: Story = {
  name: "9 Say what to change",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="typing" />
    </Screen>
  ),
}

export const Changing: Story = {
  name: "10 The change runs",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="changing" />
    </Screen>
  ),
}

export const ChangeRun: Story = {
  name: "11 Watch it work",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="change-run" />
    </Screen>
  ),
}

export const ChangeWait: Story = {
  name: "12 Its plan waits",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="change-wait" />
    </Screen>
  ),
}

export const ChangeLive: Story = {
  name: "13 Version 5",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="change-live" />
    </Screen>
  ),
}

export const ChangeFailed: Story = {
  name: "14 It didn't go through",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="change-failed" />
    </Screen>
  ),
}

export const History: Story = {
  name: "15 History",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="history" />
    </Screen>
  ),
}

export const VersionRun: Story = {
  name: "16 A version's run",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="version-run" />
    </Screen>
  ),
}

export const DesktopFirst: Story = {
  name: "17 First build, desktop",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="desktop-first" />
    </Screen>
  ),
}

export const DesktopPage: Story = {
  name: "18 A canvas, desktop",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="desktop-page" />
    </Screen>
  ),
}

export const DesktopChanging: Story = {
  name: "19 A change, desktop",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="desktop-changing" />
    </Screen>
  ),
}

export const DesktopRun: Story = {
  name: "20 A version's run, desktop",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasBuildBoard start="desktop-run" />
    </Screen>
  ),
}
