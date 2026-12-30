# A chat names a model only where its reader picked one

**Amends [ADR 0059](0059-a-chats-model-is-fixed-at-its-first-send.md) where it fixes a chat's model at
its first send, and leaves its plugin-side read-back standing.**

The composer's model pill had no switch: every chat and code session offered a pick, and a chat that
was never picked still had one written for it at its first send — the model in effect then, pinned so a
Default model changed later left the chat where it was. That made the app's own idea of a chat's model
one nobody had chosen, and it sent a model on every run, so the reader who wanted Hermes's own
configured model to run — the one every other surface of the profile runs — had no state that said so.

**The decision: the picker is a Developer setting, off by default, and a chat's turns name a model only
where its reader picked one.** Off, the composer draws no pill, a chat's stored pick is dormant — kept
on the row, read by nothing — and every run names no model, so Hermes runs its configured main model and
its fallback chain. On, the pill returns, a pick belongs to that chat or code session from then on, and
**Default** puts it back on the host's model and fallbacks. A tap on Default still writes the marker
with no model in it rather than clearing the field, because the marker is the only clear that travels:
chat sync merges field by field, so a record that dropped one (a reopened session) clears it on the
other device, while an absent `modelChoice` is the one field that says nothing rather than clearing —
so a cleared field would leave the other device's pick standing, and its next write would publish the
old one back.

The switch is the device's own, as Bot Chat v1 and the Charm's are, so one phone can offer the pill while
a laptop runs the host's model. The plugin is untouched: the runs it starts with no reader present — an
AFK stage, a wake, a canvas build — keep whatever pick the record carries, since there is nobody there
to ask.

## Considered options

- **Keep the first-send pin and let the switch suppress it.** Rejected: two answers to "which model does
  this chat run", and a hidden pill over a live pin would still name a model nobody picked.
- **Default clears the field on the row.** Rejected: the sync rule above. A clear written as an absent
  field stops at the device that tapped it, and the other device's next write publishes the old pick
  again.
- **Write a marker for a chat that held nothing.** Rejected: it would bump the row's clock and post a
  record that changes nothing, for a state the row is already in.
- **Gate the pill at each composer instead of inside it.** Rejected: four call sites — both chat screens,
  the plan-ready card, a canvas's chat — is four chances to disagree.

## Consequences

- **The upgrade moves unpicked chats onto the host's model.** Every chat whose model was a pin keeps it
  as a dormant pick, and runs the host's main model until the switch is turned on. That is the decision,
  and it is the change a reader will notice first.
- **A chat with no pick can change models mid-thread.** That was ADR 0059's complaint; it returns for
  chats nobody picked, whenever the bot's Default model moves the host's main model. The divider still
  marks a change the host's own record covers.
- **A turn queued mid-reply names the model it was queued with.** The switch is read when the queue
  item's body is built, not when the plugin starts it, so a pick changed after the press does not
  reach the turn already waiting.
- **A host with no run endpoint still needs a name.** The chat-completions fallback refuses a request
  with no model, so that one call site names the bot's own model when nothing is picked; `/v1/runs` is
  where naming no model is meaningful, and it is the endpoint every supported host serves.
- **A bot whose Default lives only in the app stops reaching chats.** Where the plugin cannot write the
  host's main model, the bot's default was a device-side pick a chat used to name; naming nothing hands
  the choice to the host's own configuration, with the fallback chain that comes with it.
