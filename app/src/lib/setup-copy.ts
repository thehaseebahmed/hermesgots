/**
 * The words of the first run, in one table (ADR 0197): one entry per state, so a step cannot be drawn
 * without words and a new state cannot be added without saying what it does to the reader.
 * `scripts/test-setup-copy.mjs` holds the table to that.
 *
 * One idea per step, said once: either the support line carries it or the card does, never both.
 * A card is for a consequence a reader could not guess — what leaves the device, what survives losing
 * it, what a public board publishes — so sign-in, unlock and link have none and say their one fact
 * under the headline.
 *
 * Every promise is checked against the code it describes: signing in proves the account and stores
 * nothing (`account.ts`), sync seals the bots and their keys but not the chat lists, which stay on
 * each bot's host (`sync.ts`), and a passkey exists only where the platform has one, which Android
 * does not (`vault.ts`, ADR 0005).
 */
export type SetupState =
  | "sign-in"
  | "turn-on"
  | "unlock"
  | "sync-error"
  | "recovery-code"
  | "leaderboard"
  | "link"

export interface SetupCopy {
  title: string
  support: string
  /** The consequence, where the step has one worth a card. Its words are the step's own. */
  card?: { eyebrow: string; title: string; body?: string }
}

export const SETUP_COPY: Record<SetupState, SetupCopy> = {
  "sign-in": {
    title: "Welcome to Gots",
    support: "One tap, and you're in.",
  },
  "turn-on": {
    title: "Turn on sync",
    support: "Locked here first, then copied to your account.",
    card: {
      eyebrow: "What sync does",
      title: "Sealed on this device, before it leaves",
      body: "Your bots, their API keys and your app's own settings are encrypted here. The sync server keeps a copy, and never the key.",
    },
  },
  unlock: {
    title: "Unlock sync",
    support: "This device doesn't have the key yet.",
  },
  "sync-error": {
    title: "Sync didn't answer",
    support: "The vault didn't answer.",
    card: {
      eyebrow: "What this means",
      title: "Nothing has been lost",
      body: "Your vault on the server can't be reached. Try again in a bit.",
    },
  },
  "recovery-code": {
    title: "Your recovery code",
    support: "Copy it now. It's the only way back on a new phone.",
    card: {
      eyebrow: "Two ways in",
      title: "Recovery code or passkey",
      body: "Recovery codes can be stored anywhere; passkeys stay on your phone. Lose the passkey and the code still gets you in.",
    },
  },
  leaderboard: {
    title: "Leaderboard",
    support: "Nobody sees your counts unless you leave this on.",
    card: {
      eyebrow: "What's published",
      title: "Your counts, and nothing you write",
    },
  },
  link: {
    title: "Link your bots",
    support: "Run one command on the machine that runs Hermes.",
  },
}
