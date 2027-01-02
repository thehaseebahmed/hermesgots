package dev.hermesgots

import org.json.JSONException
import org.json.JSONObject

/** Which builds the app updates to: the releases, or every merge to main (ADR 0360). */
enum class UpdateChannel {
    STABLE,
    LATEST;

    fun word(): String = when (this) {
        STABLE -> "stable"
        LATEST -> "latest"
    }

    fun feed(): String = when (this) {
        STABLE -> STABLE_FEED
        LATEST -> LATEST_FEED
    }

    companion object {
        const val STABLE_FEED =
            "https://github.com/thehaseebahmed/hermesgots/releases/latest/download/android.json"
        const val LATEST_FEED =
            "https://github.com/thehaseebahmed/hermesgots/releases/download/latest/android.json"

        fun parse(word: String?): UpdateChannel? = when (word?.trim()) {
            "stable" -> STABLE
            "latest" -> LATEST
            else -> null
        }

        fun stored(word: String?): UpdateChannel = parse(word) ?: STABLE

        /**
         * The channel a check follows while Developer settings is on or off: Dev only while the
         * flag is on, Stable otherwise even when a Dev channel is stored (ADR 0367).
         */
        fun active(word: String?, developer: Boolean): UpdateChannel =
            if (developer) stored(word) else STABLE
    }
}

/** What a channel's `android.json` says: one build every phone on that channel should run. */
data class UpdateFeed(
    val version: String,
    val versionCode: Int,
    val url: String,
    val sha256: String,
)

/** The update rules, with no Android type in them. */
object UpdateRules {

    /** Reads a feed, or null when any part of it is missing or malformed. */
    fun parseFeed(body: String): UpdateFeed? {
        val json = try {
            JSONObject(body)
        } catch (error: JSONException) {
            return null
        }
        val version = json.opt("version") as? String ?: return null
        if (version.isBlank()) return null
        val code = json.opt("versionCode") as? Int ?: return null
        if (code <= 0) return null
        val url = json.opt("url") as? String ?: return null
        if (!url.startsWith("https://") || !url.endsWith(".apk")) return null
        val sha = json.opt("sha256") as? String ?: return null
        if (!Regex("[0-9a-f]{64}").matches(sha)) return null
        return UpdateFeed(version, code, url, sha)
    }

    /**
     * Any other version counts, bounded by Android refusing a lower versionCode: a Latest build newer
     * than a release treats that release as not an update.
     */
    fun installs(currentVersion: String, currentCode: Long, feed: UpdateFeed): Boolean =
        feed.version != currentVersion && feed.versionCode.toLong() >= currentCode

    /** The file name an update is kept under, with everything outside the safe set replaced. */
    fun fileName(version: String): String =
        "gots-${version.replace(Regex("[^A-Za-z0-9._-]"), "_")}.apk"
}
