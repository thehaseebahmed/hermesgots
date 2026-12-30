package dev.hermesgots

import android.content.Context
import android.content.Intent
import android.net.Uri

/**
 * Builds the `gots://canvas?id=<id>&bot=<bot>` intent that opens a Canvas in standalone mode (ADR
 * 0233). The bot rides along where it is known, so the app opens the canvas on its own bot without
 * having read its list on this device. Shared by `HomeShortcutPlugin` and `CanvasWidgetProvider` so
 * the deep-link contract has one home.
 */
object CanvasOpen {
    fun intent(context: Context, id: String, botId: String? = null): Intent {
        val link = Uri.Builder()
            .scheme("gots")
            .authority("canvas")
            .appendQueryParameter("id", id)
            .apply { if (!botId.isNullOrBlank()) appendQueryParameter("bot", botId) }
            .build()
        return Intent(Intent.ACTION_VIEW, link, context, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
    }
}
