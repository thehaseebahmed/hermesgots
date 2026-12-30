package dev.hermesgots

/**
 * The greedy Token-and-Duration Transducer loop from the model card: each step asks the joint
 * network for a token and a duration in encoder frames, emits a non-blank token, moves the
 * predictor state and advances the frame. No end token: the window ends at its last valid frame or
 * after 3,750 steps. Pure enough to test with a stand-in model.
 */
object TdtDecoder {
    const val BLANK = 8192
    const val TOKENS = 8193
    const val DURATIONS = 5
    const val JOINT_OUT = TOKENS + DURATIONS
    const val DIM = 640
    const val STATE_ELEMS = 2 * DIM
    const val MAX_STEPS = 3750
    const val MAX_RUN_WITHOUT_ADVANCE = 10

    interface Model {
        /** Feeds `token` into the predictor with the current h/c state, updates h/c and returns dec_out. */
        fun predict(token: Int, h: FloatArray, c: FloatArray): FloatArray

        /** The 8,198 logits for `enc`'s row at `offset` (DIM floats) and one dec_out row. */
        fun joint(enc: FloatArray, offset: Int, decOut: FloatArray): FloatArray
    }

    data class Result(val tokenIds: List<Int>, val steps: Int, val frames: Int)

    private fun argmax(values: FloatArray, from: Int, count: Int): Int {
        var best = from
        for (index in 1 until count) {
            val value = values[from + index]
            val max = values[best]
            if (max.isNaN()) break
            if (value.isNaN() || value > max) best = from + index
        }
        return best - from
    }

    fun decode(enc: FloatArray, frames: Int, model: Model): Result {
        val ids = ArrayList<Int>()
        val h = FloatArray(DIM * 2)
        val c = FloatArray(DIM * 2)
        var decOut = model.predict(BLANK, h, c)
        var frame = 0
        var steps = 0
        var run = 0
        while (frame < frames && steps < MAX_STEPS) {
            steps += 1
            val logits = model.joint(enc, frame * DIM, decOut)
            val token = argmax(logits, 0, TOKENS)
            var duration = argmax(logits, TOKENS, DURATIONS)
            if (token == BLANK && duration == 0) duration = 1
            if (token != BLANK) {
                ids.add(token)
                decOut = model.predict(token, h, c)
            }
            if (duration == 0) {
                run += 1
                if (run >= MAX_RUN_WITHOUT_ADVANCE) duration = 1
            }
            if (duration > 0) run = 0
            frame += duration
        }
        return Result(ids, steps, frame)
    }
}
