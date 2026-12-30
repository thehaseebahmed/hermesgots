import { useState } from "react"

import type { Hit } from "@/lib/search"

/**
 * Hits in the order their rows were first drawn for these words, with new ones under them. Each host
 * answers in its own time, so a later answer never moves a row that is being read or stood on.
 */
export function useSteady(hits: Hit[], words: string): Hit[] {
  const [drawn, setDrawn] = useState<{ words: string; ids: string[] }>({ words, ids: [] })
  const before = drawn.words === words ? drawn.ids : []
  const place = new Map(before.map((id, i) => [id, i]))
  for (const { thing } of hits) if (!place.has(thing.id)) place.set(thing.id, place.size)
  if (drawn.words !== words || place.size > before.length)
    setDrawn({ words, ids: [...place.keys()] })
  return [...hits].sort((a, b) => place.get(a.thing.id)! - place.get(b.thing.id)!)
}
