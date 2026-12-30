package dev.hermesgots

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class VoiceInputRulesTest {

    @Test
    fun thePhonesKeyboardIsGotsVoiceTypingInEitherComponentSpelling() {
        assertTrue(
            VoiceInputRules.isOwnKeyboard(
                "dev.hermesgots/dev.hermesgots.GotsVoiceInputMethod",
                "dev.hermesgots",
            ),
        )
        assertTrue(
            VoiceInputRules.isOwnKeyboard(
                "dev.hermesgots/.GotsVoiceInputMethod",
                "dev.hermesgots",
            ),
        )
    }

    @Test
    fun anotherKeyboardOrNoKeyboardIsNotGots() {
        assertFalse(VoiceInputRules.isOwnKeyboard("com.samsung.android.honeyboard/.HoneyBoard", "dev.hermesgots"))
        assertFalse(VoiceInputRules.isOwnKeyboard("dev.hermesgots/.BubbleService", "dev.hermesgots"))
        assertFalse(VoiceInputRules.isOwnKeyboard("dev.other/.GotsVoiceInputMethod", "dev.hermesgots"))
        assertFalse(VoiceInputRules.isOwnKeyboard("", "dev.hermesgots"))
        assertFalse(VoiceInputRules.isOwnKeyboard(null, "dev.hermesgots"))
    }
}
