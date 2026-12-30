/** How loud the mic is, for a take's bars and the Dune mound, read the same way for every take. */
import { prefersReducedMotion } from "@/lib/media"

/** The meter's bars and how often it reads the mic: today's app's own. */
export const BARS = 32
const SAMPLE_MS = 50

/**
 * Reads `source` twenty times a second and answers its last `BARS` readings, 0 to 1, newest last.
 * Nothing is read under reduced motion, or where the browser can't: the bars stay flat. Returns what
 * stops it.
 */
export function readLevels(
  audio: AudioContext,
  source: AudioNode,
  onLevels: ((levels: number[]) => void) | undefined,
): () => void {
  if (!onLevels || prefersReducedMotion()) return () => {}
  try {
    const analyser = audio.createAnalyser()
    analyser.fftSize = 512
    source.connect(analyser)
    const samples = new Uint8Array(analyser.fftSize)
    let levels = Array<number>(BARS).fill(0)
    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(samples)
      let sum = 0
      for (const sample of samples) sum += ((sample - 128) / 128) ** 2
      levels = [...levels.slice(1), Math.min(1, Math.sqrt(sum / samples.length) * 5)]
      onLevels(levels)
    }, SAMPLE_MS)
    return () => clearInterval(timer)
  } catch {
    return () => {}
  }
}
