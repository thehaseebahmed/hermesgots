/**
 * The files a bot is made of, as its profile holds them: read once when the profile opens, and
 * again whenever one is written — the write's own answer is the list, so a card never draws a date
 * the host didn't just answer.
 *
 * One list per connection, like every other host read the app shares: two bots on one server read
 * the same three files once, and a bot re-linked to another server is a different read.
 */
import { useEffect } from "react"

import { connectionKey } from "@/lib/connection"
import type { Profile } from "@/lib/db"
import {
  deleteProfileFile,
  getProfileFiles,
  writeProfileFile,
  type ProfileFile,
} from "@/lib/hermes"
import { createStore } from "@/lib/store"

/** Every bot's files this device holds, by `connectionKey(profile)`, and whether the last read of it
 * was refused — a host that can't answer is not a bot with three empty files, and the profile draws
 * the difference. */
interface HeldFiles {
  files: ProfileFile[]
  failed: boolean
}

const held = createStore<ReadonlyMap<string, HeldFiles>>(new Map())

/** The read each connection is on, so two screens opening at once ask once. */
const asking = new Map<string, Promise<ProfileFile[]>>()

/**
 * A clock per connection, bumped by every write that lands: a read that began before a write answers
 * a question the write has already replaced, and keeping its answer would put the older file back
 * over the one the reader just saved.
 */
const generations = new Map<string, number>()

const generationOf = (key: string) => generations.get(key) ?? 0

/**
 * One bot's files as the host last answered, or nothing before it has — with whether the host
 * refused the last read. A profile draws its three tiles either way; only this says which press a
 * toast answers rather than a screen.
 */
export function useProfileFilesRead(
  profile: Profile | undefined,
): { files: ProfileFile[] | undefined; failed: boolean } {
  const key = profile ? connectionKey(profile) : ""
  const record = held.use().get(key)
  useEffect(() => {
    if (!profile) return
    void readProfileFiles(profile)
  }, [profile?.id, key]) // eslint-disable-line react-hooks/exhaustive-deps
  return { files: record?.files, failed: record?.failed ?? false }
}

/** One bot's files as the host last answered, or nothing before it has. */
export function useProfileFiles(profile: Profile | undefined): ProfileFile[] | undefined {
  return useProfileFilesRead(profile).files
}

/** Asks the host for a bot's files, joining the read already out for its connection. */
export function readProfileFiles(profile: Profile): Promise<ProfileFile[]> {
  const key = connectionKey(profile)
  const out = asking.get(key)
  if (out) return out
  const generation = generationOf(key)
  const read = getProfileFiles(profile)
    .then((files) => {
      // A write landed while this read was out: its answer is newer than this one, so this one is
      // dropped rather than drawn back over it.
      if (generation === generationOf(key)) keep(key, files, false)
      return files
    })
    // A host that can't answer is an answer of nothing, kept and marked as refused: the profile says
    // so rather than reading as one still asking, and a list it already answered stands where one
    // exists — but a press on a tile the host never answered for is a toast, not a blank screen.
    .catch(() => {
      const known = held.get().get(key)?.files ?? []
      if (generation === generationOf(key)) keep(key, known, true)
      return known
    })
    .finally(() => asking.delete(key))
  asking.set(key, read)
  return read
}

/**
 * Writes one file and keeps the answer: the whole list, as the host now holds it. A refusal is
 * thrown to the editor, which says it above its bar — nothing is kept from a write that didn't land.
 */
export async function saveProfileFile(
  profile: Profile,
  id: string,
  text: string,
): Promise<ProfileFile[]> {
  const files = await writeProfileFile(profile, id, text)
  const key = connectionKey(profile)
  generations.set(key, generationOf(key) + 1)
  keep(key, files, false)
  return files
}

/** Removes one file and keeps the answer, as a save does: the whole list, as the host now holds it. */
export async function removeProfileFile(profile: Profile, id: string): Promise<ProfileFile[]> {
  const files = await deleteProfileFile(profile, id)
  const key = connectionKey(profile)
  generations.set(key, generationOf(key) + 1)
  keep(key, files, false)
  return files
}

function keep(key: string, files: ProfileFile[], failed: boolean) {
  held.set(new Map(held.get()).set(key, { files, failed }))
}
