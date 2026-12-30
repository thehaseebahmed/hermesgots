package dev.hermesgots

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Test

class NoticeArrivalsTest {

    private fun rows(stored: String) = JSONArray(stored).let { array ->
        (0 until array.length()).map { array.getJSONObject(it) }
    }

    @Test
    fun aNoticeThatMeansNewsIsQueuedAndTakenBack() {
        var stored = NoticeArrivals.append(null, "gots-a", 1_000L, "run_done")
        stored = NoticeArrivals.append(stored, "gots-b", 2_000L, "question")
        val queued = rows(stored)
        assertEquals(listOf("gots-a", "gots-b"), queued.map { it.getString("session") })
        assertEquals(1_000L, queued[0].getLong("at"))
        assertEquals("question", queued[1].getString("kind"))
    }

    @Test
    fun aKindNoChatRowDotsForIsNotQueued() {
        val stored = NoticeArrivals.append(null, "gots-a", 1L, "routine_message")
        assertEquals(0, rows(stored).size)
    }

    @Test
    fun aNoticeAboutNothingIsNotQueued() {
        assertEquals(0, rows(NoticeArrivals.append(null, "", 1L, "run_done")).size)
    }

    @Test
    fun theQueueKeepsItsNewestArrivalsUpToItsBound() {
        var stored: String? = null
        for (index in 0 until NoticeArrivals.LIMIT + 5) {
            stored = NoticeArrivals.append(stored, "gots-$index", index + 1L, "run_done")
        }
        val queued = rows(stored!!)
        assertEquals(NoticeArrivals.LIMIT, queued.size)
        assertEquals("gots-5", queued.first().getString("session"))
        assertEquals("gots-${NoticeArrivals.LIMIT + 4}", queued.last().getString("session"))
    }

    @Test
    fun aQueueThatCannotBeReadStartsOver() {
        val stored = NoticeArrivals.append("not json", "gots-a", 1L, "run_done")
        assertEquals(listOf("gots-a"), rows(stored).map { it.getString("session") })
    }
}
