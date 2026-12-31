import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"

import { BOTS } from "./bots"
import { HubScope } from "./hub-scope"
import { AWAY_LINES, PLACE_LINES, TODAY } from "./menu-data"
import type { PlaceId } from "./places"
import { usePlacesChrome } from "./use-places-chrome"
import { BotCard, PlaceList, SearchGhost, SidebarFoot, ThreadGroups } from "./sidebar"
import { DeviceProvider } from "./responsive"
import { Presence } from "./presence"
import { GotsHead } from "./mark"

const hermes = BOTS[0]

const meta = {
  title: "Redesign/Molecules/Sidebar parts",
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <HubScope
        bot={hermes}
        className="flex w-80 flex-col gap-3 rounded-2xl bg-sidebar p-3 ring-1 ring-border"
      >
        <Story />
      </HubScope>
    ),
  ],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** The bot card opens Roster, so the sidebar never lists bots. */
export const Card: Story = { render: () => <BotCard bot={hermes} /> }
/** Lineup's sidebar head, with the Netlify credit under the name. */
export const Head: Story = { render: () => <GotsHead /> }
export const CardOthersNeedYou: Story = { render: () => <BotCard bot={hermes} others={2} /> }
export const CardOffline: Story = {
  render: () => <BotCard bot={{ ...hermes, presence: "offline" }} />,
}
export const CardSuperAgent: Story = { render: () => <BotCard bot={hermes} superAgent /> }
export const Search: Story = { render: () => <SearchGhost /> }
export const Foot: Story = {
  render: () => <SidebarFoot usage={{ onOpen: () => undefined }} />,
}
export const FootNewMenu: Story = {
  render: () => <DeviceProvider device="desktop"><SidebarFoot /></DeviceProvider>,
  play: async ({ canvasElement }) => {
    canvasElement.querySelector<HTMLElement>('[aria-label="New thread or code session"]')?.click()
  },
}
export const FootNewSheet: Story = {
  render: () => <DeviceProvider device="phone"><SidebarFoot /></DeviceProvider>,
  play: FootNewMenu.play,
}
export const RailNewMenu: Story = {
  render: () => <DeviceProvider device="tablet"><SidebarFoot /></DeviceProvider>,
  play: FootNewMenu.play,
}
export const Places: Story = {
  render: () => <DeviceProvider device="desktop"><PlacesDemo /></DeviceProvider>,
}
export const PlacesOffline: Story = {
  render: () => <PlaceList current="chat" lines={AWAY_LINES} />,
}
/** A phone dock with fewer than five tiles is centred; editing fills it back to five. */
export const PlacesPhoneTwoPins: Story = {
  render: () => (
    <DeviceProvider device="phone">
      <PhoneDockDemo />
    </DeviceProvider>
  ),
}
function PhoneDockDemo() {
  const [place, setPlace] = useState<PlaceId>("chat")
  const chrome = usePlacesChrome({
    current: place,
    lines: PLACE_LINES,
    onGo: setPlace,
    scope: hermes.id,
    pinCount: 2,
  })
  return (
    <div className="flex flex-col">
      {chrome.dock}
      <Presence>{chrome.pushPanel}</Presence>
    </div>
  )
}
function PlacesDemo() {
  const [place, setPlace] = useState<PlaceId>("chat")
  const chrome = usePlacesChrome({ current: place, lines: PLACE_LINES, onGo: setPlace, scope: hermes.id })
  return <PlaceList {...chrome.list} onSearch={() => undefined} />
}

/** Today's groups as the sidebar draws them, under Pinned. */
export const Threads: Story = {
  render: () => <ThreadGroups groups={TODAY} />,
}
