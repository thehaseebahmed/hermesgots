/** The profile's tabs in the order its pill draws them, which sets a lateral slide's direction. */
export const PROFILE_TABS = ["profile", "upcoming", "browser"] as const
export type ProfileTab = (typeof PROFILE_TABS)[number]
export const PROFILE_TAB_ORDER = PROFILE_TABS
