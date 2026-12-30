import { AskOnce } from "./sheets"

/** Code Archive is a close, not just hiding a chat. The confirmation says what changes. */
export function CodeArchiveConfirm({
  count = 1,
  onArchive,
  onCancel,
}: {
  /** How many a selection archives at once. */
  count?: number
  onArchive: () => void
  onCancel: () => void
}) {
  return (
    <AskOnce
      title={count === 1 ? "Archive session?" : `Archive ${count} sessions?`}
      body="Closes open pull requests, deletes pushed branches and removes clean project copies. Keeps the conversation and copies with uncommitted or unpushed work."
      yes="Archive"
      sound="tap"
      danger={false}
      no="Cancel"
      onYes={onArchive}
      onNo={onCancel}
    />
  )
}
