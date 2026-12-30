/**
 * Settings › Appearance, drawn on its own: the three mode cards and the two theme cards, in the
 * current theme and mode. Storybook's Theme and Mode toolbars set both.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"
import { ThemeProvider } from "next-themes"

import { AppearanceSettings, SoundSettings } from "./appearance-settings"

const meta = {
  title: "Redesign/Molecules/Appearance",
  parameters: { layout: "padded" },
  decorators: [
    (Story, context) => (
      <ThemeProvider
        key={context.globals.mode}
        attribute="class"
        defaultTheme={context.globals.mode === "dark" ? "dark" : "light"}
        enableSystem={false}
        storageKey="gots-next:story-appearance"
        scriptProps={{ type: "application/json" }}
      >
        <Story />
      </ThemeProvider>
    ),
  ],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Picker: Story = {
  render: () => (
    <div className="mx-auto w-[390px] max-w-full">
      <AppearanceSettings />
    </div>
  ),
}

/** Appearance's last part: whether this device makes the app's sounds. */
export const Sound: Story = {
  render: () => (
    <div className="mx-auto w-[390px] max-w-full">
      <SoundSettings />
    </div>
  ),
}

/** The wide page's measure: Settings stands at 640 px on a tablet or desktop. */
export const Wide: Story = {
  render: () => (
    <div className="mx-auto w-[640px] max-w-full">
      <AppearanceSettings />
    </div>
  ),
}
