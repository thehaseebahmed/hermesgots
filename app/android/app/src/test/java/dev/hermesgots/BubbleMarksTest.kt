package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The mark draws one face at a time: a host's wait wears the bot's thinking coin inside the spinning
 * ring, a local wait and a local rest are the phone's own neutral marks, and a take is the pill.
 */
class BubbleMarksTest {

    @Test
    fun aHostsWaitWearsTheBotsThinkingCoinInsideTheRing() {
        val marks = marksOf(BubbleFace.Waiting, local = false)
        assertEquals("thinking", marks.pose)
        assertTrue("the ring spins round the coin", marks.ring)
        assertFalse(marks.orb)
        assertFalse(marks.wave)
        assertFalse(marks.pill)
    }

    @Test
    fun aLocalWaitDrawsTheWorkingOrbAndNoBotAtAll() {
        val marks = marksOf(BubbleFace.Waiting, local = true)
        assertNull("a take the phone heard is not the bot's", marks.pose)
        assertTrue(marks.orb)
        assertFalse(marks.ring)
        assertFalse(marks.pill)
    }

    @Test
    fun theRestingMarkIsTheCoinOrTheNeutralWaveform() {
        assertEquals("ready", marksOf(BubbleFace.Idle, local = false).pose)
        assertTrue(marksOf(BubbleFace.Idle, local = true).wave)
        assertNull(marksOf(BubbleFace.Idle, local = true).pose)
    }

    @Test
    fun theDoneMarkHopsOnTheCoinAndSitsStillOnTheWaveform() {
        assertEquals("done", marksOf(BubbleFace.Done, local = false).pose)
        assertTrue(marksOf(BubbleFace.Done, local = true).wave)
    }

    @Test
    fun aTakeIsThePillInEitherModeAndDrawsNoBot() {
        for (local in listOf(false, true)) {
            val marks = marksOf(BubbleFace.Recording, local)
            assertTrue(marks.pill)
            assertNull(marks.pose)
            assertFalse(marks.ring)
            assertFalse(marks.orb)
            assertFalse(marks.wave)
        }
    }
}
