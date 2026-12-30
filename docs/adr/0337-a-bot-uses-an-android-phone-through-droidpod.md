---
status: accepted
---

# A bot uses an Android phone through DroidPod, and hands you the phone when it is stuck

A bot could use the reader's Chrome through browse (ADR 0306), with a live view, a take-over and a
hand-off when it was stuck. The same was asked for a phone. DroidPod (github.com/HyunSeob/droidpod,
MIT) turns an Android 9+ phone into its own remote MCP server, reached over Tailscale at
`https://<device>.<tailnet>.ts.net/mcp`, with OAuth 2.0 and a Device Flow for pairing.

**The plugin pairs with the phone, not Hermes.** Hermes refuses remote MCP servers in the plugin's
`mcp_call`, and a second client would fight the plugin for the screen: DroidPod gives the screen to one
OAuth client at a time (a lease of 30 s after an input, 10 s after a read). So the plugin registers
itself, runs the Device Flow, keeps the tokens in the profile's `.env` (`GOTS_PHONE_TOKEN`,
`GOTS_PHONE_REFRESH`) and is the bot's only DroidPod client. The reader pastes the MCP address in the
bot's Phone card and approves the code on the phone.

**The bot's phone tools are DroidPod's, cut to what a bot should do.** The plugin reads a copy of
DroidPod's own `contract/mcp-tools.json` and offers its `phone_*` tools minus update, scripts, files,
clipboard and request_control, plus `phone_handoff`, which pushes a question and waits as `browse_handoff`
does. A screenshot is saved to a file and its path returned. A bot with no phone gets no phone tools.

**The phone view is screenshots, and a take-over is a hold.** Gots draws the phone from
`GET phone/frame`, a screenshot asked for after the last one landed (about 4 a second at most), and
sends taps, swipes, keys and text through `POST phone/input` only while the reader holds the phone.
While held, every `phone_*` tool is refused `phone_held`; handing back resumes the chats waiting on it,
through the same outbox as browse.

**A chat draws the phone live under the work that uses it**, as ADR 0338 draws a tab of your Chrome:
the same frame and size, with Take over and Full screen, folding into the work row four seconds after
the work is over. A phone's screen is far taller than that frame, so the frame shows the strip around
where the bot last touched, with a glowing cursor in the bot’s colour on the point. The plugin works the point out from the call
itself (its coordinates, or the node it names in the last screen DroidPod sent, whose lines end in
`[l,t,r,b]`), so it costs the phone nothing, and `phone/frame` carries it as `focus`. A bot has one
phone, so the chat needs no note of which one it used.

**DroidPod's own Take Control page stays DroidPod's.** `/take` refuses to be framed, checks its Origin
and needs a passkey bound to the phone's host, by its author's security rules, and it is the only way
past what DroidPod refuses every token: protected apps, its own screens and the lock screen. Gots opens
it in a browser tab (*Open in DroidPod*) rather than copying or framing it.

**What would make this better is asked for upstream, not built around.** A lease-free watch stream for
`phone:read` tokens would let the view run without taking the screen from the bot, and a return address
from `/take` would bring the reader back. Both are an issue for DroidPod's author once this has been used
on a real phone.
