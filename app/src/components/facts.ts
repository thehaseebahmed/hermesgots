/** The four words every redesign frame is tagged with, from what ships today to what nothing can do yet. */
export type Fact = "today" | "app" | "plugin" | "future"

export const FACT_LABEL: Record<Fact, string> = {
  today: "Works today",
  app: "New in the app",
  plugin: "Needs plugin work",
  future: "Future",
}

/**
 * The Storybook tag each fact is filed under, so the sidebar's tag filter can show, say, only what
 * needs plugin work. A story's tags are read out of its source, so each screen story spells its own
 * and `scripts/test-redesign-screens.tsx` holds it to this table.
 */
export const FACT_TAG: Record<Fact, string> = {
  today: "works-today",
  app: "new-in-the-app",
  plugin: "needs-plugin-work",
  future: "future",
}
