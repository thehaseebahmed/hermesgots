import type { Meta, StoryObj } from "@storybook/react-vite"
import { MenuIcon, SearchIcon } from "lucide-react"

import { FloatButton } from "./float-button"

const meta = {
  title: "Redesign/Atoms/Floating button",
  parameters: { layout: "padded" },
  component: FloatButton,
  args: { "aria-label": "Menu", children: <MenuIcon /> },
} satisfies Meta<typeof FloatButton>

export default meta
type Story = StoryObj<typeof meta>

export const Menu: Story = {}
export const Search: Story = { args: { "aria-label": "Search", children: <SearchIcon /> } }
/** Over busy content, where the frosting matters. */
export const OverContent: Story = {
  render: (args) => (
    <div className="relative h-32 w-64 overflow-hidden rounded-2xl bg-linear-to-b from-info/40 to-warning/40 p-4">
      <FloatButton {...args} />
    </div>
  ),
}
