/**
 * One of a bot's files, on a screen of its own: the file's name in the bar, its words drawn as the
 * markdown it is, and the two controls the bar carries — the `…` that downloads or deletes it, and the
 * pencil that turns it into its own text, editable, with Save in that pencil's place.
 *
 * A file is a document, not a setting: reading it is reading the bot's own writing, so the screen
 * renders it as the thread renders a reply. Editing shows the text the markdown was written in, since
 * that is what the host holds and what a writer is changing. A file nobody wrote yet reads as empty —
 * the empty state standing where its words would — and the pencil is the whole of how it is filled.
 */
import {
  CheckIcon,
  CloudIcon,
  DownloadIcon,
  FileTextIcon,
  HeartIcon,
  PencilIcon,
  Trash2Icon,
  UserIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"
import { useEffect, useState } from "react"

import { BackButton } from "@/components/back-button"
import { ConfirmDestructive } from "@/components/confirm-destructive"
import { Note } from "@/components/chat/note"
import { ChatHeader } from "@/components/chat/chat-header"
import { EmptyPane } from "@/components/empty-pane"
import { HEADER_MENU_BARE, HeaderMenu } from "@/components/header-menu"
import { Refusal } from "@/components/banner"
import { saveBlob } from "@/lib/save-file"
import { Button } from "@/components/ui/button"
import { useScreenRefusal } from "@/components/settings-chrome"
import { useLeaveGuard } from "@/components/settings-chrome"
import type { Profile } from "@/lib/db"
import {
  removeProfileFile,
  saveProfileFile,
  useProfileFiles,
} from "@/lib/profile-files"
import { tell } from "@/lib/tell"
import { useUnsavedChanges } from "@/lib/unsaved"
import { cn } from "@/lib/utils"

/** What each file is called where a reader meets it. */
export const FILE_TITLES: Record<string, string> = {
  soul: "Soul",
  user: "User",
  memory: "Memory",
}

/** The bot's files, in the order the plugin holds them and the profile draws their tiles. */
export const FILE_IDS = ["soul", "user", "memory"] as const

/** What each file wears where a reader meets it: on its card, and on its screen while it is empty. */
export const FILE_ICONS: Record<string, LucideIcon> = {
  soul: HeartIcon,
  user: UserIcon,
  memory: CloudIcon,
}

export function ProfileFileScreen({
  profile,
  file,
  onClose,
  onDeleted,
}: {
  profile: Profile
  /** The file's id: `soul`, `user` or `memory`. */
  file: string
  /** The way back, wherever the screen was opened from. */
  onClose: () => void
  /** Where a deletion leaves the reader: the profile, with the card it was opened from. */
  onDeleted: () => void
}) {
  const files = useProfileFiles(profile)
  const held = files?.find((one) => one.id === file)
  const [draft, setDraft] = useState("")
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const refusal = useScreenRefusal()
  // The host's words land after the screen opens, so the field takes them the moment they do — and
  // again after a save, where the write's own answer is what the screen now holds.
  useEffect(() => {
    if (!editing && held) setDraft(held.text)
  }, [held?.text, held?.id, editing]) // eslint-disable-line react-hooks/exhaustive-deps

  const changed = editing && held !== undefined && draft !== held.text
  useUnsavedChanges(changed)
  // The bar's back is the screen's own: it leaves an edit first, asking where words would go.
  const guard = useLeaveGuard(() => (editing && !changed ? setEditing(false) : onClose()))
  const title = held?.path?.split("/").pop() || `${FILE_TITLES[file] ?? "File"}.md`

  const save = () => {
    setBusy(true)
    void refusal
      .write("save that", async () => saveProfileFile(profile, file, draft))
      // A write the host refused leaves the words where they were typed: closing the editor over a
      // draft nobody kept is the one thing a save must not do on its way to failing.
      .then((written) => {
        if (written) setEditing(false)
      })
      .finally(() => setBusy(false))
  }

  const download = () => {
    saveBlob(new Blob([held?.text ?? ""], { type: "text/markdown;charset=utf-8" }), title)
    tell.success(`Saved ${title}`)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto" data-profile-file-screen={file}>
      <ChatHeader
        pinned
        title={title}
        leading={
          <BackButton
            label={editing ? "Leave the editor" : "Close"}
            icon={<XIcon />}
            onClick={guard.back}
          />
        }
        actions={
          <>
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={editing ? "Save" : "Edit"}
              data-file-edit={editing ? "save" : "edit"}
              disabled={busy || (editing && !changed)}
              onClick={() => (editing ? save() : setEditing(true))}
            >
              {editing ? <CheckIcon /> : <PencilIcon />}
            </Button>
            <HeaderMenu label="File options" className={HEADER_MENU_BARE}>
              <button
                type="button"
                data-file-action="download"
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm"
                onClick={download}
              >
                <DownloadIcon className="size-4" />
                Download
              </button>
              <button
                type="button"
                data-file-action="delete"
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-destructive"
                onClick={() => setConfirming(true)}
              >
                <Trash2Icon className="size-4" />
                Delete file
              </button>
            </HeaderMenu>
          </>
        }
      />

      <div className="flex min-h-0 flex-1 flex-col px-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))]">
        <Refusal hold={refusal} />
        {editing ? (
          <textarea
            id={`profile-file-${file}`}
            data-profile-file={file}
            aria-label={title}
            // The page it stands on, with nothing drawn around it: the words are the only thing
            // that changes when the reader presses the pencil, from the markdown read to the
            // markdown written.
            className={cn(
              "min-h-96 w-full flex-1 resize-none bg-transparent p-0 text-sm leading-6",
              "focus-visible:outline-none",
            )}
            spellCheck={false}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
        ) : held === undefined ? null : held.text.trim() ? (
          <Note text={held.text} />
        ) : (
          // A file nobody wrote yet reads as empty, and says so in the place the words would be: the
          // bar's pencil is the one way in, so a second control under the line only repeated it.
          <EmptyPane icon={FILE_ICONS[file] ?? FileTextIcon} slot="profile-file-empty">
            Nothing written here yet.
          </EmptyPane>
        )}
      </div>

      <ConfirmDestructive
        open={confirming}
        title={`Delete ${title}?`}
        description="The file and what it held are gone."
        confirmLabel="Delete"
        onOpenChange={setConfirming}
        onConfirm={async () => {
          await removeProfileFile(profile, file)
          onDeleted()
        }}
      />
      {guard.dialog}
    </div>
  )
}
