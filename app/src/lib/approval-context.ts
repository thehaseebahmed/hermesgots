/**
 * What Hermes says about an approval before the answer: why it asked, which machine runs the
 * command, what that machine can reach, and what a connector call will do.
 *
 * Hermes builds this context on the approval gate (`approval/gate.py`) from facts in
 * `approval/boundary.py` and `tools/connectors/effects.py`, and its authority prompt redacts the
 * command, description and why through `gateway/run.py`'s `_redact_approval_command` and the
 * effect through `tools/connectors/effects.py`'s `redact_effect` before the prompt is sent. Every
 * field is optional: a host older than Hermes v1.0.8 sends none of them, and the card draws as it
 * always did. The parsers keep only the shapes and words the card can say, so a field this build
 * does not know is absent.
 */

export interface ApprovalBoundary {
  host?: string
  availability?: string
  mounts?: { scope?: string; paths?: string[]; hostAccess?: boolean }
  network?: { policy?: string }
}

export interface ApprovalEffect {
  action?: string
  recipients?: string[]
  account?: string
  reversible?: boolean
  unreadable?: string[]
}

/** One fact the "Why this?" sheet lists: the machine, its files and its network. */
export interface ApprovalFact {
  label: "Runs on" | "Files" | "Network"
  value: string
}

/** The lines the card itself draws for an approval, each absent where the host said nothing. */
export interface ApprovalLines {
  /** What a connector call will do: action, recipients, account and whether it can be undone. */
  effect?: string
  /** The machine the command asked for is not connected right now. */
  unavailable?: string
}

const held = (raw: unknown): Record<string, unknown> | undefined =>
  raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : undefined

const text = (raw: unknown) => (typeof raw === "string" && raw.trim() ? raw.trim() : undefined)

const strings = (raw: unknown): string[] =>
  Array.isArray(raw)
    ? raw.filter((one): one is string => typeof one === "string" && one.trim() !== "")
    : []

export function parseBoundary(raw: unknown): ApprovalBoundary | undefined {
  const body = held(raw)
  if (!body) return undefined
  const boundary: ApprovalBoundary = {}
  const host = text(body.host)
  if (host) boundary.host = host
  const availability = text(body.availability)
  if (availability) boundary.availability = availability
  const mounts = held(body.mounts)
  if (mounts) {
    const kept: NonNullable<ApprovalBoundary["mounts"]> = {}
    const scope = text(mounts.scope)
    if (scope) kept.scope = scope
    const paths = strings(mounts.paths)
    if (paths.length) kept.paths = paths
    if (mounts.host_access === true) kept.hostAccess = true
    if (kept.scope || kept.paths || kept.hostAccess) boundary.mounts = kept
  }
  const network = held(body.network)
  if (network) {
    const policy = text(network.policy)
    if (policy) boundary.network = { policy }
  }
  return boundary.host || boundary.availability || boundary.mounts || boundary.network
    ? boundary
    : undefined
}

export function parseEffect(raw: unknown): ApprovalEffect | undefined {
  const body = held(raw)
  if (!body) return undefined
  const effect: ApprovalEffect = {}
  const action = text(body.action)
  if (action) effect.action = action
  const recipients = strings(body.recipients)
  if (recipients.length) effect.recipients = recipients
  const account = text(body.account)
  if (account) effect.account = account
  if (typeof body.reversible === "boolean") effect.reversible = body.reversible
  const unreadable = strings(body.unreadable)
  if (unreadable.length) effect.unreadable = unreadable
  return Object.keys(effect).length ? effect : undefined
}

const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)

const RUNS_ON: Record<string, string> = {
  device: "Your computer",
  ssh: "The agent’s SSH host",
  docker: "The agent’s Docker container",
  modal: "The agent’s cloud sandbox",
  managed_modal: "The agent’s cloud sandbox",
  daytona: "The agent’s cloud sandbox",
  vercel_sandbox: "The agent’s cloud sandbox",
}

function whereValue(runsOn: string | undefined): string | undefined {
  if (!runsOn || runsOn === "local") return undefined
  return RUNS_ON[runsOn] ?? `The agent’s ${runsOn} environment`
}

function filesValue(mounts: ApprovalBoundary["mounts"]): string | undefined {
  if (!mounts?.scope) return undefined
  let files: string
  if (mounts.scope === "host") files = "the host’s files"
  else if (mounts.scope === "device") files = "your computer’s files"
  else if (mounts.scope === "listed") {
    const paths = mounts.paths ?? []
    if (!paths.length) files = "no folders"
    else {
      const more = paths.length - 3
      files = paths.slice(0, 3).join(", ") + (more > 0 ? ` +${more} more` : "")
    }
  } else files = "unknown"
  return sentence(mounts.hostAccess ? `${files} (host access)` : files)
}

const NETWORK: Record<string, string> = {
  off: "Off",
  on: "On",
  unrestricted: "Unrestricted",
  unknown: "Unknown",
}

function networkValue(boundary: ApprovalBoundary | undefined): string | undefined {
  const policy = boundary?.network?.policy
  if (!policy) return undefined
  return NETWORK[policy] ?? sentence(policy)
}

/** What the "Why this?" sheet lists for one approval: the machine, its files and its network. */
export function approvalFacts(input: {
  runsOn?: string
  boundary?: ApprovalBoundary
}): ApprovalFact[] {
  const facts: ApprovalFact[] = []
  const where = whereValue(input.runsOn)
  if (where) facts.push({ label: "Runs on", value: where })
  const files = filesValue(input.boundary?.mounts)
  if (files) facts.push({ label: "Files", value: files })
  const network = networkValue(input.boundary)
  if (network) facts.push({ label: "Network", value: network })
  return facts
}

function effectOf(effect: ApprovalEffect | undefined): string | undefined {
  if (!effect?.action) return undefined
  // An action this build does not know keeps the host's own verb rather than becoming a send.
  const known: Record<string, string> = {
    send: "Sends to",
    draft: "Draft for",
    delete: "Deletes in",
  }
  const lead = known[effect.action] ?? effect.action
  let who = effect.recipients?.length ? effect.recipients.join(", ") : "recipients not read"
  if (effect.unreadable?.length) who += ` (+${effect.unreadable.length} not read)`
  const as = effect.account ? ` as ${effect.account}` : ""
  const undo =
    effect.reversible === true
      ? " · can be undone"
      : effect.reversible === false
        ? " · can’t be undone"
        : ""
  return `${lead} ${who}${as}${undo}`
}

/** The lines the card itself draws for one approval prompt, from the host's fields. */
export function approvalLines(input: {
  boundary?: ApprovalBoundary
  effect?: ApprovalEffect
}): ApprovalLines {
  const lines: ApprovalLines = {}
  const effect = effectOf(input.effect)
  if (effect) lines.effect = effect
  if (input.boundary?.availability === "unavailable") {
    lines.unavailable = "That machine is unavailable right now"
  }
  return lines
}
