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

    /** The prompt file Muesli reads, under `res/raw`, so the bench tests the file that ships. */
    const val PROMPT_FILE = "smart_cleanup_prompt_muesli"

    /** One user turn with no system message, the instructions then the words, as its app builds it. */
    fun turn(prompt: String, words: String): Turn = Turn(
        prefix = "<|im_start|>user\n$prompt\n\n",
        body = "$words<|im_end|>\n<|im_start|>assistant\n$THINK_OFF",
    )

    /**
     * Whether a reply is fit to type: not empty, and not a run-away several times the take's length,
     * which is a model answering or repeating itself rather than cleaning.
     */
    fun fit(reply: String, words: String): Boolean =
        reply.isNotBlank() && reply.length <= words.length * 3 + 64
}
