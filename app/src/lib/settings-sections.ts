/** Settings' own pages, each at `settings/<id>` under a bot's hub. */
export type SettingsSectionId =
  | "account"
  | "appearance"
  | "community"
  | "developer"
  | "dictation"
  | "dictation-test"
  | "hosts"
  | "notification-categories"
  | "notifications"
  | "speed-test"

export const isSettingsSection = (id: string | undefined): id is SettingsSectionId =>
  id === "account" ||
  id === "appearance" ||
  id === "community" ||
  id === "developer" ||
  id === "speed-test" ||
  id === "dictation" ||
  id === "dictation-test" ||
  id === "hosts" ||
  id === "notification-categories" ||
  id === "notifications"
