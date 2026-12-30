package dev.hermesgots

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import android.os.Bundle
import android.util.SizeF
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
        val resized = binding.copy(sizeClass = nextSize)
        WidgetConfig.put(context, resized)
        // Any resize redraws: the picture is drawn for the cell itself, not only its size class. Until
        // it lands, the last one would stand in a box it wasn't drawn for, so the Gots mark does.
        val drawing = CanvasWidgetWorker.enqueueNow(context, appWidgetId, resized = true)
        val shape = WidgetFit.cells(context, appWidgetId, appWidgetManager).firstOrNull()
        val fits = shape == null || WidgetConfig.cellImageFile(context, appWidgetId, shape).isFile
        if (drawing && !fits && !binding.removed) showResizing(context, appWidgetId, appWidgetManager, resized)
        else renderWidget(context, appWidgetId, appWidgetManager, resized)
    }

    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        synchronized(LocalWidgetCache) { for (appWidgetId in appWidgetIds) {
            CanvasWidgetWorker.cancel(context, appWidgetId)
            WidgetConfig.deleteImage(context, appWidgetId)
            WidgetConfig.remove(context, appWidgetId)
        } }
    }

    companion object {
        private const val FALLBACK_EDGE_PX = 768

        /** The Gots mark alone, for a widget whose picture is being drawn again for a new shape. */
        private fun showResizing(
            context: Context,
            appWidgetId: Int,
            manager: AppWidgetManager,
            binding: WidgetConfig.Binding,
        ) {
            val views = RemoteViews(context.packageName, R.layout.canvas_widget_resizing)
            views.setContentDescription(android.R.id.background, binding.title)
            views.setOnClickPendingIntent(
                android.R.id.background,
                openCanvasIntent(context, appWidgetId, binding.canvasId, binding.botId),
            )
            manager.updateAppWidget(appWidgetId, views)
        }

        fun renderWidget(
            context: Context,
            appWidgetId: Int,
            manager: AppWidgetManager = AppWidgetManager.getInstance(context),
            binding: WidgetConfig.Binding? = WidgetConfig.get(context, appWidgetId),
        ) {
            sizedViews(context, appWidgetId, manager, binding)?.let {
                manager.updateAppWidget(appWidgetId, it)
                return
            }
            val views = RemoteViews(context.packageName, R.layout.canvas_widget)

            if (binding != null) {
                views.setOnClickPendingIntent(
                    android.R.id.background,
                    openCanvasIntent(context, appWidgetId, binding.canvasId, binding.botId),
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

        /**
         * Android 12+: one view per cell the launcher may show, each with the picture drawn for it,
         * so the launcher picks the right one on a turn or a resize without waiting for the app.
         * Null where there is one picture or fewer, and the single view stands.
         */
        private fun sizedViews(
            context: Context,
            appWidgetId: Int,
            manager: AppWidgetManager,
            binding: WidgetConfig.Binding?,
        ): RemoteViews? {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || binding == null || binding.removed) return null
            val cells = WidgetFit.cells(context, appWidgetId, manager)
                .filter { WidgetConfig.cellImageFile(context, appWidgetId, it).isFile }
            if (cells.size < 2) return null
            // RemoteViews keep every picture in memory together: share the budget between them.
            val screen = context.resources.displayMetrics
            val budget = (screen.widthPixels.toLong() * screen.heightPixels) / cells.size
            val mapped = LinkedHashMap<SizeF, RemoteViews>()
            for (cell in cells) {
                val fits = maxOf(cell.widthPx, cell.heightPx).toDouble() *
                    minOf(1.0, Math.sqrt(budget.toDouble() / maxOf(1L, cell.widthPx.toLong() * cell.heightPx)))
                val bitmap = decodeForWidget(
                    WidgetConfig.cellImageFile(context, appWidgetId, cell),
                    fits.toInt().coerceIn(256, WidgetFit.MAX_EDGE_PX),
                ) ?: return null
                val views = RemoteViews(context.packageName, R.layout.canvas_widget)
                views.setOnClickPendingIntent(
                    android.R.id.background,
                    openCanvasIntent(context, appWidgetId, binding.canvasId, binding.botId),
                )
                views.setImageViewBitmap(R.id.widget_image, bitmap)
                views.setContentDescription(R.id.widget_image, binding.title)
                views.setViewVisibility(R.id.widget_image, View.VISIBLE)
                views.setViewVisibility(R.id.widget_placeholder, View.GONE)
                mapped[SizeF(cell.widthDp.toFloat(), cell.heightDp.toFloat())] = views
            }
            return RemoteViews(mapped)
        }

        fun bindAndSchedule(
            context: Context,
            binding: WidgetConfig.Binding,
        ) {
            WidgetConfig.put(context, binding)
            renderWidget(context, binding.appWidgetId, binding = binding)
            CanvasWidgetWorker.schedulePeriodic(context, binding.appWidgetId, binding.refreshMinutes)
            CanvasWidgetWorker.enqueueNow(context, binding.appWidgetId)
        }

        // ADR 0233: gots://canvas?id=<id>&bot=<bot> opens the canvas on its own bot.
        private fun openCanvasIntent(
            context: Context,
            appWidgetId: Int,
            canvasId: String,
            botId: String,
        ): PendingIntent = PendingIntent.getActivity(
            context,
            appWidgetId,
            CanvasOpen.intent(context, canvasId, botId),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        // The picture is drawn at the cell's own pixels, so it is shown at them: only one bigger
        // than the cell (a cell that shrank) is decoded down.
        private fun maxEdgeFor(
            context: Context,
            manager: AppWidgetManager,
            appWidgetId: Int,
        ): Int {
            val cell = WidgetFit.of(context, appWidgetId, manager) ?: return FALLBACK_EDGE_PX
            return maxOf(cell.widthPx, cell.heightPx).coerceIn(256, WidgetFit.MAX_EDGE_PX)
        }

        private fun decodeForWidget(file: File, maxEdge: Int): Bitmap? = runCatching {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.absolutePath, bounds)
            val maxDim = maxOf(bounds.outWidth, bounds.outHeight)
            var sample = 1
            while (maxDim / (sample * 2) >= maxEdge) {
                sample *= 2
            }
            val opts = BitmapFactory.Options().apply { inSampleSize = sample }
            val decoded = BitmapFactory.decodeFile(file.absolutePath, opts) ?: return@runCatching null
            val edge = maxOf(decoded.width, decoded.height)
            if (edge <= maxEdge) return@runCatching decoded
            val ratio = maxEdge.toFloat() / edge
            Bitmap.createScaledBitmap(
                decoded,
                (decoded.width * ratio).toInt().coerceAtLeast(1),
                (decoded.height * ratio).toInt().coerceAtLeast(1),
                true,
            ).also { if (it !== decoded) decoded.recycle() }
        }.getOrNull()
    }
}
