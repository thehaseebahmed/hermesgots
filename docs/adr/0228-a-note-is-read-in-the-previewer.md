# A note is read in the Previewer, as the markdown it is

**Amends [ADR 0111](0111-a-file-the-app-names-is-drawn-by-the-previewer.md).**

ADR 0111 gave the Previewer every file it could draw and handed the rest to the platform, and
[ADR 0135](0135-a-previewed-page-loads-its-own-folders-files.md) added an HTML file as a **page**, drawn
in a sandboxed frame. Markdown stayed outside: a note a session filed in its library, a `.md` a chat was
sent, a report an agent returned — every one of them left the app for the platform's own viewer, while a
bot's `SOUL.md` on its profile read as prose in the app. Two markdown files, two behaviours, and the
worse one was the file a session wrote *for the reader*.

**The decision: a markdown file is a note, and the Previewer draws it as the markdown it is.**

`media-kind.ts` answers a `note` kind for a `text/markdown` file, or for a `.md`/`.markdown` name where
the type names nothing at all or a generic binary — the same shape as the page's rule, so a host that
serves a note as `text/plain` is believed and a host that serves nothing is read by the name.
`drawnCell` answers a `note` cell, and a note cell is never the platform's.

The Previewer reads the note's words and draws them through **`Note`**, the one body the thread's
renderer makes prose with: a bot's file screen draws through it too, so a report an agent filed and a
bot's own file cannot drift apart. The read is `text-read.ts`'s, the one path a page's markup already
takes — a bounded fetch of the URL the host signed, refused over the cap the media route enforces, and
answered `ready` or `failed` with a sentence rather than a throw, so a failed note shows the same Try
again a failed page does. The bar carries **Download**, drawn for a note alone: every other kind the
Previewer draws from a URL an element reads, but a note's words are already in the bar's hands, and a
reader who wants to keep one has nowhere else to ask.

A note in a thread is a row of its own — a page's row with a note's mark — never a cell: its words are
the whole of what it is, and a reply of two reports would be a wall of type in the thread. It joins the
list stepping walks, so a folder's photos and its note are one sequence, and the count says so. A note
past what the renderer carries is drawn as the text it is: a megabyte of markdown held the main thread
for seconds when it was timed, and Download still hands the file over whole.

**What it costs.** A stepping count now includes notes: a folder of three photos and one note says
"4 of 4" where it said "3 of 3", and a note's row in a thread no longer offers a download of its own —
that is the Previewer's Download, one press further in. And a note is now the second kind of file the
app fetches bytes of, where a photo only needs an `<img>`; a page already did, over the same route with
the same CORS answer, so this is a row in an existing table rather than a new way in.
