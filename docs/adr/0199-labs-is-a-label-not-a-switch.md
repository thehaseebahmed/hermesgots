# Labs is a label, not a switch, and its page is gone

The **Labs** page held a master switch over every feature the app was still building, and a row per
feature under it: Canvas, GenUI and Meetings, each drawn only while the master was on. "Labs" was
therefore two things at once — a mark a half-built feature wore, and a gate that could take three
features away — and the gate had begun to cost more than it was worth. A device that had switched
Labs off ran the app without Canvas, pins included, so a reader who had asked to keep a canvas beside
them lost it to a switch on a page they had visited once; every reader had to find a page named for an
experiment to change a feature they had already chosen; and the mark and the switch shared one word
for two different claims, "this is still being built" and "none of this runs".

**Decision.** The Labs mark is a label, and nothing more. It names a feature the app is still building
— on the sidebar's row and its list screen's Bar for Canvas, Research and Meetings, and on the two
switches in Developer Settings — and
no switch is attached to it. The Labs page is deleted, and `/settings/lab` falls back to the settings
menu like any section this build no longer has. `labs` and `canvas` leave the device's settings
record — an upgrade takes them out of a row an older build wrote — so a device that had turned
either off stops being asked, and no feature is gated by it again.

**The boundaries.** Each lab feature owns its own answer, and only its own. Canvas always runs: it has
no switch left anywhere, its three screens draw no `Gated` door, and the sidebar's Canvas row is a row
like Chat's — `SidebarSwitch` names Meetings alone and `SIDEBAR_FEATURES` reports Canvas as
`lab: true, switch: null`. The pins are read on every sidebar mount and again when a canvas
changes, rather than under a switch — no switch takes a pin away. Hiding the Canvas row at rest
still puts its pins away with it (`restingOf` in `lib/sidebar-layout.ts`), while the arrange list
keeps drawing them, so hiding a feature's pins is the one press that does. GenUI keeps the switch
it always had, and its value is still the bot's host record (`openui-switch.ts`): the row moved to
Developer Settings, directly under Composer Model Picker, and `openui-draws.ts` no longer asks this
device anything — the host's answer alone decides whether a reply's block draws as an interface.
Meetings keeps its own device key (`settings.meetings`), off until the reader turns it on, and the
row in Developer Settings is the only place it is set. Both rows wear the Labs mark because both
features are still being built; the mark says so and does nothing.

## Considered options

- **Keep the master switch and only move the page's rows to Developer Settings.** Rejected: the
  master would still take Canvas away from a reader who pinned one, which is the cost the change is
  for, and a switch that gates features with their own switches leaves two answers to one question.
- **Keep `useCanvasEnabled` and have it answer `true`.** Rejected under YAGNI and Clean Code: nothing
  gates Canvas now, and a hook that always answers true is a lie the next reader has to disprove
  before touching it.
- **Keep the Labs page as a read-only list of the lab features.** Rejected: the mark already names a
  feature wherever it stands, so the page would be a second list of the same fact to keep true, and
  the menu row would keep an address that opens nothing a reader can change.
- **Delete `labs` but leave `canvas` in the record.** Rejected: once the master goes, nothing reads a
  Canvas switch, and a stored key nothing reads invites a second reader later. Both keys are shed by
  the upgrade rather than read.
- **Mark Chat, Projects or Code as lab features too.** Rejected: the mark is a claim about what a
  reader can expect of a screen, and those three are the app's own. Research, which is still being
  built, is the one the reader asked to mark.

## Consequences

- Developer Settings is the only home of a lab switch: GenUI's host record and Meetings' device key,
  each under Composer Model Picker. A reader who looked for GenUI under Labs finds it there.
- Meetings now sits behind Developer Settings' five taps on the version, so a reader who never
  unlocks Developer cannot turn Meetings on. Accepted: it is a lab feature's switch, and that is
  where a lab feature's switch lives.
- A device that had turned Labs or Canvas off gets both back, always on, and cannot turn either off
  again; v61 takes the stored `labs` and `canvas` values out of the settings row, and nothing read
  them on the way.
- A device whose stored record had `labs: false` but `meetings: true` now runs Meetings: the
  master's off is gone, and nothing migrates a reader's old answer into the feature's own key, which
  is off only when the reader never turned it on.
- A reader who turns Meetings on and then turns Developer Settings off has no reachable switch to
  turn it off again, since the row lives behind Developer's five taps. Accepted with the rest of
  that trade, and named here so the next reader meets it in writing.
- `scripts/test-lab-rows.tsx` holds the page's absence, the two Developer rows, GenUI's host record
  read and written once each, and Meetings' key; `scripts/test-main-navigation.tsx` holds that the
  Canvas and Research rows are drawn with the pill whatever a record still holds.
- `scripts/test-openui-switch.tsx` mounts `GenUISwitch` alone in the settings chrome, so a host that
  predates the feature still reads as offering nothing rather than as off.
