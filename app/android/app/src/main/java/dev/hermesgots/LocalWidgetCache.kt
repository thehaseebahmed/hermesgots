package dev.hermesgots

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

/**
 * The last source each widget was drawn from, in app-private storage, so it can be drawn again with
 * its host away. It is bound to the credentials that fetched it: an old worker or the next bot cannot
 * read or overwrite another bot's data. The object is also the lock a widget's files change under.
 */
object LocalWidgetCache {
    private const val MAX_BYTES = 2L * 1024 * 1024

    private fun pageFile(context: Context, id: Int) = File(WidgetConfig.imageFile(context, id).parentFile, "$id.page.json")

    private fun fingerprint(binding: WidgetConfig.Binding): String = MessageDigest.getInstance("SHA-256")
        .digest("${binding.botId}\u0000${binding.botRoot}\u0000${binding.apiKey}\u0000${binding.canvasId}".toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it.toInt() and 0xff) }

    fun page(context: Context, binding: WidgetConfig.Binding): JSONObject? = runCatching {
        val kept = pageFile(context, binding.appWidgetId)
        if (!kept.isFile || kept.length() > MAX_BYTES) return null
        JSONObject(kept.readText()).takeIf { it.optString("identity") == fingerprint(binding) }?.optJSONObject("body")
    }.getOrNull()

    /** A source past the budget is not kept, and takes the older one with it rather than leave it to pass for new. */
    fun keepPage(context: Context, binding: WidgetConfig.Binding, body: JSONObject) {
        val target = pageFile(context, binding.appWidgetId)
        val bytes = JSONObject().put("identity", fingerprint(binding)).put("body", body).toString().toByteArray(Charsets.UTF_8)
        val part = File.createTempFile("widget-page-", ".json", target.parentFile)
        try {
            if (bytes.size > MAX_BYTES) target.delete()
            else { part.writeBytes(bytes); part.renameTo(target) }
        } finally {
            part.delete()
        }
    }

    /** The host no longer answers for this widget: its picture and its copy go. */
    @Synchronized fun clear(context: Context, binding: WidgetConfig.Binding) {
        if (current(context, binding) == null) return
        val updated = binding.withRemoved(true)
        WidgetConfig.deleteImage(context, binding.appWidgetId)
        WidgetConfig.put(context, updated)
        CanvasWidgetProvider.renderWidget(context, binding.appWidgetId, binding = updated)
    }

    /** Auth, resize and deletion may race with workers. Commit only to the same current binding. */
    internal fun current(context: Context, binding: WidgetConfig.Binding): WidgetConfig.Binding? {
        val now = WidgetConfig.get(context, binding.appWidgetId) ?: return null
        return now.takeIf {
            fingerprint(it) == fingerprint(binding) && it.sizeClass == binding.sizeClass && it.removed == binding.removed
        }
    }
}
