/**
 * A file's words drawn as a document: the markdown renderer a reply is drawn with, at the reply's own
 * type, in the column a reader reads prose in (ADR 0166, ADR 0083).
 *
 * One body serves every place the app shows a file's markdown — the Previewer's note, and a bot's own
 * file — so a note an agent filed, a file a chat was sent and a bot's `SOUL.md` are drawn by one
 * renderer at one measure, and cannot drift apart.
 */
import { Markdown } from "@/components/chat/markdown"
import { COLUMN, REPLY_TEXT } from "@/lib/layout"
import { NOTE_DRAWN_MAX } from "@/lib/note-read"
import { cn } from "@/lib/utils"

export function Note({ text, className }: { text: string; className?: string }) {
  return (
    <div data-slot="note" className={cn(COLUMN, REPLY_TEXT, "min-w-0", className)}>
      {text.length > NOTE_DRAWN_MAX ? (
        // Past what the renderer carries, the words are drawn as the text they are: the parse is what
        // a reader would be waiting on, and a note is still worth reading unrendered.
        <p data-drawn="text" className="whitespace-pre-wrap break-words">
          {text}
        </p>
      ) : (
        <Markdown>{text}</Markdown>
      )}
    </div>
  )
}
