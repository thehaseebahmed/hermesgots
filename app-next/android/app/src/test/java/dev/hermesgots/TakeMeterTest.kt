package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The take's meter fills the width the pill gives it. A cluster centred in that width leaves a dead
 * band beside the cross, which is the room a listening coin used to hold.
 */
class TakeMeterTest {

    /** The pill's meter slot at a size of 1: 252 dp less padding, cancel, margins, clock and Done. */
    private val slot = 110.7f
    private val bar = TakeMeter.BAR_DP

    @Test
    fun theFirstBarStartsAtTheMetersLeftEdge() {
        assertEquals(0f, TakeMeter.left(0, slot, bar), 0.001f)
    }

    @Test
    fun theLastBarEndsAtTheMetersRightEdgeAtEverySizeTheMarkOffers() {
        for (size in listOf(0.85f, 1f, 1.3f)) {
            val width = slot * size
            assertEquals("width $width", width, TakeMeter.span(width, bar * size), 0.01f)
        }
    }

    @Test
    fun theGapIsAboutTheDesignsThreePixelsInThePillsOwnSlot() {
        assertEquals(3.34f, TakeMeter.gap(slot, bar), 0.01f)
    }

    @Test
    fun aNarrowSlotStopsAtHalfABarRatherThanLettingBarsTouch() {
        assertEquals(bar / 2f, TakeMeter.gap(20f, bar), 0.001f)
        assertTrue(TakeMeter.gap(20f, bar) > 0f)
    }
}
