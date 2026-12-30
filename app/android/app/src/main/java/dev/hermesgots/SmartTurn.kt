package dev.hermesgots

/**
 * The exact turn each Smart engine was trained on, written out in full: no chat template is applied
 * on the phone (`Llama.completeTurn`), so a model reads the format its publisher documents. A turn is
 * a `prefix` that is the same on every take, which the runtime keeps between takes, and a `body`
 * that carries the take's words and closes the turn. No Android imports: the JVM tier and the bench
 * (`bench/smart_cleanup`) pin the same strings.
 */
object SmartTurn {
    data class Turn(val prefix: String, val body: String)

    /** Qwen3.5's closed think block, which its template writes when thinking is off. */
    private const val THINK_OFF = "<think>\n\n</think>\n\n"

    /** The prompt file each engine reads, under `res/raw`, so the bench tests the file that ships. */
    fun promptFile(engine: String): String = when (engine) {
        LocalSttModels.MUESLI -> "smart_cleanup_prompt_muesli"
        LocalSttModels.EMBERON -> "smart_cleanup_prompt_emberon"
        LocalSttModels.SPEAKOFLOW -> "smart_cleanup_prompt_speakoflow"
        else -> "smart_cleanup_prompt"
    }

    /**
     * The turn for `words` on `engine`, given that engine's prompt.
     *
     * - Coot Scribe: its published system prompt, the model card's `<transcript>` wrapper, then
     *   Qwen3.5's assistant turn with thinking off.
     * - Muesli: one user turn with no system message, the instructions then the words, as its app
     *   builds it (`MuesliCleanupV2Prompt.ggufRequest`).
     * - Emberon-2: LFM2's template with a system message, as its model card calls it. The runtime
     *   adds the `<|startoftext|>` the vocabulary asks for.
     * - SpeakoFlow Mini: its published system prompt, the words alone as the user turn, then
     *   Qwen3.5's assistant turn with thinking off.
     */
    fun turn(engine: String, prompt: String, words: String): Turn = when (engine) {
        LocalSttModels.MUESLI -> Turn(
            prefix = "<|im_start|>user\n$prompt\n\n",
            body = "$words<|im_end|>\n<|im_start|>assistant\n$THINK_OFF",
        )
        LocalSttModels.EMBERON -> Turn(
            prefix = "<|im_start|>system\n$prompt<|im_end|>\n<|im_start|>user\n",
            body = "$words<|im_end|>\n<|im_start|>assistant\n",
        )
        LocalSttModels.SPEAKOFLOW -> Turn(
            prefix = "<|im_start|>system\n$prompt<|im_end|>\n<|im_start|>user\n",
            body = "$words<|im_end|>\n<|im_start|>assistant\n$THINK_OFF",
        )
        else -> Turn(
            prefix = "<|im_start|>system\n$prompt<|im_end|>\n<|im_start|>user\n<transcript>\n",
            body = "$words\n</transcript>\n\nOutput only the cleaned transcript.<|im_end|>\n" +
                "<|im_start|>assistant\n$THINK_OFF",
        )
    }

    /**
     * Whether a reply is fit to type: not empty, and not a run-away several times the take's length,
     * which is a model answering or repeating itself rather than cleaning.
     */
    fun fit(reply: String, words: String): Boolean =
        reply.isNotBlank() && reply.length <= words.length * 3 + 64
}
