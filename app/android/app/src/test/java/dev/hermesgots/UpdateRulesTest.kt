package dev.hermesgots

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateRulesTest {

    private val sha = "a".repeat(64)

    private fun body(
        version: Any? = "0.2.0",
        code: Any? = 42,
        url: Any? = "https://github.com/thehaseebahmed/hermesgots/releases/download/v0.2.0/gots.apk",
        sha256: Any? = sha,
    ): String {
        val json = JSONObject()
        if (version != null) json.put("version", version)
        if (code != null) json.put("versionCode", code)
        if (url != null) json.put("url", url)
        if (sha256 !== null) json.put("sha256", sha256)
        return json.toString()
    }

    private fun feed(
        version: String = "0.2.0",
        code: Int = 42,
    ) = UpdateFeed(version, code, "https://github.com/thehaseebahmed/hermesgots/releases/download/v0.2.0/gots.apk", sha)

    @Test
    fun channelsNameTheirWordsAndFeeds() {
        assertEquals("stable", UpdateChannel.STABLE.word())
        assertEquals("latest", UpdateChannel.LATEST.word())
        assertEquals(
            "https://github.com/thehaseebahmed/hermesgots/releases/latest/download/android.json",
            UpdateChannel.STABLE.feed(),
        )
        assertEquals(
            "https://github.com/thehaseebahmed/hermesgots/releases/download/latest/android.json",
            UpdateChannel.LATEST.feed(),
        )
    }

    @Test
    fun channelsParseAndDefaultToStable() {
        assertEquals(UpdateChannel.STABLE, UpdateChannel.parse("stable"))
        assertEquals(UpdateChannel.LATEST, UpdateChannel.parse(" latest "))
        assertNull(UpdateChannel.parse("beta"))
        assertNull(UpdateChannel.parse(null))
        assertEquals(UpdateChannel.STABLE, UpdateChannel.stored(null))
        assertEquals(UpdateChannel.STABLE, UpdateChannel.stored("beta"))
        assertEquals(UpdateChannel.LATEST, UpdateChannel.stored("latest"))
    }

    @Test
    fun developerSettingsGateTheActiveChannel() {
        assertEquals(UpdateChannel.STABLE, UpdateChannel.active("latest", false))
        assertEquals(UpdateChannel.STABLE, UpdateChannel.active("stable", false))
        assertEquals(UpdateChannel.LATEST, UpdateChannel.active("latest", true))
        assertEquals(UpdateChannel.STABLE, UpdateChannel.active("stable", true))
        assertEquals(UpdateChannel.STABLE, UpdateChannel.active(null, true))
        assertEquals(UpdateChannel.STABLE, UpdateChannel.active("beta", true))
    }

    @Test
    fun aWellFormedFeedIsRead() {
        assertEquals(UpdateFeed("0.2.0", 42, "https://github.com/thehaseebahmed/hermesgots/releases/download/v0.2.0/gots.apk", sha), UpdateRules.parseFeed(body()))
    }

    @Test
    fun malformedFeedsAnswerNull() {
        val cases = listOf(
            "not json",
            "",
            "[]",
            body(version = null),
            body(version = ""),
            body(version = "   "),
            body(version = 2),
            body(code = null),
            body(code = 0),
            body(code = -1),
            body(code = 1.5),
            body(code = "42"),
            body(url = null),
            body(url = "http://github.com/thehaseebahmed/hermesgots/gots.apk"),
            body(url = "https://github.com/thehaseebahmed/hermesgots/gots.aab"),
            body(url = "https://github.com/thehaseebahmed/hermesgots/gots.apk?x=1"),
            body(sha256 = null),
            body(sha256 = ""),
            body(sha256 = "a".repeat(63)),
            body(sha256 = "a".repeat(65)),
            body(sha256 = "A".repeat(64)),
            body(sha256 = "g".repeat(64)),
        )
        for (case in cases) assertNull(case, UpdateRules.parseFeed(case))
    }

    @Test
    fun anyOtherVersionInstallsWhenItsCodeIsNotLower() {
        assertTrue("newer code", UpdateRules.installs("0.1.0", 10L, feed("0.2.0", 11)))
        assertFalse("same version", UpdateRules.installs("0.2.0", 10L, feed("0.2.0", 11)))
        assertFalse("older code", UpdateRules.installs("0.2.0", 12L, feed("0.1.0", 11)))
        assertTrue("same code, another version", UpdateRules.installs("0.2.0", 11L, feed("0.1.0", 11)))
    }

    @Test
    fun aFileNameKeepsOnlySafeCharacters() {
        assertEquals("gots-0.2.0.apk", UpdateRules.fileName("0.2.0"))
        assertEquals("gots-0.1.0-beta.main.512.apk", UpdateRules.fileName("0.1.0-beta.main.512"))
        assertEquals("gots-0.2.0_.._x_y.apk", UpdateRules.fileName("0.2.0/../x y"))
        assertEquals("gots-a_b_c.apk", UpdateRules.fileName("a+b@c"))
    }
}
