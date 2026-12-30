package dev.hermesgots

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ByteOrder

class LocalSttAudioTest {

    @Test
    fun theSmallestBucketThatHoldsTheWindowIsChosen() {
        assertEquals(20, LocalSttAudio.bucketFor(1))
        assertEquals(20, LocalSttAudio.bucketFor(160_000))
        assertEquals(20, LocalSttAudio.bucketFor(320_000))
        assertEquals(20, LocalSttAudio.bucketFor(LocalSttAudio.WINDOW))
        assertEquals(listOf(20), LocalSttAudio.BUCKETS.toList())
        assertTrue(LocalSttAudio.WINDOW < 20 * LocalSttAudio.RATE)
    }

    @Test
    fun signedSixteenBitSamplesBecomeFloats() {
        val bytes = ByteBuffer.allocate(6).order(ByteOrder.LITTLE_ENDIAN)
            .putShort(0).putShort(16384).putShort((-32768).toShort()).array()
        assertArrayEquals(floatArrayOf(0f, 0.5f, -1f), LocalSttAudio.floatFromPcm16(bytes), 0.0001f)
    }

    @Test
    fun aWavIsReadFromItsDataChunkEvenWithAnExtraChunkBeforeIt() {
        val pcm = ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN)
            .putShort(16384).putShort((-16384).toShort()).array()
        val extra = "LIST".toByteArray() + ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(4).array() + "junk".toByteArray()
        val fmt = ByteBuffer.allocate(24).order(ByteOrder.LITTLE_ENDIAN)
            .put("fmt ".toByteArray())
            .putInt(16)
            .putShort(1)
            .putShort(1)
            .putInt(16_000)
            .putInt(32_000)
            .putShort(2)
            .putShort(16)
            .array()
        val data = ByteBuffer.allocate(8 + pcm.size).order(ByteOrder.LITTLE_ENDIAN)
            .put("data".toByteArray()).putInt(pcm.size).put(pcm).array()
        val body = extra + fmt + data
        val head = ByteBuffer.allocate(12).order(ByteOrder.LITTLE_ENDIAN)
            .put("RIFF".toByteArray()).putInt(4 + body.size).put("WAVE".toByteArray()).array()
        assertArrayEquals(floatArrayOf(0.5f, -0.5f), LocalSttAudio.floatFromWav(head + body), 0.0001f)
    }

    @Test
    fun aWavThatIsNotSixteenKilohertzMonoIsRefused() {
        val bad = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
            .put("RIFF".toByteArray()).putInt(36).put("WAVE".toByteArray())
            .put("fmt ".toByteArray()).putInt(16)
            .putShort(3) // float, not PCM
            .putShort(1).putInt(16_000).putInt(32_000).putShort(2).putShort(16)
            .put("data".toByteArray()).putInt(0)
            .array()
        assertThrows(IllegalArgumentException::class.java) { LocalSttAudio.floatFromWav(bad) }
    }

    @Test
    fun aWindowIsPaddedWithZerosToItsBucket() {
        val samples = floatArrayOf(0.1f, 0.2f, 0.3f)
        val padded = LocalSttAudio.padWindow(samples, 1, 2, 5)
        assertArrayEquals(floatArrayOf(0.2f, 0.3f, 0f, 0f, 0f), padded, 0.0001f)
    }
}
