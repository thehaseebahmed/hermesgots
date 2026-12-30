/**
 * A list's selection, as the bar it stands on: the way out and the count where the screen's own title
 * and its `…` stand, and the verbs a selection offers at the bar's end — each drawn live where every
 * picked row takes it, and greyed where one does not (`sharedVerbs`, `lib/selection.ts`). Archive and
 * Resolve start at the tap; Delete asks first, once, for the whole pick. Either way the selection is
 * put away at once and the batch runs in the background.
 *
 * One bar for the three lists that select, so a reader who learns it on Home reads it on Code and on a
 * project's Sessions without looking again. It reads the picked rows itself, from the ids the list
 * hands it: a list knows which of its rows are picked, and the records those ids name are one live
 * read away — which is also what lets the verbs follow a row that changed under the selection.
 */
import { useLiveQuery } from "dexie-react-hooks"
import { ArchiveIcon, CheckIcon, Trash2Icon, XIcon, type LucideIcon } from "lucide-react"
import { useMemo, useState } from "react"

import { ChatHeader } from "@/components/chat/chat-header"
import { ConfirmDestructive } from "@/components/confirm-destructive"
import { Button } from "@/components/ui/button"
import { startBatch } from "@/lib/bulk-marks"
import { db, type Conversation } from "@/lib/db"
import {
  BULK_VERBS,
  selectableOf,
  selectionNouns,
  selectionWords,
  sharedVerbs,
  VERB_LABEL,
  type BulkVerb,
  type SelectKind,
} from "@/lib/selection"
import { CLOSE_WORDS } from "@/lib/workspace"

/** What each verb wears at the bar's end. */
const VERB_ICON: Record<BulkVerb, LucideIcon> = {
  archive: ArchiveIcon,
  resolve: CheckIcon,
  delete: Trash2Icon,
}

/**
 * What a bulk Delete does to each kind of row, said once per kind present: a room ends for every
 * device, a code session's work closes on its host, and a chat only leaves this one.
 */
const DELETE_NOTE: Record<SelectKind, string> = {
  room: "A room goes for every device, and that can't be undone.",
  chat: "A chat leaves this device; Hermes keeps its copy.",
  session: `${CLOSE_WORDS} Hermes keeps its copy.`,
}

export function SelectionBar({ ids, onClear }: { ids: readonly string[]; onClear: () => void }) {
  const [asking, setAsking] = useState(false)
  // The ids as one string, so the read runs when the pick changes rather than on every render.
  const key = ids.join("\n")
  const rows = useLiveQuery(
    async () => (await db.conversations.bulkGet([...ids])).filter(Boolean) as Conversation[],
    [key],
  )
  const records = useMemo(() => rows ?? [], [rows])
  const picked = useMemo(() => records.map(selectableOf), [records])
  const verbs = useMemo(() => sharedVerbs(picked), [picked])
  // What the batch would act on, not what was picked: a row that has gone from under the selection is
  // no longer one of the pick, and a count that said otherwise would disagree with the verbs beside it.
  const held = rows === undefined ? ids.length : records.length
  // What the question says a Delete does, by the kinds really picked: a chat's sentence is not a
  // session's, and a pick holding both says both.
  const notes = useMemo(
    () => [...new Set(picked.map((row) => row.kind))].map((kind) => DELETE_NOTE[kind]),
    [picked],
  )

  // Nothing here waits on a host, so the bar never holds (`startBatch`).
  const write = (verb: BulkVerb) => {
    void startBatch(verb, records)
    onClear()
  }

  return (
    <>
      <ChatHeader
        pinned
        heading
        leading={
          <Button variant="ghost" size="icon-lg" aria-label="Leave the selection" onClick={onClear}>
            <XIcon />
          </Button>
        }
        title={
          <span data-slot="selection-count" className="tabular-nums">
            {selectionWords(held)}
          </span>
        }
        actions={
          <div data-slot="selection-bar" className="flex items-center gap-1">
            {BULK_VERBS.map((verb) => {
              const Icon = VERB_ICON[verb]
              return (
                <Button
                  key={verb}
                  data-slot={`select-${verb}`}
                  variant="ghost"
                  size="icon-lg"
                  aria-label={VERB_LABEL[verb]}
                  disabled={!verbs.includes(verb)}
                  onClick={() => (verb === "delete" ? setAsking(true) : write(verb))}
                >
                  <Icon />
                </Button>
              )
            })}
          </div>
        }
      />
      <ConfirmDestructive
        open={asking}
        onOpenChange={setAsking}
        title={`Delete ${selectionNouns(picked)}?`}
        description={notes.join(" ")}
        confirmLabel="Delete"
        onConfirm={async () => write("delete")}
      />
    </>
  )
}
