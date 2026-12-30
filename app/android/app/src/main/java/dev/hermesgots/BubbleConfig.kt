package dev.hermesgots

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * The one bot the Bubble dictates to, mirrored out of the page's own store, plus the takes whose words
 * never found a field — kept here so the page can put them in the log the next time it is opened.
 *
 * Bots live in the WebView's IndexedDB, which nothing native can read, so the page writes this block
 * whenever the selection or that bot's connection moves. `root` is already the plugin's own root —
 * profile path included — so the service never has to know how a multiplexed host spells a bot.
 *
 * The block also carries the log's own bot, when the page named one: a take the phone heard belongs to
 * the sync server's default profile rather than to the bot it was dictated with, and the coin keeps
 * drawing that bot (ADR 0288).
 */
object BubbleConfig {
    private const val FILE = "gots-bubble"
    private const val ROOT = "root"
    private const val KEY = "apiKey"
    private const val NAME = "name"
    private const val PROFILE = "profileId"
    private const val LOG_ROOT = "logRoot"
    private const val LOG_KEY = "logKey"
    private const val LOG_PROFILE = "logProfileId"
    private const val WORDS = "vocabulary"
    private const val WAIT = "waitMs"
    private const val CLOUD = "cloud"
    private const val LOCAL = "localTranscription"
    private const val LOCAL_MODEL = "localModel"
    private const val LOCAL_CLEANUP = "localCleanup"
    private const val SMART_CLEANUP = "smartCleanup"
    private const val SMART_ENGINE = "smartEngine"
    private const val ENABLED = "enabled"
    private const val KEPT = "kept"
    private const val DOCK_RIGHT = "dockRight"
    private const val DOCK_SHARE = "dockShare"
    private const val FACE_HUE = "faceHue"
    private const val FACE_TONE = "faceTone"
    private const val FACE_LOBES = "faceLobes"
    private const val FACE_TURN = "faceTurn"
    private const val FACE_EYES = "faceEyes"
    private const val FACE_FINISH = "faceFinish"
    private const val TIP_SEEN = "tipSeen"
    private const val SIZE = "size"
    private const val TRANSPARENCY = "transparency"

    /** How long the host said its Confirm can take. A bot never asked answers nothing, so it keeps the floor. */
    const val DEFAULT_WAIT_MS = 45_000

    /** What `waitMs` holds until a host has been asked: the app mirrors `-1`, never a made-up number. */
    const val UNASKED = -1

    /** How many takes are handed over: this is a handover, not a second log. */
    private const val KEEP = 20

    private const val ID = "id"
    private const val AT = "at"
    private const val TEXT = "text"
    private const val HEARD = "heard"
    private const val MS = "ms"
    private const val LEVEL = "level"
    private const val CLEANED = "cleaned"
    private const val PROVIDER = "provider"
    private const val MODEL = "model"

    /**
     * The Bubble bot's coin, as the page's BotCoin draws it: its colour, tone, lobes, turn, eyes and
     * finish. The defaults are the Pine face the Bubble has always worn, so a phone written before
     * faces still draws a coin rather than a blank disc.
     */
    data class Face(
        val hue: Int = 150,
        val tone: String = "solid",
        val lobes: Int = 7,
        val turn: Float = 0.1f,
        val eyes: String = "pill",
        val finish: String = "matte",
    )

    data class Bot(
        val profileId: String,
        val root: String,
        val apiKey: String,
        val name: String,
        val vocabulary: List<String>,
        /** The host's own bound on a Confirm, or [UNASKED] where the app has never had one. */
        val waitMs: Int,
        /** Whether a take leaves the host: a local model is warmed first, a cloud one is not. */
        val cloud: Boolean,
        /** The coin the mark draws over other apps. */
        val face: Face = Face(),
        /**
         * Where a take the phone heard is logged, when that is not this bot: the sync server's default
         * profile. The bot itself stays what it is — its coin, its name and the host that hears a
         * hosted take — so a local take's row lands on the one log every device reads (ADR 0288).
         */
        val logRoot: String = "",
        val logKey: String = "",
        val logProfileId: String = "",
    ) {
        /**
         * The bot a take's row is written to: the log target the page named, when it named a whole one,
         * else this bot, which is what heard a hosted take. A half-named target logs here rather than
         * to a guess.
         */
        fun logTarget(): Bot {
            val root = logRoot.trim()
            val key = logKey.trim()
            val profile = logProfileId.trim()
            if (root.isEmpty() || key.isEmpty() || profile.isEmpty()) return this
            return copy(root = root, apiKey = key, profileId = profile)
        }
    }

    /** A take's words that landed nowhere, in the shape the log writes one. */
    data class Kept(
        val at: Long,
        val profileId: String,
        val text: String,
        val heard: String,
        val ms: Int,
        val level: String?,
        val cleaned: Boolean?,
        val provider: String?,
        val model: String?,
        /** What the app quotes back once the row is written: a handover that is not lost on a retry. */
        val id: String,
    )

    private fun prefs(context: Context) = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun bot(context: Context): Bot? {
        val prefs = prefs(context)
        val root = prefs.getString(ROOT, null)?.takeIf { it.isNotBlank() } ?: return null
        val words = prefs.getString(WORDS, null)
            ?.let { runCatching { JSONArray(it) }.getOrNull() }
            ?.let { array -> (0 until array.length()).mapNotNull { array.optString(it).takeIf(String::isNotBlank) } }
            .orEmpty()
        val home = Face()
        val face = Face(
            hue = prefs.getInt(FACE_HUE, home.hue).coerceIn(0, 359),
            tone = if (prefs.getString(FACE_TONE, home.tone) == "light") "light" else "solid",
            lobes = prefs.getInt(FACE_LOBES, home.lobes),
            turn = prefs.getFloat(FACE_TURN, home.turn).coerceIn(0f, 1f),
            eyes = prefs.getString(FACE_EYES, home.eyes).orEmpty().ifBlank { home.eyes },
            finish = prefs.getString(FACE_FINISH, home.finish).orEmpty().ifBlank { home.finish },
        )
        return Bot(
            profileId = prefs.getString(PROFILE, "").orEmpty(),
            root = root,
            apiKey = prefs.getString(KEY, "").orEmpty(),
            name = prefs.getString(NAME, "").orEmpty(),
            vocabulary = words,
            waitMs = prefs.getInt(WAIT, UNASKED),
            cloud = prefs.getBoolean(CLOUD, false),
            face = face,
            logRoot = prefs.getString(LOG_ROOT, "").orEmpty(),
            logKey = prefs.getString(LOG_KEY, "").orEmpty(),
            logProfileId = prefs.getString(LOG_PROFILE, "").orEmpty(),
        )
    }

    fun save(context: Context, bot: Bot) {
        val words = JSONArray().apply { bot.vocabulary.take(50).forEach { put(it.take(40)) } }
        prefs(context).edit()
            .putString(PROFILE, bot.profileId)
            .putString(ROOT, bot.root)
            .putString(KEY, bot.apiKey)
            .putString(NAME, bot.name.take(300))
            .putString(WORDS, words.toString())
            .putInt(WAIT, bot.waitMs)
            .putBoolean(CLOUD, bot.cloud)
            .putString(LOG_ROOT, bot.logRoot)
            .putString(LOG_KEY, bot.logKey)
            .putString(LOG_PROFILE, bot.logProfileId)
            .putInt(FACE_HUE, bot.face.hue.coerceIn(0, 359))
            .putString(FACE_TONE, if (bot.face.tone == "light") "light" else "solid")
            .putInt(FACE_LOBES, bot.face.lobes)
            .putFloat(FACE_TURN, bot.face.turn.coerceIn(0f, 1f))
            .putString(FACE_EYES, bot.face.eyes.ifBlank { Face().eyes })
            .putString(FACE_FINISH, bot.face.finish.ifBlank { Face().finish })
            .apply()
    }

    /** The page found no bot left to hear a take: the block goes, so the notice stops naming one. */
    fun clear(context: Context) {
        prefs(context).edit()
            .remove(PROFILE)
            .remove(ROOT)
            .remove(KEY)
            .remove(NAME)
            .remove(WORDS)
            .remove(WAIT)
            .remove(CLOUD)
            .remove(LOG_ROOT)
            .remove(LOG_KEY)
            .remove(LOG_PROFILE)
            .remove(FACE_HUE)
            .remove(FACE_TONE)
            .remove(FACE_LOBES)
            .remove(FACE_TURN)
            .remove(FACE_EYES)
            .remove(FACE_FINISH)
            .apply()
    }

    /** Keeps a take whose words found no field, so the page can log it rather than losing it. */
    fun keep(context: Context, take: Kept) {
        val held = kept(context) + take
        prefs(context).edit().putString(KEPT, array(held.takeLast(KEEP)).toString()).apply()
    }

    /** Every take still held, oldest first: nothing is dropped until the page says it has the row. */
    fun peekKept(context: Context): List<Kept> = kept(context)

    /** Drops only what the page has written, so a handover that failed is handed over again. */
    fun forgetKept(context: Context, ids: Collection<String>) {
        if (ids.isEmpty()) return
        val left = kept(context).filterNot { it.id in ids }
        prefs(context).edit().putString(KEPT, array(left).toString()).apply()
    }

    private fun array(takes: List<Kept>) = JSONArray().apply {
        takes.forEach { one ->
            put(
                JSONObject()
                    .put(ID, one.id)
                    .put(AT, one.at)
                    .put(PROFILE, one.profileId)
                    .put(TEXT, one.text)
                    .put(HEARD, one.heard)
                    .put(MS, one.ms)
                    .put(LEVEL, one.level ?: JSONObject.NULL)
                    .put(CLEANED, one.cleaned ?: JSONObject.NULL)
                    .put(PROVIDER, one.provider ?: JSONObject.NULL)
                    .put(MODEL, one.model ?: JSONObject.NULL),
            )
        }
    }

    private fun kept(context: Context): List<Kept> {
        val raw = prefs(context).getString(KEPT, null)?.takeIf { it.isNotBlank() } ?: return emptyList()
        val array = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
        return (0 until array.length()).mapNotNull { index ->
            val one = array.optJSONObject(index) ?: return@mapNotNull null
            val text = one.optString(TEXT).takeIf { it.isNotBlank() } ?: return@mapNotNull null
            val at = one.optLong(AT)
            Kept(
                at = at,
                profileId = one.optString(PROFILE),
                text = text,
                heard = one.optString(HEARD),
                ms = one.optInt(MS),
                level = one.optString(LEVEL).takeIf { it.isNotBlank() },
                cleaned = if (one.isNull(CLEANED)) null else one.optBoolean(CLEANED),
                provider = one.optString(PROVIDER).takeIf { it.isNotBlank() },
                model = one.optString(MODEL).takeIf { it.isNotBlank() },
                id = one.optString(ID).takeIf { it.isNotBlank() } ?: stableId(at, text),
            )
        }
    }

    /** A row written before ids existed: the same pair answers the same id between peek and forget. */
    private fun stableId(at: Long, text: String) = "$at-${text.hashCode()}"

    /**
     * How the mark is drawn over other apps: its size against its own 52 dp, and how much of the app
     * behind shows through its disc, never through its coin. Settings' Resize sets both
     * (`src/lib/bubble-frame.ts`, whose numbers these are).
     */
    data class Frame(val size: Float = 1f, val transparency: Float = 0f)

    /** No smaller than a 44 px target; no larger than leaves the grown pill inside a 360 dp phone. */
    const val MIN_SIZE = 0.85f
    const val MAX_SIZE = 1.3f
    const val MAX_TRANSPARENCY = 0.8f

    fun frame(context: Context): Frame {
        val prefs = prefs(context)
        return held(prefs.getFloat(SIZE, 1f), prefs.getFloat(TRANSPARENCY, 0f))
    }

    fun saveFrame(context: Context, frame: Frame) {
        val kept = held(frame.size, frame.transparency)
        prefs(context).edit().putFloat(SIZE, kept.size).putFloat(TRANSPARENCY, kept.transparency).apply()
    }

    /** A frame inside its bounds: a NaN or an older page's number is the start frame's. */
    fun held(size: Float, transparency: Float) = Frame(
        size = if (size.isFinite()) size.coerceIn(MIN_SIZE, MAX_SIZE) else 1f,
        transparency = if (transparency.isFinite()) transparency.coerceIn(0f, MAX_TRANSPARENCY) else 0f,
    )

    data class Dock(val right: Boolean = true, val share: Float = 0.5f)

    fun dock(context: Context): Dock {
        val prefs = prefs(context)
        val home = Dock()
        return Dock(
            prefs.getBoolean(DOCK_RIGHT, home.right),
            prefs.getFloat(DOCK_SHARE, home.share).coerceIn(0f, 1f),
        )
    }

    fun saveDock(context: Context, dock: Dock) {
        prefs(context).edit().putBoolean(DOCK_RIGHT, dock.right).putFloat(DOCK_SHARE, dock.share).apply()
    }

    /** Whether a take is heard on the phone instead of on the bot's host. */
    fun localTranscription(context: Context) = prefs(context).getBoolean(LOCAL, false)

    fun setLocalTranscription(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean(LOCAL, on).apply()
    }

    /** The transcription model this phone picked; unset means none is chosen. */
    fun localModel(context: Context): String? =
        prefs(context).getString(LOCAL_MODEL, null)?.takeIf { it.isNotBlank() }

    fun setLocalModel(context: Context, id: String) {
        prefs(context).edit().putString(LOCAL_MODEL, id).apply()
    }

    fun clearLocalModel(context: Context) {
        prefs(context).edit().remove(LOCAL_MODEL).apply()
    }

    /** How a local take's words are tidied: "smart" or "normal". */
    fun localCleanup(context: Context): String =
        prefs(context).getString(LOCAL_CLEANUP, "normal")?.takeIf { it == "smart" } ?: "normal"

    fun setLocalCleanup(context: Context, mode: String) {
        prefs(context).edit().putString(LOCAL_CLEANUP, if (mode == "smart") "smart" else "normal").apply()
    }

    /**
     * Whether Developer's Smart Cleanup switch is on: off by default, mirrored from the page so the
     * Bubble's takes honour it with Gots closed.
     */
    fun smartCleanup(context: Context) = prefs(context).getBoolean(SMART_CLEANUP, false)

    fun setSmartCleanup(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean(SMART_CLEANUP, on).apply()
    }

    /**
     * Which model stands behind Smart (Developer › Smart model), mirrored from the page like the
     * switch above; an unknown or unset one is Muesli Cleanup.
     */
    fun smartEngine(context: Context): LocalSttModels.SmartEngine =
        LocalSttModels.smartEngine(prefs(context).getString(SMART_ENGINE, null))

    fun setSmartEngine(context: Context, id: String) {
        prefs(context).edit().putString(SMART_ENGINE, LocalSttModels.smartEngine(id).id).apply()
    }

    fun enabled(context: Context) = prefs(context).getBoolean(ENABLED, false)

    fun setEnabled(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean(ENABLED, on).apply()
    }

    /** Whether the one-time tip has been shown: a tip shown once never returns. */
    fun tipSeen(context: Context) = prefs(context).getBoolean(TIP_SEEN, false)

    fun setTipSeen(context: Context) {
        prefs(context).edit().putBoolean(TIP_SEEN, true).apply()
    }
}
