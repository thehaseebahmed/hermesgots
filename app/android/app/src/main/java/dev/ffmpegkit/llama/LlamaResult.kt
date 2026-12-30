package dev.ffmpegkit.llama

/**
 * The result of a [Llama.complete] call.
 *
 * @property text the generated text.
 * @property tokensGenerated number of tokens produced.
 * @property tokensPerSecond generation throughput.
 * @property promptEvalTimeMs time spent ingesting the prompt.
 * @property generateTimeMs time spent generating the response.
 * @property promptTokens tokens in the prompt, the cached prefix included ([Llama.completeTurn]).
 * @property cachedTokens prompt tokens restored from the last turn rather than read again.
 * @property drafted tokens proposed by prompt lookup decoding.
 * @property accepted proposed tokens that were kept.
 */
data class LlamaResult(
    val text: String,
    val tokensGenerated: Int,
    val tokensPerSecond: Float,
    val promptEvalTimeMs: Long,
    val generateTimeMs: Long,
    val promptTokens: Int = 0,
    val cachedTokens: Int = 0,
    val drafted: Int = 0,
    val accepted: Int = 0,
)
