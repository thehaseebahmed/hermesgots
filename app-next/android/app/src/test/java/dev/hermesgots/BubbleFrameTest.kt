package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The mark's frame stays inside the bounds Settings draws: never under a 44 px target, never wider
 * than a 360 dp phone holds once the pill grows with it, and a disc that never fades past 80%.
 */
class BubbleFrameTest {

    @Test
    fun aFrameInsideItsBoundsIsKept() {
        assertEquals(BubbleConfig.Frame(1.1f, 0.3f), BubbleConfig.held(1.1f, 0.3f))
    }

    @Test
    fun aSizeOutsideItsBoundsStopsAtTheNearestOne() {
        assertEquals(BubbleConfig.MIN_SIZE, BubbleConfig.held(0.2f, 0f).size)
        assertEquals(BubbleConfig.MAX_SIZE, BubbleConfig.held(4f, 0f).size)
    }

    @Test
    fun theDiscNeverFadesPastItsLimitNorBelowSolid() {
        assertEquals(BubbleConfig.MAX_TRANSPARENCY, BubbleConfig.held(1f, 1f).transparency)
        assertEquals(0f, BubbleConfig.held(1f, -0.5f).transparency)
    }

    @Test
    fun aNumberThatIsNoneIsTheStartFrame() {
        assertEquals(BubbleConfig.Frame(), BubbleConfig.held(Float.NaN, Float.NaN))
    }

    @Test
    fun theLargestPillStillFitsA360DpPhoneBesideItsEdgeGap() {
        val pill = BubbleView.PILL_DP * BubbleConfig.MAX_SIZE
        assertTrue("pill $pill dp", pill + BubbleView.EDGE_DP <= 360f)
    }

    @Test
    fun theSmallestMarkIsStillA44DpTarget() {
        assertTrue(BubbleView.MARK_DP * BubbleConfig.MIN_SIZE >= 44f)
    }
}
