import type { Meta, StoryObj } from "@storybook/react-vite"

import { FactTag } from "./fact-tag"

const meta = {
  title: "Redesign/Atoms/Fact tag",
  parameters: { layout: "padded" },
  component: FactTag,
  args: { fact: "today" },
} satisfies Meta<typeof FactTag>

export default meta
type Story = StoryObj<typeof meta>

export const WorksToday: Story = {}
export const NewInTheApp: Story = { args: { fact: "app" } }
export const NeedsPluginWork: Story = { args: { fact: "plugin" } }
export const Future: Story = { args: { fact: "future" } }
