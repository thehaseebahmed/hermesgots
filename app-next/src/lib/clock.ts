/** Minutes and seconds for an elapsed recording or call. */
export function elapsedClock(ms: number, padMinutes = false) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = String(Math.floor(seconds / 60))
  return `${padMinutes ? minutes.padStart(2, "0") : minutes}:${String(seconds % 60).padStart(2, "0")}`
}
