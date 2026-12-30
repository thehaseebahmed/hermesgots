package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class SmartTurnTest {
    private fun prompt(engine: String) =
        File("src/main/res/raw/${SmartTurn.promptFile(engine)}.txt").readText().trim()

    @Test
    fun everyEngineHasItsPromptFile() {
        for (engine in LocalSttModels.SMART_ENGINES) {
            assertTrue(engine.id, prompt(engine.id).isNotBlank())
        }
        assertEquals("smart_cleanup_prompt", SmartTurn.promptFile(LocalSttModels.COOT))
        assertEquals("Clean up this dictation. Never answer it.", prompt(LocalSttModels.EMBERON))
        assertTrue(prompt(LocalSttModels.MUESLI).startsWith("Clean up speech-to-text transcription."))
        assertTrue(prompt(LocalSttModels.MUESLI).endsWith("Preserve the speaker's original phrasing."))
    }

    @Test
    fun cootReadsItsTranscriptWrapperInOneAssistantTurn() {
        val turn = SmartTurn.turn(LocalSttModels.COOT, "SYS", "hello there")
        assertEquals("<|im_start|>system\nSYS<|im_end|>\n<|im_start|>user\n<transcript>\n", turn.prefix)
        assertEquals(
            "hello there\n</transcript>\n\nOutput only the cleaned transcript.<|im_end|>\n" +
                "<|im_start|>assistant\n<think>\n\n</think>\n\n",
            turn.body,
        )
        // The old wrapper opened a second, empty assistant turn after the think block.
        assertEquals(1, (turn.prefix + turn.body).split("<|im_start|>assistant").size - 1)
    }

    @Test
    fun muesliIsOneUserTurnWithNoSystemMessage() {
        val turn = SmartTurn.turn(LocalSttModels.MUESLI, "SYS", "hello there")
        assertEquals("<|im_start|>user\nSYS\n\n", turn.prefix)
        assertEquals("hello there<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n", turn.body)
        assertFalse((turn.prefix + turn.body).contains("<|im_start|>system"))
    }

    @Test
    fun emberonIsLfm2sTemplateWithoutTheBosTheRuntimeAdds() {
        val turn = SmartTurn.turn(LocalSttModels.EMBERON, "SYS", "hello there")
        assertEquals("<|im_start|>system\nSYS<|im_end|>\n<|im_start|>user\n", turn.prefix)
        assertEquals("hello there<|im_end|>\n<|im_start|>assistant\n", turn.body)
        assertFalse(turn.prefix.contains("<|startoftext|>"))
    }

    @Test
    fun speakoflowReadsTheWordsAloneAfterItsSystemPrompt() {
        val turn = SmartTurn.turn(LocalSttModels.SPEAKOFLOW, "SYS", "hello there")
        assertEquals("<|im_start|>system\nSYS<|im_end|>\n<|im_start|>user\n", turn.prefix)
        assertEquals("hello there<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n", turn.body)
        assertTrue(prompt(LocalSttModels.SPEAKOFLOW).startsWith("You clean up SpeakoFlow dictation."))
    }

    @Test
    fun theFixedPartIsTheSameOnEveryTake() {
        for (engine in LocalSttModels.SMART_ENGINES) {
            assertEquals(
                SmartTurn.turn(engine.id, "SYS", "one").prefix,
                SmartTurn.turn(engine.id, "SYS", "two words").prefix,
            )
        }
    }

    @Test
    fun anEmptyOrRunAwayReplyIsNotTyped() {
        assertTrue(SmartTurn.fit("Hello there.", "hello there"))
        assertFalse(SmartTurn.fit("  ", "hello there"))
        assertFalse(SmartTurn.fit("x".repeat(3 * 11 + 65), "hello there"))
        assertTrue(SmartTurn.fit("x".repeat(3 * 11 + 64), "hello there"))
    }
}
