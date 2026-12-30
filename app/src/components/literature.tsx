import { useState } from "react"

import { Refusal } from "@/components/banner"
import { Bot } from "@/components/bot"
import { Segmented } from "@/components/segmented"
import { Section } from "@/components/section"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { ListEditor } from "@/components/verify"
import {
  DEFAULT_CAP,
  MAX_QUERIES,
  MAX_REVIEW_CRITERIA,
  approveReview,
  confirmReview,
  type Mission,
} from "@/lib/research"
import { useRefusal } from "@/lib/use-refusal"

/** A year typed into a field: a whole number, or nothing for no limit. */
const yearOf = (value: string) => (/^\d{4}$/.test(value.trim()) ? Number(value.trim()) : undefined)

/**
 * A review's question read back with what a paper must meet to be included, all of it editable
 * before anything is searched.
 */
export function LiteratureBriefForm({ mission }: { mission: Mission }) {
  const review = mission.review
  const [goal, setGoal] = useState(mission.goal)
  const [field, setField] = useState(review?.field ?? "")
  const [from, setFrom] = useState(review?.fromYear ? String(review.fromYear) : "")
  const [to, setTo] = useState(review?.toYear ? String(review.toYear) : "")
  const [criteria, setCriteria] = useState(review?.criteria ?? [])
  const [saving, setSaving] = useState(false)
  const refusal = useRefusal(mission.id)
  const kept = criteria.filter((line) => line.trim())
  const years = [from, to].every((value) => !value.trim() || yearOf(value))
  const ready = goal.trim() && kept.length >= 1 && years && !saving

  const save = async () => {
    setSaving(true)
    await refusal.write("save the brief", () =>
      confirmReview(mission, {
        goal,
        field,
        fromYear: yearOf(from),
        toYear: yearOf(to),
        criteria: kept,
      }),
    )
    setSaving(false)
  }

  return (
    <>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Question</span>
        <Textarea
          value={goal}
          onChange={(event) => setGoal(event.target.value)}
          aria-label="Question"
          className="min-h-20 leading-6"
        />
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Field</span>
        <Input
          value={field}
          onChange={(event) => setField(event.target.value)}
          aria-label="Field"
          className="h-11"
        />
      </label>
      <Section label="Published">
        <div className="flex items-center gap-2">
          <Input
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            inputMode="numeric"
            placeholder="Any year"
            aria-label="From year"
            aria-invalid={Boolean(from.trim()) && !yearOf(from)}
            className="h-11"
          />
          <span className="text-sm text-muted-foreground">to</span>
          <Input
            value={to}
            onChange={(event) => setTo(event.target.value)}
            inputMode="numeric"
            placeholder="Now"
            aria-label="To year"
            aria-invalid={Boolean(to.trim()) && !yearOf(to)}
            className="h-11"
          />
        </div>
      </Section>
      <Section label="Inclusion criteria">
        <ListEditor
          noun="criterion"
          items={criteria}
          least={1}
          most={MAX_REVIEW_CRITERIA}
          onChange={setCriteria}
        />
      </Section>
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

const CAPS = [10, DEFAULT_CAP, 40].map((cap) => ({ id: cap, label: `${cap} papers` }))
const PREPRINTS = [
  { id: "in", label: "With preprints" },
  { id: "out", label: "Without preprints" },
]

/**
 * A review's Scope Gate: the queries the index is searched with, how many papers are read and
 * whether preprints count; nothing is searched until it is approved.
 */
export function LiteratureScopeForm({ mission, botId }: { mission: Mission; botId?: string }) {
  const review = mission.review
  const [queries, setQueries] = useState(review?.queries ?? mission.outline)
  const [cap, setCap] = useState(review?.cap ?? DEFAULT_CAP)
  const [preprints, setPreprints] = useState(review?.preprints === false ? "out" : "in")
  const [starting, setStarting] = useState(false)
  const refusal = useRefusal(mission.id)
  const kept = queries.filter((query) => query.trim())

  return (
    <>
      <Refusal hold={refusal} />
      <h2 className="flex items-center gap-2.5 font-semibold">
        <Bot id={botId} className="size-7" />
        What I'll search
      </h2>
      <div className="-mt-2">
        <ListEditor
          noun="query"
          items={queries}
          least={1}
          most={MAX_QUERIES}
          onChange={setQueries}
        />
      </div>
      <div className="flex flex-col gap-2">
        <h2 className="font-semibold">Papers</h2>
        <Segmented label="Papers to read" options={CAPS} value={cap} onChange={setCap} />
        <Segmented
          label="Preprints"
          options={PREPRINTS}
          value={preprints}
          onChange={setPreprints}
        />
      </div>
      <Button
        size="lg"
        className="h-11 rounded-full md:self-end md:px-6"
        disabled={!kept.length || starting}
        onClick={async () => {
          setStarting(true)
          await refusal.write("start the research", () =>
            approveReview(mission, { queries: kept, cap, preprints: preprints === "in" }),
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
