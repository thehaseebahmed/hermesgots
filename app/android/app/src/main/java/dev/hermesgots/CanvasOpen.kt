package dev.hermesgots

import android.content.Context
import android.content.Intent
import android.net.Uri

/**
 * Builds the `gots://canvas?id=<id>` intent that opens a Canvas in standalone mode (ADR 0233).
 * Shared by `HomeShortcutPlugin` and `CanvasWidgetProvider` so the deep-link contract has one home.
 */
object CanvasOpen {
    fun intent(context: Context, id: String): Intent {
        val link = Uri.Builder()
            .scheme("gots")
            .authority("canvas")
            .appendQueryParameter("id", id)
            .build()
        return Intent(Intent.ACTION_VIEW, link, context, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
    }
}
