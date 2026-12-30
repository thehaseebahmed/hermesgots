import { useState } from "react"
import { BellOffIcon, GitForkIcon } from "lucide-react"

import { Popup, PopupContent, PopupHeader, PopupTitle } from "@/components/popup"
import { Group, SwitchRow, fieldInnerClass, fieldLabelClass } from "@/components/settings-chrome"
import { InputGroup, InputGroupInput } from "@/components/ui/input-group"
import { updateConversation, type Conversation, type Profile } from "@/lib/db"
import { usePluginFeatureOn } from "@/lib/features"
import { setThreadMuted } from "@/lib/push"
import { renameRoomTo } from "@/lib/room-writes"
import { randomId } from "@/lib/utils"

/**
 * A chat's bar's title as the press that opens its settings (ADR 0153): the header's `onTitlePress`
 * answers the whole block, and this button is what a reader, a tab stop and a keyboard press, its
 * own clicks bubbling to that block.
 */
export function ChatTitlePress({ title, open }: { title: string; open: boolean }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={open}
      data-chat-settings-open
      className="flex w-full min-w-0 items-center text-left outline-none"
    >
      <span className="min-w-0 truncate">{title}</span>
    </button>
  )
}

/**
 * A conversation's own settings, from the press its bar's title answers.
 *
 * What a bar trails is its own `…`, drawn from `BarMenu` (ADR 0196, G7): a chat's Pin, Archive and
 * Delete stand there, each with its confirmation, and the sheet is what a chat's name and its mute
 * are changed in. This sheet is the settings a conversation's *record* holds: the name typed where it
 * is shown, and the mute as a switch of the app's own card.
 *
 * What is being edited is read off the record it is handed rather than off scalar props beside it. A
 * **room** is its Host's: its name is the Host's own write, offered only where the Host advertises
 * `rooms_write`, and it carries an id minted once per opening of the question, so a retry after a
 * dropped answer is the same rename (ADR 0123). Its pin, its archive and its disband are its bar's
 * `…`, where every conversation's marks stand (ADR 0196, G7). A bot's **Main** opens no sheet at all:
 * its title is the Host's, its place is permanent, and nothing on any surface renames, pins, archives,
 * mutes or deletes it (ADR 0182) — the bot's own Mute notifications, on its settings page, is the one
 * mute its conversation keeps.
 * A project session is edited here too, on `code`: the repositories it works
 * in — its pin, its resolve, its archive and its delete are its bar's `…` (ADR 0196, G7, ADR 0235).
 * The bot's own mute and delete stay on its settings page.
 */
export function ChatSettings({
  chat,
  answerer,
  open,
  onOpenChange,
  code,
}: {
  chat: Conversation
  /**
   * What a project session adds to the sheet: every repository it works in. Its context stays in the
   * bar's ring, and its marks and its delete in the bar's `…`. Absent for a chat.
   */
  code?: {
    repos: readonly string[]
  }
  /**
   * The bot that answers for a room: its writes go through it, and its Host is the gate. A chat writes
   * to this device and names none.
   */
  answerer?: Profile
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const room = Boolean(chat.room)
  // A bot's Main is the host's record with the host's title: it may not be renamed, pinned, archived or
  // deleted from any surface (ADR 0182), and its screen opens no sheet (its title is the press onto the
  // bot's settings), so none of those — nor the mute — is drawn for it here.
  const main = Boolean(chat.main)
  // A room's writes are its Host's, and a control that can only come back refused is worse than none.
  const canWrite = usePluginFeatureOn(answerer, "rooms_write")
  const roomHost = room && canWrite && answerer ? answerer : undefined
  // One id per opening of the name's question: a name saved again after a dropped answer is the same
  // rename, which is the whole of what makes a retry safe (ADR 0123). It is let go when the sheet
  // closes, so the next opening asks its own.
  const [renameId, setRenameId] = useState("")
  const setSheetOpen = (next: boolean) => {
    if (!next) {
      setRenameId("")
      // An edit abandoned here is not a field that stands refused for good.
      setTyped(undefined)
      setRefusal(undefined)
    }
    onOpenChange(next)
  }
  // The field holds what is being typed, and the record what was last written: an edit abandoned or
  // refused leaves the name as it was, and the Host's words stand under the field that asked for it.
  const [typed, setTyped] = useState<string>()
  const name = typed ?? chat.title
  const [refusal, setRefusal] = useState<string>()
  const saveName = async () => {
    const next = name.trim()
    if (!next || next === chat.title) {
      setTyped(undefined)
      setRefusal(undefined)
      return
    }
    if (!roomHost) {
      await updateConversation(chat.id, { title: next, titleEdited: true })
      return
    }
    const id = renameId || randomId()
    if (!renameId) setRenameId(id)
    try {
      await renameRoomTo(roomHost, chat.id, next, id)
      setRefusal(undefined)
      // A name the Host took is done with: the next save in this opening asks under an id of its own,
      // since the same id carrying a different name is a replay to a Host that keys on it (ADR 0123).
      setRenameId("")
    } catch (error) {
      setRefusal(error instanceof Error && error.message ? error.message : "That didn't save.")
    }
  }

  return (
    <Popup open={open} onOpenChange={setSheetOpen}>
      {/* The field is the sheet's first control, and a phone opens its keyboard for whichever
            control takes the focus — over a sheet the reader only just opened. */}
      <PopupContent initialFocus={false}>
        <PopupHeader className="pb-2">
          <PopupTitle>{room ? "Edit room" : code ? "Edit session" : "Edit chat"}</PopupTitle>
        </PopupHeader>
        <div className="flex flex-col gap-6 px-4 pb-4 sm:px-6">
          {/* A room's name is its Host's, so the field waits for a Host that can write one; a chat's
                and a run's are this device's own row. Main's is Hermes's, and is drawn as the app's own
                word wherever a row or a bar names it. */}
          {(!room || roomHost) && !main && (
            <div className="flex flex-col gap-2">
              <label htmlFor="chat-name" className={fieldLabelClass}>
                Name
              </label>
              <InputGroup className="h-12 rounded-full bg-muted">
                <InputGroupInput
                  id="chat-name"
                  data-chat-name
                  className={fieldInnerClass}
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={name}
                  onChange={(event) => {
                    setTyped(event.target.value)
                    // The words were about the name that was refused: another one is a new ask.
                    setRefusal(undefined)
                  }}
                  onBlur={() => void saveName()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur()
                  }}
                />
              </InputGroup>
              {refusal && (
                <p role="alert" className="px-1 text-sm text-destructive">
                  {refusal}
                </p>
              )}
            </div>
          )}
          {code && code.repos.length > 0 && (
            <section data-session-repos className="flex flex-col gap-2">
              <h3 className="px-1 text-sm font-medium">
                {code.repos.length === 1 ? "Repository" : "Repositories"}
              </h3>
              <Group>
                {code.repos.map((name) => (
                  <div key={name} className="flex min-h-14 items-center gap-4 bg-muted px-5 py-3">
                    <GitForkIcon className="size-5 shrink-0" />
                    <span className="min-w-0 flex-1 truncate text-base">{name}</span>
                  </div>
                ))}
              </Group>
            </section>
          )}
          {/* A room has no mute — it runs no model call of its own, so nothing pushes for it —
                and no group of its own: its marks are its bar's `…`. */}
          {!room && (
            <Group>
              <SwitchRow
                id="chat-muted"
                icon={BellOffIcon}
                title="Mute notifications"
                subtitle="Every push from this chat"
                checked={Boolean(chat.muted)}
                onCheckedChange={(checked) => void setThreadMuted(chat.id, checked)}
              />
            </Group>
          )}
        </div>
      </PopupContent>
    </Popup>
  )
}
