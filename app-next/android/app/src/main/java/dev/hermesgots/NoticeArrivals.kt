package dev.hermesgots

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * The notices that landed while the page wasn't running, with no Android type in them.
 *
 * A notice is the phone's own record that a run ended, a question was asked or an approval waits —
 * written the moment the push reached this device, so the dot it stands for survives a host that has
 * restarted since and answers no end for it (`chat-news.ts`, ADR 0220). [GotsMessagingService]
 * appends one for each kind a chat's row dots for, and the page takes the queue the next time it
 * runs (`TrayPlugin`, `src/lib/push.ts`). Bounded, since a page that never runs again must not leave
 * the preferences growing: the newest arrivals are kept.
 */
object NoticeArrivals {
    /** Where the queue is kept: the tray's own preferences, under a key of its own. */
    const val PREFS = "dev.hermesgots.tray"
    const val KEY = "arrivals"

    /** The most arrivals waiting for the page; one past it drops the oldest. */
    const val LIMIT = 50

    /**
     * The kinds that mean a chat has something to read or answer — the three the dot stands for. A
     * routine's message, a project's setup, a mission's stage and a room's turn are news of their own
     * screens, which have no chat row to dot.
     */
    val NEWS_KINDS = setOf("run_done", "run_failed", "approval", "question", "plan")

    /**
     * The queue with one arrival appended, as the string it is kept as. A kind no chat row dots for,
     * or a notice about nothing, leaves the queue exactly as it was.
     */
    fun append(stored: String?, session: String, at: Long, kind: String): String {
        val rows = try {
            if (stored.isNullOrBlank()) JSONArray() else JSONArray(stored)
        } catch (bad: JSONException) {
            // A queue that can't be read is one nothing can drain: it starts over rather than grow.
            JSONArray()
        }
        if (session.isBlank() || kind !in NEWS_KINDS) return rows.toString()
        rows.put(JSONObject().put("session", session).put("at", at).put("kind", kind))
        val kept = JSONArray()
        for (index in maxOf(0, rows.length() - LIMIT) until rows.length()) kept.put(rows.get(index))
        return kept.toString()
    }
}
