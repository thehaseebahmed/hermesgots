/** The storyboard's community board: made-up people and counts, in the public board's own shape. */
import type { ClimbBoard, ClimbPeriod } from "@/lib/leaderboard-climb"

/** The models of every period, most used first; a sixth count is everything else. */
const MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "gpt-5.2", "gemini-3-pro", "deepseek-v3.2"]

/** Each person's tokens in millions: today, over 7 days and over 30, then their mix of models. */
const PEOPLE: [login: string, spent: [number, number, number], mix: number[]][] = [
  ["nightowl", [5.1, 38.4, 131], [46, 27, 0, 18, 0, 9]],
  ["quillfeather", [6.3, 33.1, 104], [0, 58, 24, 0, 18, 0]],
  ["patchwork", [1.9, 27.6, 142], [22, 0, 51, 27, 0, 0]],
  ["tidepool", [4.4, 24.2, 79], [64, 21, 0, 0, 15, 0]],
  ["marlowe", [2.7, 20.8, 96], [0, 34, 0, 49, 17, 0]],
  ["kestrel", [3.6, 17.5, 58], [71, 0, 29, 0, 0, 0]],
  ["lumen", [0.9, 15.3, 67], [18, 44, 0, 0, 26, 12]],
  ["fernhollow", [2.2, 13.1, 41], [0, 0, 63, 22, 15, 0]],
  ["copperkite", [1.3, 11.4, 49], [39, 39, 22, 0, 0, 0]],
  ["mossbank", [1.6, 9.7, 33], [0, 72, 0, 0, 28, 0]],
]

const boardOf = (period: 0 | 1 | 2): ClimbBoard => ({
  models: MODELS,
  people: PEOPLE.map(([login, spent, mix]) => ({
    login,
    parts: mix.map((share) => Math.round(spent[period] * share * 10_000)),
  })).sort((a, b) => b.parts.reduce((x, y) => x + y, 0) - a.parts.reduce((x, y) => x + y, 0)),
})

export const BOARD: Record<ClimbPeriod, ClimbBoard> = {
  today: boardOf(0),
  week: boardOf(1),
  month: boardOf(2),
}
