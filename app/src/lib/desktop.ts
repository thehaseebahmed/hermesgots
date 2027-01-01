/**
 * The Mac app: a Tauri window around this same page. A webview draws no window of its own — a
 * `window.open` and an `<a target="_blank">` both go nowhere — so every address that belongs to
 * another app is handed to the shell, which opens it in the browser.
 *
 * The page is the web build, so `isNative()` stays false and each Capacitor path falls back to what
 * the browser does. Dictation is the one place the shell adds its own commands: the Mac's models and
 * hold to dictate (`desktop-dictation.ts`). `gots://` links the Mac is opened with come in here too. `docs/agents/desktop.md` says what the shell does not
 * carry yet.
 */

/** What Tauri installs on the page: `invoke` is the call its own JavaScript API is written on. */
interface Shell {
  invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>
}

/** The shell's runtime, or nothing when this page is a browser tab or the Android app. */
function shell(): Shell | undefined {
  const internals = (globalThis as { __TAURI_INTERNALS__?: Partial<Shell> }).__TAURI_INTERNALS__
  return typeof internals?.invoke === "function" ? (internals as Shell) : undefined
}

/**
 * Calls one of the shell's own commands (`src-tauri/src/dictation.rs`). Throws where there is no
 * shell, and with the shell's own words where a command refuses.
 */
export async function desktopInvoke<T>(
  command: string,
  args?: Record<string, unknown>,
  runtime = shell(),
): Promise<T> {
  if (!runtime) throw new Error("This isn’t the Mac app.")
  try {
    return (await runtime.invoke(command, args)) as T
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error))
  }
}

/** Whether this page runs inside the Mac app rather than in a browser. */
export function isDesktop(): boolean {
  return shell() !== undefined
}

/**
 * Opens an address in the browser through the shell's opener plugin, which is the only route out of
 * a webview. Answers whether the shell took it, so a caller with a fallback can use it.
 */
export async function openInBrowser(url: string, runtime = shell()): Promise<boolean> {
  if (!runtime) return false
  try {
    await runtime.invoke("plugin:opener|open_url", { url })
    return true
  } catch (error) {
    console.debug("[gots] the shell would not open a link", error)
    return false
  }
}

/**
 * The address a press would leave the app for, when it is one another app owns: a link drawn to open
 * in a new tab, in a scheme the shell's opener may open — http, https, mailto or tel, which is the
 * set its default permission grants. A route the page draws itself — a `Link`, a press that pushes
 * history — has no target and stays the page's; a `javascript:` or `data:` address is nobody's.
 */
export function externalFrom(anchor: { href: string; target: string } | null): string | undefined {
  if (!anchor || anchor.target !== "_blank") return undefined
  return /^(?:https?:\/\/|mailto:|tel:)/i.test(anchor.href) ? anchor.href : undefined
}

/**
 * Hands every `target="_blank"` web link to the browser, which is what the Mac app does instead of a
 * new tab. Answers the way to stop listening.
 *
 * The press is stopped at the document as well as prevented: a link that carries its own handler —
 * a code row's, which opens the same address through `openLink` — would otherwise open it a second
 * time, in a second window. The opener plugin's own click handler (on `window`, in the bubble phase)
 * covers a plain press on a bare link, but not those, and it skips a Cmd-click, which this takes.
 */
export function openLinksOutside(
  doc: Pick<Document, "addEventListener" | "removeEventListener"> = document,
): () => void {
  const listener = (event: Event) => {
    const target = event.target as Element | null
    const anchor = target?.closest?.('a[target="_blank"]') as HTMLAnchorElement | null
    const url = externalFrom(anchor)
    if (!url) return
    event.preventDefault()
    event.stopPropagation()
    void openInBrowser(url)
  }
  doc.addEventListener("click", listener, true)
  return () => doc.removeEventListener("click", listener, true)
}

/** The launch link this window already took, which a reload must not take again. */
const TOOK = "gots-launch-link"

/** What a reload knows a link by: the link less a sign-in's code, which is never kept. */
function markOf(link: string): string {
  if (!URL.canParse(link)) return link
  const url = new URL(link)
  if (!url.searchParams.has("code")) return link
  url.searchParams.delete("code")
  return url.href
}

/**
 * Hands over each `gots://` address the Mac app is opened with: the one that started it, and those
 * that arrive while it runs.
 */
export async function onDesktopLink(take: (url: string) => void, runtime = shell()) {
  if (!runtime) return
  const heard = new Set<string>()
  const { listen } = await import("@tauri-apps/api/event")
  await listen<string[]>("deep-link://new-url", ({ payload }) => {
    for (const url of payload) {
      heard.add(url)
      sessionStorage.setItem(TOOK, markOf(url))
      take(url)
    }
  })
  // The shell keeps answering the last link it was opened with, a reload of this page included.
  const started = (await runtime.invoke("plugin:deep-link|get_current")) as string[] | null
  for (const url of started ?? []) {
    if (heard.has(url) || sessionStorage.getItem(TOOK) === markOf(url)) continue
    sessionStorage.setItem(TOOK, markOf(url))
    take(url)
  }
}

/** Wires the page to the shell, once, at boot: links leave through the browser. */
export function handleDesktop() {
  if (!isDesktop()) return
  openLinksOutside()
}

/**
 * Which builds the native apps update to: Stable, the releases, or Dev (stored as "latest"), every
 * merge (ADR 0311, ADR 0360, ADR 0367). The Mac app's commands are below; the Android app's channel
 * lives in `updates.ts`.
 */
export type UpdateChannel = "stable" | "latest"

/**
 * The channel the Mac app follows, or nothing where there is none to pick: a browser, or a Mac
 * build made without the updater's key, which doesn't update itself. The Android app's channel is
 * `updates.ts`'s.
 */
export async function updateChannel(runtime = shell()): Promise<UpdateChannel | undefined> {
  if (!runtime) return undefined
  try {
    const channel = await runtime.invoke("update_channel")
    return channel === "stable" || channel === "latest" ? channel : undefined
  } catch (error) {
    console.debug("[gots] the shell has no update channel", error)
    return undefined
  }
}

/** Switches the channel; the shell keeps it and checks the new channel's feed at once. */
export async function setUpdateChannel(channel: UpdateChannel, runtime = shell()) {
  if (!runtime) throw new Error("Updates are the Mac app's")
  await runtime.invoke("set_update_channel", { channel })
}

/** Mirrors Developer settings to the shell: off, the updater follows Stable while Dev stays stored. */
export async function setUpdateDeveloper(on: boolean, runtime = shell()) {
  if (!runtime) return
  await runtime.invoke("set_update_developer", { on })
}

/**
 * Checks the picked channel now and installs what it names, after which the shell asks to restart:
 * the version installed, or undefined when this Mac already runs the channel's build.
 */
export async function checkForUpdate(runtime = shell()): Promise<string | undefined> {
  if (!runtime) throw new Error("Updates are the Mac app's")
  const version = await runtime.invoke("check_for_update")
  return typeof version === "string" ? version : undefined
}
