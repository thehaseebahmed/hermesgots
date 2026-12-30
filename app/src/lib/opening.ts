/** Which bot the app opens on, and how a visit reorders the recent list. Kept free of the app. */

/** The bot to open: the most recent one that is still here, or else the first. */
export function openingBot<B extends { id: string }>(bots: B[], recent: string[]): B | undefined {
  for (const id of recent) {
    const bot = bots.find((b) => b.id === id)
    if (bot) return bot
  }
  return bots[0]
}

/** The recent list after opening a bot: it moves to the front, and the list keeps `most`. */
export function afterVisit(recent: string[], id: string, most: number): string[] {
  return [id, ...recent.filter((x) => x !== id)].slice(0, most)
}
