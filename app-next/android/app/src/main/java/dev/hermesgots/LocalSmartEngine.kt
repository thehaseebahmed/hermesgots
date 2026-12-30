package dev.hermesgots

import android.content.Context
import android.util.Log
import dev.ffmpegkit.llama.Llama
import dev.ffmpegkit.llama.LlamaConfig
import dev.ffmpegkit.llama.LlamaModel
import kotlinx.coroutines.runBlocking
import java.io.File

/**
 * Smart cleanup on the phone: a local take's words, heard by Fluid Speech Pro, go through
 * [SmartPass] and then into the Smart engine Developer picked (Muesli Cleanup 0.8B by default; a GGUF
 * run through llama.cpp) in the turn format that model was trained on ([SmartTurn]), and its reply
 * goes back through the pass. The model cleans the words; the pass writes the shapes it cannot — a
 * list on its own lines, a counted run as digits. The engine loads once, runs CPU-only with greedy
 * decoding and prompt lookup, keeps its fixed instructions read between takes, and each call starts
 * a fresh turn after them so one take never sees another's words.
 *
 * Nothing here is allowed to cost a take its words: a missing model, a failed load or an empty
 * reply answers `null`, and the caller types the words as they were heard.
 */
object LocalSmartEngine {
    private const val TAG = "gots-smart"
    private const val CONTEXT_SIZE = LocalSttModels.CLEANUP_CONTEXT_SIZE

    /** The app and the prompt bench read these files, so a prompt change is tested where it lands. */
    private fun systemPrompt(context: Context, engine: String): String {
        // By name in `SmartTurn.promptFile`, which the bench and the JVM tier read.
        val id = when (engine) {
            LocalSttModels.MUESLI -> R.raw.smart_cleanup_prompt_muesli
            LocalSttModels.EMBERON -> R.raw.smart_cleanup_prompt_emberon
            LocalSttModels.SPEAKOFLOW -> R.raw.smart_cleanup_prompt_speakoflow
            else -> R.raw.smart_cleanup_prompt
        }
        return context.resources.openRawResource(id).bufferedReader().use { it.readText() }.trim()
    }

    private var engine: LlamaModel? = null

    /** Which Smart engine [engine] holds, so a switch in Developer loads the other one. */
    private var engineId: String? = null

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
        engineId = null
    }

    /** Releases the engine where it is not `id`: Developer picked another, so its weights only take room. */
    @Synchronized
    fun closeUnless(id: String) {
        if (engine != null && engineId != id) close()
    }

    /** The words an engine wrote, and how long it read and wrote for: loading its weights isn't counted. */
    data class Tidied(val text: String, val ms: Long)

    /**
     * Tidies `words` with the engine Developer picked, and the pass around it. Returns the tidied words, or `null`
     * when the model cannot answer or answers nothing. Every `null` says why in the log as it is
     * taken: a take types its heard words either way, and a cleanup that went missing with no line
     * written is the one failure nobody can see.
     */
    // Read once: Developer can pick another engine mid-take, and one take's weights and turn format have
    // to be the same engine's.
    fun clean(context: Context, words: String): String? =
        try {
            cleanWith(context, BubbleConfig.smartEngine(context), words)?.text
        } catch (error: Throwable) {
            // Nothing here may cost a take its words, so the failure is logged and they stand.
            Log.w(TAG, "Smart cleanup failed; the take keeps its heard words.", error)
            null
        }

    /**
     * [clean] through the engine named, whichever one Smart is on. A model that can't run throws here,
     * so Developer's Dictation test can tell it from one that answered nothing usable, which is `null`.
     */
    @Synchronized
    fun cleanWith(context: Context, chosen: LocalSttModels.SmartEngine, words: String): Tidied? {
        if (words.isBlank()) return null
        if (!LocalModelStore.isReady(context, LocalSttModels.engineModelId(chosen))) {
            Log.w(TAG, "Smart cleanup was asked for a take, but the model is not on this phone.")
            return null
        }
        return try {
            makeRoom(context, chosen)
            val active = try {
                ensureLoaded(context, chosen, gpuLayers = 0)
            } catch (first: Throwable) {
                // The bundled runtime's CPU-only path hands llama.cpp an empty device list, and the
                // other path leaves it at the default: if one cannot load this GGUF, the other may.
                Log.w(TAG, "Smart cleanup: the CPU-only load failed; trying the default device list.", first)
                ensureLoaded(context, chosen, gpuLayers = 1)
            }
            // The list a take names is written as lines before the model reads it: Coot keeps a
            // list it is given and never makes one from prose.
            val shaped = SmartPass.prepare(words)
            val tokens = LocalSttModels.cleanupTokens(shaped.text)
            val turn = SmartTurn.turn(chosen.id, systemPrompt(context, chosen.id), shaped.text)
            val reply = runBlocking {
                Llama.completeTurn(active, turn.prefix, turn.body, tokens, lookup = true)
            }
            // What each take costs on this phone, so a model or a decoding change is read off a log.
            Log.i(
                TAG,
                "${chosen.id}: prompt ${reply.promptTokens} tokens (${reply.cachedTokens} kept) in " +
                    "${reply.promptEvalTimeMs} ms, ${reply.tokensGenerated} written in " +
                    "${reply.generateTimeMs} ms, lookup kept ${reply.accepted} of ${reply.drafted}",
            )
            val answered = reply.text.trim()
            if (!SmartTurn.fit(answered, shaped.text)) {
                Log.w(TAG, "Smart cleanup answered nothing usable; the take keeps its heard words.")
                return null
            }
            // The digits come last: Coot writes a counted run back to words often enough that a
            // number written before it does not survive.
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
    private fun makeRoom(context: Context, chosen: LocalSttModels.SmartEngine) {
        if (engine != null && engineId == chosen.id) return
        if (!LocalSttEngine.loaded()) return
        if (LocalModelStore.roomBeside(context, chosen.residentBytes)) {
            Log.i(TAG, "Keeping the transcription model loaded beside Smart cleanup.")
            return
        }
        Log.i(TAG, "Releasing the transcription model to make room for Smart cleanup.")
        LocalSttEngine.close()
    }

    private fun ensureLoaded(
        context: Context,
        chosen: LocalSttModels.SmartEngine,
        gpuLayers: Int,
    ): LlamaModel {
        engine?.let { if (engineId == chosen.id) return it }
        close()
        val model = File(LocalModelStore.smartDir(context, chosen), chosen.file.name)
        if (!model.isFile) throw IllegalStateException("Smart model is missing: ${model.path}")
        // What the load has to land in, and what it is running on: a load that fails on a phone says
        // neither by itself, and llama.cpp's own reason goes to a stderr this app cannot read.
        logRuntimeOnce(context)
        Log.i(
            TAG,
            "Loading Smart cleanup: gpuLayers=$gpuLayers, context=$CONTEXT_SIZE, " +
                "file=${model.length() / (1024 * 1024)} MB",
        )
        val built = runBlocking {
            Llama.loadModel(
                modelPath = model.path,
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
        engineId = chosen.id
        return built
    }
}
