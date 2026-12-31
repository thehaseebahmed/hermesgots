---
status: accepted
---

# A bot's phone runs DroidPod 1.x scripts

DroidPod v1.0.0 (commit `ef7378d613`, 2026-12-26) replaced its 0.x catalogue of 26 `phone_*` tools
with 9 tools: `run`, `help`, `screenshot`, `status`, `scripts`, `request_control`, `release`, `files`
and `update`. Every phone action is now checked TypeScript run through `run`, with the methods on
`phone.*`. DroidPod answers a removed 0.x tool with `legacy_tool` and runs nothing, so the plugin's
copied v0.14.0 contract broke every phone tool and the phone view when the phone updated.

- **The plugin follows DroidPod 1.x's contract.** The copied `contract/mcp-tools.json` is v1.3.1
  (commit `d351fb6ed8`, 2026-12-31). The bot's tools are `phone_run`, `phone_help`, `phone_status`,
  `phone_screenshot`, `phone_release` and Gots's own `phone_handoff`, mapped to DroidPod's tool names.
  A run and a screenshot always target the phone. DroidPod's `files`, `scripts` and `update` stay out.
- **The phone view uses the 1.x tools.** Status is `status`, a frame is `screenshot` with
  `target: "phone"`, taps and typing are `run` scripts with their values in `args`, and Take Control
  is `request_control` with `target: "phone"`. Owner control arrives as `{"owner_control": true}` on
  a normal `status` answer.
- **Focus reads 1.x screens.** Screen size comes from `status.screen_size`. Trees come from a run's
  compact `screen.tree` or a JSON screen's `nodes[].bounds`, and a point from Gots's own taps and a
  literal `phone.*` call in a run script.
- **The test phone serves the recorded contract.** `plugin/tests/test_phone.py` loads the shipped
  contract's `tools/list` and answers as 1.3.1 does, so the suite cannot certify a retired catalogue
  again. Pairing is unchanged: 1.x device pairing grants every tool regardless of requested scope.
- **`phone_run` can reach methods the 0.x cut kept from bots, such as `phone.clipboard`.** DroidPod
  grants every tool on pairing, and Gots does not parse TypeScript to block a method. This amends the
  cut described in [ADR 0337](0337-a-bot-uses-an-android-phone-through-droidpod.md), whose pairing,
  hold, view and Take Control rules still stand.
