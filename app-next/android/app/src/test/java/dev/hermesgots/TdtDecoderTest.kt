package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Test

class TdtDecoderTest {

    /** A stand-in transducer: joint answers from a script and records which frames were read. */
    private class ScriptedModel(
        private val steps: List<Pair<Int, Int>>,
    ) : TdtDecoder.Model {
        val frames = mutableListOf<Int>()
        val predicted = mutableListOf<Int>()
        var state = 0

        override fun predict(token: Int, h: FloatArray, c: FloatArray): FloatArray {
            predicted.add(token)
            h.fill(token.toFloat())
            c.fill(token.toFloat())
            return FloatArray(TdtDecoder.DIM) { token.toFloat() }
        }

        override fun joint(enc: FloatArray, offset: Int, decOut: FloatArray): FloatArray {
            frames.add(offset / TdtDecoder.DIM)
            assertEquals("joint sees the predictor's output", decOut[0], predicted.lastOrNull()?.toFloat() ?: TdtDecoder.BLANK.toFloat(), 0f)
            val (token, duration) = steps[state++]
            val logits = FloatArray(TdtDecoder.JOINT_OUT)
            if (token == TdtDecoder.BLANK) logits[TdtDecoder.BLANK] = 5f
            else logits[token] = 5f
            logits[TdtDecoder.TOKENS + duration] = 5f
            return logits
        }
    }

    @Test
    fun tokensAreEmittedAndDurationsAdvanceTheFrame() {
        val model = ScriptedModel(
            listOf(
                100 to 1,
                101 to 1,
                TdtDecoder.BLANK to 1,
            ),
        )
        val result = TdtDecoder.decode(FloatArray(640 * 3), 3, model)
        assertEquals(listOf(100, 101), result.tokenIds)
        assertEquals(3, result.steps)
        assertEquals(listOf(0, 1, 2), model.frames)
        assertEquals(listOf(TdtDecoder.BLANK, 100, 101), model.predicted)
    }

    @Test
    fun aBlankWithNoDurationMovesOneFrameRatherThanStalling() {
        val model = ScriptedModel(
            listOf(
                TdtDecoder.BLANK to 0,
                TdtDecoder.BLANK to 0,
            ),
        )
        val result = TdtDecoder.decode(FloatArray(640 * 2), 2, model)
        assertEquals(emptyList<Int>(), result.tokenIds)
        assertEquals(listOf(0, 1), model.frames)
    }

    @Test
    fun tenZeroDurationTokensAdvanceAFrameInsteadOfLooping() {
        // One non-blank token with duration 0 repeated ten times: the tenth advances a frame.
        val model = ScriptedModel(List(10) { 7 to 0 })
        val result = TdtDecoder.decode(FloatArray(640), 1, model)
        assertEquals(10, result.tokenIds.size)
        assertEquals(List(10) { 0 }, model.frames)
        assertEquals(1, result.frames)
    }

    @Test
    fun theLastValidFrameEndsTheWindow() {
        val model = ScriptedModel(listOf(42 to 3))
        val result = TdtDecoder.decode(FloatArray(640 * 2), 2, model)
        assertEquals(listOf(42), result.tokenIds)
        assertEquals(3, result.frames)
        assertEquals(1, result.steps)
    }
}
