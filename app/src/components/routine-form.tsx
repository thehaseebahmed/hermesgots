/**
 * A routine's settings, as one form: its name, the prompt it runs, where it delivers, which skills it
 * may use, and when it runs. The draft it opens with is the host's own record (`lib/routine-form.ts`
 * says how a stored job becomes one), and Save is quiet while the draft still says what the host said.
 *
 * Save writes only the fields the reader changed (`patchOf`), through the plugin's own route, and
 * re-bases the draft on the job the host answers with — so a save that lands leaves nothing to save.
 * A save the host refuses draws the host's own sentence above the actions (`Refusal`) and leaves
 * every value as the reader typed it; a blank name is refused here, before the host is asked.
 *
 * The fields are the app's: a labelled pill for a name, a textarea for a prompt with the count the
 * host's 5,000 is drawn against, the settings rows the app draws a choice in, and the form foot every
 * pushed edit ends on.
 */
import { useState } from "react"

import { Refusal } from "@/components/banner"
import { PickGroup, PickRow } from "@/components/pick-row"
import {
  FormActions,
  FormFoot,
  Group,
  PickList,
  PickSurface,
  ValueRow,
  fieldAreaClass,
  fieldInputClass,
  fieldLabelClass,
  formColumnClass,
} from "@/components/settings-chrome"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { updateRoutine, createRoutine } from "@/lib/cron"
import type { Profile } from "@/lib/db"
import type { CronJob, Skill } from "@/lib/hermes"
import {
  bodyOf,
  creationProblemOf,
  draftOf,
  newDraft,
  patchOf,
  problemOf,
  startsUntouched,
  type RoutineDraft,
} from "@/lib/routine-form"
import {
  choiceOf,
  describeChoice,
  scheduleOf,
  type ScheduleChoice,
  type SchedulePreset,
} from "@/lib/schedule"
import { useSkills } from "@/lib/skills"
import { useUnsavedChanges } from "@/lib/unsaved"
import { useRefusal } from "@/lib/use-refusal"
import { cn } from "@/lib/utils"

/** The host's own bound on a routine's prompt, which the field's count is drawn against. */
const MAX_PROMPT = 5_000

/** The choice a routine delivers to its own bot's chat list, and the choice that delivers nowhere. */
const BOT_CHATS = "This bot's chats"
const NOWHERE = "Nowhere — deliver nothing"

/** The shapes the schedule pick offers, in the order a reader expects them. */
const PRESETS: { id: SchedulePreset; label: string; detail: string }[] = [
  { id: "minutes", label: "Every N minutes", detail: "A count of minutes between runs." },
  { id: "hours", label: "Every N hours", detail: "A count of hours between runs." },
  { id: "daily", label: "Every day", detail: "Once a day, at a time you pick." },
  { id: "weekdays", label: "Weekdays", detail: "Monday to Friday, at a time you pick." },
  { id: "once", label: "Once", detail: "A single run, in a count of minutes." },
  {
    id: "custom",
    label: "Custom expression",
    detail: "Any expression the bot's server parses, exactly as you type it.",
  },
]

type DeliverChoice = { id: string; label: string; detail: string }

/**
 * The two meanings a delivery can have, plus the stored target as a choice of its own where it is
 * neither. The bot's-chats choice carries the stored `gots…` ref when the job has one, so choosing it
 * again writes nothing back; a job storing no target at all keeps `""`, which is the same nothing.
 */
function deliverChoices(stored: string): DeliverChoice[] {
  const botChats = stored.startsWith("gots") ? stored : "gots"
  const nowhere = stored === "" ? "" : "local"
  const choices: DeliverChoice[] = [
    { id: botChats, label: BOT_CHATS, detail: "Each run's answer lands in the chat it names, its main chat by default." },
    { id: nowhere, label: NOWHERE, detail: "The routine runs, and nothing is published anywhere." },
  ]
  if (!stored.startsWith("gots") && stored !== "" && stored !== "local") {
    choices.push({
      id: stored,
      label: stored,
      detail: "Where this routine delivers now, kept exactly as it is.",
    })
  }
  return choices
}

/** The skills a pick offers: the routine's own and the bot's, each named once. */
function skillsOffered(stored: readonly string[], known: Skill[]): Skill[] {
  const names = [...new Set([...stored, ...known.map((skill) => skill.name)])].sort()
  const described = new Map(known.map((skill) => [skill.name, skill]))
  return names.map((name) => described.get(name) ?? { name })
}

export function RoutineForm({
  profile,
  job,
  onLeave,
  onSaved,
  onCreated,
}: {
  profile: Profile
  /** The routine to edit, or nothing to make one: the same fields, starting empty. */
  job?: CronJob
  /** The form's way out: back onto the list the routine stands in. */
  onLeave: () => void
  /**
   * The job the host answered a save with, so the bar above this form names the routine as it now
   * is rather than as it was read.
   */
  onSaved?: (job: CronJob) => void
  /** The job a create made, which the screen it lands on names. */
  onCreated?: (job: CronJob) => void
}) {
  // The job the draft is measured against: the one the screen read, and then whatever a save landed
  // on. Both the patch and the fields' opening values come from here, which is what makes Save go
  // quiet once the host has answered. A create has no job yet, so every field is its own change.
  const [base, setBase] = useState<CronJob | undefined>(job)
  const opened = base ? draftOf(base) : newDraft()
  const [draft, setDraft] = useState<RoutineDraft>(() => (job ? draftOf(job) : newDraft()))
  const [picking, setPicking] = useState<"deliver" | "skills" | "schedule" | null>(null)
  const [customPicked, setCustomPicked] = useState(false)
  const [saving, setSaving] = useState(false)
  const refusal = useRefusal(`${profile.id}:${job?.id ?? "new"}`)
  // The bot's skills, read while the form is open: a save may offer one the routine doesn't hold yet,
  // and must never drop one it does.
  const skills = useSkills(profile, true)
  const known = skills.status === "ok" ? skills.skills : []
  const offered = skillsOffered(base?.skills ?? draft.skills, known)

  const patch = base ? patchOf(draft, base) : bodyOf(draft)
  // Whether there is anything to write: an edit differs from the job it opened, and a create says
  // something its starting draft did not. A create nobody has written in shows no refusal either —
  // a red sentence over an empty field the reader has not reached yet is a telling-off, not help.
  const untouched = !base && startsUntouched(draft)
  const changed = base ? Object.keys(patch).length > 0 : !untouched
  // A blank name is the app's own refusal, and Save is quiet while it stands — as is a routine with
  // nothing to run, which a host would happily make and then fire into nothing.
  const problem = base ? problemOf(draft) : creationProblemOf(draft)
  // A back would throw the draft away, so the screen asks first — the bar's back and Android's own.
  // A create nobody has typed in throws nothing away, so it leaves without a word.
  useUnsavedChanges(changed)

  const set =
    <K extends keyof RoutineDraft>(key: K) =>
    (value: RoutineDraft[K]) =>
      setDraft((current) => ({ ...current, [key]: value }))

  const toggleSkill = (name: string) =>
    setDraft((current) => ({
      ...current,
      skills: current.skills.includes(name)
        ? current.skills.filter((held) => held !== name)
        : [...current.skills, name],
    }))

  /**
   * Write what changed. The host's answer is the job the form now stands on: the draft is re-based
   * onto it, so the reader sees the routine the host holds and Save is quiet again. A refusal draws
   * the host's own sentence where the save was made and touches nothing the reader typed.
   */
  async function save() {
    if (!changed || problem) return
    setSaving(true)
    await refusal.write(base ? "save the routine" : "make the routine", async () => {
      if (!base) {
        const made = await createRoutine(profile, bodyOf(draft))
        onCreated?.(made)
        return
      }
      const written = await updateRoutine(profile, base.id, patch)
      setBase(written)
      setDraft(draftOf(written))
      // The host's answer is what the schedule now is: whatever it stored decides the preset again.
      setCustomPicked(false)
      onSaved?.(written)
    })
    setSaving(false)
  }

  const delivery = deliverChoices(opened.deliver)
  const deliverLabel =
    delivery.find((choice) => choice.id === draft.deliver)?.label ?? draft.deliver
  const skillsLabel = draft.skills.length ? draft.skills.join(", ") : "None"
  // The schedule as the form says it: a preset, its count or time, and the expression it sends. The
  // expression is the draft's own string, so typing one is the same act as picking a preset — except
  // that Custom has to be remembered: an expression like "60m" reads back as Hours, so a reader who
  // picks Custom on an hourly routine would otherwise land on the preset they just left.
  const derived = choiceOf(draft.schedule)
  const choice: ScheduleChoice = customPicked ? { ...derived, preset: "custom" } : derived
  const counted =
    choice.preset === "minutes" || choice.preset === "hours" || choice.preset === "once"
  const timed = choice.preset === "daily" || choice.preset === "weekdays"
  const unit =
    choice.preset === "hours"
      ? choice.count === 1
        ? "hour"
        : "hours"
      : choice.count === 1
        ? "minute"
        : "minutes"
  const presetLabel = PRESETS.find((preset) => preset.id === choice.preset)?.label ?? "Custom"

  return (
    <form
      className={formColumnClass}
      data-routine-form
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      {/* The fields keep clear of the foot: it stands on the screen's floor, and the last field
          scrolls above it rather than under it. */}
      <div className="flex flex-col gap-4 pb-28">
        <div className="flex flex-col gap-2">
          <label htmlFor="routine-name" className={fieldLabelClass}>
            Name
          </label>
          <Input
            id="routine-name"
            className={fieldInputClass}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="Morning watch"
            value={draft.name}
            onChange={(event) => set("name")(event.target.value)}
          />
          {/* A name is the one thing a save can't do without, so the sentence stands where it is
              typed rather than a Save that only quietly refuses. */}
          {problem && (base || !untouched) && (
            <p data-name-problem className="px-1 text-xs text-destructive">
              {problem}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="routine-prompt" className={fieldLabelClass}>
            Prompt
          </label>
          <Textarea
            id="routine-prompt"
            rows={5}
            className={fieldAreaClass}
            autoCapitalize="off"
            spellCheck={false}
            placeholder="What the routine does, in the words the bot is told."
            value={draft.prompt}
            onChange={(event) => set("prompt")(event.target.value)}
          />
          <p data-prompt-count className="px-1 text-right text-xs text-muted-foreground">
            {draft.prompt.length.toLocaleString("en-US")} / {MAX_PROMPT.toLocaleString("en-US")}
          </p>
        </div>

        <Group>
          <ValueRow
            title="Deliver"
            purpose="Where a run's answer lands."
            value={deliverLabel}
            onClick={() => setPicking("deliver")}
            data-setting="routine-deliver"
          />
          <ValueRow
            title="Skills"
            purpose="The skills this routine may use."
            value={skillsLabel}
            onClick={() => setPicking("skills")}
            data-setting="routine-skills"
          />
        </Group>

        <Group>
          <ValueRow
            title="Schedule"
            purpose="When the routine runs, in the bot's server's clock."
            value={describeChoice(choice)}
            onClick={() => setPicking("schedule")}
            data-setting="routine-schedule-preset"
          />
        </Group>

        <div className="flex flex-col gap-2">
          <span className={fieldLabelClass}>{presetLabel}</span>
          {counted && (
            <div className="flex items-center gap-3">
              <Input
                id="routine-schedule-count"
                type="number"
                min={1}
                inputMode="numeric"
                aria-label={`How many ${unit}`}
                className={cn(fieldInputClass, "w-28")}
                value={choice.count}
                onChange={(event) =>
                  set("schedule")(scheduleOf({ ...choice, count: Number(event.target.value) }))
                }
              />
              <span className="text-sm text-muted-foreground">{unit}</span>
            </div>
          )}
          {timed && (
            <input
              id="routine-schedule-time"
              type="time"
              aria-label="Time of day"
              className={fieldInputClass}
              value={choice.time}
              onChange={(event) =>
                set("schedule")(scheduleOf({ ...choice, time: event.target.value }))
              }
            />
          )}
          {/* A preset says its own expression: the row above words it and the count or time under
              it is the detail, so only Custom — the one shape nobody else can derive — needs a
              field to type in, and that field is itself what a save sends. */}
          {choice.preset === "custom" && (
            <>
              <label htmlFor="routine-schedule" className={fieldLabelClass}>
                Expression
              </label>
              <Input
                id="routine-schedule"
                className={cn(fieldInputClass, "font-mono")}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                placeholder="every 30m"
                value={draft.schedule}
                onChange={(event) => set("schedule")(event.target.value)}
              />
            </>
          )}
        </div>
      </div>

      <FormFoot>
        <Refusal hold={refusal} className="mb-3" />
        <FormActions
          onCancel={onLeave}
          saveLabel={base ? "Save" : "Create"}
          disabled={!changed || Boolean(problem)}
          busy={saving}
        />
      </FormFoot>

      <PickSurface
        open={picking === "deliver"}
        onOpenChange={(open) => !open && setPicking(null)}
        title="Deliver"
      >
        <PickList
          label="Deliver"
          options={delivery}
          selected={draft.deliver}
          onPick={(id) => {
            set("deliver")(id)
            setPicking(null)
          }}
        />
      </PickSurface>

      <PickSurface
        open={picking === "schedule"}
        onOpenChange={(open) => !open && setPicking(null)}
        title="Schedule"
      >
        <PickList
          label="Schedule"
          options={PRESETS}
          selected={choice.preset}
          onPick={(id) => {
            const preset = id as SchedulePreset
            setCustomPicked(preset === "custom")
            if (preset !== "custom") set("schedule")(scheduleOf({ ...choice, preset }))
            setPicking(null)
          }}
        />
      </PickSurface>

      <PickSurface
        open={picking === "skills"}
        onOpenChange={(open) => !open && setPicking(null)}
        title="Skills"
      >
        {offered.length ? (
          <div data-pick-list="Skills" className="flex min-h-0 flex-col overflow-y-auto">
            <PickGroup mode="toggle" surface="plate" label="Skills">
              {offered.map((skill) => (
                <PickRow
                  key={skill.name}
                  title={<span className="text-base break-all">{skill.name}</span>}
                  line={skill.description ?? undefined}
                  selected={draft.skills.includes(skill.name)}
                  onPick={() => toggleSkill(skill.name)}
                />
              ))}
            </PickGroup>
          </div>
        ) : (
          <p className="px-1 py-2 text-sm text-muted-foreground">
            This bot has no skills to offer.
          </p>
        )}
      </PickSurface>
    </form>
  )
}
