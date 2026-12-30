package dev.hermesgots

/**
 * The greedy transducer loop Peel Listen 1 needs, which is not the TDT loop beside it: the decoder
 * is stateless, so a step is the last [CONTEXT] tokens fed to the decoder and the joiner asked which
 * of the 500 vocabulary entries the frame hears — no duration comes back, and a frame moves on after
 * at most one token.
 *
 * The history starts as [CONTEXT] negative ids with a blank last, which is how the exported decoder
 * is told it has no previous words: its graph zeroes the embedding of any id below zero before the
 * convolution, so a negative id is silence rather than a word (ADR 0349). A blank or an `<unk>`
 * answer leaves the history alone. Pure enough to test with a stand-in model.
 */
object PeelTransducer {
    const val BLANK = 0
    const val UNKNOWN = 7
    /** The tokens the stateless decoder is given: the model's graph takes exactly three. */
    const val CONTEXT = 3
    /** A history entry with no word behind it: the decoder's graph multiplies its embedding by zero. */
    const val NO_TOKEN = -1

    interface Model {
        /** The decoder's answer for this history of `CONTEXT` token ids. */
        fun predict(tokens: IntArray): FloatArray

        /** The 500 logits for the encoder output's row `frame` against one decoder answer. */
        fun joint(frame: Int, decOut: FloatArray): FloatArray
    }

    data class Result(val tokenIds: List<Int>, val frames: Int)

    fun decode(frames: Int, model: Model): Result {
        val ids = ArrayList<Int>()
        val history = IntArray(CONTEXT) { NO_TOKEN }
        history[CONTEXT - 1] = BLANK
        var decoded = model.predict(history)
        for (frame in 0 until frames) {
            val logits = model.joint(frame, decoded)
            var best = 0
            for (index in 1 until logits.size) if (logits[index] > logits[best]) best = index
            if (best == BLANK || best == UNKNOWN) continue
            ids.add(best)
            history.copyInto(history, destinationOffset = 0, startIndex = 1)
            history[CONTEXT - 1] = best
            decoded = model.predict(history)
        }
        return Result(ids, frames)
    }
}
