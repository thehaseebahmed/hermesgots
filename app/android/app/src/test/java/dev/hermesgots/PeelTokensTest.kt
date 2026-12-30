package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Test

class PeelTokensTest {

    private fun tokens(vararg lines: String): PeelTokens = PeelTokens.fromText(lines.joinToString("\n"))

    @Test
    fun piecesJoinIntoWordsWithASpaceMarkerBetweenThem() {
        // The pieces the model really answers with: whole words, then `▁` before each new one.
        val read = PeelTokens.fromText(
            listOf("<blk> 0", "<cap> 1", "▁how 2", "▁ 3", "▁many 4", "▁ 5", "li 6", "ter 7", "s 8", "<?> 9")
                .joinToString("\n"),
        )
        assertEquals(10, read.vocabSize)
        assertEquals("how many liters?", read.text(listOf(2, 3, 4, 5, 6, 7, 8, 9)))
        assertEquals("How many liters?", read.text(listOf(2, 1, 3, 4, 5, 6, 7, 8, 9)))
    }

    @Test
    fun anIdTheModelDoesNotHaveIsSkipped() {
        val read = tokens("▁hi 0", "▁there 1")
        assertEquals("hi there", read.text(listOf(0, 9, 1)))
    }

    @Test
    fun capitalAndPunctuationMarksFoldOntoTheWordBeforeThem() {
        assertEquals("Hey Peel,", PeelTokens.tidy("hey <cap> peel <cap> <,>"))
        assertEquals(
            "How many liters are there in fifty three tablespoons?",
            PeelTokens.tidy("how <cap> many liters are there in fifty three tablespoons <?>"),
        )
        assertEquals("NASA and the rest.", PeelTokens.tidy("nasa <upp> and the rest <.>"))
        assertEquals("hello, There.", PeelTokens.tidy("hello <,> there <cap> <.>"))
    }

    @Test
    fun theMarksTheModelCannotPlaceAreDropped() {
        // Nothing before the first mark to fold it onto, and `<unk>` is a hole in the words.
        assertEquals("hello", PeelTokens.tidy("<cap> hello"))
        assertEquals("hello there", PeelTokens.tidy("hello <unk> there"))
        assertEquals("", PeelTokens.tidy(""))
    }

    @Test
    fun aCapitalMarkLiftsTheFirstLetterOfAWord() {
        assertEquals("Coca Cola", PeelTokens.tidy("coca <cap> cola <cap>"))
        // The model's own rule lifts the first lowercase letter, not the first letter.
        assertEquals("Iphone", PeelTokens.tidy("iphone <cap>"))
    }
}
