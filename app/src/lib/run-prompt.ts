/**
 * The prompt a run is held up on, as the host keeps it on `GET /v1/runs/{id}`: the one read that a
 * client which joined the run late can recover the wait from, since a host only sends
 * `clarify.request` / `approval.request` to the subscribers it has at the time.
 *
 * Hermes names it in two places and both are the same prompt: on its status itself (`clarify`, and
 * `approval` while the run waits on one), and among `pending_controls`. Reading it here keeps one
 * account of where the fields are, whichever screen wants the prompt.
 */
import {
  parseBoundary,
  parseEffect,
  type ApprovalBoundary,
  type ApprovalEffect,
} from "./approval-context.ts"
import { questionAt } from "./clarify.ts"

/** A prompt the run waits on. Each question is a prompt of its own, one at a time. */
export type RunPrompt = {
  kind: "question" | "approval"
  run: string
  promptId: string
  generation: number
  /** When the host will settle the prompt unanswered, in ms, where its status stamps a deadline. */
  endsAt?: number
  choices: string[]
} & (
  | {
      kind: "question"
      question: string
      /** The choice Hermes marked "(Recommended)", without the mark; the card draws its badge. */
      recommended?: string
      multiSelect: boolean
    }
  | {
      kind: "approval"
      command: string
      description?: string
      /** Why Hermes asked, in the policy layer's own sentence, when the host says. */
      why?: string
      /** Which machine runs the command: `device`, `ssh`, `docker` or a sandbox name. */
      runsOn?: string
      /** What the host knows the command can reach, when it says. */
      boundary?: ApprovalBoundary
      /** What a connector call will do: recipients, account and whether it can be undone. */
      effect?: ApprovalEffect
    }
)

const held = (raw: unknown): Record<string, unknown> | undefined =>
  raw && typeof raw === "object" ? (raw as Record<string, unknown>) : undefined

const strings = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((one): one is string => typeof one === "string") : []

const heldAll = (raw: unknown): Record<string, unknown>[] =>
  Array.isArray(raw)
    ? raw.flatMap((one): Record<string, unknown>[] => {
        const entry = held(one)
        return entry ? [entry] : []
      })
    : []

/**
 * Hermes asks off its own local viewers with a hint on a last line of its own, in the host's
 * language, telling a chat to reply "skip": every locale it ships quotes that word. The card has a
 * Skip of its own, so the hint is not the agent's question and is not drawn.
 */
export const SKIP_HINT = /\n[^\n]*["„“”«»「」]\s*skip\s*["„“”«»「」][^\n]*$/i

/** Hermes's own mark on the choice the agent put first: the card draws its badge instead. */
const RECOMMENDED = / \(Recommended\)$/

export const unhinted = (question: string) => question.replace(SKIP_HINT, "")

const trimmedQuestion = (entry: Record<string, unknown>) =>
  typeof entry.question === "string" ? entry.question.trim() : ""

/** The execution the prompt belongs to, which an answer names so a settled one cannot be re-raised. */
const generationOf = (entry: Record<string, unknown>) =>
  typeof entry.execution_generation === "number" ? entry.execution_generation : 0

const ENDED = ["completed", "cancelled", "failed", "interrupted"]

/** The prompts a status carries, newest first: `pending_controls` where it lists any, else its own. */
function promptEntries(status: unknown): Record<string, unknown>[] {
  const body = held(status)
  if (!body || (typeof body.status === "string" && ENDED.includes(body.status))) return []
  const pending = heldAll(body.pending_controls)
  if (pending.length) return pending.reverse()
  return heldAll([body.clarify, body.approval])
}

/** A control this build does not know is no prompt at all, not a question by default. */
export function promptKindOf(entry: Record<string, unknown>): "question" | "approval" | undefined {
  if (entry.kind === "approval" || entry.event === "approval.request") return "approval"
  if (entry.kind === "clarify" || entry.event === "clarify.request") return "question"
  if ("command" in entry) return "approval"
  if ("question" in entry || "questions" in entry) return "question"
  return undefined
}

/** The newest prompt of one kind the status carries, as the host wrote it. */
export function promptEntry(
  status: unknown,
  kind: "question" | "approval",
): Record<string, unknown> | undefined {
  return promptEntries(status).find((entry) => promptKindOf(entry) === kind)
}

/**
 * The question an entry asks: the one it names, and the shape that question's own row gives it out
 * of the call's `questions` list where the list holds it — a prompt serving one question of several
 * may carry no choices of its own, or an empty list, where its row has them. The row is where a
 * question's choices and multi-select live; the prompt's fields stand where the row is silent, and
 * its own wording and id are what the answer goes to. An entry naming no question of its own, but
 * carrying a prompt id, takes the list's head; the plugin's batch shape, which carries no id, is
 * refused before this is asked, since there is no route to answer it on.
 */
function askedOf(entry: Record<string, unknown>): Record<string, unknown> {
  const named = trimmedQuestion(entry)
  const listed = heldAll(entry.questions)
  if (!named) return listed[0] ?? entry
  const twin =
    listed[
      questionAt(
        listed.map((one) => ({ question: trimmedQuestion(one) })),
        named,
      )
    ]
  if (!twin) return entry
  return {
    ...entry,
    ...(strings(twin.choices).length ? { choices: twin.choices } : {}),
    ...(typeof twin.multi_select === "boolean" ? { multi_select: twin.multi_select } : {}),
  }
}

/** One prompt from a status entry or the event with the same fields; nothing where no route answers it. */
export function promptFrom(raw: unknown, runId: string): RunPrompt | undefined {
  const entry = held(raw)
  if (!entry) return undefined
  const kind = promptKindOf(entry)
  if (!kind) return undefined
  const named = (value: unknown) => (typeof value === "string" && value ? value : undefined)
  // An approval's older event shape names its request `request_id`, the same id the answer takes.
  const promptId =
    named(entry.prompt_id) ?? (kind === "approval" ? named(entry.request_id) : undefined)
  if (!promptId) return undefined
  // Hermes 1.0 stamps a prompt with the deadline its wait ends on (`deadline_at`, Unix seconds);
  // a client can ask the run's status when that moment passes instead of waiting for an event a
  // host publishes only when something reads its pending controls.
  const stamped = entry.deadline_at
  const endsAt =
    typeof stamped === "number" && Number.isFinite(stamped) && stamped > 0
      ? Math.round(stamped < 1e11 ? stamped * 1000 : stamped)
      : undefined
  const base = {
    run: typeof entry.run_id === "string" && entry.run_id ? entry.run_id : runId,
    promptId,
    generation: generationOf(entry),
    ...(endsAt !== undefined ? { endsAt } : {}),
  }
  if (kind === "approval") {
    const why = typeof entry.why === "string" && entry.why.trim() ? entry.why.trim() : undefined
    const runsOn =
      typeof entry.runs_on === "string" && entry.runs_on.trim() ? entry.runs_on.trim() : undefined
    const boundary = parseBoundary(entry.boundary)
    const effect = parseEffect(entry.effect)
    return {
      kind,
      ...base,
      command: typeof entry.command === "string" ? entry.command : "",
      ...(typeof entry.description === "string" && entry.description
        ? { description: entry.description }
        : {}),
      choices: strings(entry.choices),
      ...(why ? { why } : {}),
      ...(runsOn ? { runsOn } : {}),
      ...(boundary ? { boundary } : {}),
      ...(effect ? { effect } : {}),
    }
  }
  const asked = askedOf(entry)
  const offered = strings(asked.choices)
  const marked = offered.find((choice) => RECOMMENDED.test(choice))
  return {
    kind,
    ...base,
    question: typeof asked.question === "string" ? unhinted(asked.question) : "",
    choices: offered.map((choice) => choice.replace(RECOMMENDED, "")),
    ...(marked ? { recommended: marked.replace(RECOMMENDED, "") } : {}),
    multiSelect: Boolean(asked.multi_select),
  }
}

export function promptOf(status: unknown, runId: string): RunPrompt | undefined {
  for (const entry of promptEntries(status)) {
    const prompt = promptFrom(entry, runId)
    if (prompt) return prompt
  }
  return undefined
}
