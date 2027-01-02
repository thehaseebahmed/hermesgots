package dev.ffmpegkit.llama

/**
 * Internal bridge to the native libraries. Not part of the public API — use [Llama].
 * Loads ggml (+ split backends) → llama → llama_jni. Missing split libs are ignored
 * (some llama.cpp builds ship a single libggml.so, others split it).
 */
internal object LlamaJNI {

    init {
        for (lib in listOf("ggml-base", "ggml-cpu", "ggml", "llama", "mtmd")) {
            runCatching { System.loadLibrary(lib) }
        }
        System.loadLibrary("llama_jni")
    }

    /** @return native handle, or 0 on failure. */
    external fun nativeLoadModel(path: String, contextSize: Int, threads: Int, gpuLayers: Int): Long

    /** Loads a speech decoder GGUF and its audio projector; @return native handle, or 0 on failure. */
    external fun nativeLoadTranscriber(
        modelPath: String, mmprojPath: String, contextSize: Int, threads: Int, gpuLayers: Int,
    ): Long

    /** @return JSON: `{"text":..,"tokensGenerated":..,"promptEvalTimeMs":..,"generateTimeMs":..}`. */
    external fun nativeTranscribe(handle: Long, samples: FloatArray, clean: Boolean): String

    /** @return JSON: `{"text":..,"tokensGenerated":..,"tokensPerSecond":..,"promptEvalTimeMs":..,"generateTimeMs":..}`. */
    external fun nativeComplete(
        handle: Long, prompt: String, systemPrompt: String, maxTokens: Int,
        temp: Float, topP: Float, topK: Int, seed: Int,
    ): String

    /**
     * One turn written out in full, with no chat template: `prefix` (state kept between calls) then
     * `body`, greedy, with prompt lookup decoding when `lookup` is set. Same JSON as [nativeComplete],
     * plus `promptTokens`, `cachedTokens`, `drafted` and `accepted`.
     */
    external fun nativeCompleteTurn(
        handle: Long, prefix: String, body: String, maxTokens: Int, lookup: Boolean,
    ): String

    external fun nativeEmbed(handle: Long, text: String): FloatArray

    external fun nativeReleaseModel(handle: Long)

    external fun nativeGetSystemInfo(): String
}
