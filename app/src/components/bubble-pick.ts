/**
 * The Bot sheet's rows on the phone's Bubble card and the Mac's Hold to dictate card: every bot that
 * can hear a take, grouped by host, each with what it hears with, read only while the sheet is open.
 */
import { useEffect, useEffectEvent, useState } from "react"

import type { BubblePickBot, BubblePickHost } from "@/components/bubble-card"
import { hostLabel } from "@/lib/bots"
import { readBubbleSpeechLine } from "@/lib/bubble"
import type { Profile } from "@/lib/db"
import { faceOf } from "@/lib/face"

/** What each bot hears with, read from its host only when the picker opens. */
export function useSpeechLines(bots: Profile[], on: boolean) {
  const [lines, setLines] = useState<Record<string, string>>({})
  const key = bots.map((bot) => `${bot.id}\n${bot.baseUrl}\n${bot.apiKey}`).join("\u0000")
  const readAll = useEffectEvent(() =>
    Promise.all(bots.map(async (bot) => [bot.id, await readBubbleSpeechLine(bot)] as const)),
  )
  useEffect(() => {
    if (!on || !key) return
    let live = true
    void readAll().then((found) => {
      if (live) setLines(Object.fromEntries(found))
    })
    return () => {
      live = false
    }
  }, [on, key])
  return lines
}

export function pickHosts(bots: Profile[], lines: Record<string, string>): BubblePickHost[] {
  const byHost = new Map<string, BubblePickBot[]>()
  const sorted = [...bots].sort((a, b) => a.name.localeCompare(b.name))
  for (const bot of sorted) {
    const host = hostLabel(bot.baseUrl)
    const list = byHost.get(host) ?? []
    list.push({
      id: bot.id,
      name: bot.name,
      face: faceOf(bot.face, bot.id, bot.runtime),
      speech: lines[bot.id] ?? "Checking…",
    })
    byHost.set(host, list)
  }
  return [...byHost].map(([name, list]) => ({ name, bots: list }))
}
