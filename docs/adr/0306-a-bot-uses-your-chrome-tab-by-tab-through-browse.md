---
status: accepted
---

# A bot uses your Chrome tab by tab through browse, and hands you a tab when it is stuck

A bot could already use the reader's own Chrome through Kimi WebBridge (ADR 0231, 0243, 0244). That
bridge needs an address the reader types and a tunnel to it, has one hold for the whole browser, and
has no way for the bot to say it is stuck. browse (`@opencode/browse`, MIT) is an extension that dials
out to a relay on the bot's host, so there is no address, and it names every tab.

**browse joins WebBridge rather than replacing it, one at a time.** The Browser page keeps its three
choices (built-in, your Chrome beside it, your Chrome alone) and gains what the bot reaches Chrome
through. Turning one on turns the other off on the host. WebBridge can go once browse has been used
for real.

**browse is the default, and WebBridge is a Developer switch.** `kimiWebBridge` lives on the device's
settings row and never syncs, off by default as the other Developer switches are (ADR 0298). With it
off, picking your Chrome means browse and nothing offers WebBridge. A bot already on WebBridge keeps its
rows, so it can be moved to browse. The built-in browser stays what a new bot browses with: handing
over a signed-in Chrome is asked for, never assumed.

**The bot sets browse up with you.** Where browse isn't installed or paired, a button opens a new chat with
`SETUP_PROMPT` in its box, unsent. browse publishes a prompt of its own for this, but it adds browse's MCP
server to the agent that runs it. That would give the bot a second set of tools with no list of its own
tabs and no hold on one tab, so ours installs with `--agent none`. It also sends the pairing code before
waiting on it, since a command that waits would hold the code back until its time had passed.

**A bot sees its own tabs and the ones you lent.** Each bot's tabs share one tab group, `gots-<profile>`,
and the plugin names no other tab to it. browse itself never lists the rest of your tabs, so "open
tabs" in Gots means these and not everything open in Chrome.

**A hold is per tab and is kept once for the host.** While you hold a tab, every bot's tools for it are
refused `browse_held` and its other tabs go on. A lent tab is every bot's, so the record is in the root
profile's store: kept per bot, a tab taken on one bot's screen and given back on another's stayed held
for the first. A restarted host must not hand a page back while a
password is being typed into it, so unlike the other two browsers' holds this one outlives the
process, and one that can't be read counts as held.

**The hand-off is ours, not browse's.** browse's `handoff` blocks the turn, times out, and while it waits
refuses all input to the tab from the relay, which is how the phone reaches it. `browse_handoff`
records what the bot needs, pushes it as a question, and has the bot end its turn. Giving the tab
back queues a turn in every chat that was waiting for it, through the outbox, so the bot carries on
with the app closed. Closing the tab does the same and says it is closed. A run that is no chat of the app's, a routine for one, is refused `no_chat`.

**The phone draws screenshots.** browse's relay retired its DevTools socket and answers 410 there, so a
tab is one JPEG after another, asked for once the last has landed. That measured about ten a second
on one machine and is not video. Real video needs a tab capture in the extension, which means a fork.

**A tab you hold takes the shape of your screen.** The tab's page covers the whole app, under one bar. A
desktop page on an upright phone is a thin strip, so while you hold a tab its page is given your
screen's size (`fit`, browse's `emulate`) and a site that has a phone layout uses it. Giving the tab back
gives the page its window's size again before the bot is told. While you only watch, the page keeps
the shape the bot is working in, since a page that changes under the bot moves what it is about to
press. The picture is as sharp as the screen Chrome is on: asking browse for more resizes the page on
every picture, which closes the page's own menus.

**What a bot is not given:** page scripts, uploads, network capture and browse's `execute`. The plugin runs
two scripts of its own, on the reader's input alone: which field a tap focused, and scrolling, since
browse's wheel took seconds and stopped short.

**What this does not stop:** a bot with a terminal on the host can run the `browse` command itself, hold or
no hold. browse's MCP tools, where someone also added those to Hermes, are refused while any tab is
held.
