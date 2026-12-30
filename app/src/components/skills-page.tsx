/**
 * The bot's Skills page, under its profile: every skill its profile holds, under its category, each
 * with a switch where the host can switch it and a sheet with its SKILL.md where the host can show
 * it. A skill that doesn't load says why in the host's words.
 */
import { LayersIcon, PlusIcon, SparklesIcon } from "lucide-react"
import { useEffect, useMemo, useState } from "react"

import { Banner, Retry } from "@/components/banner"
import { Presence } from "@/components/presence"
import { SettingsSection } from "@/components/profile-parts"
import { SearchField } from "@/components/search-field"
import { AskOnce, BottomSheet, SheetHead } from "@/components/sheets"
import { UseRow } from "@/components/use-row"
import { READ_TIMEOUT_MS } from "@/lib/freshness"
import { MARKET_FEATURES } from "@/lib/market-features"
import type { HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import { useRead } from "@/lib/use-read"
import {
  listSkills,
  readSkill,
  removeSkill,
  setSkillEnabled,
  skillGroups,
  SKILL_FEATURES,
  type Skill,
  type SkillView,
} from "@/lib/skills-host"
import { tell } from "@/lib/tell"

/** Past this many skills the page offers a search. */
const SEARCH_FROM = 8

/** The skills page's category sections while its list reads. */
function SkillsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" data-skeleton="skills" className="m-skeleton flex flex-col gap-5">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((section) => (
        <section key={section} aria-hidden className="flex flex-col gap-2">
          <div className="px-5">
            <span className="m-skeleton-block inline-block h-4 w-20 rounded-full" />
          </div>
          <div className="divide-y divide-border/30 overflow-hidden rounded-[20px] bg-card ring-1 ring-border/40">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex min-h-[64px] items-center gap-3 px-5 py-3">
                <span className="m-skeleton-block size-5 shrink-0 rounded-md" />
                <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <span className="m-skeleton-block h-4 w-1/3 rounded-full" />
                  <span className="m-skeleton-block h-3 w-3/5 rounded-full" />
                </span>
                <span className="m-skeleton-block h-6 w-10 shrink-0 rounded-full" />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

/** The SKILL.md sheet while its file reads: code-shaped lines in the same dark block. */
function SkillSheetSkeleton({ label }: { label: string }) {
  return (
    <div
      role="status"
      data-skeleton="skill"
      className="m-skeleton flex min-h-40 flex-1 flex-col gap-2 rounded-2xl bg-muted p-3"
    >
      <span className="sr-only">{label}</span>
      {[
        "w-3/4",
        "w-1/2",
        "w-5/6",
        "w-2/3",
        "w-1/3",
        "w-4/5",
        "w-1/2",
        "w-3/5",
      ].map((width, i) => (
        <span key={i} aria-hidden className={`m-skeleton-block h-3.5 rounded-sm ${width}`} />
      ))}
    </div>
  )
}

export function SkillsPage({
  name,
  host,
  has,
  onMarket,
}: {
  name: string
  host: HostConnection
  has: (feature: string) => boolean
  /** Opens the Marketplace on its skills. */
  onMarket: () => void
}) {
  const list = useRead(
    (signal) => listSkills(host, signal),
    `Couldn’t read ${name}’s skills.`,
    `${host.baseUrl}\n${host.apiKey}`,
  )
  const read = list.read
  const [query, setQuery] = useState("")
  const [saving, setSaving] = useState<string>()
  const [open, setOpen] = useState<string>()

  const skills = read.state === "read" ? read.value : undefined
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const shown = (skills ?? []).filter(
      (s) => !q || s.name.toLowerCase().includes(q) || s.description?.toLowerCase().includes(q),
    )
    return skillGroups(shown)
  }, [skills, query])

  const keep = list.keep
  // A category's own switch: on while any of its skills is on, and a tap moves every skill it can.
  const toggleAll = async (title: string, items: Skill[], enabled: boolean) => {
    const names = items
      .filter((s) => s.switchable !== false && (s.enabled !== false) !== enabled)
      .map((s) => s.name)
    if (!names.length) return
    setSaving(`group:${title}`)
    let now = skills ?? []
    try {
      for (const skillName of names) {
        const one = await setSkillEnabled(host, skillName, enabled)
        now = now.map((s) => (s.name === one.name ? { ...s, ...one } : s))
      }
    } catch (error) {
      tell.error(words(error, `Couldn’t switch every skill in ${title}.`))
    } finally {
      keep(now)
      setSaving(undefined)
    }
  }
  const toggle = async (skill: Skill, enabled: boolean) => {
    setSaving(skill.name)
    try {
      const now = await setSkillEnabled(host, skill.name, enabled)
      keep((skills ?? []).map((s) => (s.name === now.name ? { ...s, ...now } : s)))
    } catch (error) {
      tell.error(words(error, "Couldn’t switch that skill."))
    } finally {
      setSaving(undefined)
    }
  }

  if (read.state === "reading")
    return <SkillsSkeleton label={`Reading ${name}’s skills…`} />
  if (read.state === "failed")
    return <Banner action={<Retry onRetry={async () => list.again()} />}>{read.said}</Banner>
  const add = has(MARKET_FEATURES.skills) && (
    <div className="flex px-1">
      <button
        type="button"
        onClick={onMarket}
        className="inline-flex h-11 items-center gap-2 rounded-full bg-muted px-4 font-medium whitespace-nowrap hover:bg-accent"
      >
        <PlusIcon className="size-4.5" aria-hidden />
        Add a skill
      </button>
    </div>
  )
  if (!read.value.length)
    return (
      <>
        {add}
        <p className="py-12 text-center text-muted-foreground">{name} has no skills yet.</p>
      </>
    )

  const switches = has(SKILL_FEATURES.write)
  const opens = has(SKILL_FEATURES.view)
  return (
    <div className="m-loaded flex flex-col gap-5">
      {add}
      {read.value.length >= SEARCH_FROM && (
        <SearchField value={query} onChange={setQuery} label={`Search ${name}’s skills`} />
      )}
      {!groups.length && (
        <p className="py-8 text-center text-muted-foreground">No skill matches that.</p>
      )}
      {groups.map((group) => (
        <SettingsSection key={group.title} title={group.title}>
          {switches && !query.trim() && group.items.some((s) => s.switchable !== false) && (
            <UseRow
              icon={LayersIcon}
              title={`All of ${group.title}`}
              sub={`${group.items.filter((s) => s.enabled !== false).length} of ${group.items.length} on`}
              checked={group.items.some((s) => s.enabled !== false)}
              saving={saving === `group:${group.title}`}
              onSwitch={(on) => void toggleAll(group.title, group.items, on)}
            />
          )}
          {group.items.map((skill) => (
            <UseRow
              key={skill.name}
              icon={SparklesIcon}
              title={skill.name}
              sub={
                skill.loadError
                  ? `Doesn’t load: ${skill.loadError}`
                  : (skill.description ?? undefined)
              }
              failed={Boolean(skill.loadError)}
              checked={skill.enabled !== false}
              saving={saving === skill.name}
              onSwitch={
                switches && skill.switchable !== false ? (on) => void toggle(skill, on) : undefined
              }
              onOpen={opens ? () => setOpen(skill.name) : undefined}
            />
          ))}
        </SettingsSection>
      ))}
      <Presence>
        {open && (
          <SkillSheet
            host={host}
            skill={open}
            onClose={() => setOpen(undefined)}
            onRemove={
              has(SKILL_FEATURES.remove)
                ? async () => {
                    keep(await removeSkill(host, open))
                    setOpen(undefined)
                  }
                : undefined
            }
          />
        )}
      </Presence>
    </div>
  )
}

function SkillSheet({
  host,
  skill,
  onClose,
  onRemove,
}: {
  host: HostConnection
  skill: string
  onClose: () => void
  onRemove?: () => Promise<void>
}) {
  const [view, setView] = useState<SkillView | null>()
  const [failed, setFailed] = useState<string>()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    readSkill(
      host,
      skill,
      AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)]),
    ).then(
      (one) => !controller.signal.aborted && setView(one),
      (error: unknown) =>
        !controller.signal.aborted && setFailed(words(error, "Couldn’t read that skill.")),
    )
    return () => controller.abort()
  }, [host, skill])
  return (
    <>
      <BottomSheet label={skill} onClose={onClose} className="max-h-[90dvh]">
        <SheetHead title={skill} sub="SKILL.md" onClose={onClose} />
        {!failed && view?.content === undefined ? (
          <SkillSheetSkeleton label={`Reading ${skill}`} />
        ) : (
          <pre className="m-loaded min-h-40 flex-1 overflow-auto rounded-2xl bg-muted p-3 font-mono text-sm whitespace-pre-wrap">
            {failed ?? view?.content}
          </pre>
        )}
        {onRemove && (
          <div className="flex pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => setAsking(true)}
              className="h-11 rounded-full px-4 font-medium whitespace-nowrap text-destructive-ink hover:bg-destructive/10"
            >
              Remove skill
            </button>
          </div>
        )}
      </BottomSheet>
      <Presence>
        {asking && onRemove && (
          <AskOnce
            title={`Remove ${skill}?`}
            body="It’s deleted from the bot’s host."
            yes="Remove"
            no="Keep it"
            danger
            onYes={async () => {
              setAsking(false)
              setBusy(true)
              try {
                await onRemove()
              } catch (error) {
                tell.error(words(error, "Couldn’t remove that skill."))
              } finally {
                setBusy(false)
              }
            }}
            onNo={() => setAsking(false)}
          />
        )}
      </Presence>
    </>
  )
}
