# A feature's list draws one Bar, at Code's step, and the Bar draws a lab feature's mark

**Amended by [ADR 0199](0199-labs-is-a-label-not-a-switch.md):** Research is a third lab feature, and
the mark is a label rather than a gate — it no longer says a screen can be switched off. The decision
below, about the Bar owning the step and the mark, stands.

The app's one header — the **Bar** (`ChatHeader`, GLOSSARY "Bar") — was already what every feature
screen drew, but the feature screens had drifted from each other on two things. The title's step
was not one step: Projects, Code, Canvas and Research stood their title at the list's step (`pinned`
with `heading`, the `text-xl` step), while the Chat list and Meetings stood theirs a step down
(`pinned` alone, `text-base`) — the chat list had kept the smaller title its screen was built with,
and Meetings' wrapper never asked for the step at all. And the **Labs** mark, which marks the two lab
features among the six (Canvas and Meetings), was drawn by each screen: it wrapped its own title in
`LabLabel` (`title={<LabLabel>Canvas</LabLabel>}`), so the component that owns the bar did not own the
mark two of its callers wear, and a third lab feature, or a restyle of the mark, would have to
remember the wrap.

**Decision.** The Bar owns both. `ChatHeader` gains `lab?: boolean`: with it, the title line is drawn
through `LabLabel`, so the Bar draws the Labs mark beside a truncating title and no screen hand-wraps
its heading. `heading` is the list's step, and every feature screen whose whole page is one list
stands its title there — the Chat list and Meetings are brought onto it. Canvas and Meetings pass
`lab`.

**The boundaries.** `heading` and `lab` are `ChatHeader`'s, so the two are stated once: the tag
(`<h1>` at the list's step, `heading` or `pinned`), the size (`text-xl` under `heading`, `text-base`
under `pinned`, `text-sm` floating) and the mark are decided in the Bar. A screen that is no lab
feature passes nothing. The lab switches themselves are unchanged and stay where they are
(`lib/sidebar-layout.ts`'s `SIDEBAR_FEATURES` reports the gate the nav applies; `lib/canvases.ts` and
`lib/meetings.ts` answer whether each feature is on): this ADR is about the bar, not the gate.

**Cost, known.** The Chat list's title — the bot's name in the flat list, and the list's own word in
the app's one Chat — is drawn a step larger. The bot's **Side chat list** (ADR 0161), which shares
`ChatList`, takes the same step, since the title size is the list's rather than a screen's; that is
the decision, not a side effect, and it is the one thing a reader will notice changing beyond the
feature they asked about. A screen that is a child one rung down — a meeting's own page, a topic
page, a canvas's page — keeps the smaller step, because its bar is not a list's.

## Considered options

- **Leave the step to each screen and only add the `lab` prop.** Rejected: the step had already
  drifted screen by screen, which is what the change is for; two props in one component is what keeps
  the six lists from parting again.
- **A `FeatureBar` wrapper the feature screens share.** Rejected under YAGNI: the six screens draw
  the same `ChatHeader` they always did, and a wrapper would be a second way to draw one bar for no
  current caller. The Bar gains the two props it needs instead.
- **Draw the Labs mark in the sidebar only, and leave the screen bars plain.** Rejected: the mark is
  what tells a reader the screen can be switched off, and Canvas and Meetings already wore it on their
  bars — the change is to make the Bar draw it, not to take it away.
- **Give the Chat list its step through a prop the `ChatList` body passes, keeping the Side chat list
  small.** Rejected as a smaller change with a worse rule: the title size would then be the caller's
  rather than the list's, and the two lists of the same chats would disagree about their own title —
  the drift this ADR closes, in the other direction.

## Consequences

- `ChatHeader`'s `lab` is the one place a lab feature's mark is drawn for a screen; `LabLabel` stays
  the sidebar's way to draw a feature's name with the same mark (the resting sidebar's rows), so the
  mark has one look in two places that already existed.
- The e2e `chat` flow measures every feature list's bar title against Code's, at a phone's width, and
  reads the Labs mark on the two lab features — a geometry claim no lower tier can make (ADR 0019),
  and the check that fails if a screen ever drops back to the smaller step.
- `scripts/test-chat-header.tsx` holds the mark to the component: a bar with `lab` draws it, a bar
  without carries none.
- Storybook gains `Molecules/Bar`, drawing both forms, both arrangements, the list step and the lab
  feature's mark, so the shared header has a reference a reader can open.
