---
status: accepted
---

# OpenAI and Anthropic external agents sit behind a Developer switch

App-next's External agents editor offered four kinds — Anthropic, OpenAI, A2A and MCP — and the
host page and @ mention menu listed configured agents of every kind. OpenAI and Anthropic are now
behind a Developer switch, off by default; A2A and MCP stay available.

- **The switch is local and off by default.** `openaiAnthropicAgents` lives on the device's settings
  row (`device-settings.ts`) and never syncs. A fresh install draws no Developer page, and once
  unlocked a row that never wrote the field draws the switch off and hides the types.
  `developer-settings.ts` holds the import-free rules (`openaiAnthropicAgentsShown`,
  `agentKindAllowed`); Settings › Developer › External agents draws the **OpenAI & Anthropic agents**
  row, on only while `developer && openaiAnthropicAgents`.
- **Off means hidden, not deleted.** Off, the host page hides every configured API agent (`anthropic`
  or `openai`); the @ mention menu hides the roster entries with those transports; and the
  external-agent Kind menu offers A2A and MCP only, with A2A the default for a new agent. The host's
  plugin routes and stored records stay as they were, so turning the switch on restores the types,
  rows and mentions. An inbound token on a two-way OpenAI or Anthropic agent hides with its row; the
  record and host route remain.
- **A2A and MCP are not gated.** A2A agents, MCP agents, Hermes peers, and inbound-only MCP tokens
  stay visible and usable whatever the switch says.
- **Its own switch.** Developer's unlock reads `developer && openaiAnthropicAgents`, and the
  **OpenAI & Anthropic agents** row is what a developer turns on for these kinds.

## Considered options

- **Riding the Developer unlock alone.** Rejected: hiding OpenAI and Anthropic is its own decision,
  and off must be the default on a fresh device.
- **Hiding only the Kind choices and leaving configured API agents listed.** Rejected: an existing
  Claude or ChatGPT agent is the same type, so hiding the type hides its row and mention too.
- **Deleting stored records when the switch turns off.** Rejected: the switch is a view over the
  feature, and turning it back on must restore what was configured.
