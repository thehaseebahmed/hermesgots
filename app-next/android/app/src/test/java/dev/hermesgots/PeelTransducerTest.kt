package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Test

class PeelTransducerTest {

    /** A stand-in transducer: the joiner answers from a script and the decoder echoes its history. */
    private class ScriptedModel(private val answers: List<Int>) : PeelTransducer.Model {
        val histories = mutableListOf<List<Int>>()
        val frames = mutableListOf<Int>()
        private var step = 0

        override fun predict(tokens: IntArray): FloatArray {
            histories.add(tokens.toList())
            return FloatArray(8) { tokens.last().toFloat() }
        }

        override fun joint(frame: Int, decOut: FloatArray): FloatArray {
            frames.add(frame)
            assertEquals("the joiner sees the decoder's own answer", decOut[0], histories.last().last().toFloat(), 0f)
            val logits = FloatArray(8)
            logits[answers[step++]] = 5f
            return logits
        }
    }

    @Test
    fun theHistoryStartsEmptyAndHoldsTheLastThreeTokens() {
        val model = ScriptedModel(listOf(3, 4, PeelTransducer.BLANK))
        val result = PeelTransducer.decode(3, model)
        assertEquals(listOf(3, 4), result.tokenIds)
        assertEquals(3, result.frames)
        assertEquals(
            listOf(
                listOf(PeelTransducer.NO_TOKEN, PeelTransducer.NO_TOKEN, PeelTransducer.BLANK),
                listOf(PeelTransducer.NO_TOKEN, PeelTransducer.BLANK, 3),
                listOf(PeelTransducer.BLANK, 3, 4),
            ),
            model.histories,
        )
        assertEquals(listOf(0, 1, 2), model.frames)
    }

    @Test
    fun aBlankOrAnUnknownKeepsTheHistoryAndEmitsNothing() {
        val model = ScriptedModel(
            listOf(PeelTransducer.BLANK, PeelTransducer.UNKNOWN, PeelTransducer.BLANK),
        )
        val result = PeelTransducer.decode(3, model)
        assertEquals(emptyList<Int>(), result.tokenIds)
        assertEquals(1, model.histories.size)
        assertEquals(listOf(0, 1, 2), model.frames)
    }

    @Test
    fun aFrameEmitsAtMostOneToken() {
        // A model that always has a token to say still only moves on one frame per token.
        val model = ScriptedModel(List(4) { 5 })
        val result = PeelTransducer.decode(4, model)
        assertEquals(4, result.tokenIds.size)
        assertEquals(listOf(0, 1, 2, 3), model.frames)
    }

    @Test
    fun anEmptyEncoderOutputAsksTheDecoderForItsFirstAnswerOnly() {
        val model = ScriptedModel(emptyList())
        val result = PeelTransducer.decode(0, model)
        assertEquals(emptyList<Int>(), result.tokenIds)
        assertEquals(0, result.frames)
        assertEquals(listOf(PeelTransducer.NO_TOKEN, PeelTransducer.NO_TOKEN, PeelTransducer.BLANK), model.histories.single())
    }
}
