/**
 * Appearance's Layout cards: whether the app shows one bot at a time, with Roster to switch, or every
 * bot's work in the same places, with no bot to switch.
 */
import type { Layout } from "@/lib/layout-choice"
import { botById } from "./bots"
import { PickerCard } from "./appearance-settings"
import { CoinFace } from "./coin-face"

export type { Layout }

export function LayoutPicker({ mode, onPick }: { mode: Layout; onPick: (mode: Layout) => void }) {
  return (
    <section aria-label="Layout" className="flex flex-col gap-2">
      <h3 className="px-5 text-sm font-semibold text-muted-foreground">Layout</h3>
      <div className="grid grid-cols-3 gap-3">
        <PickerCard
          label="Spotlight"
          pressed={mode === "spotlight"}
          onPress={() => onPick("spotlight")}
        >
          <span
            aria-hidden
            className="flex size-full flex-col items-center gap-2 bg-background pt-2.5"
          >
            <CoinFace coin={botById("hermes")} size={30} cue={false} />
            <span className="h-1.5 w-3/5 rounded-full bg-muted" />
            <span className="h-1.5 w-2/5 rounded-full bg-muted" />
          </span>
        </PickerCard>
        <PickerCard label="Lineup" pressed={mode === "lineup"} onPress={() => onPick("lineup")}>
          <span
            aria-hidden
            className="flex size-full flex-col justify-center gap-1.5 bg-background px-3"
          >
            {["hermes", "scout", "courier"].map((id) => (
              <span key={id} className="flex items-center gap-2">
                <CoinFace coin={botById(id)} size={16} cue={false} />
                <span className="h-1.5 flex-1 rounded-full bg-muted" />
              </span>
            ))}
          </span>
        </PickerCard>
      </div>
    </section>
  )
}
