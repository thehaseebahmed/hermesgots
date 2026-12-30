import { useMemo } from "react"

import { Bot } from "@/components/bot"
import { PickMenu } from "@/components/pick-menu"
import { botName } from "@/lib/bot-name"
import { botPickGroups } from "@/lib/bot-groups"
import { setActiveProfile, type Profile } from "@/lib/db"
import { useBotOptions } from "@/lib/use-bot-options"

/** What a bot pick is told, whichever bot list it draws: the device's, or the caller's own. */
interface BotPickProps {
  /** The bot the control is of, where it has one: the control reads its face and its name. */
  profile?: Profile
  /** What the control is called where no bot stands in it yet — an action's own name, like New routine. */
  label?: string
  /** What the control reads while it holds no bot but stands for one: a log's *All bots*. */
  placeholder?: string
  /** The surface's title, where it differs from the control's name. */
  title?: string
  /** Where the pick stands: a pill in a row of controls, or the box a form field holds. */
  variant?: "pill" | "field"
  /** A row above the bots that picks none of them, for a control that can stand on no bot. */
  clear?: { label: string; onPick: () => void }
  /** The trigger's own id, so a field's `<label>` points at the control that opens the bots. */
  id?: string
  /** What a pick does; without one the pick becomes the account's active bot. */
  onPick?: (bot: Profile) => void
}

/**
 * A bot picked from the app's one menu (`PickMenu`), with the bots as its rows: the bot's picture on
 * each, its own name, and one heading per host where two hosts serve them (ADR 0258), so a list says
 * which host a bot answers at once and a row is its own name.
 *
 * The control reads the bot it is of — its face and its name — and, where the control is an action
 * with no bot yet (New routine), the words its caller gives it; it stands as a pill in a row
 * of controls or as the full-width box a form field holds (`variant="field"`, as New project's Bot
 * does). A control that can stand on no bot at all (a log's *All bots*) says so with `clear`, one row
 * above the bots.
 *
 * `onPick` hands the choice to the caller instead of making it the account's active bot: the share
 * sheet sends into the bot it picked, and switches the active one only when the note goes; a section
 * with a bot of its own (Research, Canvas, Meetings) keeps the pick as that section's
 * (`use-section-bot.ts`). A picker without one makes the bot the account's, which is what a new
 * chat's pill does.
 */
export function BotPicker({ options, ...rest }: BotPickProps & { options?: Profile[] }) {
  // A picker handed its bots is the picker: no read of the device stands behind a list the caller
  // chose, so a profile write draws none of these again.
  if (options) return <PickerWith {...rest} profiles={options} />
  return <PickerOnDevice {...rest} />
}

/** The device's own bots, read once for a pick that offers all of them. */
function PickerOnDevice(props: BotPickProps) {
  const profiles = useBotOptions()
  return <PickerWith {...props} profiles={profiles} />
}

/** The pick itself, over the bot list it was handed. */
function PickerWith({
  profiles,
  profile,
  label,
  placeholder,
  title,
  variant,
  clear,
  id,
  onPick,
}: BotPickProps & { profiles: Profile[] | undefined }) {
  // One heading per host where two hosts serve the bots, and bare names under them (ADR 0249's rule,
  // ADR 0258): the heading is what says which host a bot answers at.
  const groups = useMemo(
    () =>
      botPickGroups(profiles ?? [], (bot) => ({
        id: bot.id,
        label: botName(bot),
        leading: <Bot id={bot.botId} className="size-8 shrink-0" />,
        data: { "data-bot": bot.id },
      })),
    [profiles],
  )

  return (
    <PickMenu
      name={label ?? "Bot"}
      {...(placeholder ? { placeholder } : {})}
      {...(title ? { title } : {})}
      {...(variant ? { variant } : {})}
      {...(profile
        ? {
            value: botName(profile),
            leading: <Bot id={profile.botId} className="size-7 shrink-0" />,
          }
        : {})}
      groups={groups}
      {...(profile ? { selected: profile.id } : {})}
      loading={profiles === undefined}
      empty="No bots yet."
      {...(clear ? { clear } : {})}
      {...(id ? { id } : {})}
      data={{ "data-bot-picker": "" }}
      onPick={(picked) => {
        const bot = profiles?.find((one) => one.id === picked)
        if (!bot) return
        if (onPick) onPick(bot)
        else void setActiveProfile(bot.id)
      }}
    />
  )
}
