package dev.hermesgots

import android.content.Context
import android.graphics.Bitmap
import androidx.work.ListenableWorker.Result
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * One refresh of a pinned widget (ADR 0317): its source is read from the host, or from the copy kept
 * here while the host is away, and drawn by the phone for each of the launcher's cells. A refresh that
 * can't be drawn keeps the last picture that was.
 */
class PhoneWidgetRefresh(
    private val context: Context,
    private val binding: WidgetConfig.Binding,
    private val offline: Boolean,
) {
    /** What came of it, in words for the log, and what WorkManager is told. [kept]: the last picture still stands. */
    class Outcome(val said: String, val result: Result, val kept: Boolean)

    private val root = "${binding.botRoot}/canvases/${URLEncoder.encode(binding.canvasId, "UTF-8").replace("+", "%20")}"
    private val mode = CanvasWidgetWorker.currentMode(context)
    private val size = WidgetRules.clampSizeClass(binding.sizeClass, binding.supportedSizes)

    private fun kept(why: String, result: Result) = Outcome(why, result, kept = true)

    fun run(): Outcome {
        val cells = cells()
        val copy = if (binding.removed) null else LocalWidgetCache.page(context, binding)
        if (offline) return if (copy == null) kept("offline", Result.success()) else draw(copy, cells, fresh = false)

        val connection = try {
            // A plugin from before ADR 0317 cuts some widgets' documents down unless it is asked for them whole.
            open("$root/widget/source?data=whole", "GET")
        } catch (_: Exception) {
            return kept("the host's address can't be read", Result.failure())
        }
        try {
            val code = connection.responseCode
            if (code == HttpURLConnection.HTTP_OK) {
                val body = runCatching { JSONObject(read(connection.inputStream)).optJSONObject("widget") }.getOrNull()
                    ?: return kept("the source couldn't be read", Result.retry())
                return draw(body, cells, fresh = true)
            }
            val ours = runCatching { JSONObject(read(connection.errorStream)).has("error") }.getOrDefault(false)
            return when {
                code == 401 || code == 403 -> {
                    LocalWidgetCache.clear(context, binding)
                    Outcome("removed: the host refused the key", Result.failure(), kept = false)
                }
                code == 404 && ours -> {
                    // Success keeps the clock running, so a widget made again comes back.
                    LocalWidgetCache.clear(context, binding)
                    Outcome("removed: no such widget on the host", Result.success(), kept = false)
                }
                code == 404 -> kept("the Gots plugin on the host is too old", Result.failure())
                code >= 500 || code == 429 -> kept("the host answered $code", Result.retry())
                else -> kept("the host answered $code", Result.failure())
            }
        } catch (_: IOException) {
            // Without its host a widget keeps the picture it has. One with none for the shape it now
            // has is drawn from its copy, and the host is tried again later all the same.
            if (copy != null && !WidgetConfig.cellImageFile(context, binding.appWidgetId, cells.first()).isFile) {
                val drawn = draw(copy, cells, fresh = false)
                return Outcome("the host can't be reached; ${drawn.said}", Result.retry(), drawn.kept)
            }
            return kept("the host can't be reached", Result.retry())
        } finally {
            connection.disconnect()
        }
    }

    private fun cells() = WidgetFit.cells(context, binding.appWidgetId)
        .ifEmpty { listOf(WidgetFit.ofSizeClass(size, context.resources.displayMetrics.density)) }

    private fun draw(source: JSONObject, cells: List<WidgetFit.Cell>, fresh: Boolean): Outcome {
        val tokens = WidgetConfig.theme(context, mode)
        for ((index, cell) in cells.withIndex()) {
            // A resize while this drew: the refresh it asked for draws the shape the widget has now.
            if (cells() != cells) return Outcome("dropped: the widget was resized", Result.success(), kept = false)
            val drawing = LocalWidgetWeb.draw(context, binding.canvasId, source, size, mode, tokens, cell) { shape, args ->
                if (fresh) call(shape, args) else throw IOException("offline")
            }
            val bitmap = drawing.bitmap
            try {
                val hasPicture = WidgetConfig.imageFile(context, binding.appWidgetId).isFile
                if (bitmap == null) return kept(drawing.error ?: "nothing was drawn", Result.retry())
                if (drawing.missed && hasPicture)
                    return kept("a read never reached the host", if (fresh) Result.retry() else Result.success())
                if (!keep(bitmap, source.takeIf { fresh && index == 0 }, cell, cells, first = index == 0))
                    return Outcome("dropped: the widget changed meanwhile", Result.success(), kept = false)
            } finally {
                bitmap?.recycle()
            }
        }
        return Outcome(if (fresh) "drawn" else "drawn from the copy kept here", Result.success(), kept = false)
    }

    /** Files one cell's picture and shows it, only while the widget is still the one it was drawn for. */
    private fun keep(bitmap: Bitmap, source: JSONObject?, cell: WidgetFit.Cell, cells: List<WidgetFit.Cell>, first: Boolean): Boolean {
        val folder = WidgetConfig.ensureImageDir(context)
        val part = File.createTempFile("widget-${binding.appWidgetId}-", ".png", folder)
        try {
            FileOutputStream(part).use { if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) throw IllegalStateException("no space") }
            return synchronized(LocalWidgetCache) {
                val now = LocalWidgetCache.current(context, binding) ?: return@synchronized false
                if (cells() != cells) return@synchronized false
                val main = WidgetConfig.imageFile(context, binding.appWidgetId)
                val own = WidgetConfig.cellImageFile(context, binding.appWidgetId, cell)
                if (first) {
                    WidgetConfig.pruneCellImages(context, binding.appWidgetId, cells)
                    part.copyTo(main, overwrite = true)
                    if (source != null) LocalWidgetCache.keepPage(context, binding, source)
                }
                if (!part.renameTo(own)) return@synchronized false
                val updated = now.withRemoved(false).copy(lastMode = mode, sizeClass = size)
                WidgetConfig.put(context, updated)
                CanvasWidgetProvider.renderWidget(context, binding.appWidgetId, binding = updated)
                true
            }
        } finally {
            part.delete()
        }
    }

    /** A read the widget's page made. The host's own rules answer it: a tool only where the reader allowed it. */
    private fun call(shape: String, args: JSONObject): JSONObject {
        val connection = open("$root/call", "POST")
        try {
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json")
            connection.outputStream.use {
                it.write(JSONObject().put("shape", shape).put("args", args).toString().toByteArray(Charsets.UTF_8))
            }
            val ok = connection.responseCode == HttpURLConnection.HTTP_OK
            val body = runCatching { JSONObject(read(if (ok) connection.inputStream else connection.errorStream)) }
                .getOrElse { if (it is IOException) throw it else JSONObject() }
            if (ok) return JSONObject().put("ok", true).put("value", body.opt("result") ?: JSONObject.NULL)
            val error = body.optJSONObject("error")
            return JSONObject().put("ok", false)
                .put("error", error?.optString("message").orEmpty().ifEmpty { "The host refused." })
                .apply { error?.optString("code")?.takeIf { it.isNotEmpty() }?.let { put("code", it) } }
        } finally {
            connection.disconnect()
        }
    }

    private fun open(url: String, method: String) = (URL(url).openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = false
        requestMethod = method
        connectTimeout = 10_000
        readTimeout = 15_000
        useCaches = false
        setRequestProperty("Accept", "application/json")
        if (binding.apiKey.isNotBlank()) setRequestProperty("Authorization", "Bearer ${binding.apiKey}")
    }

    private fun read(input: InputStream?): String {
        val bytes = ByteArrayOutputStream()
        input?.use {
            val buffer = ByteArray(8192)
            while (true) {
                val n = it.read(buffer)
                if (n < 0) break
                if (bytes.size() + n > MAX_BYTES) throw IllegalStateException("too large")
                bytes.write(buffer, 0, n)
            }
        }
        return bytes.toString("UTF-8")
    }

    private companion object {
        const val MAX_BYTES = 8 * 1024 * 1024
    }
}
