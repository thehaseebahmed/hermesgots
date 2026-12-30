package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Test

class BubbleTextTest {

    @Test
    fun theReadyLineNamesTheBotAndFallsBackToChoosingOne() {
        assertEquals("Hermes is ready for dictation", BubbleText.ready("Hermes"))
        assertEquals("Hermes is ready for dictation", BubbleText.ready("  Hermes "))
        assertEquals("Choose a bot in Gots.", BubbleText.ready(null))
        assertEquals("Choose a bot in Gots.", BubbleText.ready("  "))
    }

    @Test
    fun theClockCountsInMinutesAndSecondsUpToTenMinutes() {
        assertEquals("0:00", BubbleText.clock(0))
        assertEquals("0:09", BubbleText.clock(9_999))
        assertEquals("1:05", BubbleText.clock(65_000))
        assertEquals("10:00", BubbleText.clock(600_000))
        assertEquals("10:00", BubbleText.clock(999_000))
        assertEquals("0:00", BubbleText.clock(-500))
    }

    @Test
    fun theShortToastsKeepTheDesignsWords() {
        assertEquals("Didn’t hear anything", BubbleText.HEARD_NOTHING)
        assertEquals("Couldn’t type here. Saved to History.", BubbleText.NOT_TYPED)
        assertEquals("Bubble turned off", BubbleText.TURNED_OFF)
    }
}
