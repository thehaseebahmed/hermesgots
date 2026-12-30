/**
 * One of a bot's Hermes settings pages (General, Terminal, Delegation, Browser, Text-to-speech,
 * Speech-to-text, Vault), drawn from the host's own schema: the keys, their kinds and their choices
 * all arrive with the read, so a key Hermes adds later is a row without an app release. A switch
 * writes in place; a choice opens a sheet of the host's options; a value opens a sheet to type it,
 * with a reset to the host's default where the file holds one.
 */
import {
  CheckIcon,
  CircleDotIcon,
  HashIcon,
  ListIcon,
  ToggleRightIcon,
  TypeIcon,
  type LucideIcon,
} from "lucide-react"
import { useCallback, useEffect, useState, type ReactNode } from "react"

import { Banner, Retry } from "@/components/banner"
import { Presence } from "@/components/presence"
import { SearchField } from "@/components/search-field"
import { NOT_SET, SettingsRow, SettingsSection } from "@/components/profile-parts"
import { BottomSheet } from "@/components/sheets"
import { READ_TIMEOUT_MS } from "@/lib/freshness"
import {
  draftOf,
  draftValue,
  fieldLabel,
  generalGroups,
  generalRowValue,
  optionLabel,
  type GeneralControl,
  type GeneralField,
  type GeneralSettings,
} from "@/lib/general-settings"
import { CONFIG_TABS, readConfig, writeConfig, type ConfigTab } from "@/lib/host-config"
import type { HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import { effective, explicitly, rowOn } from "@/lib/settings-values"
import { tell } from "@/lib/tell"
import { play } from "@/lib/sounds"

/** What a key's restart flag says under its edit. */
const RESTART_NOTE = "Applies when its Hermes restarts."

const ICONS: Record<GeneralControl, LucideIcon> = {
  switch: ToggleRightIcon,
  pick: CircleDotIcon,
  number: HashIcon,
  list: ListIcon,
  text: TypeIcon,
}

/** Where the page's one read stands. */
export type HostSettingsRead =
  | { state: "reading" }
  | { state: "failed"; said: string }
  | { state: "none" }
  | { state: "read"; block: GeneralSettings }

export function HostSettings({
  name,
  host,
  tab,
  lead,
  beforeWrite,
}: {
  name: string
  host: HostConnection
  tab: ConfigTab
  /** A row the page leads with that the host keeps outside the page's keys, drawn once it's read. */
  lead?: ReactNode
  /** Returns true when another surface handles this write (such as first dictation setup). */
  beforeWrite?: (key: string, value: unknown) => Promise<boolean>
}) {
  const title = CONFIG_TABS[tab].title
  const [round, setRound] = useState(0)
  // Each read is the round that asked it, so a read asked again draws as reading until it answers.
  const [answer, setAnswer] = useState<{ round: number; read: HostSettingsRead }>()
  const read: HostSettingsRead = answer?.round === round ? answer.read : { state: "reading" }
  const [saving, setSaving] = useState<string>()

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
    readConfig(host, tab, signal)
      .then((block) => {
        if (!controller.signal.aborted)
          setAnswer({ round, read: block ? { state: "read", block } : { state: "none" } })
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setAnswer({
            round,
            read: { state: "failed", said: words(error, `Couldn’t read ${name}’s settings.`) },
          })
      })
    return () => controller.abort()
  }, [host, tab, name, round])

  const write = useCallback(
    async (key: string, value: unknown) => {
      setSaving(key)
      try {
        if (await beforeWrite?.(key, value)) return false
        const next = await writeConfig(host, tab, key, value)
        if (!next) throw new Error("The host answered without its settings.")
        setAnswer({ round, read: { state: "read", block: next } })
        return true
      } catch (error) {
        tell.error(words(error, "Couldn’t save that."))
        return false
      } finally {
        setSaving(undefined)
      }
    },
    [host, tab, round, beforeWrite],
  )

  return (
    <HostSettingsView
      name={name}
      title={title}
      read={read}
      saving={saving}
      lead={lead}
      onWrite={write}
      onRetry={() => setRound((n) => n + 1)}
    />
  )
}

/**
 * The page as it draws a read: a sentence while it reads or where the host keeps none, the banner
 * where it failed, and otherwise its rows under the host's own captions with the sheets they open.
 * Storybook draws it from a made-up read, so every moment has a story without a host.
 */
/** A schema-driven settings page while its host read is out. */
function HostSettingsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" data-skeleton="host-settings" className="m-skeleton flex flex-col gap-5">
      <span className="sr-only">{label}</span>
      <section aria-hidden>
        <div className="overflow-hidden rounded-[20px] bg-card ring-1 ring-border/40">
          <div className="flex min-h-[60px] items-center gap-3 px-5 py-3">
            <span className="m-skeleton-block size-5 shrink-0 rounded-md" />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="m-skeleton-block h-4 w-1/3 rounded-full" />
              <span className="m-skeleton-block h-3 w-1/4 rounded-full" />
            </span>
          </div>
        </div>
      </section>
      {[0, 1].map((section) => (
        <section key={section} aria-hidden className="flex flex-col gap-2">
          <div className="px-5">
            <span className="m-skeleton-block inline-block h-4 w-20 rounded-full" />
          </div>
          <div className="overflow-hidden rounded-[20px] bg-card ring-1 ring-border/40">
            <div className="flex min-h-[60px] items-center gap-3 px-5 py-3">
              <span className="m-skeleton-block size-5 shrink-0 rounded-md" />
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="m-skeleton-block h-4 w-1/3 rounded-full" />
                <span className="m-skeleton-block h-3 w-1/4 rounded-full" />
              </span>
            </div>
          </div>
        </section>
      ))}
    </div>
  )
}

export function HostSettingsView({
  name,
  title,
  read,
  saving,
  lead,
  opened,
  onWrite,
  onRetry,
}: {
  name: string
  title: string
  read: HostSettingsRead
  /** The key whose write is under way. */
  saving?: string
  lead?: ReactNode
  /** The key whose sheet starts open, for a story. */
  opened?: string
  onWrite: (key: string, value: unknown) => Promise<boolean>
  onRetry: () => void
}) {
  const [open, setOpen] = useState<string | undefined>(opened)
  if (read.state === "reading")
    return <HostSettingsSkeleton label={`Reading ${name}’s ${title.toLowerCase()} settings…`} />
  if (read.state === "failed")
    return <Banner action={<Retry onRetry={async () => onRetry()} />}>{read.said}</Banner>
  if (read.state === "none")
    return (
      <p className="py-12 text-center text-muted-foreground">
        {name}’s host doesn’t keep {title.toLowerCase()} settings.
      </p>
    )

  const { block } = read
  const held = open ? block.fields.find((f) => f.key === open) : undefined
  return (
    <div className="m-loaded flex flex-col gap-5">
      {lead}
      {generalGroups(block.fields).map((group) => (
        <SettingsSection key={group.section || "page"} title={group.title}>
          {group.rows.map((field) => (
            <FieldRow
              key={field.key}
              block={block}
              field={field}
              saving={saving === field.key}
              onWrite={(value) => void onWrite(field.key, value)}
              onOpen={() => setOpen(field.key)}
            />
          ))}
        </SettingsSection>
      ))}
      <Presence>
        {held?.kind === "pick" ? (
          <PickSheet
            block={block}
            field={held}
            onClose={() => setOpen(undefined)}
            onPick={(value) => {
              setOpen(undefined)
              void onWrite(held.key, value)
            }}
          />
        ) : held && held.kind !== "switch" ? (
          <EditSheet
            block={block}
            field={held}
            saving={saving === held.key}
            onClose={() => setOpen(undefined)}
            onSave={async (value) => {
              if (!(await onWrite(held.key, value))) return
              play("success")
              setOpen(undefined)
            }}
          />
        ) : undefined}
      </Presence>
    </div>
  )
}

function FieldRow({
  block,
  field,
  saving,
  onWrite,
  onOpen,
}: {
  block: GeneralSettings
  field: GeneralField
  saving: boolean
  onWrite: (value: unknown) => void
  onOpen: () => void
}) {
  const title = fieldLabel(field.key)
  if (field.kind === "switch")
    return (
      <SettingsRow
        icon={ICONS.switch}
        title={title}
        setupAnchor={field.key === "stt.enabled" ? "host-stt-advanced" : undefined}
        sub={field.note}
        checked={rowOn(block, field.key)}
        disabled={saving}
        onCheckedChange={(next) => onWrite(next)}
      />
    )
  return (
    <SettingsRow
      icon={ICONS[field.kind]}
      title={title}
      sub={field.note}
      value={generalRowValue(block, field) || NOT_SET}
      disabled={saving}
      onClick={onOpen}
    />
  )
}

function PickSheet({
  block,
  field,
  onClose,
  onPick,
}: {
  block: GeneralSettings
  field: GeneralField
  onClose: () => void
  onPick: (value: string | null) => void
}) {
  const title = fieldLabel(field.key)
  const now = String(effective(block, field.key) ?? "")
  const [query, setQuery] = useState("")
  const typed = query.trim().toLowerCase()
  // A long list (a timezone) is searched: the words narrow the options, and the default stays on top.
  const options = [
    ...(typed ? [] : [""]),
    ...(field.options ?? [])
      .filter(Boolean)
      .filter(
        (option) =>
          !typed ||
          option.toLowerCase().includes(typed) ||
          optionLabel(option).toLowerCase().includes(typed),
      ),
  ]
  return (
    <BottomSheet label={title} onClose={onClose} className="max-h-[85dvh]">
      <p className="px-2 pb-1 font-semibold">{title}</p>
      {field.searchable && (
        <SearchField value={query} onChange={setQuery} label={`Search ${title.toLowerCase()}`} />
      )}
      <div role="radiogroup" aria-label={title} className="flex flex-col overflow-y-auto">
        {options.map((option) => {
          const on = option === now || (!option && !explicitly(block, field.key) && !now)
          return (
            <button
              key={option || "default"}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onPick(option || null)}
              className="flex min-h-12 items-center gap-3 rounded-2xl px-3 text-left hover:bg-accent"
            >
              <span className="min-w-0 flex-1 truncate">
                {option ? optionLabel(option) : "Host default"}
              </span>
              {on && <CheckIcon className="size-5 text-(--hub-fg)" aria-hidden />}
            </button>
          )
        })}
        {typed && options.length === 0 && (
          <p className="px-3 py-4 text-sm text-muted-foreground">Nothing matches.</p>
        )}
      </div>
      {field.restart && <p className="px-2 text-sm text-muted-foreground">{RESTART_NOTE}</p>}
    </BottomSheet>
  )
}

function EditSheet({
  block,
  field,
  saving,
  onClose,
  onSave,
}: {
  block: GeneralSettings
  field: GeneralField
  saving: boolean
  onClose: () => void
  onSave: (value: unknown) => Promise<void>
}) {
  const title = fieldLabel(field.key)
  const start = draftOf(block, field)
  const [draft, setDraft] = useState(start)
  const [wrong, setWrong] = useState<string>()
  const fallback = block.defaults[field.key]
  const save = () => {
    const parsed = draftValue(field, draft)
    if (!parsed.ok) {
      setWrong("That isn’t a number.")
      play("error")
      return
    }
    void onSave(parsed.value)
  }
  return (
    <BottomSheet label={title} onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
      >
        <label className="flex flex-col gap-2 px-1">
          <span className="font-semibold">{title}</span>
          <input
            autoFocus
            value={draft}
            inputMode={field.kind === "number" ? "decimal" : undefined}
            placeholder={
              field.kind === "list"
                ? "Separate them with commas"
                : fallback == null
                  ? ""
                  : String(fallback)
            }
            aria-invalid={Boolean(wrong)}
            onChange={(event) => {
              setDraft(event.target.value)
              setWrong(undefined)
            }}
            className="h-12 rounded-2xl bg-muted px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        {wrong ? (
          <p role="alert" className="px-1 text-sm text-destructive-ink">
            {wrong}
          </p>
        ) : (
          field.note && <p className="px-1 text-sm text-muted-foreground">{field.note}</p>
        )}
        {field.restart && <p className="px-1 text-sm text-muted-foreground">{RESTART_NOTE}</p>}
        <div className="flex items-center gap-2">
          {explicitly(block, field.key) && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void onSave(null)}
              className="h-11 rounded-full px-4 font-medium whitespace-nowrap hover:bg-accent"
            >
              Use default
            </button>
          )}
          <span className="flex-1" />
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-full px-4 font-medium whitespace-nowrap hover:bg-accent"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || draft === start}
            className="h-11 rounded-full bg-(--hub) px-5 font-semibold whitespace-nowrap text-primary-foreground disabled:opacity-50"
          >
            Save
          </button>
        </div>
      </form>
    </BottomSheet>
  )
}
