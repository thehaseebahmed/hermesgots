/**
 * What the redesign adds to DESIGN.md's tokens: each bot's hub colours, the fact tags every frame
 * wears, the Coin face's size ladder, and the measures the boards repeat. Everything else is the
 * app's own tokens, shown under Foundations.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { BOTS } from "./bots"
import { COIN_SIZES } from "./coin"
import { CoinFace } from "./coin-face"
import { FactTag } from "./fact-tag"
import { FACT_LABEL, type Fact } from "./facts"
import { HubScope } from "./hub-scope"

const meta = { title: "Redesign/Foundation", parameters: { layout: "padded" } } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** A hub takes its bot's colour: the strong fill, the ink on it, and the soft tint behind a selection. */
export const HubColours: Story = {
  render: () => (
    <div className="grid max-w-5xl grid-cols-2 gap-3 sm:grid-cols-4">
      {BOTS.map((b) => (
        <HubScope
          key={b.id}
          bot={b}
          className="flex flex-col gap-2 rounded-2xl bg-card p-3 ring-1 ring-border"
        >
          <div className="flex items-center gap-2">
            <CoinFace coin={b} size={32} label={b.name} />
            <span className="font-semibold">{b.name}</span>
          </div>
          <div className="flex gap-1.5">
            <span className="h-8 flex-1 rounded-lg bg-(--hub)" title="--hub" />
            <span className="h-8 flex-1 rounded-lg bg-(--hub-soft)" title="--hub-soft" />
            <span className="h-8 flex-1 rounded-lg bg-(--coin-pale)" title="--coin-pale" />
          </div>
          <span className="inline-flex h-8 items-center justify-center rounded-full bg-(--hub) text-sm font-semibold text-primary-foreground">
            Send
          </span>
        </HubScope>
      ))}
    </div>
  ),
}

/** Every frame says how real it is. These four words come from the design boards. */
export const FactTags: Story = {
  render: () => {
    const meaning: Record<Fact, string> = {
      today: "The app does this now. The frame only moves it or draws it again.",
      app: "Gots can build it with what the plugin gives it today.",
      plugin: "The host or the plugin has to send something it does not send yet.",
      future: "An idea. Nothing in the app or the plugin supports it.",
    }
    return (
      <dl className="grid max-w-2xl grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3">
        {(Object.keys(FACT_LABEL) as Fact[]).map((f) => (
          <div key={f} className="contents">
            <dt>
              <FactTag fact={f} />
            </dt>
            <dd className="text-sm text-muted-foreground">{meaning[f]}</dd>
          </div>
        ))}
      </dl>
    )
  },
}

/** The Coin face at every size the screens draw it, from a member's 20 to the profile's 104. */
export const CoinSizes: Story = {
  render: () => (
    <div className="flex flex-wrap items-end gap-6">
      {COIN_SIZES.map((size) => (
        <figure key={size} className="flex flex-col items-center gap-2">
          <CoinFace coin={BOTS[0]} size={size} label={`Hermes at ${size} px`} />
          <figcaption className="text-xs text-muted-foreground">{size}</figcaption>
        </figure>
      ))}
    </div>
  ),
}

/** The measures the five boards repeat. */
export const Measures: Story = {
  render: () => (
    <table className="text-sm">
      <tbody className="[&_td]:py-1.5 [&_td]:pr-6 [&_td:first-child]:font-medium">
        {[
          ["Touch target", "44 px or more"],
          ["Header face", "70 px, side buttons 48 px"],
          ["Hold to open Roster", "450 ms"],
          ["Roster on a phone", "342 px wide"],
          ["Phone drawer", "320 px, at most 85% of the screen"],
          ["Sidebar", "320 px docked, 80 px rail"],
          ["Content column", "672 px at most"],
          ["Page heading in its bar", "26 px semibold, beside Back"],
          ["Group caption above a card", "20 px inset, where the card’s corner ends"],
          ["Frames", "Phone 390 × 844, tablet 1024 × 768, desktop 1280 × 800"],
        ].map(([k, v]) => (
          <tr key={k}>
            <td>{k}</td>
            <td className="text-muted-foreground">{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  ),
}
