# Migrations: moving the app's calculations to the plugin

The work orders that are left for `docs/adr/0006-calculations-belong-on-the-plugin.md`. Read that decision
first: it names what stays in the app. When a work order lands, delete it and its entry in `fixes.md`.

| File | What it moves |
| --- | --- |
| `cluster-d.md` | Reading what a tool call returned: its outcome, exit code and patch size |

One rule constrains it: **the change stream stays content-free.** `plugin/events.py` writes rows with no
payload, so a derived fact reaches the app on the next read of its route.
