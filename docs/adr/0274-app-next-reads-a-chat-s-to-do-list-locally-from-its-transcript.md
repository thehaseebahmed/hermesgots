---
status: accepted
---

# app-next reads a chat's to-do list locally from its transcript

The todo list kept disappearing in both apps because both asked the plugin's `GET
sessions/{id}/todos` route for it. The old app keeps that route, but app-next starts over locally:
the chat transcript it already reads holds every `todo_list` result, so app-next builds the list,
its progress and each item's depth from those rows itself (`app-next/src/chat-next/todos.ts`).

- The reader pairs a result row with the nearest earlier assistant message's call, including the
  `tool_call` bridge and a `call_id`-only call, so a bare or forged row cannot become a list.
- Progress and depth follow the plugin's rules: cancelled items leave both counts, a parent chain
  caps at three and stops on loops or missing parents.
- Every app-next turn carries the `todo_list` hint, as the old app's turns do, and a todo write
  through the bridge refreshes the list from the newest transcript page.
- Code's working tiles read the newest transcript page, and walk older pages once when no list is
  cached yet; later polls keep the held list when the newest page has none. A chat gets an older
  list from the older pages it loads or from its full transcript read at a turn's end.
- This amends [ADR 0006](0006-calculations-belong-on-the-plugin.md) on one point for app-next only.
  The plugin route remains for today's app, and every other derived fact stays on the host.
