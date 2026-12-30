// The shape of a canvas check's answer, as a check report row carries it (from app/'s canvas-harness).

/** What one test answered. */
export interface CanvasCheckTestResult {
  name: string
  ok: boolean
  /** Why it didn't pass, in the words the page gave; null where it did. */
  error: string | null
}

/** What a check of one drawing of the page answered. */
export interface CanvasCheckAnswer {
  tests: CanvasCheckTestResult[]
  /** Everything the page put on its console, in the order it said it. */
  console: string[]
}
