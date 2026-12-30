/** Allocate new faces against their actual drawn types, not raw hue numbers or rotations. */
import { accentKeyFor, HUES } from "./face-colours.ts"
import {
  defaultFace,
  EYES,
  FINISHES,
  LOBES,
  READY_FACES,
  readyFace,
  hashId,
  type Face,
} from "./face.ts"

/**
 * Two hues can map to the same drawn accent (Ember and Red, for example). Rotating an outline
 * scarcely distinguishes a coin and has no effect on a circle. Neon ignores tone when drawn.
 * Those are not different coin types merely because their stored values differ. An agent's outline
 * replaces the edge, so its bumps are no part of its type.
 */
export function faceType(face: Face): string {
  return [
    accentKeyFor(face.hue),
    face.eyes,
    face.finish,
    face.shape ?? face.lobes,
    face.finish === "neon" ? "solid" : face.tone,
  ].join(":")
}

/** The finite choices offered by the maker, excluding changes that have no visible effect. */
function* faceTypes(): Generator<Face> {
  for (const { hue } of HUES)
    for (const eyes of EYES)
      for (const finish of FINISHES)
        for (const lobes of LOBES)
          for (const tone of finish === "neon"
            ? (["solid"] as const)
            : (["solid", "light"] as const))
            yield { hue, eyes, finish, lobes, tone, turn: 0 }
}

/**
 * Prefer the ten designed ready faces until all are worn. Then walk the complete maker palette,
 * deterministically starting at an id-derived offset. A bounded exhaustive search, not a random
 * retry loop, means a duplicate is returned only when every available drawn type is already used.
 * Call with all existing profiles, including hidden ones and their legacy fallback faces.
 */
export function newFace(id: string, others: readonly Face[], preferReady = true): Face {
  const used = new Set(others.map(faceType))
  const start = hashId(id)
  for (let i = 0; preferReady && i < READY_FACES.length; i++) {
    const face = readyFace((start + i) % READY_FACES.length)
    if (!used.has(faceType(face))) return face
  }
  const candidates = [...faceTypes()]
  for (let i = 0; i < candidates.length; i++) {
    const face = candidates[(start + i) % candidates.length]
    if (!used.has(faceType(face)))
      return { ...face, turn: face.lobes === 0 ? 0 : (start % 100) / 100 }
  }
  return defaultFace(id)
}

/** Shuffle avoids both other bots and the current type when possible, without ever preferring a
 * twin over the only unused current type. The caller supplies the random seed. */
export function shuffledFace(seed: string, current: Face, others: readonly Face[]): Face {
  const keep = (face: Face): Face => (current.shape ? { ...face, shape: current.shape } : face)
  const away = keep(newFace(seed, [...others, current], false))
  const used = new Set(others.map(faceType))
  return used.has(faceType(away)) ? keep(newFace(seed, others, false)) : away
}
