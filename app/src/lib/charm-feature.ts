/**
 * The Charm's switch, as a rule: whether this app draws the charm at all. Two facts, both needed —
 * this is the Android app, where there is a radio to reach a charm with, and Developer Settings has
 * its Charm switch on. A setting nobody has written is off, which is what makes the charm absent
 * from a fresh install and from every build that is not the app.
 *
 * The rule holds no state and imports nothing, so `scripts/test-charm-feature.mjs` reads it with no
 * database and no phone, as the sidebar's table is read. The hook that answers it for a screen is
 * `useCharmEnabled` in `charm.ts`, where the pairing and the platform already live.
 */
export function charmShown(available: boolean, enabled: boolean | undefined): boolean {
  return available && enabled === true
}
