/**
 * A bot's skills on its host, through its Gots plugin (`/skills`): the list, switching one on or
 * off, reading one's SKILL.md and removing one. The routes and their features are today's app's
 * (`app/src/lib/hermes.ts`, `app/src/lib/skills.ts`).
 */
import { WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"

/** `list` gates the page, `write` each switch, `remove` the sheet's Remove, `view` the sheet. */
export const SKILL_FEATURES = {
  list: "skills",
  write: "skills_write",
  remove: "skills_remove",
  view: "skills_view",
} as const

export interface Skill {
  name: string
  description?: string | null
  category?: string | null
  /** Off where the profile switched it off; absent reads as on. */
  enabled?: boolean | null
  /** Why the host can't load it, in the host's words. */
  loadError?: string | null
  /** Whether the host honours a switch for it; absent reads as yes. */
  switchable?: boolean | null
}

export interface SkillView extends Skill {
  /** Its SKILL.md as it is on disk. */
  content: string
}

export function skillsIn(body: unknown): Skill[] {
  const data = (body as { data?: unknown } | null)?.data
  if (!Array.isArray(data)) return []
  return data.flatMap((one: Record<string, unknown> | null) => {
    if (!one || typeof one.name !== "string" || !one.name) return []
    const text = (value: unknown) => (typeof value === "string" && value ? value : null)
    return [
      {
        name: one.name,
        description: text(one.description),
        category: text(one.category),
        enabled: typeof one.enabled === "boolean" ? one.enabled : null,
        loadError: text(one.loadError),
        switchable: typeof one.switchable === "boolean" ? one.switchable : null,
      },
    ]
  })
}

const path = (name: string, rest = "") => `/skills/${encodeURIComponent(name)}${rest}`

export async function listSkills(host: HostConnection, signal?: AbortSignal) {
  return skillsIn(await pluginCall(host, "/skills", { signal }))
}

/** Switches a skill for the whole bot, and answers the skill as the host now holds it. */
export async function setSkillEnabled(host: HostConnection, name: string, enabled: boolean) {
  const answer = await pluginCall<{ data?: unknown }>(host, path(name, "/enabled"), {
    body: { enabled },
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const [skill] = skillsIn({ data: [answer.data] })
  if (!skill) throw new Error("The host answered without the skill.")
  return skill
}

export async function readSkill(host: HostConnection, name: string, signal?: AbortSignal) {
  const answer = await pluginCall<{ data?: Record<string, unknown> }>(host, path(name), { signal })
  const [skill] = skillsIn({ data: [answer.data] })
  if (!skill || typeof answer.data?.content !== "string")
    throw new Error("The host answered without the skill.")
  return { ...skill, content: answer.data.content } satisfies SkillView
}

/** Removes a skill from the bot, and answers the list that's left. */
export async function removeSkill(host: HostConnection, name: string) {
  return skillsIn(
    await pluginCall(host, path(name), {
      method: "DELETE",
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    }),
  )
}

/** Skills under their categories, A to Z, with uncategorised ones last under "Other". */
export function skillGroups(skills: readonly Skill[]) {
  const groups = new Map<string, Skill[]>()
  for (const skill of [...skills].sort((a, b) => a.name.localeCompare(b.name)))
    groups.set(skill.category || "", [...(groups.get(skill.category || "") ?? []), skill])
  return [...groups.entries()]
    .sort(([a], [b]) => (!a ? 1 : !b ? -1 : a.localeCompare(b)))
    .map(([category, items]) => ({ title: category ? sectionWords(category) : "Other", items }))
}

const sectionWords = (category: string) => {
  const words = category.replace(/[-_]/g, " ")
  return words[0].toUpperCase() + words.slice(1)
}
