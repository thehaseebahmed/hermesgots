/**
 * A host that answered and refused: it is there, and what it said is about the item that was asked
 * about. The one rule a reader of a read needs — a copy this device kept may stand in for a host
 * that never answered, but never for one that said no (`host-answers.ts`, ADR 0292).
 *
 * `PluginRefused` is this with the plugin's own name for the refusal beside it; Hermes's own routes
 * refuse with `HermesError`, which is not one of these, so a reader that asks a Hermes route directly
 * keeps its own words. Import-free, so the unit tier loads it as it loads the rest of the rules.
 */
export class HostRefusal extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = "HostRefusal"
    this.status = status
  }
}

/** Whether an error is a host's own refusal rather than a read that never landed. */
export const isRefusal = (error: unknown): error is HostRefusal => error instanceof HostRefusal
