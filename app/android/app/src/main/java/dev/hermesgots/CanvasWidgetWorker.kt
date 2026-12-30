package dev.hermesgots

import android.content.Context
import android.content.res.Configuration
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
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
import java.util.concurrent.TimeUnit

/**
 * Refreshes one pinned Canvas home-screen widget off the main thread, with the app closed too: the
 * phone reads its source from the host and draws it (`PhoneWidgetRefresh`, ADR 0317).
 */
class CanvasWidgetWorker(
    context: Context,
    params: WorkerParameters,
) : Worker(context, params) {

    override fun doWork(): Result {
        val appWidgetId = inputData.getInt(KEY_WIDGET_ID, -1)
        if (appWidgetId < 0) return Result.success()
        val binding = WidgetConfig.get(applicationContext, appWidgetId) ?: return Result.success()
        val offline = inputData.getBoolean(KEY_OFFLINE, false)
        if (offline && (connected(applicationContext) || binding.removed)) return Result.success()

        val outcome = runCatching { PhoneWidgetRefresh(applicationContext, binding, offline).run() }
            .getOrElse { PhoneWidgetRefresh.Outcome(it.javaClass.simpleName, Result.retry(), kept = true) }
        Log.i("GotsWidget", (if (outcome.kept) "kept: " else "") + outcome.said)
        // Nothing new was drawn, so a widget a resize left on its placeholder gets its picture back.
        // One Android stopped has a newer refresh behind it, or is run again.
        if (outcome.kept && !isStopped) CanvasWidgetProvider.renderWidget(applicationContext, appWidgetId)
        // A few tries, then the widget's own clock: a page that can't be drawn isn't worth the battery.
        return if (outcome.result == Result.retry() && runAttemptCount >= 3) Result.failure() else outcome.result
    }

    companion object {
        private const val KEY_WIDGET_ID = "appWidgetId"
        private const val KEY_OFFLINE = "localOnly"
        /** A resize is told step by step while the finger still drags: the last step is the one drawn. */
        private const val RESIZE_SETTLES_MS = 400L

        private fun periodicName(appWidgetId: Int) = "canvas-widget-$appWidgetId"
        private fun immediateName(appWidgetId: Int) = "canvas-widget-now-$appWidgetId"
        private fun offlineName(appWidgetId: Int) = "canvas-widget-local-now-$appWidgetId"
        /** The offline clock the block layout had, which an app from before ADR 0317 left scheduled. */
        private fun layoutName(appWidgetId: Int) = "canvas-widget-local-$appWidgetId"

        private fun connected(context: Context): Boolean {
            val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
            return manager.getNetworkCapabilities(manager.activeNetwork)
                ?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
        }

        fun currentMode(context: Context): String {
            val night = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
            return if (night == Configuration.UI_MODE_NIGHT_YES) "dark" else "light"
        }

        private fun connectedConstraints(): Constraints =
            Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

        private fun inputFor(appWidgetId: Int, offline: Boolean = false): Data =
            Data.Builder().putInt(KEY_WIDGET_ID, appWidgetId).putBoolean(KEY_OFFLINE, offline).build()

        fun schedulePeriodic(context: Context, appWidgetId: Int, refreshMinutes: Int) {
            val manager = WorkManager.getInstance(context)
            manager.cancelUniqueWork(layoutName(appWidgetId))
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

        /** Answers whether anything can draw it now: with no network and no copy kept here, nothing does. */
        fun enqueueNow(context: Context, appWidgetId: Int, resized: Boolean = false): Boolean {
            val delay = if (resized) RESIZE_SETTLES_MS else 0L
            val manager = WorkManager.getInstance(context)
            manager.enqueueUniqueWork(
                immediateName(appWidgetId),
                ExistingWorkPolicy.REPLACE,
                OneTimeWorkRequestBuilder<CanvasWidgetWorker>()
                    .setConstraints(connectedConstraints())
                    .setInitialDelay(delay, TimeUnit.MILLISECONDS)
                    .setInputData(inputFor(appWidgetId))
                    .build(),
            )
            // Without a network that waits, so the copy kept here is drawn meanwhile.
            if (connected(context)) return true
            val binding = WidgetConfig.get(context, appWidgetId) ?: return false
            if (LocalWidgetCache.page(context, binding) == null) return false
            manager.enqueueUniqueWork(
                offlineName(appWidgetId),
                ExistingWorkPolicy.REPLACE,
                OneTimeWorkRequestBuilder<CanvasWidgetWorker>()
                    .setInitialDelay(delay, TimeUnit.MILLISECONDS)
                    .setInputData(inputFor(appWidgetId, offline = true))
                    .build(),
            )
            return true
        }

        fun cancel(context: Context, appWidgetId: Int) {
            val manager = WorkManager.getInstance(context)
            manager.cancelUniqueWork(periodicName(appWidgetId))
            manager.cancelUniqueWork(immediateName(appWidgetId))
            manager.cancelUniqueWork(offlineName(appWidgetId))
            manager.cancelUniqueWork(layoutName(appWidgetId))
        }
    }
}
