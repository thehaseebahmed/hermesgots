---
status: accepted
---

# A theme choice syncs in its own appearance document

App-next draws in one of two themes, Catppuccin or AMOLED, and the choice follows the account to
every signed-in device. It lives in its own sealed `appearance` document in the vault, with one
`theme` record `{ at, value }` that `mergeDocs` settles on the device's clock. A device starts on
AMOLED until it picks one, or until the account's record is newer.

- **Rejected: today's `settings` appearance record.** Today's app writes that record from its own
  list of fields (`APPEARANCE_FIELDS`), so a `theme` member would be dropped at its next switch.
  Sharing it would also mean adding the theme to today's app, which has no AMOLED theme to offer.
- **The colour mode stays on the device.** Light, dark and system remain in next-themes' storage on
  this device, as today's app keeps them. A phone and a laptop answer the mode separately.
  Only the theme follows the account.
- **The theme is `data-theme` on the root element.** The two themes' tokens live in `index.css`
  under `[data-theme="amoled"]` and `.dark[data-theme="amoled"]`. The root attribute also lets an
  Appearance card show its palette beside the one in use.
- **AMOLED keeps Catppuccin's accents.** Its light surfaces are true white and its dark surfaces
  true black. Accents, tones, syntax and charts stay Catppuccin's.
