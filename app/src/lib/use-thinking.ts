/**
 * How hard the bot thinks, read off the host's capabilities and the bot's own settings, with a pick
 * belonging to the chat or code session it was made in. A hook because the chip and the model
 * selector both offer the levels; a host that doesn't read a run's options offers no control.
 */
import { useEffect, useState } from "react"

import { supportsModelOptions } from "@/chat-next/api"
import { readConfig } from "@/lib/host-config"
import { botLevelOf, type Thinking } from "@/lib/thinking-level"

export function useThinking(
  server?: string,
  apiKey?: string,
  chat?: { level?: Thinking; onPick?: (level: Thinking) => void },
): {
  offered: boolean
  /** The bot's own level, which the effort meter marks and Reset goes back to. */
  own: Thinking
  level: Thinking
  pick: (level: Thinking) => void
} {
  const offered = useOffered(server, apiKey)
  const botLevel = useBotLevel(server, apiKey)
  // What the next message is thought at: this chat's pick, or the bot's own until one is made.
  const picked = chat?.level
  const level = picked ?? botLevel
  return {
    offered,
    own: botLevel,
    level,
    pick: (one) => {
      if (one !== picked) chat?.onPick?.(one)
    },
  }
}

/**
 * The level the bot runs when a chat names none: its own `agent.reasoning_effort`, read off the
 * host's General settings. A host that never set one runs Hermes's default, and a host that can't be
 * read leaves that default showing.
 */
function useBotLevel(server?: string, apiKey?: string): Thinking {
  const [level, setLevel] = useState<Thinking>(botLevelOf(undefined))
  useEffect(() => {
    if (!server || !apiKey) return
    let live = true
    void readConfig({ baseUrl: server, apiKey }, "general")
      .then((block) => {
        if (live) setLevel(botLevelOf(block?.values?.["agent.reasoning_effort"]))
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [server, apiKey])
  return level
}

/**
 * Whether this host reads a run's options, asked once for the connection. A probe that got no answer
 * is asked again, since a host that was away when a chat opened is a host that answers later.
 */
function useOffered(server?: string, apiKey?: string): boolean {
  const [offered, setOffered] = useState(false)
  useEffect(() => {
    if (!server || !apiKey) return
    let live = true
    let retry: number | undefined
    const ask = (attempt: number) =>
      void supportsModelOptions({ server, key: apiKey }).then((answer) => {
        if (!live) return
        if (answer === undefined) {
          if (attempt < PROBE_TRIES)
            retry = window.setTimeout(() => ask(attempt + 1), PROBE_MS * (attempt + 1))
          return
        }
        setOffered(answer)
      })
    ask(0)
    return () => {
      live = false
      if (retry) window.clearTimeout(retry)
    }
  }, [server, apiKey])
  return offered
}

/** How many times a probe that got no answer is asked again, and how long apart it waits. */
const PROBE_TRIES = 2
const PROBE_MS = 4_000
