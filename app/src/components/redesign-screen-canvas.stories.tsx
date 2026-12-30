/**
 * Canvas: one story per moment, the live screen started at that moment, filling the canvas and
 * laid out for the width the Viewport toolbar sets. Each story is named and tagged as its moment
 * in `docs/specs/canvas.md`, which holds what the moment shows; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { CanvasScreen } from "./canvas-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Canvas",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Home: Story = {
  name: "Canvas",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasScreen start="home" />
    </Screen>
  ),
}

export const Page: Story = {
  name: "A canvas",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CanvasScreen start="page" />
    </Screen>
  ),
}

export const Standalone: Story = {
  name: "Standalone",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CanvasScreen start="standalone" />
    </Screen>
  ),
}

export const Widget: Story = {
  name: "Its widget",
  tags: ["works-today"],
  render: (_, context) => (
    <Screen>
      <CanvasScreen
        start="widget"
        appearanceMode={context?.globals.mode === "dark" ? "dark" : "light"}
      />
    </Screen>
  ),
}

export const HomeScreen: Story = {
  name: "On the home screen",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CanvasScreen start="homescreen" />
    </Screen>
  ),
}

export const Empty: Story = {
  name: "No canvases yet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasScreen start="empty" />
    </Screen>
  ),
}

export const Plan: Story = {
  name: "The plan waits",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CanvasScreen start="plan" />
    </Screen>
  ),
}

export const Point: Story = {
  name: "Point at a part",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CanvasScreen start="point" />
    </Screen>
  ),
}

export const Options: Story = {
  name: "Options",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CanvasScreen start="options" />
    </Screen>
  ),
}

export const Settings: Story = {
  name: "Settings",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CanvasScreen start="settings" />
    </Screen>
  ),
}

export const MakeWidget: Story = {
  name: "A canvas without a widget",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CanvasScreen start="makewidget" />
    </Screen>
  ),
}

export const Cards: Story = {
  name: "Every canvas as its card",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasScreen start="cards" />
    </Screen>
  ),
}

export const Arrange: Story = {
  name: "Arrange the board",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasScreen start="arrange" />
    </Screen>
  ),
}

export const Picker: Story = {
  name: "Choose a widget",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CanvasScreen start="picker" />
    </Screen>
  ),
}

export const Changes: Story = {
  name: "Change it",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CanvasScreen start="changes" />
    </Screen>
  ),
}

export const Building: Story = {
  name: "While it builds",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CanvasScreen start="building" />
    </Screen>
  ),
}

export const Loading: Story = {
  name: "Reading the canvases",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CanvasScreen start="loading" />
    </Screen>
  ),
}

export const Foreign: Story = {
  name: "From the Gallery",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CanvasScreen start="foreign" />
    </Screen>
  ),
}

export const Everyone: Story = {
  name: "Every bot’s canvases",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasScreen start="everyone" />
    </Screen>
  ),
}

export const CachedLoading: Story = {
  name: "Saved faces while reading",
  tags: ["works-today"],
  render: (_, context) => (
    <Screen>
      <CanvasScreen
        start="cachedloading"
        appearanceMode={context?.globals.mode === "dark" ? "dark" : "light"}
      />
    </Screen>
  ),
}

export const CachedAway: Story = {
  name: "Saved faces while away",
  tags: ["works-today"],
  render: (_, context) => (
    <Screen>
      <CanvasScreen
        start="cachedaway"
        appearanceMode={context?.globals.mode === "dark" ? "dark" : "light"}
      />
    </Screen>
  ),
}

export const InPlaces: Story = {
  name: "In Places",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CanvasScreen start="places" />
    </Screen>
  ),
}
