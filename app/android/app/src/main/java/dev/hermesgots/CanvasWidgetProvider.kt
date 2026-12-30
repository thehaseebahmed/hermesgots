package dev.hermesgots

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import java.io.File

class CanvasWidgetProvider : AppWidgetProvider() {

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == Intent.ACTION_CONFIGURATION_CHANGED) {
            val mode = CanvasWidgetWorker.currentMode(context)
            for (binding in WidgetConfig.all(context)) {
                if (binding.lastMode != mode) {
                    CanvasWidgetWorker.enqueueNow(context, binding.appWidgetId)
                }
            }
        }
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
    ) {
        for (appWidgetId in appWidgetIds) {
            val binding = WidgetConfig.get(context, appWidgetId) ?: continue
            CanvasWidgetWorker.enqueueNow(context, appWidgetId)
            CanvasWidgetWorker.schedulePeriodic(context, appWidgetId, binding.refreshMinutes)
        }
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle,
    ) {
        val binding = WidgetConfig.get(context, appWidgetId) ?: return
        val minW = newOptions.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0)
        val minH = newOptions.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0)
        val nextSize = WidgetRules.clampSizeClass(
            WidgetRules.sizeClassForDp(minW, minH),
            binding.supportedSizes,
        )
        if (nextSize != binding.sizeClass) {
            WidgetConfig.put(context, binding.copy(sizeClass = nextSize, lastEtag = null))
            CanvasWidgetWorker.enqueueNow(context, appWidgetId)
        }
    }

    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        for (appWidgetId in appWidgetIds) {
            CanvasWidgetWorker.cancel(context, appWidgetId)
            WidgetConfig.deleteImage(context, appWidgetId)
            WidgetConfig.remove(context, appWidgetId)
        }
    }

    companion object {
        private const val FALLBACK_EDGE_PX = 768

        fun renderWidget(
            context: Context,
            appWidgetId: Int,
            manager: AppWidgetManager = AppWidgetManager.getInstance(context),
            binding: WidgetConfig.Binding? = WidgetConfig.get(context, appWidgetId),
        ) {
            val views = RemoteViews(context.packageName, R.layout.canvas_widget)

            if (binding != null) {
                views.setOnClickPendingIntent(
                    android.R.id.background,
                    openCanvasIntent(context, appWidgetId, binding.canvasId),
                )
            }

            val file = WidgetConfig.imageFile(context, appWidgetId)
            val bitmap = if (binding != null && !binding.removed && file.exists()) {
                decodeForWidget(file, maxEdgeFor(context, manager, appWidgetId))
            } else {
                null
            }

            if (bitmap != null) {
                views.setImageViewBitmap(R.id.widget_image, bitmap)
                views.setContentDescription(
                    R.id.widget_image,
                    binding?.title ?: context.getString(R.string.canvas_widget_label),
                )
                views.setViewVisibility(R.id.widget_image, View.VISIBLE)
                views.setViewVisibility(R.id.widget_placeholder, View.GONE)
            } else {
                views.setViewVisibility(R.id.widget_image, View.GONE)
                views.setViewVisibility(R.id.widget_placeholder, View.VISIBLE)
                views.setTextViewText(
                    R.id.widget_title,
                    binding?.title ?: context.getString(R.string.canvas_widget_label),
                )
                views.setTextViewText(
                    R.id.widget_status,
                    if (binding?.removed == true) {
                        context.getString(R.string.canvas_widget_removed)
                    } else {
                        context.getString(R.string.canvas_widget_loading)
                    },
                )
            }

            manager.updateAppWidget(appWidgetId, views)
        }

        fun bindAndSchedule(
            context: Context,
            binding: WidgetConfig.Binding,
            fetchNow: Boolean = true,
        ) {
            WidgetConfig.put(context, binding)
            renderWidget(context, binding.appWidgetId, binding = binding)
            CanvasWidgetWorker.schedulePeriodic(context, binding.appWidgetId, binding.refreshMinutes)
            if (fetchNow) {
                CanvasWidgetWorker.enqueueNow(context, binding.appWidgetId)
            }
        }

        // ADR 0233: gots://canvas?id=<id> opens the canvas standalone.
        private fun openCanvasIntent(
            context: Context,
            appWidgetId: Int,
            canvasId: String,
        ): PendingIntent = PendingIntent.getActivity(
            context,
            appWidgetId,
            CanvasOpen.intent(context, canvasId),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        private fun maxEdgeFor(
            context: Context,
            manager: AppWidgetManager,
            appWidgetId: Int,
        ): Int {
            val opts = runCatching { manager.getAppWidgetOptions(appWidgetId) }.getOrNull()
            val maxDp = maxOf(
                opts?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0) ?: 0,
                opts?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0) ?: 0,
            )
            if (maxDp <= 0) return FALLBACK_EDGE_PX
            val density = context.resources.displayMetrics.density.coerceAtLeast(1f)
            return (maxDp * density).toInt().coerceIn(256, FALLBACK_EDGE_PX)
        }

        private fun decodeForWidget(file: File, maxEdge: Int): Bitmap? = runCatching {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.absolutePath, bounds)
            val maxDim = maxOf(bounds.outWidth, bounds.outHeight)
            var sample = 1
            while (maxDim / sample > maxEdge) {
                sample *= 2
            }
            val opts = BitmapFactory.Options().apply { inSampleSize = sample }
            BitmapFactory.decodeFile(file.absolutePath, opts)
        }.getOrNull()
    }
}
