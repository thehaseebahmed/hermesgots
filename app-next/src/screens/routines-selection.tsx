/**
 * Routines' selection, in one bot's Routines and in Lineup's: Pause (or Resume, when every picked
 * routine is paused) and Delete, each through the write a routine's own menu makes. A paused routine
 * moves to Paused at the press and a deleted one leaves the list; any a host refused goes back.
 */
import { PauseIcon, PlayIcon, Trash2Icon } from "lucide-react"
import { useState } from "react"

import { BarButton, SelectionBar, type Selection } from "@/components/selection"
import { AskOnce } from "@/components/sheets"
import { byBot, counted, pickKey, refusedWords } from "@/lib/selection"

/** What one bot's routines answer to a selection. */
export interface RoutineBatch {
  /** Whether a routine of this bot's is paused, as the list draws it now. */
  paused: (id: string) => boolean | undefined
  /** Pauses or resumes these routines, and answers the ids its host refused. */
  control: (ids: string[], action: "pause" | "resume") => Promise<string[]>
  remove: (ids: string[]) => Promise<string[]>
}

export function useRoutinesBar(sel: Selection, batches: Map<string, RoutineBatch>) {
  const [asking, setAsking] = useState<string[]>()
  const groups = [...byBot(sel.picked)]
  const allPaused =
    groups.length > 0 &&
    groups.every(([botId, ids]) => ids.every((id) => batches.get(botId)?.paused(id)))

  /** Runs one write on each bot's picked routines, side by side, and answers the keys refused. */
  const each = async (
    keys: string[],
    write: (batch: RoutineBatch, ids: string[]) => Promise<string[]>,
  ) => {
    const refused = await Promise.all(
      [...byBot(keys)].map(async ([botId, ids]) => {
        const batch = batches.get(botId)
        const failed = batch ? await write(batch, ids) : ids
        return failed.map((id) => pickKey(botId, id))
      }),
    )
    return refused.flat()
  }
  const control = () => {
    const action = allPaused ? "resume" : "pause"
    sel.run(sel.picked, (keys) => each(keys, (batch, ids) => batch.control(ids, action)), {
      failed: (n) => refusedWords(n, action, "routine"),
    })
  }

  const bar = sel.selecting ? (
    <SelectionBar count={sel.picked.length} onDone={sel.clear}>
      <BarButton
        icon={allPaused ? PlayIcon : PauseIcon}
        label={allPaused ? "Resume" : "Pause"}
        onClick={control}
      />
      <BarButton icon={Trash2Icon} label="Delete" danger onClick={() => setAsking(sel.picked)} />
    </SelectionBar>
  ) : undefined

  const over = asking && (
    <AskOnce
      title={`Delete ${counted(asking.length, "routine")}?`}
      body="They stop running, and their run history goes with them."
      yes="Delete"
      no="Cancel"
      onYes={() => {
        sel.run(asking, (keys) => each(keys, (batch, ids) => batch.remove(ids)), {
          hide: true,
          failed: (n) => refusedWords(n, "delete", "routine"),
        })
        setAsking(undefined)
      }}
      onNo={() => setAsking(undefined)}
    />
  )
  return { bar, over }
}
