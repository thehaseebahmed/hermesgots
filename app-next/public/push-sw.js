// Imported by the generated service worker (vite.config.ts). A push names the chat (or routine, or
// project) and says what happened in it, never what was asked; the page it opens reads the rest from
// Hermes as usual. The kinds are the plugin's (plugin/push.py); the app keeps where each one leads,
// and app/netlify/lib/fcm.ts says the same words on Android.

const WORDS = {
  approval: "Waiting for your approval",
  question: "You have a question waiting",
  plan: "The plan is ready for your review",
  run_done: "You have a new reply",
  run_failed: "The run stopped with an error",
  clone_failed: "This project couldn't be set up",
  routine_failed: "The last run failed",
  research_brief: "The brief is ready for your review",
  research_scope: "The scope is ready for your approval",
  research_done: "Your research is ready",
  research_failed: "The mission stopped with an error",
  routine_message: "A routine ran",
  meeting_done: "Your meeting notes are ready",
  meeting_failed: "Meeting notes failed",
  room_input: "A room is waiting on you",
}

// When the plugin is older or couldn't find a name.
const UNTITLED = {
  routine_failed: "A routine",
  routine_message: "A routine",
  clone_failed: "A project",
  research_brief: "A research mission",
  research_scope: "A research mission",
  research_done: "A research mission",
  research_failed: "A research mission",
  meeting_done: "A meeting",
  meeting_failed: "A meeting",
  room_input: "A room",
}

// What the push is about when it isn't a session, and the one of those whose screen the id names.
const SCREENS = { routine_failed: "/routines", clone_failed: "/projects" }

// The kinds that mean a chat has something to read or answer — the three a dot stands for
// (today's `app/src/lib/tray-reads.ts`, ADR 0220). One of these that lands while the app is closed is kept here,
// so the page can turn it into the chat's dot even if the host has restarted since.
const NEWS = ["run_done", "run_failed", "approval", "question", "plan"]
// Where the kept notices wait for the page: a cache of their own, one entry each.
const ARRIVALS = "gots-arrivals"

/** Keeps a news notice for the page: what it was about, and when this phone received it. */
async function keepArrival(data) {
  if (!NEWS.includes(data.kind)) return
  const session = typeof data.session_id === "string" ? data.session_id : ""
  if (!session) return
  try {
    const cache = await caches.open(ARRIVALS)
    const key = `/gots-arrival/${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const row = { session, at: Date.now(), kind: data.kind }
    await cache.put(key, new Response(JSON.stringify(row)))
  } catch {
    // No Cache Storage (a private window): the tray entry is the record, as it always was.
  }
}

// The kinds whose push means a run stopped — the same two `chat-news.ts` reads an end from. A run
// that stopped has left everything it said in the transcript, so the page is read here, while the
// phone is still in a tray, and the tap opens on it (ADR 0267).
const STOPPED = ["run_done", "run_failed"]
// Where that page waits for the page: the same name `src/lib/push-prefetch.ts` reads it under
// (today's app's; the new app's arrives with its chat).
const PRELOAD = "gots-prefetch"
// The screen's own page width (`src/chat-next/pages.ts`'s PAGE, in both apps): a page fetched narrower is short,
// and a short page is what ends the screen's walk through the transcript.
const PRELOAD_LIMIT = 50
// A page older than this is no news: a tap after it reads the host as it always did.
const PRELOAD_KEEP_MS = 10 * 60 * 1000
// A chat id as the app mints one.
const CHAT_ID = /^[A-Za-z0-9_-]{1,64}$/

/**
 * One record of the app's own store, read without its code: no Dexie, no schema, no write. The store
 * is only ever made by the app: opening a name that doesn't exist yet would make an empty one at
 * version 1, and the app's own open would wait on it, so an open that would create aborts instead.
 * The connection is closed on every way out, so it never holds up the app's next upgrade.
 */
function readStore(store, key) {
  return new Promise((resolve) => {
    let database
    const done = (value) => {
      try {
        if (database) database.close()
      } catch {
        // Already closed.
      }
      resolve(value)
    }
    let opening
    try {
      opening = indexedDB.open("gots-next")
    } catch {
      done(undefined)
      return
    }
    // No store yet: abort the upgrade that would create it, which also fails the open.
    opening.onupgradeneeded = () => opening.transaction.abort()
    opening.onerror = () => done(undefined)
    opening.onblocked = () => done(undefined)
    opening.onsuccess = () => {
      database = opening.result
      // The app asking for a newer version must not wait on this read.
      database.onversionchange = () => database.close()
      try {
        if (!database.objectStoreNames.contains(store)) {
          done(undefined)
          return
        }
        const found = database.transaction(store).objectStore(store).get(key)
        found.onsuccess = () => done(found.result)
        found.onerror = () => done(undefined)
      } catch {
        done(undefined)
      }
    }
  })
}

/** A bot's server root, as `src/lib/host-url.ts` reads it: no query, no trailing slash, no `/v1`. */
const serverRoot = (base) =>
  String(base)
    .trim()
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .replace(/\/v1$/, "")

/**
 * Keeps the newest page of the chat a run's push is about, so a tap opens the chat final instead of
 * filling in: the page the screen's own read would have made, with the limit it was made at.
 *
 * The push names the chat; the app's store says which session that chat answers at and which bot it
 * belongs to, and the bot's own address and key are what the read is made with. Nothing here is news
 * of its own: a phone with no store, no cache or no network reads the host on the tap, as before.
 */
async function prefetch(data) {
  try {
    await preload(data)
  } catch {
    // Offline, a slow host or a full cache: the tap reads the host, as it always did. A failure here
    // must not fail the push's `waitUntil`, which also shows the notice.
  }
}

// How long a page may take before the worker gives up on it, so a stalled host can't keep it alive.
const PRELOAD_TIMEOUT_MS = 8000

async function preload(data) {
  if (!STOPPED.includes(data.kind)) return
  const chatId = typeof data.chat === "string" && CHAT_ID.test(data.chat) ? data.chat : ""
  if (!chatId) return
  const chat = await readStore("conversations", chatId)
  const session = chat && typeof chat.hermesSessionId === "string" ? chat.hermesSessionId : ""
  const profileId = chat && typeof chat.profileId === "string" ? chat.profileId : ""
  if (!session || !profileId) return
  const bot = await readStore("profiles", profileId)
  const root = bot && typeof bot.baseUrl === "string" ? serverRoot(bot.baseUrl) : ""
  if (!root) return
  const headers = { "Content-Type": "application/json" }
  if (typeof bot.apiKey === "string" && bot.apiKey) headers.Authorization = `Bearer ${bot.apiKey}`
  const query = `order=latest&limit=${PRELOAD_LIMIT}&offset=0&inline_images=false`
  const url = `${root}/api/sessions/${encodeURIComponent(session)}/messages?${query}`
  const answer = await fetch(url, { headers, signal: AbortSignal.timeout(PRELOAD_TIMEOUT_MS) })
  if (!answer || !answer.ok) return
  const body = await answer.json()
  const rows = Array.isArray(body && body.data)
    ? body.data.filter((row) => row && typeof row.id === "number")
    : []
  if (!rows.length) return
  const cache = await caches.open(PRELOAD)
  await cache.put(
    `/gots-prefetch/${encodeURIComponent(session)}`,
    new Response(JSON.stringify({ at: Date.now(), limit: PRELOAD_LIMIT, rows })),
  )
  await prune(cache)
}

/** Drops the pages a tap has waited too long for, so one worker's cache cannot grow for months. */
async function prune(cache) {
  const now = Date.now()
  for (const request of await cache.keys()) {
    let stale = true
    try {
      const kept = await (await cache.match(request)).json()
      stale = !kept || typeof kept.at !== "number" || now - kept.at > PRELOAD_KEEP_MS
    } catch {
      // A body this worker cannot read is one it wrote badly: let it go.
    }
    if (stale) await cache.delete(request)
  }
}

// Where a tap lands: a screen of its own, a room's row, or the screen the push's id names. The same
// answer as `pushPath` in today's `app/src/lib/push-kinds.ts`, so the two move together.
function screenFor(kind, sessionId) {
  if (kind === "routine_message")
    return sessionId ? `/routines/run/${encodeURIComponent(sessionId)}` : "/routines"
  if (SCREENS[kind]) return SCREENS[kind]
  if (kind === "room_input") return sessionId ? `/c/${encodeURIComponent(sessionId)}` : "/"
  const screen = String(kind).startsWith("research_")
    ? "research"
    : String(kind).startsWith("meeting_")
      ? "meetings"
      : ""
  return screen ? `/${screen}${sessionId ? `/${encodeURIComponent(sessionId)}` : ""}` : undefined
}

self.addEventListener("push", (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    // A message we can't read still gets a notification: browsers insist on one.
  }
  // A clear is not news: it takes the entries about its subject out of the tray, and shows one
  // silent entry it closes at once — the dance a push landing with the app open already does, since
  // Safari revokes a subscription whose pushes never show anything.
  event.waitUntil(
    data.kind === "clear"
      ? clear(data.session_id)
      : Promise.all([keepArrival(data), show(data), prefetch(data)]),
  )
})

// The id a tray entry is about: the one its data carries, else the last segment of its tag.
function subjectOf(entry) {
  const named = entry.data && typeof entry.data.sessionId === "string" ? entry.data.sessionId : ""
  if (named) return named
  const tag = typeof entry.tag === "string" ? entry.tag : ""
  const colon = tag.lastIndexOf(":")
  return colon < 0 ? "" : tag.slice(colon + 1)
}

async function clear(subject) {
  if (!subject) return
  const registration = self.registration
  for (const one of await registration.getNotifications())
    if (subjectOf(one) === subject) one.close()
  // A subscription whose pushes show nothing is one Safari revokes, so one silent entry is shown
  // and closed at once: nobody sees it, and the subscription stands.
  await registration.showNotification("Gots", { tag: "gots-clear", silent: true })
  for (let attempt = 0; attempt < 2; attempt++) {
    const shown = await registration.getNotifications({ tag: "gots-clear" })
    if (shown.length) {
      for (const one of shown) one.close()
      break
    }
    // The entry is not there yet: the browser draws it on its own clock, and a close too soon
    // leaves the empty one sitting in the tray.
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
}

async function show(data) {
  const sessionId = typeof data.session_id === "string" ? data.session_id : ""
  const screen = screenFor(data.kind, sessionId)
  // A newer push about the same thing replaces one still showing; what waits on the user is one
  // thing, whichever way.
  const group = ["approval", "question", "plan"].includes(data.kind) ? "session" : data.kind
  const tag = sessionId ? `${group || "session"}:${sessionId}` : "gots"
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
  const looking = windows.some((client) => client.visibilityState === "visible")
  const title =
    (typeof data.title === "string" && data.title.trim()) || UNTITLED[data.kind] || "Gots"
  const body =
    (typeof data.body === "string" && data.body.trim()) || WORDS[data.kind] || "Waiting for you"
  // An approval's buttons, numbered by where they sit: a press names its number, and the worker
  // reads the link back out of the entry's own data. Chrome draws two, and a notice carries two.
  const actions = (Array.isArray(data.actions) ? data.actions : [])
    .filter((one) => one && typeof one.label === "string" && typeof one.url === "string")
    .slice(0, 2)
  const options = {
    body,
    tag,
    // The Face mark for every bot until the tray draws each bot's own coin (the notifications
    // milestone): the new app ships none of today's character pictures.
    icon: "/pwa-192x192.png",
    // Safari revokes a subscription that gets pushes without notifications, so a visible app still
    // shows one, silently. It is closed as soon as it is shown: Chrome counts it as delivered, and
    // nothing is left in the tray.
    silent: looking,
    data: { sessionId, screen, actions: actions.map((one) => one.url) },
  }
  if (actions.length) {
    // Chrome names a button by its id, so the index is the id and the label the title it draws.
    options.actions = actions.map((one, index) => ({ action: String(index), title: one.label }))
  }
  await self.registration.showNotification(title, options)
  if (looking) {
    // The browser may not list a notification in the same tick it was shown, so one retry.
    for (let attempt = 0; attempt < 2; attempt++) {
      const shown = await self.registration.getNotifications({ tag })
      if (shown.length) {
        for (const notification of shown) notification.close()
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const { sessionId, screen, actions } = event.notification.data || {}
  // A button is an answer, not a visit: its press posts the one-shot link the notice minted and
  // leaves the tray, opening nothing. `no-cors` on purpose — the press needs no answer back, only
  // to land, and the host's CORS list is about the app's own reads, which a worker's press is not.
  const link = event.action ? (actions || [])[Number(event.action)] : undefined
  if (typeof link === "string" && /^https?:\/\//.test(link)) {
    event.waitUntil(answer(link))
    return
  }
  const opened = screen || (sessionId ? `/s/${encodeURIComponent(sessionId)}` : "/")
  // A screen that names its subject answers it itself (`useDismissPushes` in the app); the two that
  // name nothing — a routine, a project — are answered by the tap alone, so the subject rides in the
  // link for the app to tell the account it is no news (`startWeb` there).
  const path =
    sessionId && !opened.includes(encodeURIComponent(sessionId))
      ? `${opened}${opened.includes("?") ? "&" : "?"}dismissed=${encodeURIComponent(sessionId)}`
      : opened
  event.waitUntil(open(path))
})

async function answer(link) {
  try {
    await fetch(link, { method: "POST", mode: "no-cors" })
  } catch {
    // A press that can't land leaves nothing to say; the row is gone either way.
  }
}

async function open(path) {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
  const client = windows[0]
  if (client) {
    try {
      await client.focus()
      await client.navigate(path)
      return
    } catch {
      // A window we don't control can't be navigated; open a new one.
    }
  }
  await self.clients.openWindow(path)
}
