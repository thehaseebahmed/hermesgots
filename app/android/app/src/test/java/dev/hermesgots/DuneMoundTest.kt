package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The voice-only keyboard's Dune mound and meter, as the JVM sees them: the dots look's shares are
 * the app's own, the heap grows with the room and never leaves its box, and the meter shares the
 * Bubble's floor arithmetic.
 */
class DuneMoundTest {

    @Test
    fun scaleStaysBetweenTheDesignedBounds() {
        assertEquals(1f, DuneMound.scaleFor(390f), 0.0001f)
        assertEquals(DuneMound.MIN_SCALE, DuneMound.scaleFor(240f), 0.0001f)
        assertEquals(DuneMound.MAX_SCALE, DuneMound.scaleFor(800f), 0.0001f)
    }

    @Test
    fun theHeapRisesOnlyWhileATakeIsActive() {
        assertEquals(0f, DuneMound.moundHeight(420f, 2.6f, 1f, 0f), 0.0001f)
        val quiet = DuneMound.moundHeight(420f, 2.6f, 0.4f, 1f)
        val loud = DuneMound.moundHeight(420f, 2.6f, 0.9f, 1f)
        assertTrue(loud > quiet)
        assertTrue(quiet >= 0f)
    }

    @Test
    fun theHeapWidensWithTheRoom() {
        assertTrue(DuneMound.moundWidth(1040f, 0.8f) > DuneMound.moundWidth(1040f, 0.2f))
        assertEquals(1040f * 0.225f, DuneMound.moundWidth(1040f, 0f), 0.001f)
    }

    @Test
    fun theSurfaceHasAPeakInTheMiddleAndFliesAtTheSides() {
        val cx = 500f
        val hm = 80f
        val wm = 200f
        val middle = DuneMound.surfaceHeight(cx, cx, wm, hm, 1.2f, 0f, 2.6f)
        assertTrue(middle > 0f)
        assertTrue(middle <= hm * 1.5f)
        assertEquals(0f, DuneMound.surfaceHeight(cx + wm * 1.5f, cx, wm, hm, 1.2f, 0f, 2.6f), 0.0001f)
        assertTrue(DuneMound.surfaceHeight(cx + wm * 0.75f, cx, wm, hm, 1.2f, 0f, 2.6f) <
            DuneMound.surfaceHeight(cx, cx, wm, hm, 1.2f, 0f, 2.6f))
    }

    @Test
    fun dotsGrowWithCoverageAndStayWithinTheCell() {
        assertEquals(5f, DuneMound.DOT_DP, 0.0001f)
        assertEquals(3.7f, DuneMound.DOT_FLOOR_DP, 0.0001f)
        assertTrue(DuneMound.DOT_BIG_RADIUS > DuneMound.DOT_MID_RADIUS)
        assertTrue(DuneMound.DOT_MID_RADIUS > DuneMound.DOT_TINY_HALF)
        assertEquals(0f, DuneMound.dotLift(0f), 0.0001f)
        assertEquals(0.46f, DuneMound.dotLift(1f), 0.0001f)
        assertEquals(2, DuneMound.dotKind(1f, 0.95f))
        assertEquals(1, DuneMound.dotKind(1f, 0.5f))
        assertEquals(0, DuneMound.dotKind(0f, 0.5f))
        assertEquals(1, DuneMound.dotKind(0f, 0.95f))
        assertEquals(0, DuneMound.dotKind(0.5f, 0.01f))
        assertEquals(0.42f, DuneMound.dotTinyAlpha(0f), 0.001f)
        assertEquals(0.72f, DuneMound.dotTinyAlpha(1f), 0.001f)
        assertTrue(DuneMound.DOT_FLOOR_FADE < 0.1f)
        assertTrue(DuneMound.DOT_FLOOR_SHARE in 0f..0.5f)
    }

    @Test
    fun theMeterRestsInSilenceAndReachesFullAtSpeech() {
        val meter = DuneMound.Meter()
        assertEquals(0f, meter.share(0.02f), 0.0001f)
        assertEquals(0f, meter.share(0.01f), 0.0001f)
        assertTrue(meter.share(0.02f * DuneMound.SPEECH_RATIO) > 0.99f)
        assertTrue(meter.share(0.5f) in 0f..1f)
        meter.reset()
        assertEquals(0f, meter.share(0.3f), 0.0001f)
    }

    @Test
    fun noiseIsDeterministicAndBetweenZeroAndOne() {
        val a = DuneMound.noise3(1.7f, 2.3f, 3.9f)
        assertEquals(a, DuneMound.noise3(1.7f, 2.3f, 3.9f), 0.0f)
        assertTrue(a in 0f..1f)
        assertTrue(DuneMound.noise3(-12f, 400f, 9f) in 0f..1f)
    }
}
