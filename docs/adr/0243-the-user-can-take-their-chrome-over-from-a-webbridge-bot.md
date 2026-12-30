# The user can take their Chrome over from a WebBridge bot

ADR 0231 left Take over to the built-in browser, on the grounds that the user is sitting at their own
Chrome. That only holds when they are. A bot working in the user's Chrome reaches a sign-in, a second
factor or a check it can't pass, and the user, who may be away from that computer or simply wants the
bot out of a page they are typing a password into, has no way to tell it to stand aside: the bot can
go on clicking in the page under their hands.

**The decision: a bot's WebBridge browser has a holder, `bot` or `human`, as the built-in browser
does, and while the user holds it every `webbridge_*` tool is refused as `webbridge_held`.**

- `POST webbridge/control` moves the holder (`webbridge.py`, the shared `hold.py`), feature
  `webbridge_control`. It asks no daemon, so it never wakes a sleeping computer.
- The hold is enforced where the mode is (`webbridge_tools.before_tool`, and the tool's own handler),
  and a tool the mode switched off still answers `webbridge_off` first: being off is the truer reason.
  The hold comes before the page-scripts switch, so the user holding it is what a call reads, and a hold
  that can't be read is a hold.
- It is kept in memory per bot, like the built-in hold: a restarted host gives the browser back to the
  bot, the state every turn starts from.
- The app takes it over where it takes the built-in browser over: the holder on the browser screen,
  which ADR 0244 opens on the user's Chrome. No row of its own in the Browser tab.

## Considered options

- **One hold for both browsers.** Rejected: they are different browsers, and a user signing in at
  their Chrome has no reason to stop the bot's headless browsing for another task.
- **A hold per tab group.** Rejected for now: the user takes over a browser, not a task, and one
  group's page can be the next group's sign-in.

## Consequences

- On its own this stops the bot and draws nothing: the phone sees the user's Chrome only once ADR 0244
  lands, so until then the user finishes at their computer.
- Giving it back starts no turn: the bot was told to stop and wait, and the user's next message is
  what sends it on, as with the built-in hold.
