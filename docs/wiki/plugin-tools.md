# Plugin tools

> Generated file — do not edit. Regenerate with `python3 plugin/scripts/generate_tools_doc.py`
> (the Tools doc workflow runs it whenever a tool module changes and opens a pull request when the
> doc moves, and `plugin/tests/test_tools_doc.py` holds it to the generator on every pull request).

The Gots plugin gives a bot these tools, all in Hermes's `gots` toolset. Each row's description is
the tool's own schema text — what the bot's model reads — so it says what the tool does and how to
call it. Which bot gets which tool depends on the bot and the chat; each section says when.

[Plugin reference](plugin-reference.md) lists the web addresses the plugin answers instead.

## Pull requests and library

The tools that ship a project session's work and file the files it makes. `pull_request` and `library_add` are on every bot; a canvas's session is refused both, and a plan-mode session refuses anything that changes files.

| Tool | What it does |
| --- | --- |
| `pull_request` | Ships this session's work to its pull request, and can take it the whole way. action: 'ship' commits what's uncommitted in its worktrees with commit_message, pushes the session branch and opens a pull request (always a draft) or pushes to the one already open; 'push' commits and pushes without opening one; 'update' changes the open pull request's title and/or body; 'ready' takes the draft out of draft so it can be reviewed and merged; 'merge' merges it once it is out of draft and its checks pass; 'status' reports changes and unpushed commits without writing anything. Pass force: true only after a rebase or amend, to replace the branch's remote commits. Call 'ship' yourself as soon as the work is done and checked; don't ask the user first. Mark it ready when it is going to be read, and merge it only when the user asks for the work to be delivered — or, with nobody watching, when the project's Prompt says so; otherwise the reviewed pull request is the user's to finish. Closing a pull request is always the user's: the tool refuses it, so ask with clarify instead. The server holds the GitHub account, so use this instead of git push or gh. |
| `open_pull_request` | Retired: call pull_request with action 'ship' instead. This only returns that redirect. |
| `library_add` | File a generated file in the session's library so the user can find it later: the tool creates the folder under the session's library if it needs to, moves the file there and answers with its new path. Use it for every file you generate for the user — screenshots, images, charts, reports, markdown — instead of leaving them in the worktree, and return its new path in a MEDIA:<path> tag so the user sees it. Source edits stay in the worktree. |

## Agents

Hand a message to another agent: a sibling bot on the same host, a Hermes bot on another host, an A2A agent or a configured external agent (Claude, ChatGPT and the like).

| Tool | What it does |
| --- | --- |
| `agent_list` | List every agent this bot can hand off to: same-host sibling Hermes bots, cross-host Hermes peers, A2A agents, and configured external agents (Claude, ChatGPT, Antigravity). |
| `agent_ask` | Send a message and optional context summary to a same-host sibling bot (kind 'bot'), cross-host Hermes peer (kind 'peer'), or external agent (kind 'external') from agent_list and return its attributed reply. For A2A agents use a2a_call. |

## Canvas

`canvas_list`, `canvas_data_read` and `canvas_data_write` are on every bot. `canvas_write`, `canvas_edit`, `canvas_read` and the four widget tools are given only in the canvas's own session; `canvas_memory` and `canvas_plan` only in a canvas build's session.

| Tool | What it does |
| --- | --- |
| `canvas_list` | Lists every canvas this bot has — each one's id, its title, whether it is archived and when its page last changed, newest first — so a canvas can be named by its title or its id. It takes no arguments, and it works in any of this bot's sessions. |
| `canvas_write` | Canvas sessions only: writes the canvas's whole HTML document as its next version. The document must be complete — doctype, html lang, a title and a viewport meta — hold no secret and load nothing from outside itself, or the write is refused whole and the canvas keeps the version it had. The answer carries `warnings`: what the design guide says this page breaks, as advice. A warning never refuses the write. |
| `canvas_edit` | Canvas sessions only: changes the canvas by find and replace, stored as one new version. Each find has to match the current document exactly once, and either every pair is applied or nothing is written — so a small change costs no whole rewrite. Write the page again with canvas_write when the change is too big to name. The answer carries `warnings`: what the design guide says the page now breaks, as advice. A warning never refuses the edit. |
| `canvas_read` | Canvas sessions only: reads the canvas's current version — its document, its number and the tools that version declared — so a change starts from what is there now. |
| `canvas_widget_write` | Canvas sessions only: writes the canvas's optional home-screen widget HTML document (under 128 KB, complete HTML document under the same sandbox rules as the main page). In a build session this lands in the widget draft and publishes with the build. |
| `canvas_widget_edit` | Canvas sessions only: changes the canvas's widget HTML document by find and replace. Each find must match exactly once, and either every pair is applied or nothing is written. |
| `canvas_widget_read` | Canvas sessions only: reads the canvas's current widget HTML document and widget metadata (its draft in an open build, otherwise the live version). |
| `canvas_widget_remove` | Canvas sessions only: removes the home-screen widget view from the next published version while keeping the canvas's main page intact. |
| `canvas_memory` | Build sessions only: replaces what this canvas remembers — the requirements and decisions every build of it is told at its start. Write the whole memory each time, as markdown: what the canvas is for and what has been decided about it, kept short and current. An empty string forgets everything. It is capped like every other file in the canvas's folder, and a canvas that is deleted takes it with it. |
| `canvas_plan` | Build sessions only: files this build's plan before anything is written to the draft — what will change, how it will be checked, and whether it waits for the reader's Approve. File it again to revise the plan, including while one waits. A clear tweak does not wait; a vague or structural change does. The checks are the tests the host runs against the draft when this build is checked. |
| `canvas_data_read` | Reads the data a canvas keeps — the documents its page stores on the host, which no version and no undo touches. Name the canvas by its title or its id; in the canvas's own session leave `canvas` out to mean this canvas. No more arguments answers every collection; a collection answers that one; a collection and an id answers one document, or null when there is none. One answer carries at most 1 MB — what a whole canvas could hold before its cap moved — so a canvas or a collection past that is refused with the read that answers it: one collection, or a page of one from the data route. |
| `canvas_data_write` | Stores one document in a canvas's data, or removes it. Name the canvas by its title or its id; in the canvas's own session leave `canvas` out to mean this canvas. A write replaces the document with that collection and id, and it is capped twice — one document at 256 KB and a canvas's whole data at 64 MB — so a write past either is refused whole. |

## Shelf

Save a link, a file or a note for later, search what's saved, and read or update an item. The shelf is one list shared by every bot on the host.

| Tool | What it does |
| --- | --- |
| `shelf_save` | Save a link, a file or a piece of text to the user's shelf, the host's shared reading list that every bot here can search and answer from. The host reads it in the background: it fetches a public link (not a sign-in page), reads it, splits it into parts and writes a summary, so the answer comes back at once with state 'reading'. Videos and podcasts are read from their captions where the host can, else from their page only. Say why it's being saved in `why`, in the user's words where you have them. Saving a link already on the shelf returns that item. |
| `shelf_search` | Search the user's shelf for saved links, files and notes that match some words, best first, up to 10, each with its summary and the part whose text matched. The search matches words, not meanings, so try the words the item itself would use. Read an item with shelf_read. |
| `shelf_read` | Read an item on the user's shelf: its summary and key points (the default), one part's text by its number from shelf_search, or all of its text (cut at about 60,000 characters). The item lists this chat as one it was used in. |
| `shelf_update` | Change an item on the user's shelf: why it's kept, its tags, its summary, or mark it done (read, watched or heard). Change only what the user asked for. |

## Browse

Work in the user's own Chrome, one tab at a time, with the user's sign-ins. A bot gets these when its browser setting is browse; the tools are refused while the user holds a tab.

| Tool | What it does |
| --- | --- |
| `browse_navigate` | Open a URL in the user's real Chrome. Without tab it opens a new background tab and answers its number, which every other browse tool takes. This is the user's own Chrome, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. Use it for pages that need the user's logins, or that bot-check headless browsers. |
| `browse_tab_list` | List the tabs you can use in the user's Chrome: the ones you opened, and the ones they lent you. |
| `browse_tab_close` | Close a tab you no longer need. |
| `browse_snapshot` | Read a tab as an outline of its text and controls, with a ref for each control. The default way to read a page. Take a new one after the page changes. |
| `browse_click` | Click an element. This is the user's own Chrome, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. |
| `browse_fill` | Replace what a field holds. submit presses Enter after. |
| `browse_type` | Type key by key into the focused element, or into ref, without clearing it. For search boxes with suggestions and for editors. |
| `browse_press` | Press a key or a shortcut on the focused element, like Enter, Escape or Control+A. |
| `browse_select` | Pick options of a select element, by value or label. |
| `browse_scroll` | Scroll the page by delta_y pixels, to its top or bottom, or until ref is in view. |
| `browse_wait` | Wait up to ten seconds until text appears, text goes, the address matches or an element is there, instead of reading the page again on a timer. |
| `browse_screenshot` | Capture a tab, or one element of it, as an image on this host. Answers its path. |
| `browse_handoff` | Ask the user to do something in a tab that only they can do: sign in, a two-factor code, a passkey, a captcha, a payment. Their phone is told, and they can use the tab from there. Call it as soon as you are blocked rather than guess or ask for a password in the chat, then end your turn: you are sent a message when they are done. |

## WebBridge

Work in the user's own signed-in Chrome through Kimi WebBridge. A bot gets these when its browser setting is WebBridge; `webbridge_eval`, `webbridge_cdp`, `webbridge_network` and `webbridge_screenshot` need the bot's scripts setting on, and the tools are refused while the user holds the browser.

| Tool | What it does |
| --- | --- |
| `webbridge_navigate` | Open a URL in the user's real Chrome, in this task's tab group. This is the user's own Chrome, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. Use it for pages that need the user's logins, or that bot-check headless browsers. The first call of a task opens the group: set group_title to a short label in the user's language. new_tab true keeps the current page open beside the new one. |
| `webbridge_tab_list` | List the tabs this task opened in the user's Chrome. |
| `webbridge_tab_select` | Make a tab this task opened the current one again, by its URL (matched by host). active true instead borrows the tab the user is looking at right now, in place: only do that when the user asked you to use the page they have open. |
| `webbridge_tab_close` | Close this task's current tab. |
| `webbridge_session_close` | Close every tab of this task's group. Only when the user asks you to close them. |
| `webbridge_page_read` | Read the current tab's visible text. The default way to read a page. |
| `webbridge_snapshot` | The current tab's accessibility tree, with @e refs to click and fill. Take a new one after the page changes: refs describe the page as it was. |
| `webbridge_wait` | Wait until text appears, text goes, or an element becomes visible, instead of reading the page again on a timer. Give at least one. |
| `webbridge_click` | Click an element of the current tab. This is the user's own Chrome, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. |
| `webbridge_fill` | Replace the text of an input, a text area or a rich text editor in the current tab. |
| `webbridge_screenshot` | Capture the current tab, or one element of it, as an image on this host. Answers its path. |
| `webbridge_pdf_save` | Save the current tab as a PDF on this host. Answers its path. |
| `webbridge_eval` | Run JavaScript in the current tab and answer its value; wrap an await in an async IIFE. Only where the bot's owner turned page scripts on. |
| `webbridge_cdp` | Send one Chrome DevTools Protocol command to the current tab. A last resort, and only where the bot's owner turned page scripts on. |
| `webbridge_network` | Capture the current tab's network requests: start, list (with an optional URL filter), detail of one request before stop, then stop. Only where the bot's owner turned page scripts on. |

## Phone

Work a paired Android phone. A bot gets these only where a phone is paired, and they are refused while the user holds the phone in the app.

| Tool | What it does |
| --- | --- |
| `phone_status` | During Take Control, only owner_control is reported. Otherwise phone & service state (screen/lock/IME/foreground/windows/issues/guard/lease/scripts/last_actions). Check last_actions after `unknown` before retrying. If reconnection keeps failing, ask the user to open Settings → Network → Connection diagnostics in DroidPod before restarting. Suggest “Check Public Funnel” if available. They can review the report, tap “Copy diagnostics” and paste what they choose. |
| `phone_get_tree` | Current screen tree (passwords hidden; JSON returns nodes[].node_id with boolean enabled and checked when checkable, folding row labels). Rarely needed right after an input tool. |
| `phone_screenshot` | Visual fallback JPEG (canvas/WebView). Optional grid, centered zoom (center_x/center_y/zoom), or crop (not both). Reuse screenshot_id with coord_space:"screenshot" (invalidated on size/orientation/app/window change). Each capture also returns a short-lived file_id for phone_files. The picture is kept on this host and its path is answered. |
| `phone_wait` | Wait up to timeout_ms until all conditions hold (text, text_gone, package, or selector keys). When editable is omitted, plain text ignores input fields unless hint/res_id/class is given; editable:true matches fields and editable:false excludes them. text_gone is always a separate whole-screen non-input check. Timeout returns matched:false. |
| `phone_click` | Click once by one mode only: node_id (preferred), top-level selector, target selector alias (same shape as phone_type.target; do not mix with top-level selector keys), or x/y. Multiple matches without index return ambiguous_selector with candidates[].node_id. This is the user's real phone, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. |
| `phone_type` | Type Unicode text into focused field, node_id, or target selector (put selector keys inside target, never top-level). Replaces unless append:true. Check value_matches; never resend if submit_sent:true; on no_ime_action click Send. This is the user's real phone, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. |
| `phone_scroll` | Scroll by direction (optionally node_id or until_text -> found/match.node_id) OR swipe by x1,y1,x2,y2 — do not mix modes. This is the user's real phone, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. |
| `phone_drag` | Drag from one start (from_node_id, from selector, or x1/y1) to one end (to_node_id, to selector, or x2/y2). Default hold_ms:500 for long-press drags; hold_ms:0 for sliders/canvases. This is the user's real phone, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. |
| `phone_pinch` | Two-finger pinch zoom (>1 zooms in, <1 zooms out; cannot be 1.0). Centers on node_id, center_x/center_y, or usable screen center. This is the user's real phone, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. |
| `phone_key` | Android 9–10 supports only backspace. Android 11–12 adds one enter if the field offers ACTION_IME_ENTER. Android 13+ supports all listed keys. Editor keys need an active non-password editor. dpad_* navigates editor or app focus. Guards apply. On Android 9–12, backspace reports deleted code points in sent_count (0 for no deletion). caret_restored:false means deletion succeeded but cursor restoration failed. Text without a usable cursor returns unknown_selection. This is the user's real phone, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. |
| `phone_global_action` | System action (back, home, recents, notifications, quick_settings, dismiss_notifications, wake, lock). wake also opens a lock screen that needs no PIN; if credential_required, the user must unlock. lock turns the screen off and locks, and you may be unable to undo it: only when the user asks. This is the user's real phone, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. |
| `phone_list_apps` | List launchable apps (name, package), optionally filtered by query. |
| `phone_open_app` | Launch by package or display name. With Accessibility, launched reports whether the app reached the foreground before settling. Check the returned tree for the final screen. Refuses device_locked, ambiguous_app, blocked_app. This is the user's real phone, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. |
| `phone_open_url` | Open an HTTP(S) URL. For redirects, pass the final app as wait_package. With Accessibility, this adds launched, checked after any settling. Without wait_package, launched is omitted and the returned tree may show the browser. App schemes need allow_deep_link:true; intent:/file:/content: and DroidPod's own host are refused. This is the user's real phone, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. |
| `phone_notifications` | Recent notifications (works screen-off; omits Sensitive App Guard apps). Replyable items carry reply_key. Active items can offer actions[] with title, index and a single-use action_key for phone_notification_action. |
| `phone_notification_action` | Send one authorized notification button without opening the shade. May open an app. Requires phone:control, the screen lease, accessibility and an unlocked, lit screen. sent means dispatched, not app success. On stale keys re-read and verify. On unknown check last_actions and app state before any new action. This is the user's real phone, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. |
| `phone_reply_notification` | Inline reply via reply_key without opening the app. Pass a unique operation_id for idempotent retries (reusing for another message -> operation_id_conflict). Refuses notification_changed, notification_gone, duplicate_suspected. This is the user's real phone, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. |
| `phone_read_list` | Scroll and merge a list in one call -> items[], count, scrolls, reached_end, stopped_by, truncated. Stops on app_changed, guards, limits, or stop conditions. This is the user's real phone, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. |
| `phone_release` | Give up the phone screen when the task is done, so another connected client can use it at once instead of after 30 s without a call. Not needed between steps. This is the user's real phone, signed in as them: act only on what the task asks, and never buy, send, post, delete or change an account setting unless the user asked for that action. |
| `phone_handoff` | Ask the user to do something on the phone that only they can do: unlock it, sign in, a two-factor code, a passkey, a captcha, a payment, or anything in an app the phone keeps from you. Their Gots app is told, and they can use the phone from there. Call it as soon as you are blocked rather than guess or ask for a password in the chat, then end your turn: you are sent a message when they are done. |

## Research

Only a research mission's agent is given `claim_add`, to record claims with the passages that support them.

| Tool | What it does |
| --- | --- |
| `claim_add` | Research missions only: records one claim in the mission's evidence ledger, with the passage that supports it. The tool fetches the page and refuses a passage the page doesn't hold, so copy it word for word. |

## Calls and takes

`talk_manage` is given only in the session of an active call; `charm_todo_add` only in the one chat a take's add runs in.

| Tool | What it does |
| --- | --- |
| `talk_manage` | Start or check background work in the user's live call. Only for explicit user requests; answers permission and status from the host, never waits for the task to finish. |
| `charm_todo_add` | Adding a take's to-do only: reports where the item went in the reader's own to-do app, with its title, description, id and url — or one short line saying why it wasn't added. Call it once, at the end, and never answer in prose. |

## Tools other agents can call

The plugin also serves an inbound MCP server at `POST peers/mcp`, so another agent can talk to this bot. That endpoint exposes these tools:

| Tool | What it does |
| --- | --- |
| `bot_ask` | Send a message to this Hermes bot and optionally wait for its reply. Pass thread_id to continue an existing conversation. |
| `bot_status` | Check the status or final reply of an earlier bot_ask run. |
| `bot_roster` | List the Hermes peers, A2A agents and external agents this bot can reach. |

## Hermes's own tools the plugin wires

The plugin also makes two of Hermes's own tools directly available to every API-server agent:
`todo_list`, from Hermes's `tools.todo_tool`, and `clarify`, so a bot can keep a to-do list and
ask the user a question from the app. Their definitions come from Hermes, not this plugin, so they
are not listed above.
