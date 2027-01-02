---
status: accepted
---

# An automation runs in the plugin, on the host's main profile

An automation is steps that run on a host, one after another, started by hand or on a timer. A step
calls a tool, asks a bot, runs JavaScript, or decides where the run goes next.

[ADR 0110](0110-afk-works-one-prompt-run-and-the-workflow-machine-is-removed.md) took a workflow engine
out of this plugin. That one drove coding tasks through stages beside AFK, which did the same job with
one prompt, and copied its workflow onto every task. This one replaces nothing: until now no part of
Gots could call a tool without a bot's turn around it. AFK is gone ([ADR 0362](0362-afk-is-removed.md)); this does not bring it back.

## Decision

1. **The plugin runs the steps** (`plugin/automations.py`), on a thread for each run.
2. **Automations belong to the host.** They live in the main profile's store, and only the main
   profile's key opens them, because one automation can use the tools of any bot on the host. Each step
   still runs as the bot that owns its tool, with that bot's settings and secrets.
3. **Turning one on is the permission.** It adds the MCP servers its steps name to the plugin's
   `mcp_allowlist`, in the bots that own them. An edit that reaches anything new turns it off. Turning it
   off stops a run that is going, and takes back only the servers added here that no other automation
   needs.
4. **Every tool call is bound as an unattended session.** With no session bound, Hermes runs a dangerous
   command: it finds nobody to ask and no rule against it. Bound as `api_server`, it refuses. A host this
   can't bind on calls nothing. Tried on Hermes main on 30 December 2026, for two bots.
5. **Built-in tools go through `handle_function_call`,** which runs Hermes's hooks and guards. The plugin
   API's `dispatch_tool` goes straight to the registry and skips them.
6. **Code runs in QuickJS,** in a process of its own with bounds on time, memory and output. It has no
   files, network or processes.
7. **Nothing runs twice by itself.** A timer missed by more than five minutes is let pass, a timer that
   comes due during a run is let pass, and a run that a restart cut short ends as failed.
8. **Only a loop can be gone back to,** and each loop has a bound, so every run ends.
9. **One run at a time, stopped ones included.** A step at work can't be called back, so the next run is
   refused until it has ended.
10. **A write names the copy it was made from** (`base`, the `updated_at` it was read with). An older one
    gets 409 `changed`, so one device can't undo another's edit, or turn on steps it never showed.
11. **A server is only off the record once it is out of the file.** A bot whose `config.yaml` can't be read
    keeps its grant noted, and the timer's pass tries again. The list is read from the file itself, because
    Hermes's reader answers a broken file with an empty configuration.

## Considered options

- **Run the steps on Hermes's task board.** The design first proposed it. Rejected: the board gives a
  task to a bot, so a tool call would cost a model's turn, and it has no branches or loops.
- **Ask for permission once for each server or tool.** Rejected by the owner, for one switch.
- **Run code in Node.** Rejected: it would hand the code everything the host's user can reach.

## Consequences

- Hermes allows a plugin whole servers, not single tools. The plugin itself holds a call to the tools the
  user left on.
- With the terminal tool, an automation can do most of what that bot can do on the host, with nobody
  there.
- Hermes ships QuickJS only for some machines: not Intel Macs, and not before Python 3.14. A host without
  it offers no code step.
- What each step returned is kept on the host, up to 200,000 characters a step and 50 runs an
  automation.
