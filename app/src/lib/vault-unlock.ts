/**
 * Whether a `browser_vault` call left a password manager locked — the one rule a reply asks before
 * it draws the card that unlocks one from the app (`plugin/vault.py`). Hermes asks for a master
 * password only through a surface's own masked prompt, and an API server run has none, so the tool
 * answers with one of its own words rather than a question, or a listing whose `locked` names
 * managers it could not read. Matched by the word alone, never the sentence. `prompt_unavailable` is
 * not one of them: in `tools/browser_vault_tool.py` it is the word for any prompt nobody could
 * answer — a login to save, a one-time code, an unlock on a surface that prompts — and names which
 * only in its sentence, while an API server turn that needs an unlock is told `unlock_unavailable`
 * before any prompt is tried. A listing writes `locked` after `items`, so the stream's 500-character
 * preview of a listing with any items is usually cut before it: the preview is read for the start
 * of a `locked` list it reached, and otherwise the card waits for the transcript's whole result,
 * which every chat reads at the turn's end. Import-free but for the envelope reader, so
 * `scripts/test-vault-unlock.mjs` runs it as a pure rule.
 */
import { readEnvelope } from "./json-envelope.ts"

const VAULT_TOOL = "browser_vault"

const LOCKED_WORDS = new Set(["unlock_unavailable", "unlock_required"])

/** A manager as the host's `GET vault` names it. */
export interface VaultSource {
  name: string
  displayName: string
  enabled: boolean
  installed: boolean
  unlocked: boolean
}

export function asksForUnlock(tool: { tool: string; result?: string }): boolean {
  if (tool.tool !== VAULT_TOOL || !tool.result) return false
  const envelope = readEnvelope(tool.result)
  if (!envelope) return false
  const { fields, cut } = envelope
  if (typeof fields.error_type === "string") return LOCKED_WORDS.has(fields.error_type)
  if (Array.isArray(fields.locked)) return fields.locked.length > 0
  return cut && fields.success === true && LOCKED_LIST.test(tool.result)
}

/** The opening of a non-empty `locked` list, which a cut preview may reach without finishing. */
const LOCKED_LIST = /"locked"\s*:\s*\[\s*\{/

/** The host's sources, read field by field so a row it can't vouch for is no row. */
export function vaultSources(body: unknown): VaultSource[] {
  const rows = (body as { sources?: unknown } | null)?.sources
  if (!Array.isArray(rows)) return []
  return rows.flatMap((row) => {
    if (!row || typeof row !== "object") return []
    const {
      name,
      display_name: label,
      enabled,
      installed,
      unlocked,
    } = row as Record<string, unknown>
    if (typeof name !== "string" || !name) return []
    return [
      {
        name,
        displayName: typeof label === "string" && label ? label : name,
        enabled: enabled === true,
        installed: installed === true,
        unlocked: unlocked === true,
      },
    ]
  })
}

/** The managers a card offers to unlock: turned on for the bot and holding no session yet. */
export const lockedSources = (sources: VaultSource[]) =>
  sources.filter((source) => source.enabled && !source.unlocked)
