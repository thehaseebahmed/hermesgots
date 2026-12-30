import { useState } from "react"

import { Refusal } from "@/components/banner"
import { Bot } from "@/components/bot"
import { CheckChips } from "@/components/chip"
import { Segmented } from "@/components/segmented"
import { Section } from "@/components/section"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { ListEditor } from "@/components/verify"
import { MONTHS } from "@/lib/format"
import {
  DIETS,
  MAX_PLAN_POINTS,
  NO_PLAN,
  NO_STAY,
  STAY_BUDGETS,
  STAY_KINDS,
  VISIT_SECTIONS,
  VISIT_SOURCE_KINDS,
  approveVisit,
  confirmVisit,
  type Diet,
  type Mission,
  type StayBudget,
  type StayKind,
  type VisitBrief,
  type VisitSection,
} from "@/lib/research"
import { useRefusal } from "@/lib/use-refusal"

const ANY_TIME = "any"

/**
 * A visit's question read back: the place resolved to one town, what to cover, the diets every
 * place to eat must meet, and when and what for, all editable before anything is read.
 */
export function VisitBriefForm({ mission }: { mission: Mission }) {
  const visit = mission.visit
  const [name, setName] = useState(visit?.place.name ?? "")
  const [region, setRegion] = useState(visit?.place.region ?? "")
  const [country, setCountry] = useState(visit?.place.country ?? "")
  const [covers, setCovers] = useState<VisitSection[]>(visit?.covers ?? [])
  const [diets, setDiets] = useState<Diet[]>(visit?.diets ?? [])
  const [dietNote, setDietNote] = useState(visit?.dietNote ?? "")
  const [month, setMonth] = useState(visit?.month ? String(visit.month) : ANY_TIME)
  const [interests, setInterests] = useState(visit?.interests ?? "")
  const [stayKinds, setStayKinds] = useState<StayKind[]>(visit?.stay.kinds ?? [])
  const [budget, setBudget] = useState<StayBudget>(visit?.stay.budget ?? "any")
  const [stayNote, setStayNote] = useState(visit?.stay.note ?? "")
  const [saving, setSaving] = useState(false)
  const refusal = useRefusal(mission.id)
  const food = covers.includes("food")
  const stay = covers.includes("stay")
  const ready =
    name.trim() && country.trim() && covers.length > 0 && (!stay || stayKinds.length > 0) && !saving

  const save = async () => {
    setSaving(true)
    await refusal.write("save the brief", () =>
      confirmVisit(mission, {
        place: { name: name.trim(), region: region.trim(), country: country.trim() },
        // The order the guide reads in, whatever order they were picked.
        covers: VISIT_SECTIONS.map((s) => s.id).filter((id) => covers.includes(id)),
        diets: food ? DIETS.map((d) => d.id).filter((id) => diets.includes(id)) : [],
        dietNote: food ? dietNote.trim() : "",
        month: month === ANY_TIME ? undefined : Number(month),
        interests: interests.trim(),
        stay: stay
          ? {
              kinds: STAY_KINDS.map((k) => k.id).filter((id) => stayKinds.includes(id)),
              budget,
              note: stayNote.trim(),
            }
          : NO_STAY,
      }),
    )
    setSaving(false)
  }

  return (
    <>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Place</span>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-label="Place"
          className="h-11"
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-2">
          <span className="text-sm font-medium">Region</span>
          <Input
            value={region}
            onChange={(event) => setRegion(event.target.value)}
            aria-label="Region"
            className="h-11"
          />
        </label>
        <label className="flex min-w-0 flex-col gap-2">
          <span className="text-sm font-medium">Country</span>
          <Input
            value={country}
            onChange={(event) => setCountry(event.target.value)}
            aria-label="Country"
            className="h-11"
          />
        </label>
      </div>
      <Section label="Cover">
        <CheckChips label="Cover" options={VISIT_SECTIONS} value={covers} onChange={setCovers} />
      </Section>
      {food && (
        <Section label="Dietary needs">
          <CheckChips label="Dietary needs" options={DIETS} value={diets} onChange={setDiets} />
          <Input
            value={dietNote}
            onChange={(event) => setDietNote(event.target.value)}
            placeholder="Anything else, like an allergy"
            aria-label="Other dietary needs"
            className="h-11"
          />
        </Section>
      )}
      {stay && (
        <Section label="Stay">
          <CheckChips label="Stay" options={STAY_KINDS} value={stayKinds} onChange={setStayKinds} />
          <Segmented
            label="Budget"
            options={STAY_BUDGETS}
            value={budget}
            onChange={(next) => setBudget(next as StayBudget)}
          />
          <Input
            value={stayNote}
            onChange={(event) => setStayNote(event.target.value)}
            placeholder="Anything else, like a pool or a kitchen"
            aria-label="Other stay needs"
            className="h-11"
          />
        </Section>
      )}
      <Section label="When">
        <Select
          value={month}
          items={[
            { value: ANY_TIME, label: "Any time of year" },
            ...MONTHS.map((m, i) => ({ value: String(i + 1), label: m })),
          ]}
          onValueChange={(next) => next && setMonth(next)}
        >
          <SelectTrigger className="h-11 w-full" aria-label="When">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY_TIME}>Any time of year</SelectItem>
            {MONTHS.map((m, i) => (
              <SelectItem key={m} value={String(i + 1)}>
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Section>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Interests</span>
        <Input
          value={interests}
          onChange={(event) => setInterests(event.target.value)}
          placeholder="Diving, ancient history"
          aria-label="Interests"
          className="h-11"
        />
      </label>
      <Refusal hold={refusal} />
      <Button
        size="lg"
        className="h-11 rounded-full md:self-end md:px-6"
        disabled={!ready}
        onClick={() => void save()}
      >
        {saving && <Spinner data-icon="inline-start" />}
        Continue
      </Button>
    </>
  )
}

const DAY_TRIPS = [
  { id: "in", label: "Up to 3 hours away" },
  { id: "out", label: "In the city only" },
]

/**
 * A visit's Scope Gate: what each covered section looks for, whether day trips count and where it
 * reads; nothing is searched until it is approved.
 */
export function VisitScopeForm({ mission, botId }: { mission: Mission; botId?: string }) {
  const visit = mission.visit
  const covers = visit?.covers ?? []
  const [plan, setPlan] = useState<VisitBrief["plan"]>(visit?.plan ?? NO_PLAN)
  const asksDayTrips = covers.includes("places")
  const [within, setWithin] = useState(visit?.dayTrips !== false)
  const [sources, setSources] = useState(mission.sources)
  const [starting, setStarting] = useState(false)
  const refusal = useRefusal(mission.id)
  const kept = Object.fromEntries(
    VISIT_SECTIONS.map((s) => [s.id, plan[s.id].filter((point) => point.trim())]),
  ) as VisitBrief["plan"]
  const ready = covers.every((id) => kept[id].length > 0) && sources.length > 0 && !starting

  return (
    <>
      <Refusal hold={refusal} />
      <h2 className="flex items-center gap-2.5 font-semibold">
        <Bot id={botId} className="size-7" />
        What I'll look for
      </h2>
      {VISIT_SECTIONS.filter((s) => covers.includes(s.id)).map((section) => (
        <Section key={section.id} label={section.name}>
          <ListEditor
            noun="point"
            items={plan[section.id]}
            least={1}
            most={MAX_PLAN_POINTS}
            onChange={(items) => setPlan({ ...plan, [section.id]: items })}
          />
        </Section>
      ))}
      {asksDayTrips && (
        <Section label="Day trips">
          <Segmented
            label="Day trips"
            options={DAY_TRIPS}
            value={within ? "in" : "out"}
            onChange={(next) => setWithin(next === "in")}
          />
        </Section>
      )}
      <Section label="Sources">
        <CheckChips
          label="Sources"
          options={VISIT_SOURCE_KINDS}
          value={sources}
          onChange={setSources}
        />
      </Section>
      <Button
        size="lg"
        className="h-11 rounded-full md:self-end md:px-6"
        disabled={!ready}
        onClick={async () => {
          setStarting(true)
          await refusal.write("start the research", () =>
            // A visit never asked about day trips posts the answer it would have given.
            approveVisit(mission, { plan: kept, dayTrips: asksDayTrips && within, sources }),
          )
          setStarting(false)
        }}
      >
        {starting && <Spinner data-icon="inline-start" />}
        Approve and start research
      </Button>
    </>
  )
}
