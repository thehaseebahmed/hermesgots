---
status: accepted
---

# A thinking level belongs to its chat

The composer's thinking chip kept one level for every chat and code session on the device
(`DeviceSettings.thinking`), so a pick made in one chat changed every other chat's runs. The pick
now belongs to the chat or code session it was made in, the way the model pick does (ADR 0299).

- **The level lives on the conversation record.** `Conversation.thinking` holds the picked level,
  and `CHAT_FIELDS` carries it through chat sync, so the reader's other devices draw it and send it
  too. A pull from an older record with no `thinking` leaves the stored pick where it is, as
  `modelChoice` does.
- **The driver sends the chat's own pick.** `ChatDriver` reads `thinking` off the chat row when it
  opens one, takes a start box's pick for a chat not yet made, and records a pick with `markChat`.
  `thinkingBody` still sends it as `model_options.reasoning_effort` for each run.
- **A new chat starts on the bot's own level.** `agent.reasoning_effort` — Medium where the host
  sets none — shows on the chip until a level is picked in that chat. A pick made in a start box
  rides the first send into the chat or code session it starts.
- **The device setting is retired.** `DeviceSettings.thinking` is removed and a stored value is not
  read. The model selector's Thinking row follows the chat through the same hook as the chip.

## Considered options

- **Keep the device setting as the default for new chats.** Rejected by the user: a new chat starts
  on the bot's own level, and a pick made in one chat never changes another.
- **Keep the level local to the device.** Rejected: a chat opened on another device would send the
  bot's own level where the reader picked one.

## Consequences

- A level picked on a device before this change does not follow into existing chats. Each chat
  shows the bot's own until a level is picked there.
- Chat sync carries the level between devices, and an older app's record carries none.
