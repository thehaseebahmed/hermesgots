package dev.hermesgots

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * End-to-end check of the on-device pipeline against a known 16 kHz mono WAV. It downloads the
 * model if the phone does not already hold it, transcribes the sample, and asserts both the word
 * error rate and the Real-Time Factor (wall time over audio time).
 *
 * Run against a connected phone with:
 *   ./gradlew :app:connectedDebugAndroidTest --no-daemon
 * The default model is the Lite (CPU) set; pass `-PsttArgs \"-e sttModel full\"` for the Full set.
 */
@RunWith(AndroidJUnit4::class)
class LocalSttAccuracyTest {

    @Test
    fun theSampleIsTranscribedAccuratelyAndFasterThanRealTime() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val app = instrumentation.targetContext
        val wav = instrumentation.context.assets.open("stt-sample.wav").use { it.readBytes() }
        val expected = instrumentation.context.assets.open("stt-sample.txt").use {
            it.readBytes().decodeToString().trim()
        }
        val chosen = InstrumentationRegistry.getArguments().getString("sttModel") ?: "lite"
        val model = LocalSttModels.model(chosen)
        assertTrue("unknown sttModel $chosen", model != null)
        if (!LocalModelStore.isReady(app, model!!.id)) {
            LocalModelStore.download(app, model.id)
        }
        assertTrue("model files are downloaded and verified", LocalModelStore.isReady(app, model.id))
        LocalModelStore.setSelected(app, model.id)

        val result = LocalSttEngine.transcribeWav(app, wav)
        val error = wordErrorRate(expected, result.text)
        println(
            "local stt model=${model.id} backend=${result.backend} audio=${result.audioMs}ms " +
                "elapsed=${result.elapsedMs}ms rtf=${result.rtf} wer=$error text=\"${result.text}\"",
        )
        assertTrue("the sample WAV has a header and audio", wav.size > 10_000)
        assertTrue("word error rate $error should be at most 0.15: \"${result.text}\"", error <= 0.15)
        assertTrue(
            "real-time factor ${result.rtf} should be below 1.5 on ${result.backend}",
            result.rtf < 1.5f,
        )
        LocalSttEngine.close()
    }

    private fun words(text: String): List<String> =
        text.lowercase()
            .replace(Regex("[^a-z0-9' ]"), " ")
            .split(Regex("\\s+"))
            .filter { it.isNotEmpty() }

    /** Levenshtein distance over words divided by the reference count. */
    private fun wordErrorRate(reference: String, heard: String): Double {
        val ref = words(reference)
        val out = words(heard)
        val table = Array(ref.size + 1) { IntArray(out.size + 1) }
        for (i in 0..ref.size) table[i][0] = i
        for (j in 0..out.size) table[0][j] = j
        for (i in 1..ref.size) {
            for (j in 1..out.size) {
                val cost = if (ref[i - 1] == out[j - 1]) 0 else 1
                table[i][j] = minOf(
                    table[i - 1][j] + 1,
                    table[i][j - 1] + 1,
                    table[i - 1][j - 1] + cost,
                )
            }
        }
        return if (ref.isEmpty()) 1.0 else table[ref.size][out.size].toDouble() / ref.size
    }
}
