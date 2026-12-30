# A host that can't show a browser says why, and installs one where it can

The pane for a host without the browser read *This bot's host can't show a browser* over the bot's
address, and nothing else. The address has since gone: a reader on a bot's own screen knows which bot
they are on, and a URL under a sentence is noise beside a reason they can act on. Two unlike hosts stand behind that sentence: one has no Chromium, which a
reader can fix by installing it — or, on a host that never installed one, which the plugin could fix
for them — and one runs its terminal in a sandbox, where the browser's DevTools port cannot be
reached and no install would help. A reader was left with an address and no next step, and the plugin
knew which of the two it was, because the gate that withheld the feature had already answered.

**The gate's reason rides with the answer.** `info` carries `browser_reason` — the sentence
`browser_gots.gate` refused with — whenever the host withholds `browser`: *no Chromium on this host*,
or *the terminal runs in a `"<backend>"` sandbox, and the browser's port is not reachable from there*.
The pane prints it under its own sentence as subtext, so the two hosts read differently, and a host
from before the field answers nothing and keeps the pane it had. The reason names the backend the
terminal runs in, since that is the word the reader has to change in `config.yaml`.

**A host that could have a browser installs one.** The plugin only ever resolved a Chromium; it now
asks Hermes's own launcher — `tools.browser_launcher.chromium_ready`, which runs its package
manager's install once — the first time the gate is asked on a host that has none, and once at
registration. The ask runs on a thread of its own: a download takes minutes and the read that answers
the app must not wait on it, so the answer that starts the install still says *no Chromium* and the
first read after it lands finds the browser. A host whose terminal is a sandbox starts none — the
download would be a browser nothing can drive — and every host asks at most once, however the ask
turns out, so a host with no network does not retry on every read.

The plugin still names itself as the browser provider only where a Chromium already exists
(`ensure_setting`), so a host mid-install writes no config it cannot honour.
