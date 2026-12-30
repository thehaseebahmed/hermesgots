package dev.hermesgots

import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * The audio side of local transcription: 16 kHz mono 16-bit PCM in, 20 s windows out, each sent to
 * the 20 s mel/encoder graph. Pure arithmetic, so the unit tests can pin the cuts without a phone.
 */
object LocalSttAudio {
    const val RATE = 16_000
    /** 20 seconds (less one 10 ms hop): the full window the model's 20 s graph holds. */
    const val WINDOW = 319_840
    /** Two mel frames; a shorter tail has no text. */
    const val MIN_SAMPLES = 320
    val BUCKETS = intArrayOf(20)

    /** The smallest bucket (in seconds) whose graph holds `samples` samples. */
    fun bucketFor(samples: Int): Int {
        val chosen = BUCKETS.firstOrNull { samples <= it * RATE }
        return chosen ?: BUCKETS.last()
    }

    /** Turns signed 16-bit little-endian mono PCM into float samples in [-1, 1). */
    fun floatFromPcm16(pcm: ByteArray, length: Int = pcm.size): FloatArray {
        val count = length / 2
        val out = FloatArray(count)
        val buffer = ByteBuffer.wrap(pcm, 0, count * 2).order(ByteOrder.LITTLE_ENDIAN)
        for (index in 0 until count) out[index] = buffer.short / 32768f
        return out
    }

    /**
     * Reads a 16 kHz mono 16-bit WAV's samples. Those are the only files the reader records; the
     * data chunk is found by walking the chunks rather than assuming a 44-byte header.
     */
    fun floatFromWav(wav: ByteArray): FloatArray {
        require(wav.size >= 12 && String(wav, 0, 4) == "RIFF" && String(wav, 8, 4) == "WAVE") {
            "Not a WAV file."
        }
        val buffer = ByteBuffer.wrap(wav).order(ByteOrder.LITTLE_ENDIAN)
        var at = 12
        var format = 0
        var channels = 0
        var rate = 0
        var bits = 0
        while (at + 8 <= wav.size) {
            val id = String(wav, at, 4)
            val size = buffer.getInt(at + 4)
            val body = at + 8
            when (id) {
                "fmt " -> {
                    format = buffer.getShort(body).toInt()
                    channels = buffer.getShort(body + 2).toInt()
                    rate = buffer.getInt(body + 4)
                    bits = buffer.getShort(body + 14).toInt()
                }
                "data" -> {
                    require(format == 1 && channels == 1 && rate == RATE && bits == 16) {
                        "Audio must be 16 kHz mono 16-bit PCM."
                    }
                    val length = size.coerceAtMost(wav.size - body)
                    return floatFromPcm16(wav.copyOfRange(body, body + length))
                }
            }
            at = body + size + (size and 1)
        }
        throw IllegalArgumentException("The WAV file has no data chunk.")
    }

    /** Copies one window's samples into a bucket-sized buffer padded with zeros. */
    fun padWindow(samples: FloatArray, start: Int, count: Int, bucketSamples: Int): FloatArray {
        val out = FloatArray(bucketSamples)
        val take = minOf(count, bucketSamples, samples.size - start).coerceAtLeast(0)
        if (take > 0) System.arraycopy(samples, start, out, 0, take)
        return out
    }
}
