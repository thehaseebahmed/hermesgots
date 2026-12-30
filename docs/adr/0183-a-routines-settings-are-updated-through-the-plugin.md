# A routine's settings are updated through the plugin, because the host's CORS refuses PATCH

Hermes implements `PATCH /api/jobs/{id}`. The API server's cron handlers take `name`, `schedule`,
`prompt`, `deliver`, `skills`, `skill`, `repeat` and `enabled`, and drop everything else — the one
official way to change a routine after it exists, and the route the Dashboard's own cron form reaches
through `PUT /api/cron/jobs/{id}`.

**A browser cannot send it.** The API server answers every CORS preflight with
`Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS` (`gateway/platforms/api_server.py:634`,
applied by the middleware at `:646`). `PATCH` is not in that list, so a preflight for one is refused
before the request is made — in the PWA and in the Android WebView alike, since neither bypasses CORS.
The app already lives with this for session titles: Hermes has the rename route and the app keeps its
own rename on the device instead (`AGENTS.md`, Hermes API).

**So the update takes the plugin's own POST.** `POST /api/plugins/gots/cron/jobs/<id>` accepts exactly
the five fields the routine's form shows — `name`, `prompt`, `schedule`, `deliver`, `skills` — and
writes them through `cron.jobs.update_job` in the request's own profile scope, then nudges the
scheduler provider the way the API server's own job writes do. It refuses an unknown key rather than
dropping it, so a client cannot quietly send a field the form does not own. The plugin advertises
`routine_edit` in its `info` answer, and the app offers Edit only where that feature is listed, so a
host running an older plugin keeps the routines screen it has rather than a control that can only
fail.

**Create and delete stay on the official routes.** `POST /api/jobs` and `DELETE /api/jobs/<id>` are
verbs the preflight allows, so the app makes and removes routines without the plugin, and the plugin
stays a transport for the one verb a browser is denied.

## Considered options

- **Waiting for Hermes to allow PATCH.** The right long-term fix, and it belongs upstream: a host
  that lists `PATCH` in its CORS methods makes the official route reachable for every client. But it
  ships nothing until a host is upgraded, and a feature cannot depend on a release every user takes.
- **Editing by replacing the job** — create the changed routine with `POST` and delete the old one.
  The id changes with it: the run history, the `next_run_at` bookkeeping and every chat row keyed
  `routine-<job>-` belong to the old id, so a reader would lose the routine's past to change its name.
- **A `PATCH` (or `PUT`) plugin route.** The plugin's routes sit on the same application and the same
  middleware, so the same list blocks them.
- **Doing nothing: create and delete only.** Editing is the request that started this work; a list you
  can add to and clear out but never correct is not the feature the Dashboard's form describes.
- **Sending all three writes through the plugin.** One write path is tidier to reason about, but it
  would make creating and deleting depend on the plugin for no gain: those two verbs already reach
  the host.

## Consequences

- The app has two write paths for a routine, decided by the verb: the official routes for create and
  delete, the plugin for update. `lib/cron.ts` is the one place that knows, so no screen picks a
  transport.
- The update's validation is the plugin's, mirroring the API server's: a name of 1–200 characters, a
  prompt of at most 5,000, a non-empty schedule, a list of skill names, a delivery string. The form
  checks the same rules before it writes, so a refusal is usually the host's own sentence rather than
  a silent no-op.
- A host with an older plugin offers no Edit. The routines screen keeps working, and New and Delete
  are still there.
- When Hermes adds `PATCH` to its CORS methods, the plugin route can be retired and `updateRoutine`
  becomes one request to the official route; no screen changes.
