/**
 * What another app shares into Gots: through Android's share sheet (the `ShareTarget` plugin
 * `MainActivity` registers) or the installed site's share target (`public/share-sw.js`, which keeps
 * the share in a cache and opens `/share?id=`). The share screen picks a bot, and the share starts a
 * new thread there: its words in the box, its files staged beside them, nothing sent until you send.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core"

import { isNative } from "@/lib/platform"
import { randomId } from "@/lib/utils"

/** One share, as the screen shows it. */
export interface IncomingShare {
  id: string
  /** The page or item's title, when the sender gave one. */
  title?: string
  /** Shared text, without the links in it. */
  text?: string
  links: string[]
  files: File[]
  /** What arrived but couldn't be taken, in words to say. */
  refused: string[]
}

const LINK = /\bhttps?:\/\/[^\s<>"']+/gi

/** Splits a share into its links and the rest, the way senders mix them (a title, then the URL). */
export function toShare(input: {
  title?: string
  text?: string
  url?: string
  files?: File[]
  refused?: string[]
}): IncomingShare {
  const links = new Set<string>()
  const add = (link: string) => links.add(link.replace(/[.,;:!?)\]]+$/, ""))
  if (input.url?.trim()) add(input.url.trim())
  const text = (input.text ?? "").replace(LINK, (link) => {
    add(link)
    return ""
  })
  const rest = text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
  const title = input.title?.trim()
  return {
    id: randomId(),
    title: title || undefined,
    text: rest && rest !== title ? rest : undefined,
    links: [...links],
    files: input.files ?? [],
    refused: input.refused ?? [],
  }
}

/**
 * The words a share puts in the new thread's box, which is one line: its text, the title a link
 * came with, then the links.
 */
export function shareText(share: IncomingShare) {
  return [
    share.text ?? (share.links.length ? undefined : share.title),
    share.links.length ? share.title : undefined,
    ...share.links,
  ]
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
}

let current: IncomingShare | null = null
const listeners = new Set<() => void>()

function setShare(share: IncomingShare | null) {
  current = share
  listeners.forEach((listen) => listen())
}

export const receiveShare = (share: IncomingShare) => setShare(share)
export const clearShare = () => setShare(null)
export const shareNow = () => current
export function onShare(listen: () => void) {
  listeners.add(listen)
  return () => void listeners.delete(listen)
}

const SHARE_CACHE = "gots-share"

/**
 * Reads a share the service worker took, then forgets it. False only where there was never a share
 * to read; one that arrived and couldn't be read back still opens, carrying the reason.
 */
export async function readWebShare(id: string) {
  if (typeof caches === "undefined") return false
  const refused: string[] = []
  try {
    const cache = await caches.open(SHARE_CACHE)
    const meta = await cache.match(`/__share/${id}`)
    if (!meta) return false
    const {
      title,
      text,
      url,
      files = [],
      leftOut,
      failed,
    } = (await meta.json()) as {
      title?: string
      text?: string
      url?: string
      files?: { key: string; name: string; type: string }[]
      leftOut?: number
      failed?: boolean
    }
    if (failed) {
      setShare(toShare({ refused: ["Couldn't read what was shared"] }))
      return true
    }
    const shared: File[] = []
    for (const file of files) {
      const response = await cache.match(file.key)
      if (!response) {
        refused.push(`Couldn't read ${file.name}`)
        continue
      }
      shared.push(new File([await response.blob()], file.name, { type: file.type }))
    }
    if (leftOut) refused.unshift(`${leftOut} more ${leftOut === 1 ? "file" : "files"} left out`)
    setShare(toShare({ title, text, url, files: shared, refused }))
    return true
  } catch {
    setShare(toShare({ refused: ["Couldn't read what was shared"] }))
    return true
  } finally {
    void caches.delete(SHARE_CACHE).catch(() => {})
  }
}

interface NativeShare {
  title: string
  text: string
  files: { path: string; name: string; type: string }[]
  /** What the copy couldn't take, as the reason it gave: `count`, `size` or `read`. */
  refused?: { name: string; reason: string }[]
}

interface ShareTargetPlugin {
  addListener(event: "share", listener: (share: NativeShare) => void): Promise<PluginListenerHandle>
}

const ShareTarget = registerPlugin<ShareTargetPlugin>("ShareTarget")

async function fromNative(share: NativeShare) {
  const files: File[] = []
  const refused: string[] = []
  let leftOut = 0
  for (const file of share.refused ?? []) {
    if (file.reason === "count") leftOut += 1
    else
      refused.push(
        file.reason === "size" ? `${file.name} is too big` : `Couldn't read ${file.name}`,
      )
  }
  if (leftOut) refused.unshift(`${leftOut} more ${leftOut === 1 ? "file" : "files"} left out`)
  for (const file of share.files) {
    try {
      const blob = await (await fetch(Capacitor.convertFileSrc(file.path))).blob()
      files.push(new File([blob], file.name, { type: file.type || blob.type }))
    } catch {
      refused.push(`Couldn't read ${file.name}`)
    }
  }
  return toShare({ title: share.title, text: share.text, files, refused })
}

/**
 * Calls `open` when another app shares into the Android app, including the share that launched it.
 * In development, `window.gotsShare({ title, text, url })` does the same.
 */
export function listenForShares(open: (share: IncomingShare) => void) {
  if (import.meta.env.DEV) {
    const dev = window as unknown as { gotsShare?: (input: object) => void }
    dev.gotsShare = (input) => open(toShare(input))
  }
  if (!isNative() || !Capacitor.isPluginAvailable("ShareTarget")) return () => {}
  let handle: PluginListenerHandle | undefined
  let cancelled = false
  void ShareTarget.addListener("share", (share) => {
    void fromNative(share).then(open)
  }).then((added) => {
    if (cancelled) void added.remove()
    else handle = added
  })
  return () => {
    cancelled = true
    void handle?.remove()
  }
}
