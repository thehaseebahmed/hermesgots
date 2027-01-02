package dev.ffmpegkit.llama

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File

/**
 * On-device LLM inference with llama.cpp — chat completion, embeddings, GGUF models.
 * No cloud, no API key, no Python.
 *
 * ```
 * val model = Llama.loadModel("/path/to/model.gguf")
 * val result = Llama.complete(model, "Explain gravity in one sentence.")
 * println(result.text)
 * Llama.releaseModel(model)
 * ```
 *
 * A single [LlamaModel] is **not** thread-safe. All heavy calls are `suspend`
 * functions running on [Dispatchers.Default].
 */
object Llama {

    /** Load a GGUF model from disk. @throws LlamaException.ModelLoadFailed on failure. */
    suspend fun loadModel(
        modelPath: String,
        config: LlamaConfig = LlamaConfig(),
    ): LlamaModel = withContext(Dispatchers.Default) {
        if (!File(modelPath).exists()) throw LlamaException.ModelLoadFailed(modelPath)
        val handle = LlamaJNI.nativeLoadModel(
            modelPath, config.contextSize, config.threads, config.gpuLayers,
        )
        if (handle == 0L) throw LlamaException.ModelLoadFailed(modelPath)
        LlamaModel(handle, config)
    }

    /** Load a speech decoder and its audio projector together. */
    suspend fun loadTranscriber(
        modelPath: String,
        mmprojPath: String,
        config: LlamaConfig = LlamaConfig(),
    ): LlamaModel = withContext(Dispatchers.Default) {
        if (!File(modelPath).exists()) throw LlamaException.ModelLoadFailed(modelPath)
        if (!File(mmprojPath).exists()) throw LlamaException.ModelLoadFailed(mmprojPath)
        val handle = LlamaJNI.nativeLoadTranscriber(
            modelPath, mmprojPath, config.contextSize, config.threads, config.gpuLayers,
        )
        if (handle == 0L) throw LlamaException.ModelLoadFailed(modelPath)
        LlamaModel(handle, config)
    }

    /** One transcription: 16 kHz mono float samples in, the heard words out. */
    suspend fun transcribe(
        model: LlamaModel,
        samples: FloatArray,
        clean: Boolean = false,
        language: String = "",
    ): LlamaTranscript = withContext(Dispatchers.Default) {
        val json = LlamaJNI.nativeTranscribe(model.requireHandle(), samples, clean)
        val o = JSONObject(json)
        if (o.has("error")) throw LlamaException.InferenceFailed(o.optString("error"))
        LlamaTranscript(
            text = o.optString("text"),
            tokensGenerated = o.optInt("tokensGenerated"),
            promptEvalTimeMs = o.optLong("promptEvalTimeMs"),
            generateTimeMs = o.optLong("generateTimeMs"),
        )
    }

    /** Chat completion: `prompt` → full response, formatted with the model's chat template. */
    suspend fun complete(
        model: LlamaModel,
        prompt: String,
        systemPrompt: String = "",
        maxTokens: Int = 512,
    ): LlamaResult = withContext(Dispatchers.Default) {
        val c = model.config
        val json = LlamaJNI.nativeComplete(
            model.requireHandle(), prompt, systemPrompt, maxTokens,
            c.temperature, c.topP, c.topK, c.seed,
        )
        parseResult(json)
    }

    /**
     * One turn the caller writes out in full (no chat template): `prefix` is kept between calls and
     * restored when the next call's prefix is the same, `body` is read after it. Greedy decoding;
     * `lookup` proposes tokens from the turn itself and keeps only those greedy decoding would pick.
     */
    suspend fun completeTurn(
        model: LlamaModel,
        prefix: String,
        body: String,
        maxTokens: Int,
        lookup: Boolean = true,
    ): LlamaResult = withContext(Dispatchers.Default) {
        parseResult(LlamaJNI.nativeCompleteTurn(model.requireHandle(), prefix, body, maxTokens, lookup))
    }

    /** Embed `text` into a vector (for search / RAG / clustering). */
    suspend fun embed(model: LlamaModel, text: String): FloatArray =
        withContext(Dispatchers.Default) {
            LlamaJNI.nativeEmbed(model.requireHandle(), text)
        }

    /** Free the model's native memory. Safe to call more than once. */
    fun releaseModel(model: LlamaModel) {
        val h = model.handle
        if (h != 0L) {
            LlamaJNI.nativeReleaseModel(h)
            model.handle = 0L
        }
    }

    /** llama.cpp system info (CPU features / NEON / backends / threads). */
    fun getSystemInfo(): String = LlamaJNI.nativeGetSystemInfo()

    private fun parseResult(json: String): LlamaResult {
        val o = JSONObject(json)
        if (o.has("error")) throw LlamaException.InferenceFailed(o.optString("error"))
        return LlamaResult(
            text = o.optString("text"),
            tokensGenerated = o.optInt("tokensGenerated"),
            tokensPerSecond = o.optDouble("tokensPerSecond", 0.0).toFloat(),
            promptEvalTimeMs = o.optLong("promptEvalTimeMs"),
            generateTimeMs = o.optLong("generateTimeMs"),
            promptTokens = o.optInt("promptTokens"),
            cachedTokens = o.optInt("cachedTokens"),
            drafted = o.optInt("drafted"),
            accepted = o.optInt("accepted"),
        )
    }
}
