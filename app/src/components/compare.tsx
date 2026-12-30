import { useEffect, useState } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { PlusIcon, SparklesIcon, XIcon } from "lucide-react"

import { Refusal } from "@/components/banner"
import { CheckChips } from "@/components/chip"
import { Bot } from "@/components/bot"
import { ModelPicker, PICKER_HEIGHT } from "@/components/chat/model-picker"
import { Popup, PopupContent } from "@/components/popup"
import { Segmented } from "@/components/segmented"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { useRefusal } from "@/lib/use-refusal"
import { db, rememberModel, type ModelChoice } from "@/lib/db"
import { getResearchWriters } from "@/lib/hermes"
import { useModelInfo } from "@/lib/model-info"
import {
  MAX_CRITERIA,
  MAX_OPTIONS,
  MAX_WEIGHT,
  MIN_CRITERIA,
  MIN_OPTIONS,
  SOURCE_KINDS,
  approveComparison,
  confirmComparison,
  type Depth,
  type Mission,
  type SourceKind,
} from "@/lib/research"

const WEIGHTS = Array.from({ length: MAX_WEIGHT }, (_, i) => ({ id: i + 1, label: String(i + 1) }))

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      {children}
    </label>
  )
}

/** The decision, what is compared and what it is judged on, all editable before anything is read. */
export function CompareBriefForm({ mission }: { mission: Mission }) {
  const [goal, setGoal] = useState(mission.goal)
  const [options, setOptions] = useState(mission.options.map((o) => o.name))
  const [criteria, setCriteria] = useState(
    mission.criteria.map((k) => ({ name: k.name, weight: k.weight })),
  )
  const [audience, setAudience] = useState(mission.audience)
  const [depth, setDepth] = useState<Depth>(mission.depth)
  const [saving, setSaving] = useState(false)
  const refusal = useRefusal(mission.id)
  const named = options.filter((o) => o.trim())
  const judged = criteria.filter((k) => k.name.trim())
  const ready =
    goal.trim() &&
    audience.trim() &&
    named.length >= MIN_OPTIONS &&
    judged.length >= MIN_CRITERIA &&
    !saving

  const save = async () => {
    setSaving(true)
    await refusal.write("save the brief", () =>
      confirmComparison(mission, { goal, audience, depth, options: named, criteria: judged }),
    )
    setSaving(false)
  }

  return (
    <>
      <Field label="Decision">
        <Textarea
          value={goal}
          onChange={(event) => setGoal(event.target.value)}
          className="min-h-20 leading-6"
        />
      </Field>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Options</span>
        <ul className="flex flex-col gap-1">
          {options.map((option, index) => (
            <li key={index} className="flex items-center gap-2">
              <Input
                value={option}
                onChange={(event) =>
                  setOptions(options.map((o, i) => (i === index ? event.target.value : o)))
                }
                aria-label={`Option ${index + 1}`}
                className="h-11"
              />
              <Button
                variant="ghost"
                size="icon-lg"
                className="size-11 shrink-0 rounded-full text-muted-foreground"
                disabled={options.length <= MIN_OPTIONS}
                onClick={() => setOptions(options.filter((_, i) => i !== index))}
                aria-label={`Remove option ${index + 1}`}
              >
                <XIcon />
              </Button>
            </li>
          ))}
          <li>
            <Button
              variant="ghost"
              className="h-11 rounded-full px-2 text-muted-foreground"
              disabled={options.length >= MAX_OPTIONS}
              onClick={() => setOptions([...options, ""])}
            >
              <PlusIcon data-icon="inline-start" />
              Add an option
            </Button>
          </li>
        </ul>
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Criteria</span>
        <ul className="flex flex-col gap-3">
          {criteria.map((criterion, index) => (
            <li key={index} className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <Input
                  value={criterion.name}
                  onChange={(event) =>
                    setCriteria(
                      criteria.map((k, i) =>
                        i === index ? { ...k, name: event.target.value } : k,
                      ),
                    )
                  }
                  aria-label={`Criterion ${index + 1}`}
                  className="h-11"
                />
                <Button
                  variant="ghost"
                  size="icon-lg"
                  className="size-11 shrink-0 rounded-full text-muted-foreground"
                  disabled={criteria.length <= MIN_CRITERIA}
                  onClick={() => setCriteria(criteria.filter((_, i) => i !== index))}
                  aria-label={`Remove criterion ${index + 1}`}
                >
                  <XIcon />
                </Button>
              </div>
              <Segmented
                label={`Weight of ${criterion.name || `criterion ${index + 1}`}`}
                options={WEIGHTS}
                value={criterion.weight}
                onChange={(weight) =>
                  setCriteria(criteria.map((k, i) => (i === index ? { ...k, weight } : k)))
                }
              />
            </li>
          ))}
          <li>
            <Button
              variant="ghost"
              className="h-11 rounded-full px-2 text-muted-foreground"
              disabled={criteria.length >= MAX_CRITERIA}
              onClick={() => setCriteria([...criteria, { name: "", weight: 3 }])}
            >
              <PlusIcon data-icon="inline-start" />
              Add a criterion
            </Button>
          </li>
        </ul>
      </div>
      <Field label="Audience">
        <Input
          value={audience}
          onChange={(event) => setAudience(event.target.value)}
          className="h-11"
        />
      </Field>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Depth</span>
        <Segmented
          label="Depth"
          options={[
            { id: "overview", label: "Overview" },
            { id: "deep", label: "In depth" },
          ]}
          value={depth}
          onChange={setDepth}
        />
      </div>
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

/** Kinds of source, as toggles; at least one has to stay on. */
export function SourceKinds({
  value,
  onChange,
}: {
  value: SourceKind[]
  onChange: (kinds: SourceKind[]) => void
}) {
  return <CheckChips label="Sources" options={SOURCE_KINDS} value={value} onChange={onChange} />
}

/** The models of the host to judge with; the first row is the bot's own. */
function JudgePicker({
  mission,
  choice,
  onChoose,
}: {
  mission: Mission
  choice?: ModelChoice
  onChoose: (choice?: ModelChoice) => void
}) {
  const profile = useLiveQuery(() => db.profiles.get(mission.profileId), [mission.profileId])
  const info = useModelInfo(profile)
  const [allowed, setAllowed] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!profile) return
    let cancelled = false
    void getResearchWriters(profile)
      .then((found) => !cancelled && setAllowed(found.model))
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [profile])

  // A host that doesn't let Gots pick the model judges with the bot's own.
  if (!allowed) return null
  return (
    <>
      <div className="flex flex-col gap-2">
        <h2 className="font-semibold">Judge</h2>
        <Button
          variant="outline"
          className="h-11 justify-start gap-2 rounded-full px-4 font-normal"
          onClick={() => setOpen(true)}
        >
          <SparklesIcon data-icon="inline-start" />
          {choice?.model ?? "Current Model"}
        </Button>
      </div>
      <Popup open={open} onOpenChange={setOpen}>
        <PopupContent initialFocus={false} fixedHeight={PICKER_HEIGHT}>
          <ModelPicker
            providers={info?.providers ?? []}
            fallback={{ label: "Current Model", model: info?.model, provider: info?.provider }}
            recent={profile?.recentModels}
            choice={choice}
            onChoose={(next) => {
              setOpen(false)
              if (next && profile) void rememberModel(profile.id, next)
              onChoose(next)
            }}
            profile={profile}
          />
        </PopupContent>
      </Popup>
    </>
  )
}

/** The Scope Gate of a comparison: what is read for, the kinds of source and who judges. */
export function CompareScopeForm({ mission, botId }: { mission: Mission; botId?: string }) {
  const [sources, setSources] = useState(mission.sources)
  const [judge, setJudge] = useState<ModelChoice | undefined>(mission.judge)
  const [starting, setStarting] = useState(false)
  const refusal = useRefusal(mission.id)

  return (
    <>
      <h2 className="flex items-center gap-2.5 font-semibold">
        <Bot id={botId} className="size-7" />
        What I'll read for
      </h2>
      <ul className="-mt-2 flex flex-col gap-1.5 text-sm">
        {mission.criteria.map((criterion) => (
          <li key={criterion.id} className="flex items-center gap-2">
            <span className="flex-1">{criterion.name}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              Weight {criterion.weight}
            </span>
          </li>
        ))}
      </ul>
      <p className="-mt-2 text-sm text-muted-foreground">
        {mission.options.map((o) => o.name).join(" · ")}
      </p>
      <div className="flex flex-col gap-2">
        <h2 className="font-semibold">Sources</h2>
        <SourceKinds value={sources} onChange={setSources} />
      </div>
      <JudgePicker mission={mission} choice={judge} onChoose={setJudge} />
      <Refusal hold={refusal} />
      <Button
        size="lg"
        className="h-11 rounded-full md:self-end md:px-6"
        disabled={!sources.length || starting}
        onClick={async () => {
          setStarting(true)
          await refusal.write("start the research", () =>
            approveComparison(mission, sources, judge),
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
