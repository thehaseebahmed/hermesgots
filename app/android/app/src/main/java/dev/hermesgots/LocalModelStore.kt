package dev.hermesgots

import android.app.ActivityManager
import android.content.Context
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

/**
 * The phone's copy of the Fluid Speech Pro files: downloads them from the model repository into
 * app-private storage, checks each file's byte count and SHA-256 before it is kept, and answers
 * which models are downloaded or on their way. The APK carries no model weights.
 *
 * A file is fetched into `<name>.part` and resumed with an HTTP `Range` request when the connection
 * drops or the user starts the download again later; a lost network is retried with backoff while
 * the foreground download service is alive. A full part is verified by SHA-256 before it is renamed
 * to its real name.
 */
object LocalModelStore {
    private const val DIR = "local-stt"
    private const val VERIFIED = ".verified"

    private class Cancelled : Exception()

    private class Fatal(message: String) : Exception(message)

    // Kept by the folder a model lands in, so a Smart engine reads the same under `smart` and its own id.
    private val progress = ConcurrentHashMap<String, Int>()
    private val failures = ConcurrentHashMap<String, String>()
    private val locks = ConcurrentHashMap<String, Any>()
    private val cancelled = ConcurrentHashMap.newKeySet<String>()
    private val active = ConcurrentHashMap<String, HttpURLConnection>()
    private val workers = ConcurrentHashMap<String, Thread>()

    fun totalMemoryBytes(context: Context): Long {
        val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val info = ActivityManager.MemoryInfo()
        manager.getMemoryInfo(info)
        return info.totalMem
    }

    /** What this phone still has to give right now, which is what a model load has to land in. */
    fun availableMemoryBytes(context: Context): Long {
        val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val info = ActivityManager.MemoryInfo()
        manager.getMemoryInfo(info)
        return info.availMem
    }

    /**
     * Whether a model needing `needBytes` can load while the other on-device model stays in memory,
     * by the system's own reading of how much it has free right now (see [ModelRoom]).
     */
    fun roomBeside(context: Context, needBytes: Long): Boolean {
        val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val info = ActivityManager.MemoryInfo()
        manager.getMemoryInfo(info)
        return ModelRoom.fits(info.availMem, info.threshold, info.lowMemory, needBytes)
    }

    fun recommended(context: Context): String = LocalSttModels.recommendedId(totalMemoryBytes(context))

    /** The transcription model this phone has chosen and that is on disk; null until one is. */
    fun selected(context: Context): String? {
        val saved = BubbleConfig.localModel(context) ?: return null
        val model = LocalSttModels.model(saved) ?: return null
        if (model.kind != "speech") return null
        return if (isReady(context, model.id)) model.id else null
    }

    /** Chooses a transcription model only once it is downloaded; false leaves the choice unchanged. */
    fun setSelected(context: Context, id: String): Boolean {
        val model = LocalSttModels.model(id) ?: return false
        if (model.kind != "speech" || !isReady(context, id)) return false
        BubbleConfig.setLocalModel(context, id)
        return true
    }

    /** Whether local takes are tidied by the Smart model right now: flag on, chosen and on disk. */
    fun cleanup(context: Context): String = LocalSttModels.cleanupMode(
        BubbleConfig.smartCleanup(context),
        BubbleConfig.localCleanup(context),
        isReady(context, LocalSttModels.SMART_ID),
    )

    /** Turns Smart cleanup on or off; choosing Smart needs its flag on and its downloaded model. */
    fun setCleanup(context: Context, mode: String): Boolean {
        if (mode != "normal" && mode != "smart") return false
        if (mode == "smart" && !BubbleConfig.smartCleanup(context)) return false
        if (mode == "smart" && !isReady(context, LocalSttModels.SMART_ID)) return false
        BubbleConfig.setLocalCleanup(context, mode)
        return true
    }

    /** A model's catalogue row on this phone: Smart carries the file of the engine Developer picked. */
    fun model(context: Context, id: String): LocalSttModels.SttModel? =
        if (id == LocalSttModels.SMART_ID) {
            LocalSttModels.smartModel(BubbleConfig.smartEngine(context))
        } else {
            LocalSttModels.model(id)
        }

    fun dir(context: Context, id: String): File = File(File(context.filesDir, DIR), folder(context, id))

    private fun folder(context: Context, id: String): String = when (id) {
        LocalSttModels.SMART_ID -> BubbleConfig.smartEngine(context).folder
        else -> LocalSttModels.engineOf(id)?.folder ?: id
    }

    /**
     * Points Smart at another engine. A Smart download in flight is stopped first, since it was
     * fetching the other engine's file; its part stays behind and resumes if that engine comes back.
     * The engine left behind is released, since nothing would run it again until it is picked.
     */
    fun setSmartEngine(context: Context, id: String) {
        if (LocalSttModels.smartEngine(id).id == BubbleConfig.smartEngine(context).id) return
        cancelDownload(context, LocalSttModels.SMART_ID)
        BubbleConfig.setSmartEngine(context, id)
        // Off this thread: a take being tidied holds the engine until it is done.
        thread(name = "gots-smart-switch") {
            LocalSmartEngine.closeUnless(BubbleConfig.smartEngine(context).id)
        }
    }

    /** Where one Smart engine's file lives. */
    fun smartDir(context: Context, engine: LocalSttModels.SmartEngine): File =
        File(File(context.filesDir, DIR), engine.folder)

    /** Whether every file is present at its stated size and the set was fully verified. */
    fun isReady(context: Context, id: String): Boolean {
        val model = model(context, id) ?: return false
        return holds(dir(context, id), model)
    }

    private fun holds(folder: File, model: LocalSttModels.SttModel): Boolean =
        File(folder, VERIFIED).isFile &&
            model.files.all { File(folder, it.name).let { file -> file.isFile && file.length() == it.bytes } }

    fun status(context: Context, id: String): LocalSttModels.ModelStatus {
        val key = folder(context, id)
        return when {
            isReady(context, id) -> LocalSttModels.ModelStatus(id, "ready")
            failures[key] != null -> LocalSttModels.ModelStatus(id, "error", error = failures[key])
            progress.containsKey(key) -> LocalSttModels.ModelStatus(id, "downloading", progress[key])
            else -> LocalSttModels.ModelStatus(id, "missing")
        }
    }

    fun state(context: Context): LocalSttModels.ModelsState {
        val recommended = recommended(context)
        val selected = selected(context)
        return LocalSttModels.ModelsState(
            recommended = recommended,
            selected = selected,
            models = LocalSttModels.MODELS.map { status(context, it.id) },
            cleanup = cleanup(context),
            engines = LocalSttModels.SMART_ENGINES.map { engine ->
                status(context, LocalSttModels.engineModelId(engine)).copy(id = engine.id)
            },
        )
    }

    /** Deletes a model's files, stopping a download that is still in flight instead of waiting it out. */
    fun remove(context: Context, id: String) {
        if (LocalSttModels.model(id) == null) return
        val key = folder(context, id)
        cancelled.add(key)
        active[key]?.let { runCatching { it.disconnect() } }
        workers[key]?.interrupt()
        val lock = locks.computeIfAbsent(key) { Any() }
        synchronized(lock) {
            cancelled.remove(key)
            active.remove(key)
            progress.remove(key)
            failures.remove(key)
            File(File(context.filesDir, DIR), key).deleteRecursively()
            if (BubbleConfig.localModel(context) == id) BubbleConfig.clearLocalModel(context)
            // Only the engine Smart is on takes Smart cleanup with it.
            if (key == BubbleConfig.smartEngine(context).folder && BubbleConfig.localCleanup(context) == "smart") {
                BubbleConfig.setLocalCleanup(context, "normal")
            }
        }
    }

    /**
     * Stops a download from the notification's Cancel action. The `.part` files stay behind, so
     * pressing Download again resumes where it stopped instead of starting over.
     */
    fun cancelDownload(context: Context, id: String) {
        if (LocalSttModels.model(id) == null) return
        val key = folder(context, id)
        cancelled.add(key)
        active[key]?.let { runCatching { it.disconnect() } }
        workers[key]?.interrupt()
        progress.remove(key)
        failures.remove(key)
    }

    /**
     * Downloads and verifies every file of a model. Runs on the caller's thread (the foreground
     * download service's worker); a second call for the same model returns at once because the
     * first already holds the model's lock.
     */
    fun download(context: Context, id: String, onProgress: ((Int) -> Unit)? = null) {
        // Read once: Developer can put Smart on another engine while this one is still fetched.
        val model = model(context, id) ?: return
        val key = folder(context, id)
        val folder = File(File(context.filesDir, DIR), key)
        val lock = locks.computeIfAbsent(key) { Any() }
        synchronized(lock) {
            if (holds(folder, model)) return
            cancelled.remove(key)
            failures.remove(key)
            progress[key] = 0
            onProgress?.invoke(0)
            if (!folder.exists() && !folder.mkdirs()) {
                fail(key, "Couldn't create the model folder.")
                return
            }
            LocalSttModels.staleModelFiles(
                model,
                folder.list()?.filter { it != VERIFIED }.orEmpty(),
            ).forEach { File(folder, it).delete() }
            val total = LocalSttModels.totalBytes(model)
            var completed = 0L
            workers[key] = Thread.currentThread()
            try {
                try {
                    for (file in model.files) {
                        if (cancelled.contains(key)) throw Cancelled()
                        val target = File(folder, file.name)
                        if (valid(target, file)) {
                            completed += file.bytes
                            report(key, completed, total, onProgress)
                            continue
                        }
                        if (target.exists()) target.delete()
                        val part = File(folder, "${file.name}.part")
                        if (part.exists() && part.length() > file.bytes) part.delete()
                        if (part.isFile && part.length() == file.bytes) {
                            // A complete part left by an interrupted run: verify it before fetching more.
                        } else {
                            report(key, completed + part.length().coerceAtLeast(0), total, onProgress)
                            downloadFile(key, file, part, completed, total, onProgress)
                        }
                        if (cancelled.contains(key)) throw Cancelled()
                        if (!valid(part, file)) {
                            part.delete()
                            throw Fatal("${file.name} didn't match its checksum.")
                        }
                        if (!part.renameTo(target)) {
                            part.delete()
                            throw Fatal("Couldn't keep ${file.name}.")
                        }
                        completed += file.bytes
                        report(key, completed, total, onProgress)
                    }
                    if (cancelled.contains(key)) throw Cancelled()
                    File(folder, VERIFIED).writeText("${model.id}\n")
                    progress.remove(key)
                    onProgress?.invoke(100)
                } catch (_: Cancelled) {
                    progress.remove(key)
                } catch (error: Exception) {
                    progress.remove(key)
                    if (!cancelled.contains(key)) fail(key, error.message ?: "The download didn't finish.")
                }
            } finally {
                workers.remove(key, Thread.currentThread())
            }
        }
    }

    private fun downloadFile(
        key: String,
        file: LocalSttModels.SttFile,
        part: File,
        base: Long,
        total: Long,
        onProgress: ((Int) -> Unit)?,
    ) {
        var attempt = 0
        while (true) {
            if (cancelled.contains(key)) throw Cancelled()
            try {
                if (!part.isFile || part.length() != file.bytes) {
                    fetchInto(key, file, part, base, total, onProgress)
                }
                return
            } catch (error: Fatal) {
                throw error
            } catch (_: Cancelled) {
                throw Cancelled()
            } catch (error: IOException) {
                if (cancelled.contains(key)) throw Cancelled()
                // A dropped connection is expected on a phone: keep the part and try again,
                // resuming from its length once the network is back.
                val held = if (part.isFile) part.length() else 0L
                report(key, base + held, total, onProgress)
                attempt++
                val wait = minOf(30_000L, 1_500L * (1L shl minOf(attempt, 4)))
                try {
                    Thread.sleep(wait)
                } catch (_: InterruptedException) {
                    Thread.currentThread().interrupt()
                    throw Cancelled()
                }
            }
        }
    }

    private fun fetchInto(
        key: String,
        file: LocalSttModels.SttFile,
        part: File,
        base: Long,
        total: Long,
        onProgress: ((Int) -> Unit)?,
    ) {
        val existing = if (part.isFile) {
            if (part.length() > file.bytes) {
                part.delete()
                0L
            } else {
                part.length()
            }
        } else {
            0L
        }
        val connection = URL(LocalSttModels.url(file)).openConnection() as HttpURLConnection
        connection.connectTimeout = 30_000
        connection.readTimeout = 60_000
        connection.instanceFollowRedirects = true
        connection.setRequestProperty("User-Agent", "Gots-Android")
        if (existing > 0) connection.setRequestProperty("Range", "bytes=$existing-")
        active[key] = connection
        try {
            if (cancelled.contains(key)) throw Cancelled()
            val code = connection.responseCode
            val offset: Long
            val append: Boolean
            when {
                code == HttpURLConnection.HTTP_PARTIAL && existing > 0 -> {
                    val range = connection.getHeaderField("Content-Range").orEmpty()
                    if (!range.startsWith("bytes $existing-")) {
                        part.delete()
                        throw IOException("The model server resumed at the wrong byte.")
                    }
                    offset = existing
                    append = true
                }
                code == HttpURLConnection.HTTP_OK -> {
                    offset = 0
                    append = false
                }
                code == HttpURLConnection.HTTP_NOT_FOUND ||
                    code == HttpURLConnection.HTTP_FORBIDDEN ||
                    code == 416 && existing == file.bytes -> {
                    if (code == 416 && existing == file.bytes) return
                    throw Fatal("The model server answered $code.")
                }
                code == 416 -> {
                    // A stale partial the server cannot resume: drop it and fetch from the start.
                    part.delete()
                    report(key, base, total, onProgress)
                    throw IOException("Restarting the file after a range error.")
                }
                else -> throw Fatal("The model server answered $code.")
            }
            val buffer = ByteArray(64 * 1024)
            var written = offset
            var lastPercent = progress[key] ?: -1
            connection.inputStream.use { input ->
                FileOutputStream(part, append).use { output ->
                    while (true) {
                        if (cancelled.contains(key)) throw Cancelled()
                        val read = input.read(buffer)
                        if (read < 0) break
                        output.write(buffer, 0, read)
                        written += read
                        val percent = ((base + written) * 100 / total.coerceAtLeast(1)).toInt().coerceIn(0, 100)
                        if (percent != lastPercent) {
                            lastPercent = percent
                            progress[key] = percent
                            onProgress?.invoke(percent)
                        }
                    }
                }
            }
            if (written != file.bytes) {
                throw IOException("${file.name} was $written bytes, expected ${file.bytes}.")
            }
        } finally {
            active.remove(key, connection)
            runCatching { connection.disconnect() }
        }
    }

    private fun report(key: String, done: Long, total: Long, onProgress: ((Int) -> Unit)?) {
        val percent = if (total <= 0) 0 else ((done * 100) / total).toInt().coerceIn(0, 100)
        if (progress[key] != percent) {
            progress[key] = percent
            onProgress?.invoke(percent)
        }
    }

    private fun fail(key: String, message: String) {
        progress.remove(key)
        failures[key] = message
    }

    private fun valid(file: File, expected: LocalSttModels.SttFile): Boolean {
        if (!file.isFile || file.length() != expected.bytes) return false
        return sha256(file) == expected.sha256
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }
}
