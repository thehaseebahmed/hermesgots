/**
 * The two gates a mission waits at, as forms for each kind of research the plugin runs: the brief
 * (what to find out and for whom) and the outline (the plan, and where to look). Each kind asks only
 * what its host takes (`lib/research-plan.ts`'s bodies), and says what's wrong before it goes.
 */
import { LoaderCircleIcon, MinusIcon, PlusIcon, XIcon } from "lucide-react"
import type { ReactNode } from "react"

import {
  DIETS,
  DIET_NAMES,
  MONTHS,
  briefProblem,
  formatName,
  scopeProblem,
  type BriefDraft,
  type Budget,
  type HostMission,
  type ScopeDraft,
  type SourceKind,
  type StayKind,
  type VisitSection,
} from "@/lib/research-plan"
import { cn } from "@/lib/utils"
import { INPUT, PillButton, SheetField } from "./page-frame"
import { SOURCE_KINDS, VISIT_KINDS } from "./research-data"
import { Chip, Choice, Depth, SwitchRow } from "./research-pages"

const SECTION_NAMES: Record<VisitSection, string> = {
  centre: "The centre",
  places: "Places to visit",
  food: "Food",
  stay: "Where to stay",
}
const BUDGETS: [Budget, string][] = [
  ["any", "Any"],
  ["budget", "Budget"],
  ["mid", "Mid-range"],
  ["luxury", "Luxury"],
]

const toggle = <T,>(list: T[], item: T) =>
  list.includes(item) ? list.filter((x) => x !== item) : [...list, item]

/** A list of short lines to edit: each with its remove, and Add below while there's room. */
function EditList({
  label,
  items,
  max,
  add,
  onChange,
}: {
  label: string
  items: string[]
  max: number
  /** The Add button's words. */
  add: string
  onChange: (items: string[]) => void
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-foreground/70">{label}</span>
      <ol className="flex flex-col gap-2">
        {items.map((o, i) => (
          <li key={i} className="flex items-center gap-2 rounded-2xl bg-muted/70 py-1 pr-1 pl-3.5">
            <span className="w-[18px] shrink-0 font-mono text-[13px] text-muted-foreground">
              {i + 1}
            </span>
            <input
              aria-label={`${label} ${i + 1}`}
              value={o}
              onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))}
              className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none"
            />
            <button
              type="button"
              aria-label={`Remove ${label.toLowerCase()} ${i + 1}`}
              onClick={() => onChange(items.filter((_, j) => j !== i))}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
            >
              <XIcon aria-hidden className="size-4" />
            </button>
          </li>
        ))}
      </ol>
      {items.length < max && (
        <button
          type="button"
          onClick={() => onChange([...items, ""])}
          className="inline-flex h-11 items-center gap-1.5 self-start rounded-full px-3.5 text-sm font-medium whitespace-nowrap text-foreground/80 ring-[1.5px] ring-border ring-inset hover:bg-accent"
        >
          <PlusIcon aria-hidden className="size-[15px]" />
          {add}
        </button>
      )}
    </div>
  )
}

/** A number stepped one way or the other, within its bounds. */
function Stepper({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (n: number) => void
}) {
  const button =
    "inline-flex size-11 items-center justify-center rounded-full bg-muted hover:bg-accent disabled:opacity-40"
  return (
    <span role="group" aria-label={label} className="inline-flex shrink-0 items-center gap-1">
      <button
        type="button"
        aria-label={`Less: ${label}`}
        data-sound="step"
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - step))}
        className={button}
      >
        <MinusIcon aria-hidden className="size-4" />
      </button>
      <span className="w-7 text-center font-mono text-[15px]">{value}</span>
      <button
        type="button"
        aria-label={`More: ${label}`}
        data-sound="step"
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + step))}
        className={button}
      >
        <PlusIcon aria-hidden className="size-4" />
      </button>
    </span>
  )
}

function TextField({
  label,
  value,
  rows,
  placeholder,
  onChange,
}: {
  label: string
  value: string
  rows?: number
  placeholder?: string
  onChange: (v: string) => void
}) {
  return (
    <SheetField label={label}>
      {rows ? (
        <textarea
          rows={rows}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={cn(INPUT, "h-auto resize-none py-3 leading-snug")}
        />
      ) : (
        <input
          className={INPUT}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </SheetField>
  )
}

/** The gate's frame: what it is, the fields, then what's wrong or the button that goes on. */
function Gate({
  label,
  intro,
  problem,
  busy,
  go,
  onGo,
  extra,
  children,
}: {
  label: string
  intro: string
  problem: string
  busy: boolean
  /** The button that sends it; none where nothing can be sent. */
  go?: string
  onGo: () => void
  extra?: ReactNode
  children: ReactNode
}) {
  return (
    <section aria-label={label} className="flex max-w-[720px] flex-col gap-4">
      <p className="text-base leading-normal text-foreground/80">{intro}</p>
      {children}
      {go && problem && <p className="text-[15px] text-warning-ink">{problem}</p>}
      {go && (
        <span className="flex flex-wrap items-center gap-2">
          <PillButton
            dark
            size={44}
            disabled={busy || Boolean(problem)}
            onClick={onGo}
            className="h-[50px] px-6 text-base"
          >
            {busy && <LoaderCircleIcon aria-hidden className="size-4 motion-safe:animate-spin" />}
            {go}
          </PillButton>
          {extra}
        </span>
      )}
    </section>
  )
}

/** The brief, as the mission's kind asks it. */
export function BriefForm({
  m,
  bot,
  draft,
  busy,
  onDraft,
  onConfirm,
}: {
  m: HostMission
  bot: string
  draft: BriefDraft
  busy: boolean
  onDraft: (more: Partial<BriefDraft>) => void
  onConfirm: () => void
}) {
  const problem = briefProblem(m.type, draft, m.uncheckable)
  const v = draft.visit
  const setVisit = (more: Partial<BriefDraft["visit"]>) => onDraft({ visit: { ...v, ...more } })
  const title = (
    <TextField label="Title" value={draft.title} onChange={(t) => onDraft({ title: t })} />
  )
  return (
    <Gate
      label="Brief"
      intro={`${bot} wrote this brief from your question. Nothing is read until you confirm it.`}
      problem={problem}
      busy={busy}
      go={m.uncheckable ? undefined : "Confirm brief"}
      onGo={onConfirm}
    >
      {m.type === "learn" && (
        <>
          {title}
          <TextField
            label="Goal"
            rows={3}
            value={draft.goal}
            onChange={(t) => onDraft({ goal: t })}
          />
          <TextField
            label="Who it’s for"
            value={draft.audience}
            onChange={(t) => onDraft({ audience: t })}
          />
          <Choice label="Written as">
            {(["guide", "quiz", "glossary"] as const).map((f) => (
              <Chip key={f} on={draft.format === f} onClick={() => onDraft({ format: f })}>
                {formatName(f)}
              </Chip>
            ))}
          </Choice>
          <Depth value={draft.depth} onChange={(d) => onDraft({ depth: d })} />
        </>
      )}

      {m.type === "compare" && (
        <>
          {title}
          <TextField
            label="What you’re deciding"
            rows={2}
            value={draft.goal}
            onChange={(t) => onDraft({ goal: t })}
          />
          <TextField
            label="Who it’s for"
            value={draft.audience}
            onChange={(t) => onDraft({ audience: t })}
          />
          <EditList
            label="Option"
            items={draft.options}
            max={5}
            add="Add an option"
            onChange={(options) => onDraft({ options })}
          />
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-semibold text-foreground/70">
              What matters, and how much
            </span>
            {draft.criteria.map((k, i) => (
              <span
                key={i}
                className="flex items-center gap-2 rounded-2xl bg-muted/70 py-1 pr-1 pl-3.5"
              >
                <input
                  aria-label={`What matters ${i + 1}`}
                  value={k.name}
                  onChange={(e) =>
                    onDraft({
                      criteria: draft.criteria.map((x, j) =>
                        j === i ? { ...x, name: e.target.value } : x,
                      ),
                    })
                  }
                  className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none"
                />
                <Stepper
                  label={`How much ${k.name || "it"} matters`}
                  value={k.weight}
                  min={1}
                  max={5}
                  onChange={(weight) =>
                    onDraft({
                      criteria: draft.criteria.map((x, j) => (j === i ? { ...x, weight } : x)),
                    })
                  }
                />
                <button
                  type="button"
                  aria-label={`Remove what matters ${i + 1}`}
                  onClick={() => onDraft({ criteria: draft.criteria.filter((_, j) => j !== i) })}
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
                >
                  <XIcon aria-hidden className="size-4" />
                </button>
              </span>
            ))}
            {draft.criteria.length < 6 && (
              <button
                type="button"
                onClick={() => onDraft({ criteria: [...draft.criteria, { name: "", weight: 3 }] })}
                className="inline-flex h-11 items-center gap-1.5 self-start rounded-full px-3.5 text-sm font-medium whitespace-nowrap text-foreground/80 ring-[1.5px] ring-border ring-inset hover:bg-accent"
              >
                <PlusIcon aria-hidden className="size-[15px]" />
                Add what matters
              </button>
            )}
          </div>
          <Depth value={draft.depth} onChange={(d) => onDraft({ depth: d })} />
        </>
      )}

      {m.type === "verify" && (
        <>
          {m.uncheckable && (
            <p className="rounded-2xl bg-warning/12 px-3.5 py-3 text-[15px] leading-normal text-warning-ink">
              {m.uncheckable}
            </p>
          )}
          {m.uncheckable ? (
            <p className="text-base">{draft.restatement}</p>
          ) : (
            <>
              <TextField
                label="The claim, in one sentence"
                rows={2}
                value={draft.restatement}
                onChange={(t) => onDraft({ restatement: t })}
              />
              <EditList
                label="Part to check"
                items={draft.parts}
                max={4}
                add="Add a part"
                onChange={(parts) => onDraft({ parts })}
              />
              <TextField
                label="Words to take literally"
                placeholder="Separated by commas"
                value={draft.terms.join(", ")}
                onChange={(t) => onDraft({ terms: t.split(",").map((x) => x.trimStart()) })}
              />
            </>
          )}
        </>
      )}

      {m.type === "literature" && (
        <>
          {title}
          <TextField
            label="The question"
            rows={2}
            value={draft.goal}
            onChange={(t) => onDraft({ goal: t })}
          />
          <TextField label="Field" value={draft.field} onChange={(t) => onDraft({ field: t })} />
          <div className="grid grid-cols-2 gap-2">
            <TextField
              label="From"
              placeholder="Any year"
              value={draft.fromYear}
              onChange={(t) => onDraft({ fromYear: t })}
            />
            <TextField
              label="To"
              placeholder="Now"
              value={draft.toYear}
              onChange={(t) => onDraft({ toYear: t })}
            />
          </div>
          <EditList
            label="A paper must"
            items={draft.reviewCriteria}
            max={6}
            add="Add a rule"
            onChange={(reviewCriteria) => onDraft({ reviewCriteria })}
          />
        </>
      )}

      {m.type === "visit" && (
        <>
          {title}
          <TextField
            label="Place"
            value={v.place.name}
            onChange={(t) => setVisit({ place: { ...v.place, name: t } })}
          />
          <div className="grid grid-cols-2 gap-2">
            <TextField
              label="Region"
              value={v.place.region}
              onChange={(t) => setVisit({ place: { ...v.place, region: t } })}
            />
            <TextField
              label="Country"
              value={v.place.country}
              onChange={(t) => setVisit({ place: { ...v.place, country: t } })}
            />
          </div>
          <Choice label="Cover" role="group">
            {(Object.keys(SECTION_NAMES) as VisitSection[]).map((s) => (
              <Chip
                key={s}
                check
                on={v.covers.includes(s)}
                onClick={() => setVisit({ covers: toggle(v.covers, s) })}
              >
                {SECTION_NAMES[s]}
              </Chip>
            ))}
          </Choice>
          <SheetField label="When">
            <select
              className={INPUT}
              value={v.month}
              onChange={(e) => setVisit({ month: Number(e.target.value) })}
            >
              <option value={0}>Any time of year</option>
              {MONTHS.map((name, i) => (
                <option key={name} value={i + 1}>
                  {name}
                </option>
              ))}
            </select>
          </SheetField>
          <TextField
            label="What you like"
            placeholder="Museums, walks, live music"
            value={v.interests}
            onChange={(t) => setVisit({ interests: t })}
          />
          {v.covers.includes("food") && (
            <>
              <Choice label="Diets" role="group">
                {DIETS.map((d) => (
                  <Chip
                    key={d}
                    check
                    on={v.diets.includes(d)}
                    onClick={() => setVisit({ diets: toggle(v.diets, d) })}
                  >
                    {DIET_NAMES[d]}
                  </Chip>
                ))}
              </Choice>
              <TextField
                label="Anything else about food"
                value={v.dietNote}
                onChange={(t) => setVisit({ dietNote: t })}
              />
            </>
          )}
          {v.covers.includes("stay") && (
            <>
              <Choice label="Stay in" role="group">
                {(
                  [
                    ["hotel", "Hotels"],
                    ["rental", "Holiday rentals"],
                  ] as [StayKind, string][]
                ).map(([k, t]) => (
                  <Chip
                    key={k}
                    check
                    on={v.stayKinds.includes(k)}
                    onClick={() => setVisit({ stayKinds: toggle(v.stayKinds, k) })}
                  >
                    {t}
                  </Chip>
                ))}
              </Choice>
              <Choice label="Budget">
                {BUDGETS.map(([k, t]) => (
                  <Chip key={k} on={v.budget === k} onClick={() => setVisit({ budget: k })}>
                    {t}
                  </Chip>
                ))}
              </Choice>
              <TextField
                label="Anything else about where to stay"
                value={v.stayNote}
                onChange={(t) => setVisit({ stayNote: t })}
              />
            </>
          )}
        </>
      )}
    </Gate>
  )
}

/** The outline gate: the plan as the mission's kind makes one, and where to look. */
export function ScopeForm({
  m,
  bot,
  draft,
  busy,
  onDraft,
  onStart,
  onBrief,
}: {
  m: HostMission
  bot: string
  draft: ScopeDraft
  busy: boolean
  onDraft: (more: Partial<ScopeDraft>) => void
  onStart: () => void
  /** Back to the brief, to change it. */
  onBrief: () => void
}) {
  const problem = scopeProblem(m, draft)
  const looks = m.type === "visit" ? VISIT_KINDS : SOURCE_KINDS
  const where = m.type !== "literature" && (
    <Choice label="Where to look" role="group">
      {(Object.keys(looks) as SourceKind[]).map((k) => {
        const [t, Icon] = looks[k]!
        return (
          <Chip
            key={k}
            check
            on={draft.sources.includes(k)}
            onClick={() => onDraft({ sources: toggle(draft.sources, k) })}
          >
            <Icon aria-hidden className="size-[15px]" />
            {t}
          </Chip>
        )
      })}
    </Choice>
  )
  return (
    <Gate
      label="Outline"
      intro={
        m.type === "literature"
          ? `${bot}’s searches for the paper index. Nothing is read until you approve them.`
          : `${bot}’s plan, and where it will look. Nothing is read until you approve it.`
      }
      problem={problem}
      busy={busy}
      go="Start reading"
      onGo={onStart}
      extra={
        <PillButton size={44} disabled={busy} onClick={onBrief} className="h-[50px] px-5 text-base">
          Change the brief
        </PillButton>
      }
    >
      {m.type === "learn" && (
        <EditList
          label="Section"
          items={draft.outline}
          max={6}
          add="Add a section"
          onChange={(outline) => onDraft({ outline })}
        />
      )}
      {m.type === "compare" && (
        <dl className="flex flex-col gap-2 rounded-2xl bg-muted/60 p-3.5 text-[15px]">
          <div className="flex flex-col gap-0.5">
            <dt className="text-[13px] font-semibold text-foreground/70">Options</dt>
            <dd>{m.options.map((o) => o.name).join(" · ")}</dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-[13px] font-semibold text-foreground/70">What matters</dt>
            <dd>{m.criteria.map((k) => k.name).join(" · ")}</dd>
          </div>
        </dl>
      )}
      {m.type === "verify" && (
        <Choice label="Which sources count">
          <Chip on={draft.strictness === "any"} onClick={() => onDraft({ strictness: "any" })}>
            Any source
          </Chip>
          <Chip
            on={draft.strictness === "reputable"}
            onClick={() => onDraft({ strictness: "reputable" })}
          >
            Reputable only
          </Chip>
        </Choice>
      )}
      {m.type === "literature" && (
        <>
          <EditList
            label="Search"
            items={draft.queries}
            max={6}
            add="Add a search"
            onChange={(queries) => onDraft({ queries })}
          />
          <span className="flex items-center gap-3 rounded-2xl bg-muted/60 py-1 pr-1 pl-3.5">
            <span className="flex-1 text-[15px]">Papers to review</span>
            <Stepper
              label="Papers to review"
              value={draft.cap}
              min={5}
              max={40}
              step={5}
              onChange={(cap) => onDraft({ cap })}
            />
          </span>
          <SwitchRow
            on={draft.preprints}
            label="Include preprints"
            onChange={() => onDraft({ preprints: !draft.preprints })}
          />
        </>
      )}
      {m.type === "visit" &&
        (m.visit?.covers ?? []).map((s) => (
          <EditList
            key={s}
            label={SECTION_NAMES[s]}
            items={draft.plan[s] ?? []}
            max={8}
            add="Add a point"
            onChange={(points) => onDraft({ plan: { ...draft.plan, [s]: points } })}
          />
        ))}
      {m.type === "visit" && m.visit?.covers.includes("places") && (
        <SwitchRow
          on={draft.dayTrips}
          label="Include day trips"
          onChange={() => onDraft({ dayTrips: !draft.dayTrips })}
        />
      )}
      {where}
    </Gate>
  )
}
