package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class SmartTurnTest {
    private val prompt = File("src/main/res/raw/${SmartTurn.PROMPT_FILE}.txt").readText().trim()

    @Test
    fun muesliHasItsPromptFile() {
        assertTrue(prompt.startsWith("Clean up speech-to-text transcription."))
        assertTrue(prompt.endsWith("Preserve the speaker's original phrasing."))
    }

    @Test
    fun muesliIsOneUserTurnWithNoSystemMessage() {
        val turn = SmartTurn.turn("SYS", "hello there")
        assertEquals("<|im_start|>user\nSYS\n\n", turn.prefix)
        assertEquals("hello there<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n", turn.body)
        assertFalse((turn.prefix + turn.body).contains("<|im_start|>system"))
    }

    @Test
    fun theFixedPartIsTheSameOnEveryTake() {
        assertEquals(SmartTurn.turn("SYS", "one").prefix, SmartTurn.turn("SYS", "two words").prefix)
    }

    @Test
    fun anEmptyOrRunAwayReplyIsNotTyped() {
        assertTrue(SmartTurn.fit("Hello there.", "hello there"))
        assertFalse(SmartTurn.fit("  ", "hello there"))
        assertFalse(SmartTurn.fit("x".repeat(3 * 11 + 65), "hello there"))
        assertTrue(SmartTurn.fit("x".repeat(3 * 11 + 64), "hello there"))
    }
}
