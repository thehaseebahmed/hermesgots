/**
 * A routine's form, as the values it opens with and the patch a save sends: the five settings a save
 * writes, read from the job the host answered, and the fields whose values differ from it.
 *
 * `schedule` is the string the host's own parser accepts that means what the stored schedule means — an
 * interval's `<minutes>m`, a cron expression as it is stored, a one-shot's own `run_at` text, and a
 * display nothing else can read, as it stands — so the form opens saying the job's own when, in the one
 * grammar a save is written in.
 */
import type { CronJob, CronJobUpdate } from "@/lib/hermes"
import { readSchedule } from "./schedule.ts"

/** What a routine's form holds, field by field, as a save would write it. */
export interface RoutineDraft {
  name: string
  prompt: string
  /** The schedule string the host parses, meaning what the stored schedule means. */
  schedule: string
  /** Where a run delivers: `gots…` for this bot's chats, `local` for nowhere, another target as stored. */
  deliver: string
  skills: string[]
}

/** A save's body: the fields that differ, and nothing else. */
export type RoutinePatch = CronJobUpdate

/** The job's schedule as the string a save would send, meaning the same thing. */
export function scheduleTextOf(job: CronJob): string {
  const value = readSchedule(job.schedule)
  switch (value.kind) {
    case "interval":
      return `${value.minutes}m`
    case "cron":
      return value.expr
    case "once":
      // `readSchedule` reads a one-shot only where the stored text parses, so that text is the value.
      return job.schedule.runAt ?? new Date(value.at).toISOString()
    case "display":
      return value.text
  }
}

/** The values a routine's form opens with: what the host holds, and nothing invented. */
export function draftOf(job: CronJob): RoutineDraft {
  return {
    name: job.name,
    prompt: job.prompt,
    schedule: scheduleTextOf(job),
    deliver: job.deliver,
    skills: [...job.skills],
  }
}

/**
 * What a save cannot do with this draft, in the sentence a reader is told, or nothing where it can.
 *
 * A blank name is the app's own refusal, made before the host is asked: the host's own check is a
 * length check that lets an empty string through, so the routine would be saved under a name nobody
 * could find it by.
 */
export function problemOf(draft: RoutineDraft): string | undefined {
  return draft.name.trim() ? undefined : "Name the routine."
}

/**
 * The patch a save sends: each field whose value differs from the job the form opened with, and
 * nothing else — so a setting this form cannot show is never rewritten or nulled, and a save writes
 * only what the reader changed.
 *
 * A name is compared, and sent, stripped. A schedule is compared as the string the field shows, so an
 * expression that opened unchanged — a Custom one included — is never sent back. Skills are compared
 * as a set, since the order a list of names is held in is no change. Nothing is built for a blank
 * name: `problemOf` is what says so, before any write.
 */
export function patchOf(draft: RoutineDraft, job: CronJob): RoutinePatch {
  const opened = draftOf(job)
  const patch: RoutinePatch = {}
  const name = draft.name.trim()
  if (name && name !== opened.name) patch.name = name
  if (draft.prompt !== opened.prompt) patch.prompt = draft.prompt
  const schedule = draft.schedule.trim()
  if (schedule !== opened.schedule) patch.schedule = schedule
  if (draft.deliver !== opened.deliver) patch.deliver = draft.deliver
  if (!sameNames(draft.skills, opened.skills)) patch.skills = [...draft.skills]
  return patch
}

/** Whether two lists name the same things, whatever order they are in. */
function sameNames(one: readonly string[], two: readonly string[]): boolean {
  return one.length === two.length && one.every((name) => two.includes(name))
}

/**
 * The draft a routine starts as: a daily run at nine, delivered to this bot's chats, with nothing
 * named and nothing to run yet. The two the reader must fill are what `creationProblemOf` refuses.
 */
export function newDraft(): RoutineDraft {
  return { name: "", prompt: "", schedule: "0 9 * * *", deliver: "gots", skills: [] }
}

/**
 * What a create cannot do with this draft, in the sentence a reader is told, or nothing.
 *
 * A blank name and an empty prompt are the app's own refusals, made before the host is asked: v1
 * writes no script, so a routine made with nothing to run could only fire and answer nothing.
 */
export function creationProblemOf(draft: RoutineDraft): string | undefined {
  if (!draft.name.trim()) return "Name the routine."
  if (!draft.prompt.trim()) return "Say what the routine does."
  if (!draft.schedule.trim()) return "Say when the routine runs."
  return undefined
}

/** The body a create sends: every one of the five settings, since a create has nothing to be partial about. */
export function bodyOf(draft: RoutineDraft): RoutinePatch {
  return {
    name: draft.name.trim(),
    prompt: draft.prompt,
    schedule: draft.schedule.trim(),
    deliver: draft.deliver || "gots",
    skills: [...draft.skills],
  }
}

/**
 * Whether a create's draft still says what a create starts at — so a form nobody has typed in
 * leaves without asking, and Save waits until there is something to make.
 */
export function startsUntouched(draft: RoutineDraft): boolean {
  const start = newDraft()
  return (
    draft.name === start.name &&
    draft.prompt === start.prompt &&
    draft.schedule === start.schedule &&
    draft.deliver === start.deliver &&
    sameNames(draft.skills, start.skills)
  )
}
