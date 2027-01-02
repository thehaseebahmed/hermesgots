/**
 * What each part of the app does without its host (ADR 0291): every place, every host read, and
 * every asset group is held here to one of three contracts, so a screen added without one is a
 * failing test rather than a surprise on a plane.
 *
 * - `cached` — a read of a host is kept on the device once it has been made, and its screen opens
 *   from that copy while the device or the host is away.
 * - `local` — the data is this device's own, written here first; the host hears of it later, if it
 *   is reachable at all.
 * - `online-only` — the thing cannot be done without the host, and its surface says so rather than
 *   showing a stale or an invented answer.
 *
 * `scripts/test-offline-contract.mjs` holds the table to the app: every place the shell draws,
 * every module that asks a host, and every asset group the build names must have a row.
 */

/** How an item behaves with no host to answer. */
export type OfflineContract = "cached" | "local" | "online-only"

/** What a row classifies: a place the shell draws, any other screen, a module that asks a host, an
 *  asset group the build names. */
export type ContractKind = "place" | "screen" | "host-read" | "asset"

export interface ContractRow {
  /** A `HubPlaceId`, a screen's name, a source path, or an asset group's prefix. */
  item: string
  kind: ContractKind
  contract: OfflineContract
  /** What the contract means for this item, and the plan's step where it is still to be built. */
  note: string
}

export const OFFLINE_CONTRACT: readonly ContractRow[] = [
  // The Places destinations, including those reached through More.
  {
    item: "chat",
    kind: "place",
    contract: "cached",
    note: "A visited chat's newest page and its sidecars are kept on the device; an unvisited one says it is not here rather than greeting you. A bot with no Main yet shows its empty start, and its box says its host couldn't make the chat until the host answers.",
  },
  {
    item: "threads",
    kind: "place",
    contract: "local",
    note: "Threads is a Places destination, and its list (side chats only), pins, mutes and archives are this device's own rows, merged with each host's when one answers.",
  },
  {
    item: "canvas",
    kind: "place",
    contract: "cached",
    note: "The device board opens from saved widget source and data even when the canvas list is unavailable. The full canvas page and writes still need its host.",
  },
  {
    item: "research",
    kind: "place",
    contract: "cached",
    note: "A mission's last answer from its host is kept, so the list and a visited mission open with the host away (step 5).",
  },
  {
    item: "meetings",
    kind: "place",
    contract: "cached",
    note: "The meeting list and a visited meeting's notes are kept; its recording is online-only, since audio is no part of the device copy (step 5).",
  },
  {
    item: "shelf",
    kind: "place",
    contract: "cached",
    note: "The shelf's rows and a visited text or markdown document are kept; a saved video or audio clip is online-only (step 5).",
  },

  {
    item: "projects",
    kind: "place",
    contract: "cached",
    note: "The server's projects, a session's files and pull requests keep their last answer; the board opens from that copy (step 5).",
  },
  {
    item: "code",
    kind: "place",
    contract: "cached",
    note: "A code session is a chat over the same transcripts and its own host reads, so it opens from the copy chat and projects keep.",
  },
  {
    item: "routines",
    kind: "place",
    contract: "cached",
    note: "The routine list and its recent runs open from the last answer; changes require the host.",
  },
  {
    item: "rooms",
    kind: "place",
    contract: "cached",
    note: "The room list is the chat list's own room records, and a visited room's page of the Host's log is kept on the device (ADR 0116), so both open offline; sending, answering and making a room need the host.",
  },
  {
    item: "market",
    kind: "place",
    contract: "online-only",
    note: "A shop of things to add is only worth reading from the host that would add them; what it answered stands while the app runs, and with the host away the page says so.",
  },

  // The screens the hub pushes rather than lists as places.
  {
    item: "settings",
    kind: "screen",
    contract: "local",
    note: "Every setting this app keeps is on the device; the pages that read a host's own settings say when they cannot reach it (step 5).",
  },
  {
    item: "profile",
    kind: "screen",
    contract: "cached",
    note: "A bot's profile files, model and fallbacks keep their last answer, and its subpages read from the same copy (step 5).",
  },
  {
    item: "host-detail",
    kind: "screen",
    contract: "cached",
    note: "A host's own record and the bots it serves keep their last answer (step 5).",
  },
  {
    item: "sub-agent",
    kind: "screen",
    contract: "cached",
    note: "A subagent's own session reads through the transcripts the device keeps (step 6).",
  },
  {
    item: "share",
    kind: "screen",
    contract: "online-only",
    note: "A share is written to the site, which cannot be reached offline; the sheet says so instead of accepting the press.",
  },
  {
    item: "setup",
    kind: "screen",
    contract: "online-only",
    note: "Linking a host is the one thing setup does, and it needs the host to answer; it says so rather than failing quietly.",
  },
  {
    item: "legacy-links",
    kind: "screen",
    contract: "local",
    note: "An older address is turned into this app's own, which reads nothing from a host to do it.",
  },
  {
    item: "previewer",
    kind: "screen",
    contract: "cached",
    note: "Visited text, markdown and code keep their words, and a diagram its drawing; audio and video are online-only (step 7).",
  },

  // Every module that asks a host, found by the call it makes rather than by a list.
  {
    item: "src/components/use-routine-runs.ts",
    kind: "host-read",
    contract: "cached",
    note: "A routine's newest runs are part of what its line says, so they are kept with the line (step 5).",
  },
  {
    item: "src/lib/account-hosts.ts",
    kind: "host-read",
    contract: "online-only",
    note: "Giving a linked bot its host credential, inheriting a linked host's sign-in and counting signed-in devices are exchanges with the host and the site; offline the handoff is skipped and sign-out stops at the site's sign-out.",
  },
  {
    item: "src/lib/bubble.ts",
    kind: "host-read",
    contract: "local",
    note: "The phone keeps the last block the page wrote it, so a Bubble take starts without the page; the takes it hears are logged to the host when one answers.",
  },
  {
    item: "src/lib/canvas-copy.ts",
    kind: "host-read",
    contract: "cached",
    note: "A canvas's collections are swept into a copy the page reads from, but for one too big or too heavy to sweep: that one is read from the host as the page asks, so it fails with the host away (ADR 0334). The copy moves onto the device so a visited canvas opens without its host (ADR 0293, step 7).",
  },
  {
    item: "src/lib/canvas-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "The list, a version and a build keep their last answer; a change is a write and is refused with the host away (step 7).",
  },
  {
    item: "src/lib/widget-source.ts",
    kind: "host-read",
    contract: "cached",
    note: "Widget source and relevant documents are kept per credential; a widget is drawn from the saved snapshot when the host is away and marks unavailable or partial data honestly.",
  },
  {
    item: "src/lib/chat-sync.ts",
    kind: "host-read",
    contract: "local",
    note: "The chat list is this device's rows, merged with each host's list when one answers; the merged copy stands when none does.",
  },
  {
    item: "src/components/continuous-talk-provider.tsx",
    kind: "host-read",
    contract: "online-only",
    note: "The launcher appears only with a ready voice capability from the selected host; offline readiness is not assumed.",
  },
  {
    item: "src/lib/continuous-talk-api.ts",
    kind: "host-read",
    contract: "online-only",
    note: "A voice call requires its selected host. Unknown background status is not a completion, and already admitted work remains on the host.",
  },
  {
    item: "src/lib/dictations-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "History's rows keep their last answer, so the page opens with the host away (step 5).",
  },
  {
    item: "src/lib/host-agents.ts",
    kind: "host-read",
    contract: "cached",
    note: "Peers, external agents and the mention roster keep their last answer (step 5).",
  },
  {
    item: "src/lib/host-config.ts",
    kind: "host-read",
    contract: "cached",
    note: "A settings tab keeps the block its host last answered, and writes are refused rather than queued (step 5).",
  },
  {
    item: "src/lib/host-stream.ts",
    kind: "host-read",
    contract: "online-only",
    note: "The change stream is the host's own; while hidden or offline it closes and the existing polls keep reading each screen's rows as before.",
  },
  {
    item: "src/lib/hermes-sign-in.ts",
    kind: "host-read",
    contract: "online-only",
    note: "Signing in with Hermes is an exchange with the host that has to answer; with no host the form says it could not reach it, and nothing is queued.",
  },
  {
    item: "src/lib/job-output.ts",
    kind: "host-read",
    contract: "online-only",
    note: "A running job's output is the host's answer now; the view says it could not read the job when the host is away.",
  },
  {
    item: "src/lib/link-host-runtime.ts",
    kind: "host-read",
    contract: "online-only",
    note: "Linking is one exchange with a host that has to answer; there is nothing to keep.",
  },
  {
    item: "src/lib/live-runs.ts",
    kind: "host-read",
    contract: "online-only",
    note: "What a run is doing now is the host's answer and nobody else's; a poll that cannot land says nothing rather than the last thing it said.",
  },
  {
    item: "src/lib/llm-accounts-host.ts",
    kind: "host-read",
    contract: "online-only",
    note: "The Accounts section's rows and the sign-in are the host's answers now; with the host away the read fails and the section draws no rows.",
  },
  {
    item: "src/lib/mcp-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "The tool servers a bot has keep their last answer; connecting one is a write and is refused (step 5).",
  },
  {
    item: "src/lib/meetings-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "The list and a meeting's notes keep their last answer; the recording and every step that makes one are online-only (step 5).",
  },
  {
    item: "src/lib/plugin-info.ts",
    kind: "host-read",
    contract: "cached",
    note: "What a host says it can do is kept on the device, or every gated control collapses to hidden on a cold offline boot (step 5).",
  },
  {
    item: "src/lib/plugin-info-core.ts",
    kind: "host-read",
    contract: "cached",
    note: "What a host says it can do is kept on the device, or every gated control collapses to hidden on a cold offline boot (step 5).",
  },
  {
    item: "src/lib/plugin-request.ts",
    kind: "host-read",
    contract: "online-only",
    note: "This is the request itself: an ask with no host to answer is a failed ask, and it says which failure.",
  },
  {
    item: "src/lib/preview-download.ts",
    kind: "host-read",
    contract: "online-only",
    note: "Saving a picture, clip or recording reads its signed address's bytes, which needs its host or a copy already on the device; a note, page or diagram saves the words or drawing the panel already holds.",
  },
  {
    item: "src/lib/preview-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "A note's or a page's words are kept under the Previewer's budget; the signed address of a picture is not, since it expires (step 7).",
  },
  {
    item: "src/lib/profile-discovery.ts",
    kind: "host-read",
    contract: "online-only",
    note: "Discovering a host's profiles is a pass over a host that answers; the rows it writes are this device's own and stay.",
  },
  {
    item: "src/lib/profile-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "A bot's three files, model and fallbacks keep their last answer; writing any of them is refused with the host away (step 5).",
  },
  {
    item: "src/lib/projects-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "Projects, a session's files and its pull requests keep their last answer; the writes that change a board are refused (step 5).",
  },
  {
    item: "src/lib/providers-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "The provider block, with each key as the mask the host made of it, keeps its last answer (step 5).",
  },
  {
    item: "src/lib/push-routes.ts",
    kind: "host-read",
    contract: "online-only",
    note: "Subscribing a device, muting a bot and dismissing a notice are writes to a host; a press with no host tells the reader so.",
  },
  {
    item: "src/lib/read-sync.ts",
    kind: "host-read",
    contract: "local",
    note: "A chat's read point is written here first and batched to its host, so the mark stands with the host away.",
  },
  {
    item: "src/lib/research-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "A mission's last answer keeps on the device; starting one or answering its brief is a write and is refused (step 5).",
  },
  {
    item: "src/lib/room-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "A room's log is read by sequence and kept on the device; a send, an answer, a stop, a file and a create are writes the host must answer, and are refused with it away.",
  },
  {
    item: "src/lib/research-share.ts",
    kind: "host-read",
    contract: "online-only",
    note: "A share is sealed on the device and then written to the site, so the link only exists once the site answers.",
  },
  {
    item: "src/lib/routine-inbox.ts",
    kind: "host-read",
    contract: "cached",
    note: "A bot's unread answers and each opened answer keep their last copy; a read made with the host away is kept and sent with the next one, and starting a thread from an answer is refused.",
  },
  {
    item: "src/lib/routines-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "A bot's routines and their runs keep their last answer; a change to a routine is refused (step 5).",
  },
  {
    item: "src/lib/search-host.ts",
    kind: "host-read",
    contract: "online-only",
    note: "What is inside a thing is the host's to look through; with it away, search finds names from the kept lists and the words of the rooms and chats this device keeps, and says so.",
  },
  {
    item: "src/lib/session-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "A session's workspace and mode are kept on the chat's own row already, so the screen opens from it and writes are refused (steps 5 and 6).",
  },
  {
    item: "src/lib/shelf-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "The shelf's rows and a visited document keep their last answer; saving, asking and changing are refused (step 5).",
  },
  {
    item: "src/lib/skills-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "The skill list and a skill's own file keep their last answer; switching one on or off is refused (step 5).",
  },
  {
    item: "src/lib/automations-host.ts",
    kind: "host-read",
    contract: "online-only",
    note: "An automation and its runs are the host's: with it away the Routines home shows no list, an open builder keeps the unsaved draft on screen, and nothing is saved, turned on or run.",
  },
  {
    item: "src/lib/speed-test-host.ts",
    kind: "host-read",
    contract: "online-only",
    note: "A test runs on the host and its figures are the host's; with the host away the page says so and starts nothing, and a running test carries on there.",
  },
  {
    item: "src/lib/speech-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "The speech and provider blocks keep their last answer; a pick is a write and is refused (step 5).",
  },
  {
    item: "src/lib/stt-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "A provider's masked key and address keep their last answer; writing one is refused (step 5).",
  },
  {
    item: "src/lib/sync-server.ts",
    kind: "host-read",
    contract: "local",
    note: "The six documents are merged into rows this device keeps; a pass that cannot reach the server leaves them as they are.",
  },
  {
    item: "src/lib/thread-marks.ts",
    kind: "host-read",
    contract: "local",
    note: "A pin, mute, rename, archive or delete is written here first and travels to the host afterwards.",
  },
  {
    item: "src/lib/usage-host.ts",
    kind: "host-read",
    contract: "online-only",
    note: "Account usage, session context and fallback chains are read live from the host; with it away no copy is drawn, so the ring and note stay off and Usage has no numbers.",
  },
  {
    item: "src/lib/browse-host.ts",
    kind: "host-read",
    contract: "online-only",
    note: "The tabs open in your Chrome and a picture of one: both are only true now, and driving a page needs the host.",
  },
  {
    item: "src/lib/phone-host.ts",
    kind: "host-read",
    contract: "online-only",
    note: "A bot's phone and a picture of its screen: both are only true now, and pairing or driving the phone needs the host.",
  },
  {
    item: "src/lib/mcp-access.ts",
    kind: "host-read",
    contract: "online-only",
    note: "Signing a bot in to a tool server is an exchange between the host, the server's own page and this app; there is nothing to keep.",
  },
  {
    item: "src/lib/market-host.ts",
    kind: "host-read",
    contract: "online-only",
    note: "The marketplace's shelves, listings, pictures and canvas screenshots come from the bot's host, which reads the sources; adding, switching off and removing are writes and are refused with it away.",
  },
  {
    item: "src/lib/webbridge-host.ts",
    kind: "host-read",
    contract: "cached",
    note: "The WebBridge setting keeps the host's last answer in place of the separate local-storage copy it kept before (step 5).",
  },

  {
    item: "src/chat-next/api.ts",
    kind: "host-read",
    contract: "cached",
    note: "The chat's own reads: the newest page of a transcript, an older page, the archive, and the run a turn is following. The chat store keeps the rows the chat and code session drivers read, so a visited chat opens without its host; the sub-agent and routine callers still need their step 6 copy.",
  },
  {
    item: "src/chat-next/attach.ts",
    kind: "host-read",
    contract: "online-only",
    note: "A file a message is sent with goes up to the host before the turn starts, so a send with an attachment has nothing to keep and no host to save it on.",
  },
  {
    item: "src/lib/hermes.ts",
    kind: "host-read",
    contract: "online-only",
    note: "Whether a host answers, and linking or renaming a profile on it: a question about the host itself, asked while linking, and nothing a device can answer for it.",
  },
  {
    item: "src/lib/thread-lines.ts",
    kind: "host-read",
    contract: "cached",
    note: "A thread row's last line and the title Hermes gave a chat still called New chat, read from the session itself since no route lists either; both keep with the chat's rows (step 6).",
  },
  {
    item: "src/lib/routines-today.ts",
    kind: "host-read",
    contract: "cached",
    note: "A bot's routines still to run today, read once a minute while Threads or the profile shows; the last answer stands while its host cannot be asked (step 5).",
  },

  // The build's asset groups, found by the worker's own configuration.
  {
    item: "**/*.{js,css,html,svg,png,woff2}",
    kind: "asset",
    contract: "cached",
    note: "The precache: the app's shell, its styles, its fonts and every place's lazy chunk, so a cold boot offline draws the app itself.",
  },
  {
    item: "assets/mermaid/",
    kind: "asset",
    contract: "online-only",
    note: "About 5 MB of diagram renderer, cached the first time a diagram is drawn and never at install; a diagram never drawn is not drawn offline.",
  },
  {
    item: "assets/canvas-css/",
    kind: "asset",
    contract: "cached",
    note: "The canvas Tailwind compiler, about 320 kB, moves into the precache so a visited canvas is styled offline even if it never compiled before (ADR 0293, step 7).",
  },
  {
    item: "assets/canvas-libraries/",
    kind: "asset",
    contract: "cached",
    note: "The libraries a canvas page can ask for and the icon set its home-screen shortcut draws from, about 2.4 MB, fetched the first time a canvas asks and kept with no age limit; a visited canvas draws offline, and a phone that never opens one never downloads them.",
  },
]
