/**
 * Addresses from links made by earlier versions, as pushes, the service worker, a tray's tap and
 * shared links still carry them (`lib/legacy-paths.ts`): each lands on the matching screen of a
 * bot's hub. A chat or a session opens its own bot's thread, or its Chat where it is the bot's
 * Main; a session this device doesn't hold yet is asked of the hosts once. A place opens on the bot
 * this device was in last, since the link names none.
 */
import { useLiveQuery } from "dexie-react-hooks"
import { useEffect, useState } from "react"
import { useLocation } from "react-router"

import { Mark, Redirect } from "@/components/mark"
import { syncChats } from "@/lib/chat-sync"
import { db, type Conversation } from "@/lib/db"
import { openingBot, useHubBots, useRecentBots } from "@/lib/hub-bots"
import { readJobs, readRuns } from "@/lib/routines-host"

/** The hub's page each of those addresses is, where the link names no chat. */
const PAGES: Record<string, string> = {
  routines: "routines",
  projects: "projects",
  meetings: "meetings",
  research: "research",
  code: "code",
  rooms: "rooms",
  canvas: "canvas",
}

/**
 * Where a chat opens: its bot's Chat where it is the Main, a room in Rooms (a room's push and its old
 * `/c/<id>` name the Host's room id), else the thread itself.
 */
function chatPath(chat: { id: string; profileId: string; main?: unknown; room?: unknown }) {
  const bot = `/bot/${encodeURIComponent(chat.profileId)}`
  if (chat.room) return `${bot}/rooms/${encodeURIComponent(chat.id)}`
  return chat.main ? `${bot}/chat` : `${bot}/threads/${encodeURIComponent(chat.id)}`
}

function decoded(segment: string | undefined) {
  if (!segment) return undefined
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

async function findChat(kind: "c" | "s", id: string) {
  return kind === "c"
    ? db.conversations.get(id)
    : db.conversations.where("hermesSessionId").equals(id).first()
}

/** Reads the chat a link names, asking the hosts once for a session this device hasn't merged yet. */
function useLinkedChat(kind: "c" | "s" | undefined, id: string | undefined) {
  const [found, setFound] = useState<{ key: string; chat: Conversation | null }>()
  const key = `${kind}:${id}`
  useEffect(() => {
    if (!kind || !id) return
    let cancelled = false
    void (async () => {
      let chat = await findChat(kind, id)
      if (!chat) {
        await syncChats().catch(() => undefined)
        chat = await findChat(kind, id)
      }
      if (!cancelled) setFound({ key, chat: chat ?? null })
    })()
    return () => {
      cancelled = true
    }
  }, [kind, id, key])
  return found?.key === key ? found.chat : undefined
}

/**
 * Resolves a run's address, `/routines/run/<run>`: a chat line's tap carries its bot as a hint, and
 * a cold push tap asks every enabled bot for its routines and runs (ADR 0210). A run no bot holds
 * falls back to the routines home.
 */
function RoutineRunLink({ runId }: { runId: string }) {
  const location = useLocation()
  const hint = (location.state as { botId?: string } | null)?.botId
  const profiles = useLiveQuery(() => db.profiles.filter((p) => !p.disabled).toArray(), [])
  const [found, setFound] = useState<{ key: string; to: string | null }>()
  const key = `${runId}\n${hint ?? ""}\n${(profiles ?? []).map((p) => `${p.id}\n${p.baseUrl}`).join("|")}`
  useEffect(() => {
    if (!profiles || hint) return
    let cancelled = false
    void (async () => {
      let owner: string | undefined
      await Promise.all(
        profiles.map(async (profile) => {
          try {
            const host = { baseUrl: profile.baseUrl, apiKey: profile.apiKey }
            const [jobs, runs] = await Promise.all([readJobs(host), readRuns(host)])
            const known = new Set(
              jobs.map((job) => String((job as { id?: unknown })?.id ?? "")).filter(Boolean),
            )
            for (const [jobId, list] of Object.entries(runs)) {
              if (!known.has(jobId)) continue
              if (list.some((run) => run.id === runId || run.session === runId)) owner ??= profile.id
            }
          } catch {
            // A bot whose host is away or lacks the plugin holds no run here.
          }
        }),
      )
      if (!cancelled)
        setFound({
          key,
          to: owner
            ? `/bot/${encodeURIComponent(owner)}/routines/run/${encodeURIComponent(runId)}`
            : null,
        })
    })()
    return () => {
      cancelled = true
    }
  }, [profiles, hint, runId, key])
  if (hint) {
    return (
      <Redirect
        to={`/bot/${encodeURIComponent(hint)}/routines/run/${encodeURIComponent(runId)}`}
        replace
      />
    )
  }
  if (found?.key !== key || found.to === undefined) return <Mark />
  if (found.to === null) return <Redirect to="/routines" replace />
  return <Redirect to={found.to} replace />
}

export function LegacyLink() {
  const { pathname } = useLocation()
  const parts = pathname.split("/")
  const [, head, second, third] = parts
  const runLink = head === "routines" && second === "run" && third ? decoded(third) : undefined
  const id = head === "c" || head === "s" ? second : undefined
  const kind = head === "c" || head === "s" ? head : undefined
  const chat = useLinkedChat(kind, decoded(id))
  const { bots, loaded } = useHubBots()
  const recent = useRecentBots()
  if (runLink) return <RoutineRunLink runId={runLink} />
  if (kind) {
    if (chat === undefined) return <Mark />
    if (chat) return <Redirect to={chatPath(chat)} replace />
  }
  if (!loaded) return <Mark />
  const bot = openingBot(bots, recent)
  if (!bot) return <Redirect to="/" replace />
  const page = PAGES[head] ?? "chat"
  // `/rooms/<id>` and `/rooms/new` keep their room on the bot this device was in last.
  const room = head === "rooms" && second ? `/${encodeURIComponent(decoded(second) ?? second)}` : ""
  return <Redirect to={`/bot/${encodeURIComponent(bot.id)}/${page}${room}`} replace />
}
