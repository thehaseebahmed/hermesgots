package dev.hermesgots

import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Receives Android's `requestPinAppWidget` success callback once the user confirms adding a Canvas
 * widget, binds the assigned `appWidgetId`, draws it and schedules its refreshes.
 */
class CanvasWidgetPinReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val appWidgetId = intent.getIntExtra(
            AppWidgetManager.EXTRA_APPWIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID,
        )
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return
        val pending = WidgetConfig.consumePendingPin(context, intent.getStringExtra(EXTRA_PIN_TOKEN)) ?: return
        CanvasWidgetProvider.bindAndSchedule(context, WidgetConfig.Binding.from(pending.spec, appWidgetId))
    }

    companion object {
        const val EXTRA_PIN_TOKEN = "dev.hermesgots.EXTRA_WIDGET_PIN_TOKEN"
    }
}
