package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.sin

class PeelFbankTest {

    /** A tone at half scale: what the encoder hears as one vowel-ish hum. */
    private fun tone(hz: Double = 440.0, samples: Int = 1600): FloatArray =
        FloatArray(samples) { 0.5f * sin(2.0 * PI * hz * it / PeelFbank.RATE).toFloat() }

    @Test
    fun aFrameNeedsItsWholeTwentyFiveMilliseconds() {
        assertEquals(0, PeelFbank.frames(0))
        assertEquals(0, PeelFbank.frames(399))
        assertEquals(1, PeelFbank.frames(400))
        assertEquals(2, PeelFbank.frames(560))
        assertEquals(8, PeelFbank.frames(1600))
        assertEquals(468, PeelFbank.frames(75_200))
    }

    @Test
    fun aToneLandsWhereKaldiPutsIt() {
        // The numbers kaldi's own fbank gives this tone: the reference the model was trained on.
        val samples = tone()
        val out = FloatArray(PeelFbank.frames(samples.size) * PeelFbank.BINS)
        PeelFbank.features(samples, 0, samples.size, out)
        assertEquals(8 * PeelFbank.BINS, out.size)
        val first = listOf(-11.63576f, -10.92381f, -11.62602f, -12.46630f)
        for ((bin, expected) in first.withIndex()) {
            assertEquals("frame 0, bin $bin", expected, out[bin], 0.001f)
        }
        for (bin in 40..42) assertEquals(-15.942385f, out[bin], 0.001f)
        val last = listOf(-10.71991f, -9.65633f, -10.10935f)
        for ((bin, expected) in last.withIndex()) {
            assertEquals("frame 7, bin $bin", expected, out[7 * PeelFbank.BINS + bin], 0.001f)
        }
    }

    @Test
    fun aSilentFrameIsTheLogFloorEverywhere() {
        val samples = FloatArray(800)
        val out = FloatArray(PeelFbank.frames(samples.size) * PeelFbank.BINS)
        PeelFbank.features(samples, 0, samples.size, out)
        assertEquals(3 * PeelFbank.BINS, out.size)
        for (value in out) assertEquals(-15.942385f, value, 0.001f)
    }

    @Test
    fun aWindowIsReadFromWhereItIsAsked() {
        // The same window twice, once at the front and once after it, on a tone 800 samples of
        // which is not a whole number of cycles: one frame each, and the numbers move.
        val samples = tone(443.0, 2400)
        val first = FloatArray(PeelFbank.BINS)
        val later = FloatArray(PeelFbank.BINS)
        PeelFbank.features(samples, 0, 400, first)
        PeelFbank.features(samples, 800, 400, later)
        val whole = FloatArray(PeelFbank.frames(samples.size) * PeelFbank.BINS)
        PeelFbank.features(samples, 0, samples.size, whole)
        var moved = 0
        for (bin in 0 until PeelFbank.BINS) {
            assertEquals(whole[5 * PeelFbank.BINS + bin], later[bin], 0f)
            if (first[bin] != later[bin]) moved += 1
        }
        // Every bin the tone carries is a different number at the two places it is read.
        assertTrue(moved > 0)
    }

    @Test(expected = IllegalArgumentException::class)
    fun aBufferTooSmallForItsFramesIsRefused() {
        PeelFbank.features(tone(), 0, 1600, FloatArray(PeelFbank.BINS))
    }
}
