package dev.ffmpegkit.llama

/** One speech transcription: the heard words and the time spent reading audio and writing them. */
data class LlamaTranscript(
    val text: String,
    val tokensGenerated: Int,
    val promptEvalTimeMs: Long,
    val generateTimeMs: Long,
)
