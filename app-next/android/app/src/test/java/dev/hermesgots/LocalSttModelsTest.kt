package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalSttModelsTest {

    @Test
    fun olderPhonesRecommendLiteAndNewerPhonesRecommendFull() {
        assertEquals("lite", LocalSttModels.recommendedId(4L * 1024 * 1024 * 1024))
        assertEquals("lite", LocalSttModels.recommendedId(LocalSttModels.LITE_UNDER_BYTES - 1))
        assertEquals("full", LocalSttModels.recommendedId(LocalSttModels.LITE_UNDER_BYTES))
        assertEquals("full", LocalSttModels.recommendedId(12L * 1024 * 1024 * 1024))
        assertEquals("full", LocalSttModels.recommendedId(0))
    }

    @Test
    fun theCatalogueHoldsTheSpeechSetsAndTheSmartCleanupModel() {
        assertEquals(listOf("full", "lite", "peel", "smart"), LocalSttModels.MODELS.map { it.id })
        assertEquals(listOf("full", "lite", "peel"), LocalSttModels.SPEECH_MODELS.map { it.id })
        val lite = LocalSttModels.model("lite")
        val full = LocalSttModels.model("full")
        val smart = LocalSttModels.model("smart")
        assertNotNull(lite)
        assertNotNull(full)
        assertNotNull(smart)
        assertNull(LocalSttModels.model("nope"))
        assertTrue(lite!!.files.any { it.name.endsWith("_20s_i8.tflite") })
        assertFalse(lite.files.any { it.name.contains("_f16") })
        assertTrue(full!!.files.any { it.name.endsWith("_20s_f16.tflite") })
        assertFalse(full.files.any { it.name.contains("_i8.tflite") && it.name.contains("encoder") })
        for (model in LocalSttModels.SPEECH_MODELS) {
            assertEquals("speech", model.kind)
            assertEquals(4, model.files.size)
            assertEquals(4, model.files.map { it.name }.toSet().size)
            assertTrue(model.files.all { it.bytes > 0 })
            assertTrue(model.files.all { it.sha256.matches(Regex("[0-9a-f]{64}")) })
            assertEquals(model.files.sumOf { it.bytes }, LocalSttModels.totalBytes(model))
        }
        for (model in listOf(full, lite!!)) {
            assertEquals(LocalSttModels.ENGINE_LITERT, model.engine)
            assertEquals(model.files.map { it.name }, model.files.map { it.path })
            assertTrue(model.files.any { it.name.contains("_20s_") })
            assertFalse(model.files.any { it.name.contains("_10s_") || it.name.contains("_30s_") })
        }
        assertTrue(LocalSttModels.totalBytes(lite) < LocalSttModels.totalBytes(full))
        assertEquals("cleanup", smart!!.kind)
        assertEquals("Smart", smart.title)
        assertEquals(529_296_832L, LocalSttModels.totalBytes(smart))
        assertEquals("Muesli-HQ/qwen35-0.8b-muesli-cleanup-v12-gguf", smart.files.single().repo)
        assertEquals("qwen35-0.8b-muesli-v12-Q4_K_M.gguf", smart.files.single().name)
    }

    @Test
    fun smartRunsEachEngineFromAFolderOfItsOwn() {
        assertEquals(listOf("muesli", "coot", "emberon", "speakoflow"), LocalSttModels.SMART_ENGINES.map { it.id })
        assertEquals(4, LocalSttModels.SMART_ENGINES.map { it.folder }.toSet().size)
        // Coot keeps the folder Smart always had, so a phone that downloaded it keeps it.
        assertEquals("smart", LocalSttModels.smartEngine("coot").folder)
        assertEquals("muesli", LocalSttModels.smartEngine(null).id)
        assertEquals("muesli", LocalSttModels.smartEngine("nope").id)
        for (engine in LocalSttModels.SMART_ENGINES) {
            assertTrue(engine.file.name.endsWith(".gguf"))
            assertTrue(engine.file.sha256.matches(Regex("[0-9a-f]{64}")))
            assertTrue(engine.file.bytes > 0)
        }
        assertEquals(199_996_928L, LocalSttModels.smartEngine("emberon").file.bytes)
        assertEquals("Muesli-HQ/qwen35-0.8b-muesli-cleanup-v12-gguf", LocalSttModels.smartEngine("muesli").file.repo)
    }

    @Test
    fun theSmartRowCarriesTheChosenEnginesFileAndStaysSmart() {
        val emberon = LocalSttModels.smartModel(LocalSttModels.smartEngine("emberon"))
        assertEquals(LocalSttModels.SMART_ID, emberon.id)
        assertEquals("Smart", emberon.title)
        assertEquals("cleanup", emberon.kind)
        assertEquals("0.2 GB", emberon.sizeLabel)
        assertEquals(listOf("Emberon-2-Q4_K_M.gguf"), emberon.files.map { it.name })
        assertEquals(
            LocalSttModels.model(LocalSttModels.SMART_ID)!!.files,
            LocalSttModels.smartModel(LocalSttModels.smartEngine("muesli")).files,
        )
    }

    @Test
    fun eachEngineIsNamedByAnIdOfItsOwnWhicheverSmartIsOn() {
        for (engine in LocalSttModels.SMART_ENGINES) {
            val id = LocalSttModels.engineModelId(engine)
            assertEquals("smart:${engine.id}", id)
            assertEquals(engine, LocalSttModels.engineOf(id))
            val model = LocalSttModels.model(id)!!
            assertEquals(id, model.id)
            assertEquals(engine.title, model.title)
            assertEquals("cleanup", model.kind)
            assertEquals(listOf(engine.file), model.files)
        }
        assertNull(LocalSttModels.engineOf("smart"))
        assertNull(LocalSttModels.engineOf("muesli"))
        assertNull(LocalSttModels.model("smart:nope"))
    }

    @Test
    fun theExperimentalPeelModelIsItsOwnOnnxSet() {
        val peel = LocalSttModels.model("peel")
        assertNotNull(peel)
        assertEquals("Peel Listen 1", peel!!.title)
        assertTrue(peel.detail.startsWith("Experimental:"))
        assertEquals("speech", peel.kind)
        assertEquals(LocalSttModels.ENGINE_ONNX, peel.engine)
        assertEquals(
            listOf(PeelEngine.ENCODER, PeelEngine.DECODER, PeelEngine.JOINER, PeelEngine.TOKENS),
            peel.files.map { it.name },
        )
        assertTrue(peel.files.all { it.repo == LocalSttModels.PEEL_REPO })
        assertTrue(peel.files.all { it.path.startsWith("71mb/") })
        assertTrue(peel.files.all { it.revision == LocalSttModels.PEEL_REVISION })
        assertEquals("71 MB", peel.sizeLabel)
        assertEquals(70_734_559L, LocalSttModels.totalBytes(peel))
        // Nothing of the LiteRT pipeline is named for it: Peel runs its own graphs.
        assertEquals(emptyList<String>(), peel.encoders)
    }

    @Test
    fun thePeelFilesComeFromTheirOwnFolderAtTheirOwnCommit() {
        val encoder = LocalSttModels.model("peel")!!.files.single { it.name == PeelEngine.ENCODER }
        assertEquals(
            "https://huggingface.co/BananaPeelLabs/peel-listen-1/resolve/53107e98fa259856a11193e615781767f2d0a968/71mb/encoder.int8.onnx",
            LocalSttModels.url(encoder),
        )
    }

    @Test
    fun cleanupKeepsRoomForALongTake() {
        val long = List(1362) { "word" }.joinToString(" ")
        assertTrue(LocalSttModels.cleanupTokens(long) > 1024)
        assertEquals(
            LocalSttModels.CLEANUP_MAX_TOKENS,
            LocalSttModels.cleanupTokens(List(3000) { "word" }.joinToString(" ")),
        )
        assertTrue(LocalSttModels.cleanupTokens("hi") >= 64)
    }

    @Test
    fun staleFilesFromAnOlderSmartModelArePruned() {
        val smart = LocalSttModels.smartModel(LocalSttModels.smartEngine("coot"))
        assertEquals(
            listOf("Qwen3.5-0.8B_mixed48_h1024.litertlm", "orphan.bin"),
            LocalSttModels.staleModelFiles(
                smart,
                listOf(
                    "Qwen3.5-0.8B_mixed48_h1024.litertlm",
                    "coot-scribe-0.8b-Q4_K_M.gguf",
                    "coot-scribe-0.8b-Q4_K_M.gguf.part",
                    "orphan.bin",
                ),
            ),
        )
    }

    @Test
    fun smartCleanupRunsOnlyWhenItsFlagIsOnChosenAndReady() {
        assertEquals("smart", LocalSttModels.cleanupMode(smartCleanup = true, chosen = "smart", ready = true))
        assertEquals("normal", LocalSttModels.cleanupMode(smartCleanup = false, chosen = "smart", ready = true))
        assertEquals("normal", LocalSttModels.cleanupMode(smartCleanup = true, chosen = "normal", ready = true))
        assertEquals("normal", LocalSttModels.cleanupMode(smartCleanup = true, chosen = "smart", ready = false))
        assertEquals("normal", LocalSttModels.cleanupMode(smartCleanup = false, chosen = "normal", ready = false))
    }

    @Test
    fun aFinishedTakeKeepsCleanupAsItsLevelEvenWhereTheReplyChangedNothing() {
        // Coot Scribe answers an already-clean take with the words it was given: that is cleanup
        // having run, so the row names Smart and says only that the words did not move.
        val same = LocalSttModels.recordedTake(
            "Remind me to call the dentist on Thursday morning.",
            "Remind me to call the dentist on Thursday morning.",
        )
        assertEquals("Remind me to call the dentist on Thursday morning.", same.text)
        assertEquals("smart", same.level)
        assertFalse(same.cleaned)

        val changed = LocalSttModels.recordedTake(
            "I need you to call the dentist tomorrow.",
            "um so I need you to uh call the dentist tomorrow",
        )
        assertEquals("I need you to call the dentist tomorrow.", changed.text)
        assertEquals("smart", changed.level)
        assertTrue(changed.cleaned)
    }

    @Test
    fun aTakeCleanupNeverAnsweredKeepsItsHeardWordsAndNoLevel() {
        val unanswered = LocalSttModels.recordedTake(null, "piece one")
        assertEquals("piece one", unanswered.text)
        assertNull(unanswered.level)
        assertFalse(unanswered.cleaned)

        // An empty reply is no reply: the take still lands the words it heard.
        val blank = LocalSttModels.recordedTake("   ", "piece one")
        assertEquals("piece one", blank.text)
        assertNull(blank.level)
    }

    @Test
    fun theDownloadUrlPointsAtTheModelsOwnRepository() {
        val encoder = LocalSttModels.model("lite")!!.files.first { it.name.endsWith("20s_i8.tflite") }
        assertEquals(
            "https://huggingface.co/litert-community/fluid-speech-pro/resolve/main/fluid_speech_pro_encoder_20s_i8.tflite",
            LocalSttModels.url(encoder),
        )
        val smart = LocalSttModels.smartModel(LocalSttModels.smartEngine("coot")).files.single()
        assertEquals(
            "https://huggingface.co/Coot-AI/coot-scribe-0.8b/resolve/main/coot-scribe-0.8b-Q4_K_M.gguf",
            LocalSttModels.url(smart),
        )
    }
}
