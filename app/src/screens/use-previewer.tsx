/**
 * The Previewer with a real host: a screen opens it on a list of the host's files and one of them,
 * and the hook signs the files shown and the pictures beside them, reads a note's or a page's words,
 * and keeps what it read while the panel is open. Signed links come from the page's own store
 * (`media-url.ts`), which mints another once one has run out.
 */
import { useEffect, useState, type ReactNode } from "react"

import { Presence } from "@/components/presence"
import { Previewer, type PreviewFile } from "@/components/previewer"
import { cachedMedia, forgetCached, rememberMedia } from "@/lib/media-cache"
import { loadMedia, forgetMedia } from "@/lib/media-url"
import type { HostConnection } from "@/lib/plugin-info"
import { previewView, readsText } from "@/lib/preview-file"
import { readFileText } from "@/lib/preview-host"

/** A file on the host, as the screen that lists it knows it. */
export interface HostFile {
  path: string
  name: string
  type?: string
  size?: number
  from?: string
  at?: number
  where?: string
  width?: number
  height?: number
}

interface Read {
  got: Pick<PreviewFile, "src" | "text" | "folder" | "type" | "size" | "failed">
}

/** Adds what a successful read answered to what is already known about one file. */
function keep(all: Record<string, Read>, path: string, got: Read["got"]) {
  const merged = { ...all[path]?.got, ...got }
  delete merged.failed
  return { ...all, [path]: { got: merged } }
}

/** The host's own sentence where it gave one, else the way the app says it could not reach it. */
function saidBy(error: unknown, hostName: string) {
  const said = error instanceof Error && error.message ? error.message : ""
  return said.startsWith("The host") || said.startsWith("This file")
    ? said
    : `Couldn’t reach ${hostName}.`
}

export function usePreviewer({
  host,
  hostName,
  others,
  onQuote,
  closeOnQuote,
  embedded,
  sign,
}: {
  host: HostConnection | undefined
  /** The host's name, for the sentence a failed read says. */
  hostName: string
  /** The files around a picture, listed under it: Same chat or Same folder. */
  others: string
  /** Drawn inside the work pane it swaps with, rather than a panel or sheet of its own. */
  embedded?: boolean
  /** Puts the file in the chat's composer; answers whether it was taken. */
  onQuote?: (file: HostFile) => boolean
  /** Closes the Previewer once a file has been quoted, as a phone sheet does for the composer. */
  closeOnQuote?: boolean
  /**
   * Signs a file's address another way than the host's media route: a room's files are signed over
   * the room, the message and the file (ADR 0119).
   */
  sign?: (path: string) => Promise<{ url: string; type?: string; size?: number; folder?: string }>
}): {
  open: (files: HostFile[], index: number) => void
  close: () => void
  node: ReactNode
  /** Whether a file is open now, so a work pane can swap its list for the Previewer. */
  showing: boolean
} {
  const [shown, setShown] = useState<{ files: HostFile[]; index: number }>()
  const [reads, setReads] = useState<Record<string, Read>>({})
  const [again, setAgain] = useState(0)

  const file = shown?.files[shown.index]
  const path = file?.path

  // Every picture in the list is signed together, so a tab that lists the chat's or the folder's
  // pictures draws each thumbnail without a click each. A picture this device has painted draws
  // from its copy before any ask.
  useEffect(() => {
    if (!host || !shown) return
    let stale = false
    for (const one of shown.files) {
      if (previewView(one.type, one.name) !== "image") continue
      void (async () => {
        const cached = await cachedMedia(host.baseUrl, one.path).catch(() => undefined)
        if (stale) return
        if (cached) {
          setReads((all) =>
            keep(all, one.path, {
              src: cached.url,
              ...(cached.type ? { type: cached.type } : {}),
              ...(cached.size !== undefined ? { size: cached.size } : {}),
            }),
          )
          return
        }
        try {
          const signed = await (sign ? sign(one.path) : loadMedia(host, one.path))
          if (stale) return
          setReads((all) =>
            keep(all, one.path, {
              src: signed.url,
              ...(signed.type ? { type: signed.type } : {}),
              ...(signed.size !== undefined ? { size: signed.size } : {}),
              ...(signed.folder ? { folder: signed.folder } : {}),
            }),
          )
        } catch (error) {
          if (stale || one.path !== path) return
          setReads((all) => ({ ...all, [one.path]: { got: { failed: saidBy(error, hostName) } } }))
        }
      })()
    }
    return () => {
      stale = true
    }
    // `again` reads a failed picture a second time.
  }, [host, shown, path, hostName, again, sign])

  // The file shown that is not a picture: a clip or a recording points at its URL, and a note or a
  // page reads its words through it. A file whose URL is spent is minted another by the store.
  const shownGot = file ? reads[file.path]?.got : undefined
  useEffect(() => {
    if (!host || !file) return
    const view = previewView(file.type, file.name)
    if (view === "image") return
    if (shownGot?.failed) return
    if (shownGot?.src && (!readsText(view) || shownGot.text !== undefined)) return
    const stop = new AbortController()
    const { path, name, type } = file
    void (async () => {
      try {
        const signed = await (sign ? sign(path) : loadMedia(host, path))
        if (stop.signal.aborted) return
        const shownView = previewView(signed.type ?? type, name)
        const text = readsText(shownView) ? await readFileText(signed.url, stop.signal) : undefined
        if (stop.signal.aborted) return
        setReads((all) =>
          keep(all, path, {
            src: signed.url,
            ...(signed.type ? { type: signed.type } : {}),
            ...(signed.size !== undefined ? { size: signed.size } : {}),
            ...(signed.folder ? { folder: signed.folder } : {}),
            ...(text !== undefined ? { text } : {}),
          }),
        )
      } catch (error) {
        if (stop.signal.aborted) return
        setReads((all) => ({ ...all, [path]: { got: { failed: saidBy(error, hostName) } } }))
      }
    })()
    return () => stop.abort()
    // `again` reads a failed file a second time.
  }, [host, file, hostName, again, shownGot, sign])

  const files: PreviewFile[] = (shown?.files ?? []).map((one) => {
    const got = reads[one.path]?.got
    return {
      key: one.path,
      name: one.name,
      ...(one.type ? { type: one.type } : {}),
      ...(one.size !== undefined ? { size: one.size } : {}),
      ...(one.from ? { from: one.from } : {}),
      ...(one.at !== undefined ? { at: one.at } : {}),
      ...(one.where ? { where: one.where } : {}),
      ...(one.width ? { width: one.width, height: one.height } : {}),
      ...got,
      loading: !got && one.path === path,
    }
  })

  const node = (
    <Presence>
      {shown && (
        <Previewer
          files={files}
          index={shown.index}
          embedded={embedded}
          others={others}
          onIndex={(index) => setShown({ ...shown, index })}
          onClose={() => setShown(undefined)}
          onRetry={() => {
            if (!path || !host) return
            if (!sign) forgetMedia(host, path)
            setReads((all) => {
              const rest = { ...all }
              delete rest[path]
              return rest
            })
            void forgetCached(host.baseUrl, path).finally(() => setAgain(again + 1))
          }}
          onPainted={
            host
              ? (one) => {
                  if (!one.src) return
                  void rememberMedia(host.baseUrl, one.key, {
                    url: one.src,
                    type: one.type ?? "",
                    size: one.size,
                  })
                }
              : undefined
          }
          onQuote={
            onQuote && file
              ? () => {
                  if (onQuote(file) && closeOnQuote) setShown(undefined)
                }
              : undefined
          }
        />
      )}
    </Presence>
  )

  return {
    open: (list, index) => {
      if (list[index]) setShown({ files: list, index })
    },
    close: () => setShown(undefined),
    node,
    showing: Boolean(shown),
  }
}
