/**
 * Writes a finished take to History: one row per take, with what heard it and what tidied it. The
 * composer and the Mac's held key both write through here, so the row's shape and its bot cannot drift
 * between them. A write that fails costs the take nothing (its words already went where they were
 * going), and the row's id is the device's, so a take handed over twice is one row.
 *
 * A take the device heard never reached a bot, so its row goes to the log's own bot, the sync server's
 * default profile (ADR 0288), else to the chat it was said in. A take said in no chat falls back to the
 * log host's oldest bot.
 */
import type { TakeResult } from "@/chat-next/take"
import { db } from "@/lib/db"
import {
  localTakeLogBot,
  logHostBot,
  takeLogPlace,
  takeLogProfile,
  type LogPlace,
} from "@/lib/dictation-log"
import { composerTake } from "@/lib/dictation-take"
import { postDictation } from "@/lib/dictations-host"
import { readSyncServer } from "@/lib/link-host"
import { randomId } from "@/lib/utils"

/** The chat a take was said in: its bot and the host that bot is on. */
export interface TakeChat {
  botId: string
  host?: LogPlace
}

export async function logTake(
  result: TakeResult,
  heardOnDevice: boolean,
  chat?: TakeChat,
): Promise<void> {
  const bots = heardOnDevice ? await db.profiles.toArray() : []
  const log = heardOnDevice ? localTakeLogBot(bots, readSyncServer()) : undefined
  const fallback = chat ? undefined : logHostBot(bots, readSyncServer())
  const said: TakeChat | undefined =
    chat ??
    (fallback && {
      botId: fallback.id,
      host: { baseUrl: fallback.baseUrl, apiKey: fallback.apiKey },
    })
  if (!said) return
  const place = takeLogPlace(heardOnDevice, log, said.host)
  if (!place) return
  const row = composerTake({
    id: randomId(),
    // The words were said across the take's own audio, so the row is placed at its start.
    at: Date.now() - Math.max(0, result.ms),
    profileId: takeLogProfile(heardOnDevice, log, { id: said.botId }),
    text: result.text,
    heard: result.heard,
    ms: result.ms,
    smart: result.smart,
    level: result.level,
    cleaned: result.cleaned,
    provider: result.provider,
    model: result.model,
  })
  if (row) await postDictation(place, row)
}
