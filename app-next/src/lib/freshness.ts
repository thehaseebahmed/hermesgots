/**
 * How fresh the app keeps what it shows, in one place. A screen reads again on its own timer only
 * while it's on screen and online (`usePoll`); where the server streams its changes (`live.ts`), the
 * timer drops to `SAFETY_MS` and the stream says when to read.
 */

/** The slow timer a screen keeps when its server streams its changes: a net, not the signal. */
export const SAFETY_MS = 5 * 60_000
/**
 * How often an open chat reads while something is under way — a turn in flight, a run followed, a
 * message waiting in the plugin's queue — and how often it reads with nothing under way.
 */
export const CHAT_POLL_MS = 2_000
export const CHAT_IDLE_MS = 15_000
/**
 * How often one room's page is read for the chat list at most, however often the Host says it moved:
 * a room's round fires the change stream several times a second, and the row's mark does not need
 * that pace to be right.
 */
export const ROOM_NEEDS_MS = 1_000
/**
 * How often streamed text is written to IndexedDB, by both chat screens. Each write re-runs every
 * live query over the chat, and `useReveal` paces the text on screen anyway, so a faster write buys
 * nothing. A tool call, an approval, a question or a status change is written at once.
 */
export const FLUSH_INTERVAL_MS = 150
/**
 * Hermes writes a keepalive comment every 10s while a run is quiet, so a run's event stream silent
 * for longer than this is dead: a phone that slept, or a proxy or tunnel that dropped the connection
 * without closing it. Nothing else ends such a read, on either chat screen.
 */
export const RUN_STREAM_IDLE_MS = 30_000
/** A read that hasn't answered by now is treated as lost, since a dead connection can hang. */
export const READ_TIMEOUT_MS = 15_000
/**
 * How long a run's status read that got no answer waits before it is asked again: it is the only way
 * to a prompt a host never re-sends, so one lost to a dead connection is worth another try.
 */
export const PROMPT_RETRY_MS = 600
/** A write the host hasn't answered by now is given up on as well: a screen waiting on it (the bot
 * editor's fallback rows grey out with a save) has to come back, answer or not. */
export const WRITE_TIMEOUT_MS = 15_000
/**
 * How long a press given to the bot's host to speak a block waits: the host runs its own text-to-speech
 * (a model on the machine, or a vendor over the wire) and answers the sound, which a write's budget is
 * too short for on a long block.
 */
export const SPEAK_TIMEOUT_MS = 30_000
/** A password manager's CLI is given up to 30 s to unlock on the host, so its request waits past that. */
export const VAULT_UNLOCK_MS = 45_000

/**
 * How long a host is given to time its own hearing (ADR 0075). It decodes a three-second recording
 * once per model on disk, after loading each one, so this is the budget of a probe and not of a
 * request: a screen that asked for it waits under `Measuring…` rather than losing the answer.
 */
export const PROBE_TIMEOUT_MS = 120_000

/**
 * A Server access start: the Host discovers the provider, registers a client and waits for the
 * authorization URL, which Hermes gives up to 30 s to produce before it answers.
 */
export const MCP_ACCESS_MS = 40_000
/**
 * A marketplace read or change: the host asks a source of its own, or runs Hermes's installer over
 * what it removes, before it answers.
 */
export const MARKET_READ_MS = 45_000
/** How often a running add is asked after, while the marketplace is on screen. */
export const MARKET_JOB_MS = 1_500
/** How long the marketplace's search waits for the typing to stop. */
export const MARKET_TYPING_MS = 300
/** A plugin that lacks a route (an older one) is left alone this long before it's asked again. */
export const MISSING_ROUTE_MS = 5 * 60_000
/**
 * How often an installed Gallery canvas asks its host whether the store has moved on. The answer is
 * one read of the index the Gallery list already keeps, so it costs the store nothing at this pace.
 */
export const GALLERY_CHECK_MS = 5 * 60_000

/**
 * How long the account documents stay fresh after they were last read and written: Netlify is the
 * slow part of a resume, and bots, the appearance switches and the prompt library rarely change.
 */
export const ACCOUNT_SYNC_MS = 60_000

/**
 * How long one chat-list pass holds the sync open for a bot that hasn't answered: past this the pass
 * ends and the bot's own read timeout settles its row when it lands, so one dead host can't hold the
 * sync for the whole of `READ_TIMEOUT_MS` while everything on screen is already merged.
 */
export const CHATS_MERGE_WAIT_MS = 5_000

/**
 * How often a chat-list pass rewrites when it last heard a bot. Every write repaints the list it just
 * merged, so a pass a minute after the last one leaves the timestamp where it is.
 */
export const HEARD_EVERY_MS = 60_000

/** How long a read status waits for the reads beside it before one `POST reads` carries the batch. */
export const READ_BATCH_MS = 2_000

/** Which runs are in flight and what waits on the user (`runs/live`), shared by every screen. */
export const RUNS_MS = 10_000
/** An open chat looks for turns sent from another device. */
export const CATCH_UP_MS = 30_000
/**
 * A chat's title, context use, todos, workspace and pull requests are read again when its
 * transcript moves, when its server says the session changed, and otherwise this often.
 */
export const FOLLOW_UP_MS = 2 * 60_000
/** A turn that ended within this long read them itself. */
export const JUST_FOLLOWED_UP_MS = 3_000
/** A send doesn't wait to catch the chat up when it caught up this recently. */
export const SEND_CAUGHT_UP_MS = 5_000
/** An open chat looks for a turn the plugin started from its queue, while one waits there. */
export const HOST_QUEUE_MS = 3_000
/** While the host does slow work the screen waits on (cloning a repo, adding or removing one). */
export const HOST_WORK_MS = 3_000
/** An agent a chat delegated to, while it works. */
export const AGENT_WORK_MS = 4_000

/** How long a known pull request is trusted before it's read again. */
export const PR_MS = 30_000
/** A pull request whose checks are still running, so the pill shows them as they finish. */
export const PR_PENDING_MS = 10_000
/** A bot left alone after an unanswered read: long enough that the retry outlives the read it repeats. */
export const PR_QUIET_MS = READ_TIMEOUT_MS * 4
/** The project screen reads a session's worktree and pull requests again, at most this often. */
export const SESSION_REREAD_MS = 60_000

/**
 * How long a session's own turn state — a reply streaming, one waiting on the user — is trusted
 * before the Code list reads its transcript again. A turn that ends moves the conversation row, so
 * this is only the net under a turn that settles some other way.
 */
export const TAIL_MS = 60_000

/**
 * The Code screen reads the close reports a bot holds, on the stream's word and this often: a close
 * ends minutes after the row moved, and no other screen asks for its report.
 */
export const CLOSE_REPORT_MS = 30_000
/** Two report reads this close together are one: the stream and the timer often ask at once. */
export const CLOSE_REPORT_GAP_MS = 5_000

/** How long a known library count is trusted before it's read again. */
export const LIBRARY_MS = 60_000

/** How long a chat's routine messages are used before the thread asks again: the route's answer
 * moves only when a delivery lands, and the chip it draws is worth one read a minute. */
export const ROUTINES_MS = 60_000

/**
 * The Routines row's dot: how often the sidebar's slow pass asks every enabled bot for its jobs.
 * A dot is a signal and not a control, so it moves at a pace a reader can act on rather than at the
 * list's — and the screen's own reads, whenever they land, stand in for a pass (ADR 0201).
 */
export const ROUTINE_DOT_MS = 10 * 60_000

/** A bot's MCP servers, while a server is connecting or the Server access sheet is open: a state that
 * moves on its own is watched; one the screen can't change is read once on open and left. */
export const MCP_WORK_MS = 3_000

/** Adding a server from the Catalogue, which the host may answer by cloning and installing the
 * entry's own repository: longer than a switch's write, so a slow one isn't given up on early. */
export const MCP_INSTALL_MS = 2 * 60_000

/** Saving a server's own block, or adding one by hand: a config write and the host's reconcile,
 * which takes a per-home lock and can back off, so it is given what an add is. */
export const MCP_SAVE_MS = 2 * 60_000

/** Listing one server's tools by having the host connect it once: as long as that server may take
 * to answer, since the probe waits on its own connect timeout rather than a read's. */
export const MCP_TOOLS_MS = 90_000

/** AFK's sheet while it's open: turning the project on wakes a sweep on the host, so the task it
 * claims (or the reason GitHub refused it) lands after the switch's own answer. */
export const AFK_MS = 5_000

/** A browser session appears the moment a turn asks for one, which is while this tab is being read. */
export const BROWSER_SESSIONS_MS = 15_000

/** The bot's open tabs, read while they are listed: one it is stuck in should show within a moment. */
export const BROWSE_TABS_MS = 5_000

/** The rest between two pictures of a tab being watched, and after one that didn't come. */
export const BROWSE_FRAME_MS = 200
export const BROWSE_RETRY_MS = 2_000
/** How often a chat at work in your Chrome is asked for its tab before it has opened one. */
export const BROWSE_OPENING_MS = 1_000

/** A bot's phone, read while it is shown; each read asks the phone how it is, at most every ten seconds. */
export const PHONE_STATE_MS = 10_000

/**
 * The rest between two pictures of the phone, and after one that didn't come (also how often a
 * pairing is checked). Each picture is a round trip over Tailscale, so it is slower than a tab's.
 */
export const PHONE_FRAME_MS = 250
export const PHONE_RETRY_MS = 2_000

/**
 * How long a bot's WebBridge settings are trusted after its host answered them: the browser page
 * draws the kept answer at once without asking the host again inside this window, and a retry
 * always asks it again.
 */
export const WEB_BRIDGE_MS = 60_000

/** The Code and Routines lists. */
export const LIST_MS = 60_000
/** Whether the host can dictate. */
export const DICTATION_INFO_MS = 5 * 60_000
/**
 * How long a bot's model menu is trusted before its profile asks the host again: a return inside it
 * opens from the kept answer without asking, and one past it shows the answer and refreshes behind.
 */
export const MODELS_MS = 60_000
/**
 * How long a bot's providers are trusted before a section that draws them asks again: a key changes
 * when a reader writes one, and every write answers the block it made, so this is only the net under
 * a key written somewhere else — the app's own pages, or a hand on the host's `.env`.
 */
export const PROVIDERS_MS = 60_000
/**
 * The life a URL the host signed is not trusted with: a load that starts in the last of its
 * signature would outlive it, so the app mints another instead (ADR 0075).
 */
export const MEDIA_URL_SKEW_MS = 60_000
/**
 * How stale a kept file's clock may be before a draw rewrites it. The clock only decides the order
 * files are let go of, so this is what stops every draw from being a write.
 */
export const MEDIA_TOUCH_MS = 60 * 60_000

/**
 * How often a charm screen asks the charm while it watches something that moves on its own: the
 * Firmware row's running download, the update screen's follow of the charm's own fetch, and the
 * Debug page's read of a failure's log. A state the screen can change is asked once, not polled.
 */
export const CHARM_POLL_MS = 2_000

/**
 * A canvas's first ask after a read that got no answer, which doubles as the host keeps missing.
 * The canvas's own number, so a change to the chat's paces does not retune it.
 */
export const CANVAS_RETRY_MS = 2_000

/** The paces a canvas's screen reads at: its own poll, and the quick ask after a miss beneath it. */
export function canvasPaces(live: boolean) {
  return { pollMs: CANVAS_RETRY_MS, idleMs: live ? SAFETY_MS : LIST_MS, safetyMs: SAFETY_MS }
}

/** The misses after which a canvas's retry waits no longer, so a count past it is not kept. */
export const CANVAS_MISS_CAP = Math.ceil(Math.log2(SAFETY_MS / CANVAS_RETRY_MS)) + 1

/** A call only checks background work after admission and while work remains active. */
export const TALK_WORK_MS = 5_000
export const TALK_RUN_RETRY_MS = 2_000
export const TALK_RUN_RETRY_MAX_MS = 30_000
/** A transient WebRTC disconnect gets time to recover without ending the conversation. */
export const TALK_RECONNECT_GRACE_MS = 10_000
export const TALK_MAX_MS = 2 * 60 * 60_000

/** How often Developer's Speed test reads a running test back: a session takes a minute or more,
 * and the page only moves a bar and a count. */
export const SPEED_TEST_MS = 3_000
