package dev.hermesgots

/**
 * The two on-device models Settings › Dictation offers: Cohere Transcribe 2 Nano, which hears a
 * take through llama.cpp/mtmd, and Muesli Cleanup 0.8B, which tidies its words through llama.cpp.
 * Each carries its files, sizes and SHA-256 checksums and the repository it downloads from. No
 * Android imports, so the JVM unit tests pin the catalogue without a device.
 */
object LocalSttModels {
    const val NANO_ID = "nano"
    const val SMART_ID = "smart"
    const val SMART_FOLDER = "smart-muesli"
    const val NANO_REPO = "ggml-org/cohere-transcribe-2.0-nano-GGUF"
    const val SMART_REPO = "Muesli-HQ/qwen35-0.8b-muesli-cleanup-v12-gguf"
    const val REVISION = "main"
    const val SPEECH_CONTEXT_SIZE = 4096
    const val CLEANUP_CONTEXT_SIZE = 4096
    const val CLEANUP_MIN_TOKENS = 64
    const val CLEANUP_MAX_TOKENS = 2048

    /** What Muesli holds in memory once loaded and answering, from the host bench. */
    const val SMART_RESIDENT_BYTES = 1_300L * 1024 * 1024

    data class SttFile(
        val name: String,
        val bytes: Long,
        val sha256: String,
        val repo: String,
        /** Where the file sits in the repository. */
        val path: String = name,
        /** The commit or branch the file is fetched from. */
        val revision: String = REVISION,
    )

    data class SttModel(
        val id: String,
        /** "speech" hears the take; "cleanup" tidies the words it heard. */
        val kind: String,
        val title: String,
        val detail: String,
        val sizeLabel: String,
        val files: List<SttFile>,
    )

    private val NANO_FILES = listOf(
        SttFile(
            "cohere-transcribe-2.0-nano-Q8_0.gguf",
            89_564_544L,
            "f74c2d3aad7fd4d21a35d4f073c52f773174f23f08e45714310defbc5ca711b7",
            NANO_REPO,
        ),
        SttFile(
            "mmproj-cohere-transcribe-2.0-nano-Q8_0.gguf",
            383_457_888L,
            "8d63b09ac86cea21f190e35a3e7dabd0a1357499590fa9c7984c6e72c51ef90c",
            NANO_REPO,
        ),
    )

    private val MUESLI_FILE = SttFile(
        "qwen35-0.8b-muesli-v12-Q4_K_M.gguf",
        529_296_832L,
        "3e3eabc91542e66f672230b7361917f5fa3a1e06ace61e8157c7a34d121abf8a",
        SMART_REPO,
    )

    val MODELS: List<SttModel> = listOf(
        SttModel(
            id = NANO_ID,
            kind = "speech",
            title = "Cohere Transcribe 2 Nano",
            detail = "14 languages, verbatim or clean",
            sizeLabel = "0.5 GB",
            files = NANO_FILES,
        ),
        SttModel(
            id = SMART_ID,
            kind = "cleanup",
            title = "Muesli Cleanup 0.8B",
            detail = "Cleans up filler words and punctuation.",
            sizeLabel = "0.5 GB",
            files = listOf(MUESLI_FILE),
        ),
    )

    /** The transcription models, in the order the picker lists them. */
    val SPEECH_MODELS: List<SttModel> = MODELS.filter { it.kind == "speech" }

    fun model(id: String?): SttModel? = MODELS.firstOrNull { it.id == id }

    fun recommendedId(totalMemoryBytes: Long): String = NANO_ID

    /** What tidies a local take's words: Smart while chosen and downloaded, otherwise Normal. */
    fun cleanupMode(chosen: String, ready: Boolean): String =
        if (chosen == "smart" && ready) "smart" else "normal"

    /** One finished local take as its History row keeps it: the words, what cleaned them, whether they changed. */
    data class RecordedTake(val text: String, val level: String?, val cleaned: Boolean)

    /**
     * A finished local take's row: the Smart model's reply where it answered, the words as heard
     * where it did not. A reply that repeats the words it was given is cleanup having run and found
     * nothing to change, so the level names Smart and `cleaned` says only that the words did not move.
     */
    fun recordedTake(cleaned: String?, heard: String): RecordedTake {
        val reply = cleaned?.takeIf { it.isNotBlank() } ?: return RecordedTake(heard, null, false)
        return RecordedTake(reply, "smart", reply != heard)
    }

    /** The output budget a take of `words` asks the cleanup model for, bounded for the context. */
    fun cleanupTokens(words: String): Int =
        (words.trim().split(Regex("\\s+")).size * 2 + 64)
            .coerceIn(CLEANUP_MIN_TOKENS, CLEANUP_MAX_TOKENS)

    /** Files left in a model's folder by an older download that this catalogue no longer names. */
    fun staleModelFiles(model: SttModel, present: Collection<String>): List<String> {
        val kept = model.files.map { it.name }.toSet()
        val parts = model.files.map { "${it.name}.part" }.toSet()
        return present.filter { it !in kept && it !in parts }
    }

    fun totalBytes(model: SttModel): Long = model.files.sumOf { it.bytes }

    fun url(file: SttFile): String {
        val path = file.path.split('/').joinToString("/") {
            java.net.URLEncoder.encode(it, "UTF-8").replace("+", "%20")
        }
        return "https://huggingface.co/${file.repo}/resolve/${file.revision}/$path"
    }

    data class ModelStatus(
        val id: String,
        val phase: String,
        val progress: Int? = null,
        val error: String? = null,
    )

    data class ModelsState(
        val recommended: String,
        val selected: String?,
        val models: List<ModelStatus>,
        val cleanup: String,
    )
}
