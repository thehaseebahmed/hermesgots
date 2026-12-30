package dev.hermesgots

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The block's own bot is the coin and the host that hears a hosted take; the log's bot is where a take
 * the phone heard leaves its row. A target the page named whole takes the row; anything less logs to
 * the bot itself, which is exactly what a hosted take does.
 */
class BubbleLogTargetTest {

    private fun bot(
        profileId: String = "host:https://other.example/p/zero",
        root: String = "https://other.example/api/plugins/gots/p/zero",
        logRoot: String = "",
        logKey: String = "",
        logProfileId: String = "",
    ) = BubbleConfig.Bot(
        profileId = profileId,
        root = root,
        apiKey = "api-key",
        name = "zero",
        vocabulary = listOf("Gots"),
        waitMs = BubbleConfig.UNASKED,
        cloud = false,
        logRoot = logRoot,
        logKey = logKey,
        logProfileId = logProfileId,
    )

    @Test
    fun aWholeTargetTakesTheRowAndTheBlocksOwnBotStays() {
        val block = bot(
            logRoot = "https://server.example:8642/api/plugins/gots",
            logKey = "log-key",
            logProfileId = "host:https://server.example:8642",
        )
        val log = block.logTarget()
        assertEquals("https://server.example:8642/api/plugins/gots", log.root)
        assertEquals("log-key", log.apiKey)
        assertEquals("host:https://server.example:8642", log.profileId)
        assertEquals("zero", log.name)
        assertEquals("other.example", block.root.substringAfter("https://").substringBefore("/"))
    }

    @Test
    fun aBlockWithNoTargetLogsToItsOwnBot() {
        val block = bot()
        assertEquals(block, block.logTarget())
    }

    @Test
    fun aHalfNamedTargetLogsToItsOwnBot() {
        val root = "https://server.example:8642/api/plugins/gots"
        val profile = "host:https://server.example:8642"
        val blocks = listOf(
            bot(logKey = "log-key", logProfileId = profile),
            bot(logRoot = root, logProfileId = profile),
            bot(logRoot = root, logKey = "log-key"),
            bot(logRoot = "   ", logKey = "log-key", logProfileId = profile),
        )
        for (block in blocks) assertEquals(block, block.logTarget())
    }
}
