package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Test

class LocalSttTokenizerTest {

    private val json = """
        {
          "version": "1.0",
          "added_tokens": [
            {"id": 0, "content": "<unk>", "special": true},
            {"id": 1, "content": "<pad>", "special": true},
            {"id": 2, "content": "<blank>", "special": true},
            {"id": 3, "content": "<|pnc|>", "special": false}
          ],
          "model": {
            "type": "BPE",
            "vocab": {
              "<unk>": 0,
              "<pad>": 1,
              "<blank>": 2,
              "<|pnc|>": 3,
              "▁Hello": 4,
              "▁world": 5,
              "!": 6,
              ",": 7,
              "▁again": 8
            }
          }
        }
    """.trimIndent()

    @Test
    fun idsBecomeWordsWithSentencePieceSpacesAndSkippedSpecials() {
        val tokenizer = LocalSttTokenizer.fromJson(json)
        assertEquals(
            "Hello world!",
            tokenizer.decode(listOf(0, 4, 5, 6)),
        )
        assertEquals("Hello, world again", tokenizer.decode(listOf(4, 7, 5, 8)))
    }

    @Test
    fun repeatedIdsAreKeptAsTheTransducerDecodesThem() {
        val tokenizer = LocalSttTokenizer.fromJson(json)
        assertEquals("Hello Hello", tokenizer.decode(listOf(4, 4)))
    }

    @Test
    fun theBlankIdIsNeverWritten() {
        val tokenizer = LocalSttTokenizer.fromJson(json)
        assertEquals("", tokenizer.decode(listOf(TdtDecoder.BLANK)))
    }
}
