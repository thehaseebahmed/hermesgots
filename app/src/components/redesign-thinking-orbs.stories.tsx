/**
 * The thinking orb at every state and variant it comes in, and at the sizes the app draws it.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { Orb, VARIANTS, type OrbLook, type OrbState } from "./ui/thinking-orbs"

const meta = {
  title: "Redesign/Atoms/Thinking orbs",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const looks = Object.entries(VARIANTS).flatMap(([state, variants]) =>
  variants.map((variant) => ({ state, variant }) as OrbLook),
)

/** Every state and variant at 48 px. */
export const EveryLook: Story = {
  name: "Every look",
  render: () => (
    <div className="grid grid-cols-3 gap-x-10 gap-y-8 p-2 text-foreground sm:grid-cols-5">
      {looks.map((look) => (
        <div
          key={`${look.state}-${look.variant ?? "default"}`}
          className="flex flex-col items-center gap-3"
        >
          <Orb {...look} size={48} />
          <span className="text-xs text-muted-foreground">
            {look.state}
            {look.variant !== "default" && ` · ${look.variant}`}
          </span>
        </div>
      ))}
    </div>
  ),
}

/** Each state's default look at 20 px, the size every orb is tuned to read at. */
export const AtTwenty: Story = {
  name: "States at 20 px",
  render: () => (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-5 p-2 text-foreground">
      {(Object.keys(VARIANTS) as OrbState[]).map((state) => (
        <figure key={state} className="flex flex-col items-center gap-2">
          <Orb state={state} size={20} />
          <figcaption className="text-xs text-muted-foreground">{state}</figcaption>
        </figure>
      ))}
    </div>
  ),
}

/** One orb per size: 16, 20, 24, 32, 48 and 64 px. */
export const Sizes: Story = {
  name: "Sizes",
  render: () => (
    <div className="flex flex-wrap items-end gap-6 p-2 text-foreground">
      {[16, 20, 24, 32, 48, 64].map((size) => (
        <figure key={size} className="flex flex-col items-center gap-2">
          <Orb state="working" size={size} />
          <figcaption className="text-xs text-muted-foreground">{size}</figcaption>
        </figure>
      ))}
    </div>
  ),
}
