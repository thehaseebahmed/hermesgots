/**
 * The automation on screen while it is edited. An edit shows at once and is saved after a short
 * pause. Writes go to the host one at a time, and an answer never replaces what was typed after it
 * was asked.
 */
import type { Automation } from "@/lib/automation-plan"
import { turnAutomation, updateAutomation } from "@/lib/automations-host"
import type { HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import { tell } from "@/lib/tell"

export const SAVE_PAUSE_MS = 700
/** A browser sends no larger body for a page that is going away. */
const KEEPALIVE_BYTES = 60_000

/** The parts of an automation only the host decides. */
const standing = ({ on, needs, next_at, last_run, updated_at }: Automation) => ({
  on,
  needs,
  next_at,
  last_run,
  updated_at,
})

export class AutomationDraft {
  private host: HostConnection
  private value: Automation
  private hostHasOn: boolean
  private unsaved = false
  private writing = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private queue: Promise<unknown> = Promise.resolve()
  private listeners = new Set<() => void>()

  constructor(host: HostConnection, from: Automation) {
    this.host = host
    this.value = from
    this.hostHasOn = from.on
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  get = () => this.value

  edit = (next: Automation) => {
    this.unsaved = true
    this.show(next)
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.save(), SAVE_PAUSE_MS)
  }

  /** Sends what isn't saved. False where the host refused it, and the draft stays. */
  save = (leaving = false): Promise<boolean> => {
    clearTimeout(this.timer)
    return this.write(async () => {
      if (!this.unsaved) return true
      const sent = this.value
      this.unsaved = false
      const wasOn = this.hostHasOn
      try {
        const saved = await updateAutomation(
          this.host,
          sent.id,
          sent,
          leaving && new Blob([JSON.stringify(sent)]).size < KEEPALIVE_BYTES,
        )
        this.take(saved)
        if (wasOn && !saved.on)
          tell(
            Object.keys(saved.needs).length || !saved.first
              ? "Turned off until its steps are finished"
              : "Turned off, because the change reaches something new",
            "warning",
          )
        return true
      } catch (error) {
        this.unsaved = true
        tell(words(error, "Couldn’t save it"), "failure")
        return false
      }
    })
  }

  /** Saves, then switches it. Rejects, having said why, where it couldn't. */
  turn = async (on: boolean) => {
    if (!(await this.save()) && on) throw new Error("not saved")
    await this.write(async () => {
      try {
        this.take(await turnAutomation(this.host, this.value.id, on))
      } catch (error) {
        tell(words(error, "Couldn’t switch it"), "failure")
        throw error
      }
    })
  }

  /** A later read of the host's copy. One that raced a write is dropped. */
  refresh = (read: Automation) => {
    if (this.writing || read.updated_at < this.value.updated_at) return
    if (JSON.stringify(standing(read)) === JSON.stringify(standing(this.value))) return
    this.take(read)
  }

  /** Forgets what isn't saved, for one that is being deleted. */
  discard = () => {
    clearTimeout(this.timer)
    this.unsaved = false
  }

  private take(answer: Automation) {
    this.hostHasOn = answer.on
    this.show(this.unsaved ? { ...this.value, ...standing(answer) } : answer)
  }

  private show(next: Automation) {
    this.value = next
    this.listeners.forEach((listener) => listener())
  }

  private write<T>(job: () => Promise<T>): Promise<T> {
    this.writing += 1
    const done = this.queue.then(job).finally(() => (this.writing -= 1))
    this.queue = done.catch(() => undefined)
    return done
  }
}

const drafts = new Map<string, AutomationDraft>()

const keyOf = (host: HostConnection, id: string) => `${host.baseUrl}\n${host.apiKey}\n${id}`

/** The draft kept for one automation, so leaving its page loses nothing the host didn't take. */
export const heldDraft = (host: HostConnection, id: string) => drafts.get(keyOf(host, id))

export function draftOf(host: HostConnection, read: Automation) {
  const held = heldDraft(host, read.id)
  if (held) {
    held.refresh(read)
    return held
  }
  const made = new AutomationDraft(host, read)
  drafts.set(keyOf(host, read.id), made)
  return made
}

export function dropDraft(host: HostConnection, id: string) {
  heldDraft(host, id)?.discard()
  drafts.delete(keyOf(host, id))
}
