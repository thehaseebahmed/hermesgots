package dev.hermesgots

import android.content.Context
import android.util.Log
import dev.ffmpegkit.llama.Llama
import dev.ffmpegkit.llama.LlamaConfig
import dev.ffmpegkit.llama.LlamaModel
import kotlinx.coroutines.runBlocking
import java.io.File

/**
 * On-device transcription with Cohere Transcribe 2 Nano, through llama.cpp/mtmd: the decoder GGUF
 * and its audio projector run in one llama.cpp model handle, greedy and CPU-only. A take is cut into
 * windows the model's encoder holds and the texts joined; the words are returned as heard.
 */
object LocalSttEngine {
    data class SttResult(
        val text: String,
        val tokens: Int,
        val audioMs: Long,
        val elapsedMs: Long,
        val rtf: Float,
        val backend: String,
    )

    private const val TAG = "gots-stt"
    private const val CONTEXT_SIZE = LocalSttModels.SPEECH_CONTEXT_SIZE
    private const val WINDOW_SAMPLES = 35 * LocalSttAudio.RATE
    private var engine: LlamaModel? = null
    private var engineId: String? = null

    /** Whether a model is ready on the phone; false says what is missing. */
    fun ready(context: Context, model: String? = LocalModelStore.selected(context)): Result<Unit> {
        val id = model
            ?: return Result.failure(IllegalStateException("Choose a transcription model first."))
        val chosen = LocalSttModels.model(id)
            ?: return Result.failure(IllegalStateException("Choose a transcription model first."))
        if (chosen.kind != "speech" || !LocalModelStore.isReady(context, id)) {
            return Result.failure(
                IllegalStateException("Download ${chosen.title} in Settings › Dictation first."),
            )
        }
        return Result.success(Unit)
    }

    /** Hears a recording's words locally and answers the text. */
    @Synchronized
    fun transcribeWav(
        context: Context,
        wav: ByteArray,
        model: String? = LocalModelStore.selected(context),
    ): SttResult = transcribe(context, LocalSttAudio.floatFromWav(wav), model)

    /** Hears the samples with `model`: the chosen one, or the model Developer's test names. */
    @Synchronized
    fun transcribe(
        context: Context,
        samples: FloatArray,
        model: String? = LocalModelStore.selected(context),
    ): SttResult {
        val id = model ?: throw IllegalStateException("Choose a transcription model first.")
        val chosen = LocalSttModels.model(id)
            ?: throw IllegalStateException("Choose a transcription model first.")
        if (chosen.kind != "speech") {
            throw IllegalStateException("${chosen.title} is a cleanup model, not a transcription model.")
        }
        val active = ensureLoaded(context, id)
        val started = System.nanoTime()
        val texts = ArrayList<String>()
        var tokenCount = 0
        var start = 0
        while (start < samples.size) {
            val count = minOf(WINDOW_SAMPLES, samples.size - start)
            if (count >= LocalSttAudio.MIN_SAMPLES) {
                val window = samples.copyOfRange(start, start + count)
                val heard = runBlocking {
                    Llama.transcribe(active, window, clean = false)
                }
                val text = heard.text.trim()
                if (text.isNotEmpty()) texts.add(text)
                tokenCount += heard.tokensGenerated
            }
            start += WINDOW_SAMPLES
        }
        val elapsedMs = (System.nanoTime() - started) / 1_000_000
        val audioMs = samples.size * 1000L / LocalSttAudio.RATE
        val rtf = if (audioMs <= 0) 0f else (elapsedMs.toFloat() / audioMs.toFloat())
        return SttResult(
            text = texts.joinToString(" "),
            tokens = tokenCount,
            audioMs = audioMs,
            elapsedMs = elapsedMs,
            rtf = rtf,
            backend = "llama.cpp",
        )
    }

    /** Whether the transcription model is loaded in this process right now. */
    @Synchronized
    fun loaded(): Boolean = engine != null

    /**
     * Frees room for the transcription model before a take is heard. The Smart model stays loaded
     * from the last take only while the phone has room for both ([ModelRoom]), and is released first
     * otherwise.
     */
    fun makeRoom(context: Context, model: String? = LocalModelStore.selected(context)) {
        if (loaded() || !LocalSmartEngine.isLoaded()) return
        val bytes = model
            ?.let { LocalSttModels.model(it) }
            ?.let { LocalSttModels.totalBytes(it) + ModelRoom.SPEECH_WORK_BYTES }
            ?: return
        if (LocalModelStore.roomBeside(context, bytes)) {
            Log.i("gots-smart", "Keeping the cleanup model loaded beside the transcription.")
            return
        }
        Log.i("gots-smart", "Releasing the cleanup model to make room for the transcription.")
        LocalSmartEngine.close()
    }

    /**
     * Gives back both on-device models when the system asks for memory (`onTrimMemory`), so a phone
     * that runs short frees them before it kills anything. Off the caller's thread: a model in use
     * finishes its take first, and the next take loads it again.
     */
    fun onTrim(level: Int) {
        if (!ModelRoom.releaseOnTrim(level)) return
        if (!loaded() && !LocalSmartEngine.isLoaded()) return
        Thread(
            {
                Log.i("gots-smart", "The system asked for memory (level $level); releasing the on-device models.")
                close()
                LocalSmartEngine.close()
            },
            "gots-model-trim",
        ).start()
    }

    @Synchronized
    fun close() {
        engine?.let { runCatching { Llama.releaseModel(it) } }
        engine = null
        engineId = null
    }

    /** Releases the model where it is not `id`: the test is over, so its weights only take room. */
    @Synchronized
    fun closeUnless(id: String?) {
        if (engine != null && engineId != id) close()
    }

    private fun ensureLoaded(context: Context, id: String): LlamaModel {
        engine?.let { if (engineId == id) return it }
        close()
        val model = LocalSttModels.model(id)
            ?: throw IllegalStateException("Choose a transcription model first.")
        ready(context, id).getOrThrow()
        val folder = LocalModelStore.dir(context, id)
        val decoder = File(folder, model.files[0].name)
        val projector = File(folder, model.files[1].name)
        if (!decoder.isFile || !projector.isFile) {
            throw IllegalStateException("Download ${model.title} in Settings › Dictation first.")
        }
        Log.i(
            TAG,
            "Loading ${model.title}: ${decoder.length() / (1024 * 1024)} MB decoder, " +
                "${projector.length() / (1024 * 1024)} MB projector",
        )
        val built = runBlocking {
            Llama.loadTranscriber(
                modelPath = decoder.path,
                mmprojPath = projector.path,
                config = LlamaConfig(
                    contextSize = CONTEXT_SIZE,
                    threads = Runtime.getRuntime().availableProcessors().coerceIn(2, 8),
                    gpuLayers = 0,
                ),
            )
        }
        engine = built
        engineId = id
        return built
    }
}
