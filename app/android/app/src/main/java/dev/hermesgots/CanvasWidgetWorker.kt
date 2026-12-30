package dev.hermesgots

import android.content.Context
import android.content.res.Configuration
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

/**
 * Fetches a host-rendered PNG (`GET canvases/{id}/widget/render?size=...&mode=...`) for one pinned
 * Canvas home-screen widget, caches it in app-private storage, and updates `RemoteViews` off the
 * main thread.
 */
class CanvasWidgetWorker(
    context: Context,
    params: WorkerParameters,
) : Worker(context, params) {

    override fun doWork(): Result {
        val appWidgetId = inputData.getInt(KEY_WIDGET_ID, -1)
        if (appWidgetId < 0) return Result.success()

        val binding = WidgetConfig.get(applicationContext, appWidgetId) ?: return Result.success()
        val mode = currentMode(applicationContext)
        val size = WidgetRules.clampSizeClass(binding.sizeClass, binding.supportedSizes)
        val targetFile = WidgetConfig.imageFile(applicationContext, appWidgetId)

        val encodedId = URLEncoder.encode(binding.canvasId, "UTF-8").replace("+", "%20")
        val endpoint = "${binding.botRoot}/canvases/$encodedId/widget/render?size=$size&mode=$mode"

        val connection = try {
            (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = CONNECT_MS
                readTimeout = READ_MS
                useCaches = false
                setRequestProperty("Accept", "image/png")
                if (binding.apiKey.isNotBlank()) {
                    setRequestProperty("Authorization", "Bearer ${binding.apiKey}")
                }
                if (!binding.removed &&
                    !binding.lastEtag.isNullOrBlank() &&
                    binding.lastMode == mode &&
                    targetFile.exists()
                ) {
                    setRequestProperty("If-None-Match", binding.lastEtag)
                }
            }
        } catch (_: Exception) {
            return Result.retry()
        }

        return try {
            when (val code = connection.responseCode) {
                HttpURLConnection.HTTP_OK -> {
                    val contentLength = connection.contentLengthLong
                    if (contentLength > MAX_PNG_BYTES) return Result.failure()
                    if (!streamToFile(connection, targetFile)) return Result.failure()
                    val etag = connection.getHeaderField("ETag")?.trim()?.takeIf { it.isNotEmpty() }
                    val updated = binding.withRemoved(false).copy(
                        sizeClass = size,
                        lastEtag = etag,
                        lastMode = mode,
                    )
                    WidgetConfig.put(applicationContext, updated)
                    CanvasWidgetProvider.renderWidget(applicationContext, appWidgetId, binding = updated)
                    Result.success()
                }
                HttpURLConnection.HTTP_NOT_MODIFIED -> Result.success()
                HttpURLConnection.HTTP_NOT_FOUND -> {
                    // Keep periodic polling alive so a transient 404 (mid-deploy or restored canvas)
                    // recovers automatically; only AppWidgetProvider.onDeleted cancels WorkManager.
                    val marked = binding.withRemoved(true)
                    WidgetConfig.put(applicationContext, marked)
                    WidgetConfig.deleteImage(applicationContext, appWidgetId)
                    CanvasWidgetProvider.renderWidget(applicationContext, appWidgetId, binding = marked)
                    Result.success()
                }
                HttpURLConnection.HTTP_UNAUTHORIZED, HttpURLConnection.HTTP_FORBIDDEN -> Result.failure()
                else -> if (code >= 500 || code == 429) Result.retry() else Result.failure()
            }
        } catch (_: IOException) {
            Result.retry()
        } finally {
            runCatching { connection.disconnect() }
        }
    }

    private fun streamToFile(connection: HttpURLConnection, target: File): Boolean {
        WidgetConfig.ensureImageDir(applicationContext)
        val tmp = File(target.parentFile, "${target.name}.tmp")
        var total = 0L
        try {
            connection.inputStream.use { input ->
                FileOutputStream(tmp).use { output ->
                    val buffer = ByteArray(8 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read <= 0) break
                        total += read
                        if (total > MAX_PNG_BYTES) {
                            runCatching { tmp.delete() }
                            return false
                        }
                        output.write(buffer, 0, read)
                    }
                }
            }
            if (total <= 0L) {
                runCatching { tmp.delete() }
                return false
            }
            if (!tmp.renameTo(target)) {
                tmp.copyTo(target, overwrite = true)
                runCatching { tmp.delete() }
            }
            return true
        } catch (error: IOException) {
            runCatching { tmp.delete() }
            throw error
        }
    }

    companion object {
        private const val KEY_WIDGET_ID = "appWidgetId"
        private const val CONNECT_MS = 15_000
        private const val READ_MS = 45_000
        private const val MAX_PNG_BYTES = 2L * 1024L * 1024L

        private fun periodicName(appWidgetId: Int) = "canvas-widget-$appWidgetId"
        private fun immediateName(appWidgetId: Int) = "canvas-widget-now-$appWidgetId"

        fun currentMode(context: Context): String {
            val night = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
            return if (night == Configuration.UI_MODE_NIGHT_YES) "dark" else "light"
        }

        private fun connectedConstraints(): Constraints =
            Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

        private fun inputFor(appWidgetId: Int): Data =
            Data.Builder().putInt(KEY_WIDGET_ID, appWidgetId).build()

        fun schedulePeriodic(context: Context, appWidgetId: Int, refreshMinutes: Int) {
            val manager = WorkManager.getInstance(context)
            val clamped = WidgetRules.clampRefreshMinutes(refreshMinutes)
            if (clamped <= 0) {
                manager.cancelUniqueWork(periodicName(appWidgetId))
                return
            }
            val request = PeriodicWorkRequestBuilder<CanvasWidgetWorker>(
                clamped.toLong(),
                TimeUnit.MINUTES,
            )
                .setConstraints(connectedConstraints())
                .setInputData(inputFor(appWidgetId))
                .build()
            manager.enqueueUniquePeriodicWork(
                periodicName(appWidgetId),
                ExistingPeriodicWorkPolicy.UPDATE,
                request,
            )
        }

        fun enqueueNow(context: Context, appWidgetId: Int) {
            val request = OneTimeWorkRequestBuilder<CanvasWidgetWorker>()
                .setConstraints(connectedConstraints())
                .setInputData(inputFor(appWidgetId))
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                immediateName(appWidgetId),
                ExistingWorkPolicy.REPLACE,
                request,
            )
        }

        fun cancel(context: Context, appWidgetId: Int) {
            val manager = WorkManager.getInstance(context)
            manager.cancelUniqueWork(periodicName(appWidgetId))
            manager.cancelUniqueWork(immediateName(appWidgetId))
        }
    }
}
