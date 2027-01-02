package dev.hermesgots

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.lang.ref.WeakReference
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import javax.net.ssl.HttpsURLConnection

/** What a check came to, for the plugin and for the automatic thread alike. */
sealed class UpdateResult {
    object Current : UpdateResult()
    data class Ready(val version: String) : UpdateResult()
    data class Failed(val message: String) : UpdateResult()
}

/**
 * The Android app updates itself from the repository's GitHub releases (ADR 0360), the Mac's two
 * channels and its check-download-ask flow. A single thread checks a little after launch and every
 * six hours, downloads the channel's APK and verifies its sha256, then asks Install or Later; the
 * phone's own package installer signs off the replacement, since a non-system app can't replace
 * itself silently.
 */
object UpdateManager {

    private const val TAG = "GotsUpdates"
    private const val PREFS = "gots-updates"
    private const val KEY_CHANNEL = "channel"
    private const val KEY_DEVELOPER = "developer"
    private const val KEY_PENDING = "pending"
    private const val FIRST_CHECK_MS = 30_000L
    private const val EVERY_MS = 6 * 60 * 60 * 1000L
    private const val TIMEOUT_MS = 15_000
    private const val FEED_CAP = 64 * 1024
    private const val APK_CAP = 600L * 1024 * 1024
    private const val BUFFER_SIZE = 64 * 1024

    private val lock = Any()
    private var started = false
    private var executor: ScheduledExecutorService? = null
    private var periodic: ScheduledFuture<*>? = null

    @Volatile
    private var pendingVersion: String? = null

    @Volatile
    private var activityRef: WeakReference<Activity>? = null

    private var prompting = false

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun updatesDir(context: Context) = File(context.filesDir, "updates").apply { mkdirs() }

    fun channel(context: Context): UpdateChannel =
        UpdateChannel.stored(prefs(context).getString(KEY_CHANNEL, null))

    /** The channel checks follow: Dev only while mirrored Developer settings is on, else Stable. */
    fun activeChannel(context: Context): UpdateChannel =
        UpdateChannel.active(
            prefs(context).getString(KEY_CHANNEL, null),
            prefs(context).getBoolean(KEY_DEVELOPER, false),
        )

    /** Starts the checks, once, at boot. */
    @JvmStatic
    fun start(context: Context) {
        val app = context.applicationContext
        synchronized(lock) {
            if (started) return
            started = true
            loadPending(app)
            executor = Executors.newSingleThreadScheduledExecutor { runnable ->
                Thread(runnable, "gots-updates").apply { isDaemon = true }
            }
        }
        scheduleAfter(FIRST_CHECK_MS, app)
    }

    /** The activity in front, for a prompt that arrives while a check is in the background. */
    @JvmStatic
    fun attach(activity: Activity) {
        activityRef = WeakReference(activity)
    }

    @JvmStatic
    fun detach(activity: Activity) {
        if (activityRef?.get() === activity) activityRef = null
    }

    /** Shows a pending build's dialog on resume: after a background check or a later launch. */
    @JvmStatic
    fun promptIfReady(activity: Activity) {
        showPrompt(activity)
    }

    /** Switches channel, keeps the choice, clears the other channel's build and checks at once. */
    fun setChannel(context: Context, word: String): Boolean {
        val next = UpdateChannel.parse(word) ?: return false
        val app = context.applicationContext
        val previous = activeChannel(app)
        prefs(app).edit().putString(KEY_CHANNEL, next.word()).apply()
        submitCheck(
            app,
            callback = {},
            beforeCheck = {
                if (previous != activeChannel(app)) clearUpdates(app)
            },
        )
        return true
    }

    /**
     * Mirrors Developer settings: off, the stored Dev choice lies dormant and checks follow Stable;
     * on, the stored channel is followed again, checking at once when the active channel moves.
     */
    fun setDeveloper(context: Context, on: Boolean) {
        val app = context.applicationContext
        val previous = activeChannel(app)
        prefs(app).edit().putBoolean(KEY_DEVELOPER, on).apply()
        val next = activeChannel(app)
        if (previous != next) {
            submitCheck(
                app,
                callback = {},
                beforeCheck = { clearUpdates(app) },
            )
        }
    }

    /** Checks the picked channel now; the callback runs on the manager's thread. */
    fun checkNow(context: Context, callback: (UpdateResult) -> Unit) {
        submitCheck(context.applicationContext, callback)
    }

    private fun loadPending(context: Context) {
        val stored = prefs(context).getString(KEY_PENDING, null)
        if (stored.isNullOrBlank()) return
        if (File(updatesDir(context), UpdateRules.fileName(stored)).exists()) {
            pendingVersion = stored
        } else {
            prefs(context).edit().remove(KEY_PENDING).apply()
        }
    }

    private fun savePending(context: Context, version: String) {
        pendingVersion = version
        prefs(context).edit().putString(KEY_PENDING, version).apply()
    }

    private fun clearPending(context: Context, deleteFile: Boolean) {
        val version = pendingVersion
        pendingVersion = null
        prefs(context).edit().remove(KEY_PENDING).apply()
        if (deleteFile && version != null) {
            File(updatesDir(context), UpdateRules.fileName(version)).delete()
        }
    }

    /** Clears a pending build and every APK left in the updates folder, on the check thread. */
    private fun clearUpdates(context: Context) {
        clearPending(context, deleteFile = true)
        updatesDir(context).listFiles()?.forEach { it.delete() }
    }

    private fun scheduleAfter(delay: Long, context: Context) {
        synchronized(lock) {
            if (!started) return
            periodic?.cancel(false)
            periodic = executor?.schedule({ scheduledCheck(context) }, delay, TimeUnit.MILLISECONDS)
        }
    }

    private fun cancelScheduled() {
        synchronized(lock) {
            periodic?.cancel(false)
            periodic = null
        }
    }

    private fun scheduledCheck(context: Context) {
        val result = runCheck(context)
        if (result !is UpdateResult.Ready) scheduleAfter(EVERY_MS, context)
    }

    private fun submitCheck(
        context: Context,
        callback: (UpdateResult) -> Unit,
        beforeCheck: (() -> Unit)? = null,
    ) {
        start(context)
        executor?.execute {
            beforeCheck?.invoke()
            val result = runCheck(context)
            if (result !is UpdateResult.Ready) scheduleAfter(EVERY_MS, context)
            callback(result)
        }
    }

    private fun runCheck(context: Context): UpdateResult {
        val result = try {
            checkOnce(context)
        } catch (error: Exception) {
            val message = error.message?.takeIf { it.isNotBlank() } ?: "The update check failed."
            Log.w(TAG, "update check failed: $message", error)
            UpdateResult.Failed(message)
        }
        if (result is UpdateResult.Ready) {
            cancelScheduled()
            promptOnMain()
        }
        return result
    }

    private fun checkOnce(context: Context): UpdateResult {
        val body = readFeed(activeChannel(context).feed())
        val feed = UpdateRules.parseFeed(body) ?: throw IOException("the update feed is unreadable")
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        val currentVersion = info.versionName ?: ""
        val currentCode = PackageInfoCompat.getLongVersionCode(info)
        if (!UpdateRules.installs(currentVersion, currentCode, feed)) return UpdateResult.Current
        val dir = updatesDir(context)
        val file = File(dir, UpdateRules.fileName(feed.version))
        if (!(file.exists() && sha256(file) == feed.sha256)) download(feed, file, dir)
        dir.listFiles()?.forEach { if (it.name != file.name) it.delete() }
        savePending(context, feed.version)
        return UpdateResult.Ready(feed.version)
    }

    private fun openHttps(url: String): HttpsURLConnection {
        val connection = URL(url).openConnection() as? HttpsURLConnection
            ?: throw IOException("the update address isn't HTTPS")
        connection.connectTimeout = TIMEOUT_MS
        connection.readTimeout = TIMEOUT_MS
        connection.instanceFollowRedirects = true
        connection.setRequestProperty("User-Agent", "Gots")
        return connection
    }

    private fun readFeed(url: String): String {
        val connection = openHttps(url)
        try {
            val code = connection.responseCode
            if (code !in 200..299) throw IOException("the update feed answered HTTP $code")
            connection.inputStream.use { input ->
                val out = ByteArrayOutputStream()
                val buffer = ByteArray(BUFFER_SIZE)
                var total = 0
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    total += read
                    if (total > FEED_CAP) throw IOException("the update feed is too large")
                    out.write(buffer, 0, read)
                }
                return out.toByteArray().toString(Charsets.UTF_8)
            }
        } finally {
            connection.disconnect()
        }
    }

    private fun download(feed: UpdateFeed, file: File, dir: File) {
        val part = File(dir, "${file.name}.part")
        val digest = MessageDigest.getInstance("SHA-256")
        val connection = openHttps(feed.url)
        try {
            val code = connection.responseCode
            if (code !in 200..299) throw IOException("the update download answered HTTP $code")
            connection.inputStream.use { input ->
                FileOutputStream(part).use { output ->
                    val buffer = ByteArray(BUFFER_SIZE)
                    var total = 0L
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        total += read
                        if (total > APK_CAP) throw IOException("the update is larger than 600 MB")
                        digest.update(buffer, 0, read)
                        output.write(buffer, 0, read)
                    }
                }
            }
        } catch (error: Exception) {
            part.delete()
            throw error
        } finally {
            connection.disconnect()
        }
        if (hex(digest.digest()) != feed.sha256) {
            part.delete()
            throw IOException("the update didn't match its checksum")
        }
        if (file.exists() && !file.delete()) {
            part.delete()
            throw IOException("couldn't replace the old update")
        }
        if (!part.renameTo(file)) {
            part.delete()
            throw IOException("couldn't keep the downloaded update")
        }
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(BUFFER_SIZE)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
            }
        }
        return hex(digest.digest())
    }

    private fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it.toInt() and 0xff) }

    private fun promptOnMain() {
        Handler(Looper.getMainLooper()).post {
            val activity = activityRef?.get() ?: return@post
            if (!activity.isFinishing) showPrompt(activity)
        }
    }

    private fun showPrompt(activity: Activity) {
        val version = pendingVersion ?: return
        val file = File(updatesDir(activity), UpdateRules.fileName(version))
        if (!file.exists() || prompting) return
        prompting = true
        AlertDialog.Builder(activity)
            .setTitle("Update ready")
            .setMessage("Gots $version is ready.")
            .setPositiveButton("Install") { _, _ -> install(activity) }
            .setNegativeButton("Later", null)
            .setOnDismissListener { prompting = false }
            .show()
    }

    private fun install(activity: Activity) {
        val version = pendingVersion ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !activity.packageManager.canRequestPackageInstalls()
        ) {
            val intent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${activity.packageName}"),
            )
            launch(activity, intent)
            return
        }
        val file = File(updatesDir(activity), UpdateRules.fileName(version))
        if (!file.exists()) {
            clearPending(activity, deleteFile = false)
            return
        }
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        if (!launch(activity, installIntent)) return
        clearPending(activity, deleteFile = false)
    }

    /** Opens a system screen; a phone with no handler keeps the pending build instead of crashing. */
    private fun launch(activity: Activity, intent: Intent): Boolean =
        runCatching { activity.startActivity(intent) }
            .onFailure { Log.w(TAG, "couldn't open the installer", it) }
            .isSuccess
}
