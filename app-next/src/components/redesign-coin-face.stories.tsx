import type { Meta, StoryObj } from "@storybook/react-vite"

import { faceOf } from "@/lib/face"

import { BOTS, THREE, type Bot } from "./bots"
import { CoinFace } from "./coin-face"

const meta = {
  title: "Redesign/Atoms/Coin face",
  parameters: { layout: "padded" },
  component: CoinFace,
  args: { coin: BOTS[0], size: 56, label: "Hermes" },
} satisfies Meta<typeof CoinFace>

export default meta
type Story = StoryObj<typeof meta>

export const Idle: Story = {}
/** An arc runs round the face while the bot works; it holds still under reduced motion. */
export const Busy: Story = { args: { state: "busy" } }
/** A ring pulses while the bot waits on you. */
export const Waiting: Story = { args: { state: "waiting" } }
/** A red ring pulses when its last run failed. */
export const Failed: Story = { args: { state: "failed" } }
export const Offline: Story = { args: { state: "offline" } }
/** A super agent's face: its members in wedges. Future only. */
export const SuperAgent: Story = { args: { members: THREE, label: "Everyone" } }
export const EveryBot: Story = {
  render: () => (
    <div className="grid max-w-xl grid-cols-5 gap-4">
      {BOTS.map((b) => (
        <figure key={b.id} className="flex flex-col items-center gap-1">
          <CoinFace coin={b} size={48} label={b.name} />
          <figcaption className="text-xs text-muted-foreground">{b.name}</figcaption>
        </figure>
      ))}
    </div>
  ),
}

const agent = (id: string, name: string, runtime: "claude" | "codex", face: Bot["face"]): Bot => ({
  ...BOTS[0],
  id,
  name,
  face: faceOf(face, id, runtime),
})

/** The two outlines only an agent's coin wears: Claude's terminal and Codex's dewdrop. */
const AGENTS: Bot[] = [
  agent("claude", "Claude", "claude", { ...BOTS[0].face, hue: 50, finish: "clay", eyes: "pill" }),
  agent("claude-2", "Claude", "claude", {
    ...BOTS[0].face,
    hue: 150,
    finish: "glass",
    eyes: "visor",
  }),
  agent("codex", "Codex", "codex", { ...BOTS[0].face, hue: 262, finish: "matte", eyes: "pill" }),
  agent("codex-2", "Codex", "codex", { ...BOTS[0].face, hue: 288, finish: "neon", eyes: "dot" }),
]

/**
 * A Claude or Codex bot wears its agent's outline, which no other coin can take; its colour, eyes,
 * finish and tone are the owner's, as on any coin.
 */
export const AgentCoins: Story = {
  render: () => (
    <div className="flex flex-wrap items-end gap-6">
      {AGENTS.map((b) => (
        <figure key={b.id} className="flex flex-col items-center gap-1">
          <CoinFace coin={b} size={56} label={b.name} />
          <CoinFace coin={b} size={24} />
          <figcaption className="text-xs text-muted-foreground">{b.name}</figcaption>
        </figure>
      ))}
    </div>
  ),
}
