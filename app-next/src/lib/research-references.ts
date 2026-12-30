/** A reading preference, shared by every private research mission and synced with appearance. */
import { useSyncExternalStore } from "react"
import { readLocal, writeLocal } from "./local.ts"
import type { Entry } from "./merge.ts"

export const RESEARCH_REFERENCES_RECORD = "researchReferences"
const KEY = "research-references"
const listeners = new Set<() => void>()

export function readResearchReferences(): Entry<boolean> | undefined {
  try {
    const entry = JSON.parse(readLocal(KEY) ?? "null")
    if (typeof entry?.value === "boolean" && Number.isFinite(entry.at) && entry.at > 0) {
      return { value: entry.value, at: entry.at }
    }
  } catch {
    // Invalid local state is the default, with no clock to override a linked device.
  }
}

export function showResearchReferences(): boolean {
  return readResearchReferences()?.value ?? false
}

export function subscribeResearchReferences(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Subscribe to the same preference wherever research content or controls are drawn. */
export function useResearchReferences(): boolean {
  return useSyncExternalStore(
    subscribeResearchReferences,
    showResearchReferences,
    showResearchReferences,
  )
}

export function adoptResearchReferences(entry: Entry<unknown>) {
  if (typeof entry.value !== "boolean" || !Number.isFinite(entry.at) || entry.at <= 0) return
  // A local toggle may have happened since the sync pass read this device's record.
  const current = readResearchReferences()
  if (
    current &&
    (current.at > entry.at || (current.at === entry.at && current.value && !entry.value))
  )
    return
  writeLocal(KEY, JSON.stringify({ at: entry.at, value: entry.value }))
  for (const listener of listeners) listener()
}

export function setResearchReferences(value: boolean, now = Date.now()) {
  const prior = readResearchReferences()
  if (value === (prior?.value ?? false)) return
  adoptResearchReferences({ at: Math.max(now, (prior?.at ?? 0) + 1), value })
}

export function forgetResearchReferences() {
  writeLocal(KEY, null)
  for (const listener of listeners) listener()
}
