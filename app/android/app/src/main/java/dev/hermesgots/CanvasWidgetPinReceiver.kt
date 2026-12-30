package dev.hermesgots

import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Receives Android's `requestPinAppWidget` success callback once the user confirms adding a Canvas
 * widget, binds the assigned `appWidgetId`, writes any pre-fetched preview PNG, and schedules
 * periodic refreshes.
 */
class CanvasWidgetPinReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val appWidgetId = intent.getIntExtra(
            AppWidgetManager.EXTRA_APPWIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID,
        )
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return

        val token = intent.getStringExtra(EXTRA_PIN_TOKEN)
        val pending = WidgetConfig.consumePendingPin(context, token) ?: return
        val spec = pending.spec

        val previewMode = pending.previewMode ?: CanvasWidgetWorker.currentMode(context)
        val bytes = PngBytes.of(pending.previewBase64)
        var wrotePreview = false
        if (bytes != null) {
            runCatching {
                WidgetConfig.ensureImageDir(context)
                WidgetConfig.imageFile(context, appWidgetId).writeBytes(bytes)
                wrotePreview = true
            }
        }

        val binding = WidgetConfig.Binding.from(
            spec = spec,
            appWidgetId = appWidgetId,
            lastMode = if (wrotePreview) previewMode else null,
        )
        CanvasWidgetProvider.bindAndSchedule(context, binding, fetchNow = !wrotePreview)
    }

    companion object {
        const val EXTRA_PIN_TOKEN = "dev.hermesgots.EXTRA_WIDGET_PIN_TOKEN"
    }
}
