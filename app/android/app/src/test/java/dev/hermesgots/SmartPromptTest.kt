package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class SmartPromptTest {

    private val prompt = File("src/main/res/raw/smart_cleanup_prompt_muesli.txt").readText().trim()

    @Test
    fun isMueslisPublishedPrompt() {
        assertTrue(prompt.startsWith("Clean up speech-to-text transcription."))
        assertTrue(prompt.endsWith("Preserve the speaker's original phrasing."))
        assertEquals(File("src/main/res/raw/${SmartTurn.PROMPT_FILE}.txt").readText().trim(), prompt)
    }
}
