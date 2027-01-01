/**
 * The model pill in the composer's controls row and the picker it opens: the bot's own model on
 * its host, the chat's recent picks, and every provider the host is configured for, each model with
 * its LLMBenchmark Index score. With Developer's Model selector switch on, the pill stands beside +
 * in place of the thinking chip, wearing the model's provider mark like the chip's brain and
 * carrying no score; the same chooser carries the thinking levels and drops the model scores too.
 * The bot profile's Models rows open the chooser to set the model the bot runs on and the one it
 * falls back to, with the same LLMBenchmark Index scores.
 */
import {
  ArrowDownWideNarrowIcon,
  ArrowUpNarrowWideIcon,
  BrainIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  RefreshCwIcon,
  SearchIcon,
  XIcon,
} from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"

import type { ModelMenu, ModelProvider } from "@/chat-next/api"
import type { ModelChoice } from "@/lib/db"
import { ProviderMark } from "@/components/provider-marks"
import { contextWords, factsOf, TOP_TIER, type Catalog } from "@/lib/model-catalog"
import { modelSuffixes, trimModelName } from "@/lib/model-name"
import { samePick } from "@/lib/model-pick"
import { FIRST_SORT, MODEL_SORTS, nextSort, sortModels, type SortPick } from "@/lib/model-sort"
import { benchScore, rankedOn } from "@/lib/rankings"
import { EFFORT_WORDS, type Thinking } from "@/lib/thinking-level"
import { cn } from "@/lib/utils"
import { ThinkingLevels } from "./thinking-levels"

/** Widths of every suffix in the pill's own font, measured in a probe outside the button. */
function suffixWidths(label: HTMLElement, options: string[]): number[] {
  const probe = document.createElement("span")
  probe.setAttribute("data-model-measure", "")
  probe.setAttribute("aria-hidden", "true")
  probe.style.position = "absolute"
  probe.style.left = "-9999px"
  probe.style.top = "0"
  probe.style.visibility = "hidden"
  probe.style.whiteSpace = "nowrap"
  probe.style.pointerEvents = "none"
  const font = getComputedStyle(label)
  probe.style.fontFamily = font.fontFamily
  probe.style.fontSize = font.fontSize
  probe.style.fontWeight = font.fontWeight
  probe.style.fontStyle = font.fontStyle
  probe.style.letterSpacing = font.letterSpacing
  const previous = document.body.querySelector("[data-model-measure]")
  previous?.remove()
  document.body.appendChild(probe)
  try {
    return options.map((text) => {
      probe.textContent = text
      return probe.getBoundingClientRect().width
    })
  } finally {
    probe.remove()
  }
}

/** The pill: the model this chat runs on, wearing its provider's mark like the thinking chip. */
export function ModelPill({
  model,
  provider,
  providerName,
  open,
  onClick,
}: {
  model?: string
  /** The provider running the model; its mark leads the pill. */
  provider?: string
  /** The provider's name, read where its slug names no artwork. */
  providerName?: string
  open: boolean
  onClick: () => void
}) {
  const name = model ?? "Model"
  const suffixes = useMemo(() => modelSuffixes(name), [name])
  const label = useRef<HTMLSpanElement>(null)
  /** The first suffix shown: 0 is the whole name, then each trim drops the leading segment. */
  const [trim, setTrim] = useState(0)
  const [tick, setTick] = useState(0)
  const [seenName, setSeenName] = useState(name)
  if (seenName !== name) {
    setSeenName(name)
    setTrim(0)
    setTick((n: number) => n + 1)
  }
  // The whole name is measured first, so the label's width is the space the row gives the text;
  // the longest suffix whose own width fits keeps the ellipsis for a single segment only.
  useLayoutEffect(() => {
    const field = label.current
    if (!field || trim !== 0) return
    if (field.scrollWidth <= field.clientWidth + 0.5) return
    const at = suffixes.indexOf(
      trimModelName(name, suffixWidths(field, suffixes), field.clientWidth),
    )
    if (at > 0) setTrim(at)
  }, [name, tick, trim, suffixes])
  // A wider row may fit more segments again: remeasure from the whole name.
  useEffect(() => {
    const field = label.current
    const row = field?.closest('[data-slot="composer-controls"]')
    if (!row || typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(() => {
      setTrim(0)
      setTick((n: number) => n + 1)
    })
    watch.observe(row)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    if (typeof document === "undefined" || !document.fonts) return
    let live = true
    void document.fonts.ready.then(() => {
      if (!live) return
      setTrim(0)
      setTick((n: number) => n + 1)
    })
    return () => {
      live = false
    }
  }, [name])
  const shown = trim > 0 ? (suffixes[trim] ?? name) : name
  return (
    <button
      type="button"
      aria-label={`Model: ${name}`}
      aria-expanded={open}
      onClick={onClick}
      className={cn(
        "inline-flex h-11 max-w-full min-w-0 items-center gap-1 rounded-full pr-2.5 pl-2 text-base font-medium whitespace-nowrap",
        open ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent",
      )}
    >
      <ProviderMark slug={provider} name={providerName} className="size-5 shrink-0" />
      <span ref={label} data-slot="model-name" className="min-w-0 truncate">
        {shown}
      </span>
      <ChevronDownIcon aria-hidden className="size-4 shrink-0 opacity-70" />
    </button>
  )
}

export interface ModelChooserProps {
  /** Optional coach anchor on the actual Refresh control; also exposes the model list to the guide. */
  setupAnchor?: string
  botName: string
  /** The bot's face, drawn beside its own model. */
  face?: ReactNode
  /** What the host answered: undefined while it is read, null when it couldn't be. */
  menu: ModelMenu | null | undefined
  catalog?: Catalog
  recent: ModelChoice[]
  /** The chat's pick; none is the bot's own. */
  chosen?: ModelChoice
  onPick: (pick: ModelChoice | undefined) => void
  onRefresh: () => void
  /** A fresh read of the menu is out while the old one stays; the rows draw as the skeleton. */
  refreshing?: boolean
  onClose: () => void
  /** The heading; "Model" when left out. */
  title?: string
  /**
   * The row above Recent that picks none: the bot's own model when left out, other words where
   * none means something else, or `null` for no such row.
   */
  none?: { title: string; line: string } | null
  /**
   * What a model row says under its name, where the catalogue can't say it — another route's own
   * list, such as the host's speech models, which carries a download and a measurement instead of
   * the LLMBenchmark Index's facts.
   */
  detail?: (provider: string, model: string) => string
  /**
   * Whether the LLMBenchmark Index ranks this list: off for one it doesn't, which draws no score
   * and no sort.
   */
  ranked?: boolean
  /**
   * Whether each row shows its LLMBenchmark Index score and the score note: off for the
   * composer's selector, where neither the pill nor the rows show a score.
   */
  scores?: boolean
  /** Effort as a row inside the selector, where the composer's effort meter lives while it is on. */
  thinking?: { level: Thinking; onPick: (level: Thinking) => void }
}

/** The picker's own row, sections and model or provider rows while its menu reads. */
function ModelListSkeleton({
  label,
  own = false,
  recent = 0,
  providers = 3,
  models,
  setupAnchor,
}: {
  label: string
  setupAnchor?: string
  /** Whether the own-model row stands above the sections. */
  own?: boolean
  /** How many Recent model rows stand under the Recent heading. */
  recent?: number
  /** How many provider rows stand under the Providers heading, or 3 when the read is unknown. */
  providers?: number
  /** Flat views list model rows under no heading; their count replaces the sections. */
  models?: number
}) {
  const rows = (count: number, prefix: string) =>
    Array.from({ length: count }, (_, row) => (
      <div
        key={`${prefix}-${row}`}
        data-skeleton-row
        aria-hidden
        className="flex min-h-15 items-center gap-3 rounded-2xl px-2.5 py-2"
      >
        <span className="m-skeleton-block size-7 shrink-0 rounded-md" />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="m-skeleton-block h-4 w-1/3 rounded-full" />
          <span className="m-skeleton-block h-3 w-1/4 rounded-full" />
        </span>
        <span className="m-skeleton-block size-5 shrink-0 rounded-sm" />
      </div>
    ))
  return (
    <div
      role="status"
      data-skeleton="model-picker"
      data-setup-anchor={setupAnchor}
      className={cn("m-skeleton flex flex-col gap-1", setupAnchor && "shrink-0")}
    >
      <span className="sr-only">{label}</span>
      {models !== undefined ? (
        rows(models, "model")
      ) : (
        <>
          {own && (
            <div
              aria-hidden
              className="flex min-h-15 items-center gap-3 rounded-2xl bg-primary/10 px-2.5 py-2"
            >
              <span className="m-skeleton-block size-8 shrink-0 rounded-lg" />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="m-skeleton-block h-4 w-1/2 rounded-full" />
                <span className="m-skeleton-block h-3 w-2/3 rounded-full" />
              </span>
            </div>
          )}
          {recent > 0 && (
            <>
              <Head>Recent</Head>
              {rows(recent, "recent")}
            </>
          )}
          {providers > 0 && (
            <>
              <Head>Providers</Head>
              {rows(providers, "provider")}
            </>
          )}
        </>
      )}
    </div>
  )
}

/** The picker itself, the same inside the sheet and the popover. */
export function ModelChooser({
  setupAnchor,
  botName,
  face,
  menu,
  catalog,
  recent,
  chosen,
  onPick,
  onRefresh,
  refreshing = false,
  onClose,
  title = "Model",
  none,
  detail,
  ranked = true,
  scores = true,
  thinking,
}: ModelChooserProps) {
  const [drilled, setDrilled] = useState<string>()
  const [query, setQuery] = useState("")
  const [sort, setSort] = useState<SortPick>(FIRST_SORT)
  const [sortOpen, setSortOpen] = useState(false)
  const [thinkingOpen, setThinkingOpen] = useState(false)

  const providers = menu?.providers ?? []
  const provider = providers.find((one) => one.slug === drilled)
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const flat = Boolean(provider || words.length)
  const all = providers.flatMap((one) => one.models.map((model) => ({ provider: one, model })))
  const matching = (provider ? all.filter((row) => row.provider === provider) : all).filter((row) =>
    words.every((word) => `${row.model} ${row.provider.name}`.toLowerCase().includes(word)),
  )
  const rows: Row[] = flat
    ? ranked
      ? sortModels(
          matching,
          sort.key,
          (row) => row.model,
          (row) => {
            const facts = factsOf(catalog, row.provider.slug, row.model)
            return { cost: facts.cost, context: facts.context, score: benchScore(row.model) }
          },
          sort.dir,
        )
      : matching
    : recent.flatMap((pick) => {
        const one = providers.find((p) => p.slug === pick.provider)
        return [
          {
            provider: one ?? { slug: pick.provider, name: pick.provider, models: [] },
            model: pick.model,
          },
        ]
      })
  const own = menu?.model
  const ownScore = benchScore(own)
  const sortItem = MODEL_SORTS.find((one) => one.key === sort.key) ?? MODEL_SORTS[0]
  const SortArrow = sort.dir === "up" ? ArrowUpNarrowWideIcon : ArrowDownWideNarrowIcon
  const date = rankedOn()
  const search = provider ? `Search ${provider.name}` : "Search models"
  const known = menu !== undefined && menu !== null
  const listAnchor = setupAnchor ? "host-stt-model-list" : undefined

  if (thinkingOpen && thinking) {
    return (
      <div
        className="flex min-h-0 flex-auto flex-col gap-2"
        onKeyDown={(e) => {
          if (e.key !== "Escape") return
          e.stopPropagation()
          onClose()
        }}
      >
        <div className="flex min-h-12 items-center gap-1">
          <IconButton label="All models" onClick={() => setThinkingOpen(false)}>
            <ChevronLeftIcon className="size-5" />
          </IconButton>
          <h2 className="min-w-0 flex-1 truncate pl-2 text-lg font-semibold tracking-tight">
            Effort
          </h2>
          <IconButton label="Close" onClick={onClose}>
            <XIcon className="size-[18px]" />
          </IconButton>
        </div>
        <div className="flex min-h-0 flex-auto flex-col overflow-y-auto overscroll-contain pb-2">
          <ThinkingLevels
            level={thinking.level}
            onPick={(one) => {
              thinking.onPick(one)
              onClose()
            }}
          />
        </div>
      </div>
    )
  }

  return (
    <div
      className="flex min-h-0 flex-auto flex-col gap-2"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return
        e.stopPropagation()
        if (sortOpen) setSortOpen(false)
        else onClose()
      }}
    >
      <div className="flex min-h-12 items-center gap-1">
        {provider && (
          <IconButton
            label="All providers"
            onClick={() => {
              setDrilled(undefined)
              setSortOpen(false)
            }}
          >
            <ChevronLeftIcon className="size-5" />
          </IconButton>
        )}
        <h2
          className={cn(
            "min-w-0 flex-1 truncate text-lg font-semibold tracking-tight",
            !provider && "pl-2",
          )}
        >
          {provider ? provider.name : title}
        </h2>
        <IconButton
          setupAnchor={setupAnchor}
          label={`Ask ${botName} for its models again`}
          onClick={onRefresh}
        >
          <RefreshCwIcon className="size-[18px]" />
        </IconButton>
        <IconButton label="Close" onClick={onClose}>
          <XIcon className="size-[18px]" />
        </IconButton>
      </div>
      <div className="flex items-center gap-2">
        <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-muted px-3.5 text-muted-foreground">
          <SearchIcon aria-hidden className="size-4 shrink-0" />
          <input
            aria-label={search}
            placeholder={search}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setSortOpen(false)
            }}
            className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none"
          />
        </label>
        {flat && ranked && (
          <button
            type="button"
            aria-label={`Sort by ${sortItem.label}, ${sortItem.words[sort.dir].toLowerCase()} first`}
            aria-expanded={sortOpen}
            onClick={() => setSortOpen(!sortOpen)}
            className={cn(
              "flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium whitespace-nowrap",
              sort.key === "score" ? "bg-primary/12 text-primary" : "bg-muted",
            )}
          >
            <SortArrow aria-hidden className="size-4" />
            {sortItem.short}
          </button>
        )}
      </div>
      {/* Sized by its rows up to the sheet's height, then scrolling; while a sort can be picked it
          keeps room for the sort's menu. */}
      <div
        className={cn(
          "relative flex min-h-0 flex-auto flex-col",
          flat && !listAnchor && "min-h-56",
        )}
      >
        <div
          data-setup-clip={listAnchor}
          className="flex min-h-0 flex-auto flex-col gap-1 overflow-y-auto overscroll-contain pb-2"
        >
          {menu === undefined || refreshing ? (
            <ModelListSkeleton
              setupAnchor={listAnchor}
              label={`Reading ${botName}’s models…`}
              own={!flat && none !== null}
              recent={flat ? 0 : rows.length}
              providers={known ? providers.length : undefined}
              models={flat ? rows.length : undefined}
            />
          ) : menu === null ? (
            <Note setupAnchor={listAnchor}>Couldn’t read {botName}’s models.</Note>
          ) : (
            // Spotlight only the intrinsic rendered content, not the flexible scroll viewport.
            <div
              data-setup-anchor={listAnchor}
              className={cn("m-loaded flex flex-col gap-1", listAnchor && "shrink-0")}
            >
              {!flat && (
                <>
                  {thinking && (
                    <button
                      type="button"
                      aria-label={`Effort: ${EFFORT_WORDS[thinking.level]}`}
                      onClick={() => setThinkingOpen(true)}
                      className="flex min-h-14 items-center gap-3 rounded-2xl px-2.5 py-2 text-left hover:bg-muted"
                    >
                      <span
                        aria-hidden
                        className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-muted text-foreground"
                      >
                        <BrainIcon className="size-5" />
                      </span>
                      <span className="min-w-0 flex-1 text-base">Effort</span>
                      <span className="text-[13px] whitespace-nowrap text-muted-foreground">
                        {EFFORT_WORDS[thinking.level]}
                      </span>
                      <ChevronRightIcon
                        aria-hidden
                        className="size-4 shrink-0 text-muted-foreground"
                      />
                    </button>
                  )}
                  {none !== null && (
                    <button
                      type="button"
                      onClick={() => onPick(undefined)}
                      className={cn(
                        "flex min-h-15 items-center gap-3 rounded-2xl px-2.5 py-2 text-left",
                        chosen ? "hover:bg-muted" : "bg-primary/10",
                      )}
                    >
                      <span
                        aria-hidden
                        className="flex size-8 shrink-0 items-center justify-center"
                      >
                        {face}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="text-base font-medium">
                          {none ? none.title : `${botName}’s own`}
                        </span>
                        <span className="truncate text-[13px] text-muted-foreground tabular-nums">
                          {none
                            ? none.line
                            : own
                              ? `${own}${scores && ownScore !== undefined ? ` · LLMBenchmark Index ${ownScore}` : ""}`
                              : "The model set on its host"}
                        </span>
                      </span>
                      {!chosen && <Chosen />}
                    </button>
                  )}
                  {rows.length > 0 && <Head>Recent</Head>}
                </>
              )}
              {rows.map((row) => (
                <ModelRow
                  key={`${row.provider.slug}/${row.model}`}
                  row={row}
                  catalog={catalog}
                  detail={detail?.(row.provider.slug, row.model)}
                  ranked={ranked}
                  scores={scores}
                  on={samePick(chosen, { provider: row.provider.slug, model: row.model })}
                  onPick={() => onPick({ provider: row.provider.slug, model: row.model })}
                />
              ))}
              {!flat && providers.length > 0 && <Head>Providers</Head>}
              {!flat &&
                providers.map((one) => (
                  <ProviderRow
                    key={one.slug}
                    provider={one}
                    ranked={ranked}
                    scores={scores}
                    onOpen={() => {
                      setDrilled(one.slug)
                      setSortOpen(false)
                    }}
                  />
                ))}
              {!flat && providers.length === 0 && (
                <Note>{botName}’s host lists no other models to pick.</Note>
              )}
              {flat && rows.length === 0 && <Note>No model matches “{query.trim()}”</Note>}
              {ranked && scores && date && (rows.length > 0 || !flat) && (
                <p className="px-2.5 pt-3 text-center text-xs text-muted-foreground">
                  Scores:{" "}
                  <a
                    href="https://llmbenchmark.ai"
                    target="_blank"
                    rel="noreferrer"
                    className="underline hover:text-foreground"
                  >
                    LLMBenchmark Index
                  </a>
                  , {date}
                </p>
              )}
            </div>
          )}
        </div>
        {sortOpen && (
          <div
            role="menu"
            aria-label="Sort models"
            className="absolute top-1 right-0 z-10 flex w-56 flex-col rounded-[18px] bg-popover p-1.5 shadow-xl ring-1 ring-black/5"
          >
            {MODEL_SORTS.map((one) => {
              const on = one.key === sort.key
              const dir = on ? sort.dir : one.dir
              const Arrow = dir === "up" ? ArrowUpNarrowWideIcon : ArrowDownWideNarrowIcon
              return (
                <button
                  key={one.key}
                  type="button"
                  role="menuitemradio"
                  aria-checked={on}
                  aria-label={`${one.label}, ${one.words[dir].toLowerCase()} first`}
                  onClick={() => {
                    setSort(nextSort(sort, one.key))
                    setSortOpen(false)
                  }}
                  className={cn(
                    "flex h-11 items-center gap-2.5 rounded-xl px-3 text-left text-[15px]",
                    on ? "bg-muted" : "hover:bg-muted",
                  )}
                >
                  <span className="flex-1 whitespace-nowrap">{one.label}</span>
                  <span className="text-xs whitespace-nowrap text-muted-foreground">
                    {one.words[dir]}
                  </span>
                  <Arrow
                    aria-hidden
                    className={cn("size-4 shrink-0", !on && "text-muted-foreground/50")}
                  />
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

interface Row {
  provider: ModelProvider
  model: string
}

/** A provider's mark: its own logo on the same muted tile as every other row. */
function Mark({ provider }: { provider: ModelProvider }) {
  return (
    <span
      aria-hidden
      className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-muted text-foreground"
    >
      <ProviderMark slug={provider.slug} name={provider.name} className="size-5" />
    </span>
  )
}

function ModelRow({
  row,
  catalog,
  detail,
  ranked,
  scores,
  on,
  onPick,
}: {
  row: Row
  catalog?: Catalog
  /** What the row says under the model's name, where another route's list names it. */
  detail?: string
  /** Whether the LLMBenchmark Index ranks it: a list it doesn't carries no score. */
  ranked: boolean
  /** Whether the row draws the score; off for the composer's selector. */
  scores: boolean
  on: boolean
  onPick: () => void
}) {
  const facts = factsOf(catalog, row.provider.slug, row.model)
  const score = ranked && scores ? benchScore(row.model) : undefined
  return (
    <button
      type="button"
      onClick={onPick}
      aria-label={
        ranked && scores
          ? `${row.model}, ${row.provider.name}, ${score !== undefined ? `LLMBenchmark Index score ${score}` : "not ranked by LLMBenchmark Index"}`
          : `${row.model}, ${row.provider.name}`
      }
      className={cn(
        "flex min-h-15 items-center gap-3 rounded-2xl px-2.5 py-2 text-left",
        on ? "bg-primary/10" : "hover:bg-muted",
      )}
    >
      <Mark provider={row.provider} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-base">{row.model}</span>
        <span
          aria-hidden
          className="flex items-center gap-1.5 text-[13px] whitespace-nowrap text-muted-foreground tabular-nums"
        >
          {detail !== undefined ? (
            detail
          ) : (
            <>
              {facts.tier ? (
                <span>
                  {"$".repeat(facts.tier)}
                  <span className="text-muted-foreground/40">
                    {"$".repeat(TOP_TIER - facts.tier)}
                  </span>
                </span>
              ) : (
                <span>—</span>
              )}
              {facts.listed && (
                <>
                  <EyeIcon className={cn("size-3.5", !facts.vision && "opacity-30")} />
                  <BrainIcon className={cn("size-3.5", !facts.reasoning && "opacity-30")} />
                  {facts.context ? <span>{contextWords(facts.context)}</span> : null}
                </>
              )}
            </>
          )}
        </span>
      </span>
      {ranked && scores && (
        <span aria-hidden className="flex min-w-11 shrink-0 flex-col items-end gap-px tabular-nums">
          <span
            className={cn(
              "text-[17px] font-semibold",
              score === undefined && "text-muted-foreground",
            )}
          >
            {score ?? "?"}
          </span>
          <span className="h-1 w-10 overflow-hidden rounded-full bg-muted">
            <span
              className="block h-1 rounded-full bg-primary"
              style={{ width: `${score ?? 0}%` }}
            />
          </span>
        </span>
      )}
      <span className="flex w-[18px] shrink-0">{on && <Chosen />}</span>
    </button>
  )
}

function ProviderRow({
  provider,
  ranked,
  scores: showScores,
  onOpen,
}: {
  provider: ModelProvider
  ranked: boolean
  /** Whether the row draws its providers' best score; off for the composer's selector. */
  scores: boolean
  onOpen: () => void
}) {
  const rankedScores =
    ranked && showScores
      ? provider.models.flatMap((model) => {
          const score = benchScore(model)
          return score === undefined ? [] : [score]
        })
      : []
  const count = provider.models.length
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-14 items-center gap-3 rounded-2xl px-2.5 py-2 text-left hover:bg-muted"
    >
      <Mark provider={provider} />
      <span className="min-w-0 flex-1 truncate text-base">{provider.name}</span>
      <span className="text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
        {count} {count === 1 ? "model" : "models"}
        {rankedScores.length ? ` · best ${Math.max(...rankedScores)}` : ""}
      </span>
      <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

function Chosen() {
  return (
    <CheckIcon
      role="img"
      aria-label="Chosen"
      className="size-[18px] shrink-0 text-primary"
      strokeWidth={2.5}
    />
  )
}

function Head({ children }: { children: ReactNode }) {
  return (
    <span className="px-2.5 pt-3 pb-1 text-[13px] font-semibold text-muted-foreground">
      {children}
    </span>
  )
}

function Note({ children, setupAnchor }: { children: ReactNode; setupAnchor?: string }) {
  return (
    <p
      data-setup-anchor={setupAnchor}
      className={cn(
        "px-2.5 py-6 text-center text-[15px] text-muted-foreground",
        setupAnchor && "shrink-0",
      )}
    >
      {children}
    </p>
  )
}

function IconButton({
  label,
  onClick,
  children,
  setupAnchor,
}: {
  label: string
  onClick: () => void
  children: ReactNode
  setupAnchor?: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-setup-anchor={setupAnchor}
      onClick={onClick}
      className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
    >
      {children}
    </button>
  )
}
