/**
 * The skills a bot's profile can run, read from the Gots plugin once per bot, host and key for as
 * long as the app runs: the composer's `/` menu and the thread's own bubbles, which accent a `/skill`
 * the way the composer does, share the one read. A failed read is not kept, so the next ask tries
 * again.
 */
import { useEffect, useState } from "react"

import { readSkills, type Connection, type SkillItem } from "@/chat-next/api"

const reads = new Map<string, Promise<SkillItem[]>>()

const keyOf = (botId: string, connection: Connection) =>
  JSON.stringify([botId, connection.server, connection.key])

/** The bot's skills, read once and shared. */
export function skillsFor(botId: string, connection: Connection): Promise<SkillItem[]> {
  const key = keyOf(botId, connection)
  const held = reads.get(key)
  if (held) return held
  const read = readSkills(connection).catch((error: unknown) => {
    reads.delete(key)
    throw error
  })
  reads.set(key, read)
  return read
}

/**
 * The bot's skill names once read, while `wanted`; none until then, and none where the read failed.
 * Nothing is asked of the host until something wants them.
 */
export function useSkillNames(
  botId: string,
  connection: Connection | undefined,
  wanted: boolean,
): string[] {
  const server = connection?.server
  const apiKey = connection?.key
  const key = server && apiKey ? JSON.stringify([botId, server, apiKey]) : ""
  const [names, setNames] = useState<{ key: string; value: string[] }>()
  const read = names?.key === key ? names.value : undefined
  useEffect(() => {
    if (!wanted || !server || !apiKey || read !== undefined) return
    let live = true
    skillsFor(botId, { server, key: apiKey }).then(
      (skills) => {
        if (live) setNames({ key, value: skills.map((skill) => skill.name) })
      },
      () => {
        if (live) setNames({ key, value: [] })
      },
    )
    return () => {
      live = false
    }
  }, [wanted, botId, server, apiKey, key, read])
  return read ?? NONE
}

const NONE: string[] = []
