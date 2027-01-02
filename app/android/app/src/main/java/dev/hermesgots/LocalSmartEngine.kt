package dev.hermesgots

import android.content.Context
import android.util.Log
import dev.ffmpegkit.llama.Llama
import dev.ffmpegkit.llama.LlamaConfig
import dev.ffmpegkit.llama.LlamaModel
import kotlinx.coroutines.runBlocking
import java.io.File

/**
 * Smart cleanup on the phone: a local take's words, heard by Cohere Transcribe 2 Nano, go through
 * [SmartPass] and then into Muesli Cleanup 0.8B (a GGUF run through llama.cpp) in the turn format
 * that model was trained on ([SmartTurn]), and its reply goes back through the pass. The model
 * cleans the words; the pass writes the shapes it cannot — a list on its own lines, a counted run
 * as digits. The engine loads once, runs CPU-only with greedy decoding and prompt lookup, keeps its
 * fixed instructions read between takes, and each call starts a fresh turn after them so one take
 * never sees another's words.
 *
 * Nothing here is allowed to cost a take its words: a missing model, a failed load or an empty
 * reply answers `null`, and the caller types the words as they were heard.
 */
object LocalSmartEngine {
    private const val TAG = "gots-smart"
    private const val CONTEXT_SIZE = LocalSttModels.CLEANUP_CONTEXT_SIZE

    /** The app and the prompt bench read this file, so a prompt change is tested where it lands. */
    private fun prompt(context: Context): String =
        context.resources.openRawResource(R.raw.smart_cleanup_prompt_muesli)
            .bufferedReader().use { it.readText() }.trim()

    private var engine: LlamaModel? = null

    /** Whether this process has already said what runtime it holds and how much room it has. */
    private var said = false

    private fun logRuntimeOnce(context: Context) {
        if (said) return
        said = true
        val runtime = runCatching { Llama.getSystemInfo() }.getOrNull() ?: "unknown"
        Log.i(TAG, "llama.cpp: $runtime")
        val free = LocalModelStore.availableMemoryBytes(context) / (1024 * 1024)
        Log.i(TAG, "available memory before the first load: $free MB")
    }

    /** Whether the engine is loaded right now. */
    @Synchronized
    fun isLoaded(): Boolean = engine != null

    /** Releases the engine; safe to call from a teardown thread. */
    @Synchronized
    fun close() {
        engine?.let { runCatching { Llama.releaseModel(it) } }
        engine = null
    }

    /** The words the model wrote, and how long it read and wrote for: loading its weights isn't counted. */
    data class Tidied(val text: String, val ms: Long)

    /**
     * Tidies `words` with Muesli and the pass around it. Returns the tidied words, or `null` when
     * the model cannot answer or answers nothing. Every `null` says why in the log as it is taken:
     * a take types its heard words either way, and a cleanup that went missing with no line written
     * is the one failure nobody can see.
     */
    fun clean(context: Context, words: String): String? =
        try {
            cleanWith(context, words)?.text
        } catch (error: Throwable) {
            // Nothing here may cost a take its words, so the failure is logged and they stand.
            Log.w(TAG, "Smart cleanup failed; the take keeps its heard words.", error)
            null
        }

    /** [clean] answering the reply and its cost; throws when the model cannot be loaded or run. */
    @Synchronized
    fun cleanWith(context: Context, words: String): Tidied? {
        if (words.isBlank()) return null
        if (!LocalModelStore.isReady(context, LocalSttModels.SMART_ID)) {
            Log.w(TAG, "Smart cleanup was asked for a take, but the model is not on this phone.")
            return null
        }
        return try {
            makeRoom(context)
            val active = try {
                ensureLoaded(context, gpuLayers = 0)
            } catch (first: Throwable) {
                Log.w(TAG, "Smart cleanup: the CPU-only load failed; trying the default device list.", first)
                ensureLoaded(context, gpuLayers = 1)
            }
            val shaped = SmartPass.prepare(words)
            val tokens = LocalSttModels.cleanupTokens(shaped.text)
            val turn = SmartTurn.turn(prompt(context), shaped.text)
            val reply = runBlocking {
                Llama.completeTurn(active, turn.prefix, turn.body, tokens, lookup = true)
            }
            Log.i(
                TAG,
                "muesli: prompt ${reply.promptTokens} tokens (${reply.cachedTokens} kept) in " +
                    "${reply.promptEvalTimeMs} ms, ${reply.tokensGenerated} written in " +
                    "${reply.generateTimeMs} ms, lookup kept ${reply.accepted} of ${reply.drafted}",
            )
            val answered = reply.text.trim()
            if (!SmartTurn.fit(answered, shaped.text)) {
                Log.w(TAG, "Smart cleanup answered nothing usable; the take keeps its heard words.")
                return null
            }
            Tidied(
                SmartPass.settle(words, shaped, answered),
                reply.promptEvalTimeMs + reply.generateTimeMs,
            )
        } catch (error: Throwable) {
            // The next run loads the model again rather than reusing one that just failed.
            close()
            throw error
        }
    }

    /**
     * Frees room for the Smart model: the transcription model from this take stays loaded only while
     * the phone has room for both ([ModelRoom]), and is released first otherwise. A Smart model
     * already loaded needs no room.
     */
    private fun makeRoom(context: Context) {
        if (engine != null) return
        if (!LocalSttEngine.loaded()) return
        if (LocalModelStore.roomBeside(context, LocalSttModels.SMART_RESIDENT_BYTES)) {
            Log.i(TAG, "Keeping the transcription model loaded beside Smart cleanup.")
            return
        }
        Log.i(TAG, "Releasing the transcription model to make room for Smart cleanup.")
        LocalSttEngine.close()
    }

    private fun ensureLoaded(context: Context, gpuLayers: Int): LlamaModel {
        engine?.let { return it }
        close()
        val model = LocalSttModels.model(LocalSttModels.SMART_ID)!!
        val file = File(LocalModelStore.dir(context, LocalSttModels.SMART_ID), model.files.single().name)
        if (!file.isFile) throw IllegalStateException("Smart model is missing: ${file.path}")
        logRuntimeOnce(context)
        Log.i(
            TAG,
            "Loading Smart cleanup: gpuLayers=$gpuLayers, context=$CONTEXT_SIZE, " +
                "file=${file.length() / (1024 * 1024)} MB",
        )
        val built = runBlocking {
            Llama.loadModel(
                modelPath = file.path,
                config = LlamaConfig(
                    contextSize = CONTEXT_SIZE,
                    threads = Runtime.getRuntime().availableProcessors().coerceIn(2, 8),
                    gpuLayers = gpuLayers,
                    temperature = 0f,
                    topP = 1f,
                    topK = 1,
                    seed = 0,
                ),
            )
        }
        engine = built
        return built
    }
}
