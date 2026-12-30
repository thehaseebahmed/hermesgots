package dev.hermesgots

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ModelRoomTest {
    private val mb = 1024L * 1024
    private val gb = 1024 * mb

    @Test
    fun bothModelsStayOnlyWithTheMarginLeftOver() {
        // 4 GB free less a 1.3 GB model leaves far more than the 768 MB margin.
        assertTrue(ModelRoom.fits(4 * gb, 200 * mb, false, 1300 * mb))
        // Exactly the margin left over still fits; a byte less does not.
        val edge = 1300 * mb + ModelRoom.MIN_SPARE_BYTES
        assertTrue(ModelRoom.fits(edge, 100 * mb, false, 1300 * mb))
        assertFalse(ModelRoom.fits(edge - 1, 100 * mb, false, 1300 * mb))
    }

    @Test
    fun theMarginIsTwiceTheSystemsThresholdWhereThatIsMore() {
        val threshold = 600 * mb
        val need = 1200 * mb
        val edge = need + threshold * 2
        assertTrue(ModelRoom.fits(edge, threshold, false, need))
        assertFalse(ModelRoom.fits(edge - 1, threshold, false, need))
    }

    @Test
    fun aPhoneLowOnMemoryOrUnreadNeverKeepsBoth() {
        assertFalse(ModelRoom.fits(8 * gb, 200 * mb, true, 512 * mb))
        assertFalse(ModelRoom.fits(0, 200 * mb, false, 512 * mb))
        assertFalse(ModelRoom.fits(8 * gb, 200 * mb, false, 0))
    }

    @Test
    fun trimLevelsThatMeanShortReleaseTheModels() {
        assertFalse(ModelRoom.releaseOnTrim(5)) // RUNNING_MODERATE
        assertTrue(ModelRoom.releaseOnTrim(10)) // RUNNING_LOW
        assertTrue(ModelRoom.releaseOnTrim(15)) // RUNNING_CRITICAL
        assertFalse(ModelRoom.releaseOnTrim(20)) // UI_HIDDEN
        assertTrue(ModelRoom.releaseOnTrim(40)) // BACKGROUND
        assertTrue(ModelRoom.releaseOnTrim(80)) // COMPLETE
    }
}
