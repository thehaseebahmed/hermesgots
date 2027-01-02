package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalSttModelsTest {

    @Test
    fun theCatalogueHoldsNanoAndMuesliOnly() {
        assertEquals(listOf("nano", "smart"), LocalSttModels.MODELS.map { it.id })
        assertEquals(listOf("nano"), LocalSttModels.SPEECH_MODELS.map { it.id })
        assertNull(LocalSttModels.model("nope"))
        val nano = LocalSttModels.model("nano")
        val smart = LocalSttModels.model("smart")
        assertNotNull(nano)
        assertNotNull(smart)
        assertEquals("Cohere Transcribe 2 Nano", nano!!.title)
        assertEquals("speech", nano.kind)
        assertEquals("0.5 GB", nano.sizeLabel)
        assertEquals(2, nano.files.size)
        assertEquals(
            listOf("cohere-transcribe-2.0-nano-Q8_0.gguf", "mmproj-cohere-transcribe-2.0-nano-Q8_0.gguf"),
            nano.files.map { it.name },
        )
        assertTrue(nano.files.all { it.repo == "ggml-org/cohere-transcribe-2.0-nano-GGUF" })
        assertTrue(nano.files.all { it.sha256.matches(Regex("[0-9a-f]{64}")) })
        assertEquals(473_022_432L, LocalSttModels.totalBytes(nano))
        assertEquals("cleanup", smart!!.kind)
        assertEquals("Muesli Cleanup 0.8B", smart.title)
        assertEquals(529_296_832L, LocalSttModels.totalBytes(smart))
        assertEquals("Muesli-HQ/qwen35-0.8b-muesli-cleanup-v12-gguf", smart.files.single().repo)
        assertEquals("qwen35-0.8b-muesli-v12-Q4_K_M.gguf", smart.files.single().name)
        assertFalse(LocalSttModels.MODELS.any { it.id == "full" || it.id == "lite" || it.id == "peel" })
    }

    @Test
    fun theNanoFilesCarryTheirSizesAndHashes() {
        val nano = LocalSttModels.model("nano")!!
        val decoder = nano.files[0]
        val projector = nano.files[1]
        assertEquals(89_564_544L, decoder.bytes)
        assertEquals("f74c2d3aad7fd4d21a35d4f073c52f773174f23f08e45714310defbc5ca711b7", decoder.sha256)
        assertEquals(383_457_888L, projector.bytes)
        assertEquals("8d63b09ac86cea21f190e35a3e7dabd0a1357499590fa9c7984c6e72c51ef90c", projector.sha256)
        assertEquals(
            "https://huggingface.co/ggml-org/cohere-transcribe-2.0-nano-GGUF/resolve/main/cohere-transcribe-2.0-nano-Q8_0.gguf",
            LocalSttModels.url(decoder),
        )
    }

    @Test
    fun cleanupRunsOnlyWhenChosenAndReady() {
        assertEquals("smart", LocalSttModels.cleanupMode("smart", true))
        assertEquals("normal", LocalSttModels.cleanupMode("smart", false))
        assertEquals("normal", LocalSttModels.cleanupMode("normal", true))
        assertEquals("normal", LocalSttModels.cleanupMode("normal", false))
        assertEquals("nano", LocalSttModels.recommendedId(4L * 1024 * 1024 * 1024))
        assertEquals("nano", LocalSttModels.recommendedId(12L * 1024 * 1024 * 1024))
    }

    @Test
    fun cleanupKeepsRoomForALongTake() {
        val long = List(1362) { "word" }.joinToString(" ")
        assertTrue(LocalSttModels.cleanupTokens(long) > 1024)
        assertEquals(LocalSttModels.CLEANUP_MAX_TOKENS, LocalSttModels.cleanupTokens(long))
        assertEquals(LocalSttModels.CLEANUP_MIN_TOKENS, LocalSttModels.cleanupTokens("hi"))
    }

    @Test
    fun aRecordedTakeNamesSmartOnlyWhenTheModelAnswered() {
        assertEquals(LocalSttModels.RecordedTake("hi", null, false), LocalSttModels.recordedTake(null, "hi"))
        assertEquals(LocalSttModels.RecordedTake("hi", null, false), LocalSttModels.recordedTake("  ", "hi"))
        assertEquals(LocalSttModels.RecordedTake("Hi.", "smart", true), LocalSttModels.recordedTake("Hi.", "hi"))
        assertEquals(LocalSttModels.RecordedTake("hi", "smart", false), LocalSttModels.recordedTake("hi", "hi"))
    }

    @Test
    fun staleFilesAreTheOnesTheCatalogueNoLongerNames() {
        val smart = LocalSttModels.model("smart")!!
        assertEquals(
            listOf("coot-scribe-0.8b-Q4_K_M.gguf"),
            LocalSttModels.staleModelFiles(smart, listOf("qwen35-0.8b-muesli-v12-Q4_K_M.gguf", "coot-scribe-0.8b-Q4_K_M.gguf")),
        )
    }
}
