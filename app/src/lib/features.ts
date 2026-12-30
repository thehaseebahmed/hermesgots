/**
 * What a bot's plugin answered about a feature: `yes` it advertises it, `no` it answered without
 * it, and `unknown` while there is no answer yet, which is nothing to act on.
 */
export type PluginFeatureAnswer = "unknown" | "yes" | "no"
