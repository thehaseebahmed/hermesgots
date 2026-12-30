/**
 * The anatomy every two-level pick shares: the list of providers, the sheet one provider's models
 * opens over it, and the header both of them carry. The chat's model picker draws its providers and
 * its models through this (ADR 0234), and so does a bot's *Speech model* row (ADR 0254), so a reader
 * who has learnt one list knows the other: the same 24px gutter, the same fixed sheet height, the
 * same mark-and-name row, the same way back.
 *
 * The elements are here rather than in either picker because the two drifted the moment they were
 * written twice: one had a 16px gutter and no fixed height, and on a laptop its sheet closed on a
 * short list while the model picker's held its place.
 */
import type { ReactNode } from "react"
import { ArrowLeftIcon } from "lucide-react"

import { PickGroup, PickRow } from "@/components/pick-row"
import { ProviderMark } from "@/components/provider-marks"
import { CentredTitle, Popup, PopupContent, PopupHeader } from "@/components/popup"
import { Button } from "@/components/ui/button"
import { plural } from "@/lib/tools"

// A fixed height, so the sheet doesn't grow and shrink between the lists.
export const PICKER_HEIGHT = "h-[min(36rem,85dvh)]"

/**
 * A sheet header the picker and a provider's own models both draw: the name over the middle of the
 * row, with a back control before it where there is one. The header keeps the padding its form
 * gives it, so a drawer's own close button at its right keeps the room it was given — `pr-14`,
 * which a class here would override.
 */
export function PickerHeader({ title, onBack }: { title: string; onBack?: () => void }) {
  return (
    <PopupHeader className="flex-row items-center gap-2 pl-2">
      {onBack ? (
        <Button
          variant="ghost"
          size="icon-lg"
          className="size-11 shrink-0"
          aria-label="All providers"
          onClick={onBack}
        >
          <ArrowLeftIcon />
        </Button>
      ) : (
        // The room a back control takes, so the header keeps its height with none.
        <span className="size-11 shrink-0" aria-hidden />
      )}
      {/* The name is laid over the middle of the header rather than in the row of controls beside
          it: a drawer's close button takes 44px at the right and a back control the same at the
          left, but the padding either side of them is not the same, so a name left in that row
          sits off centre however it is padded. */}
      <CentredTitle>{title}</CentredTitle>
    </PopupHeader>
  )
}

/**
 * One provider's models, as the sheet that stacks over the list: a header naming the provider with
 * the way back to it, then the body both pickers draw their rows in.
 */
export function ProviderSheet({
  title,
  onBack,
  children,
}: {
  title: string
  onBack?: () => void
  children: ReactNode
}) {
  return (
    <>
      <PickerHeader title={title} onBack={onBack} />
      <div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-6 pt-2 pb-4 text-[15px]">
        {children}
      </div>
    </>
  )
}

/**
 * The sheet a provider's models are drawn on, stacked over the list that opened it. Rendered inside
 * that list's tree, so Base UI registers the nesting and a dismissal returns to it.
 */
export function ProviderStack({
  open,
  onOpenChange,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  return (
    <Popup open={open} onOpenChange={onOpenChange}>
      <PopupContent initialFocus={false} fixedHeight={PICKER_HEIGHT}>
        {children}
      </PopupContent>
    </Popup>
  )
}

/** One provider the list offers: who hears, and what the row says under its name. */
export interface ProviderPick {
  /** The host's own spelling, which is what a pick writes. */
  slug: string
  /** What the row reads. */
  name: string
  /** How many models the provider offers. */
  count: number
  /**
   * Whether this is the one in play. An open row claims no state and ticks nothing
   * (`scripts/test-pick-row.tsx`), so it says this in its line and in its label instead.
   */
  selected?: boolean
  /** Why the row takes no press, where the host makes it unusable. */
  reason?: string
}

/**
 * The providers list, above the models of whichever one is opened. The heading stands over it as it
 * does in the model picker, whose flow looks the list up by that word (`scripts/e2e/model-picker.mjs`),
 * and a reader sees the same anatomy in both. A row that takes no press says why at its end rather
 * than standing mute, and the one in play says so under its name, so a reader knows who hears
 * without opening anything.
 */
export function ProviderRows({
  providers,
  onPick,
}: {
  providers: ProviderPick[]
  onPick: (slug: string) => void
}) {
  return (
    <PickGroup mode="open" surface="plate" heading="Providers">
      {providers.map((one) => (
        <PickRow
          key={one.slug}
          leading={<ProviderMark slug={one.slug} name={one.name} className="size-5" />}
          title={one.name}
          line={
            // A keyless row says the short of it here, where a phone would truncate the rest; the
            // whole sentence is the row's reason, read on a press or a hover.
            one.reason
              ? "No key on this host"
              : [plural(one.count, "model", "models"), one.selected ? "in use" : null]
                  .filter(Boolean)
                  .join(" · ")
          }
          // A tick is decoration to a screen reader, so the row says it in words too.
          label={one.selected ? `${one.name}, in use` : undefined}
          selected={one.selected}
          disabled={Boolean(one.reason)}
          reason={one.reason}
          onPick={() => onPick(one.slug)}
        />
      ))}
    </PickGroup>
  )
}

/** One model a list offers: its name, the muted line under it, and the word beside it. */
export interface ModelPickRow {
  /** What a pick hands back. */
  id: string
  /** The row's name: a string, or elements where it says more than a name. */
  title: ReactNode
  /** A muted word beside the name, for the fact a tick cannot carry. */
  badge?: string
  /** One muted line under the name. */
  line?: ReactNode
  leading?: ReactNode
  selected?: boolean
}

/**
 * One provider's models as a list: the provider's name over it where the list is one of several,
 * the chosen row ticked. Both pickers draw their models through this — a provider's own sheet, and
 * the flat list a search makes of every provider at once — so a row reads the same wherever it is.
 */
export function ModelRows({
  heading,
  label,
  rows,
  onPick,
}: {
  /** The words above the list, where it stands under others. */
  heading?: string
  /** What the list is called. */
  label: string
  rows: ModelPickRow[]
  onPick: (id: string) => void
}) {
  return (
    <PickGroup mode="choose" surface="plate" heading={heading} label={label}>
      {rows.map((row) => (
        <PickRow
          key={row.id}
          leading={row.leading}
          title={
            row.badge ? (
              <>
                <span className="text-base break-all">{row.title}</span>
                <span
                  className="shrink-0 rounded-full border px-2 py-0.5 text-xs text-muted-foreground"
                  data-pick-badge
                >
                  {row.badge}
                </span>
              </>
            ) : (
              row.title
            )
          }
          line={row.line}
          selected={row.selected}
          onPick={() => onPick(row.id)}
        />
      ))}
    </PickGroup>
  )
}
