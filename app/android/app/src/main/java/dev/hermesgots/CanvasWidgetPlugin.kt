package dev.hermesgots

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Capacitor bridge for pinning live Canvas home-screen widgets and syncing bot credentials or
 * widget settings from the WebView into Android's `WidgetConfig` / `WorkManager` layer
 * (sibling to `HomeShortcutPlugin.kt`).
 */
@CapacitorPlugin(name = "CanvasWidget")
class CanvasWidgetPlugin : Plugin() {

    @PluginMethod
    fun pinWidget(call: PluginCall) {
        val canvasId = call.getString("canvasId")?.trim()
        val botRoot = call.getString("botRoot")?.trim()?.trimEnd('/')
        if (canvasId.isNullOrEmpty() || botRoot.isNullOrEmpty()) {
            call.reject("A widget needs a canvas and a bot host.")
            return
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.reject("This Android version doesn't support pinning home-screen widgets.")
            return
        }
        val appWidgetManager = AppWidgetManager.getInstance(context)
        if (!appWidgetManager.isRequestPinAppWidgetSupported) {
            call.reject("This launcher doesn't support pinning home-screen widgets.")
            return
        }

        val title = call.getString("title")?.trim()?.take(80)?.ifEmpty { WidgetRules.DEFAULT_TITLE }
            ?: WidgetRules.DEFAULT_TITLE
        val botId = call.getString("botId")?.trim().orEmpty()
        val apiKey = call.getString("apiKey").orEmpty()
        val rawSizes = call.getArray("sizes")?.toList<String>()
        val supportedSizes = WidgetRules.normalizeSizes(rawSizes)
        val size = WidgetRules.clampSizeClass(call.getString("size") ?: WidgetRules.DEFAULT_SIZE, supportedSizes)
        val refreshMinutes = WidgetRules.clampRefreshMinutes(
            call.getInt("refreshMinutes", WidgetRules.DEFAULT_REFRESH_MINUTES)
                ?: WidgetRules.DEFAULT_REFRESH_MINUTES,
        )

        val token = WidgetConfig.savePendingPin(
            context,
            WidgetConfig.PendingPin(
                spec = WidgetConfig.Spec(
                    canvasId = canvasId,
                    botId = botId,
                    title = title,
                    botRoot = botRoot,
                    apiKey = apiKey,
                    sizeClass = size,
                    supportedSizes = supportedSizes,
                    refreshMinutes = refreshMinutes,
                ),
                createdAt = System.currentTimeMillis(),
            ),
        )

        val callbackIntent = Intent(context, CanvasWidgetPinReceiver::class.java).apply {
            putExtra(CanvasWidgetPinReceiver.EXTRA_PIN_TOKEN, token)
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        val successCallback = PendingIntent.getBroadcast(
            context,
            token.hashCode(),
            callbackIntent,
            flags,
        )

        val provider = ComponentName(context, CanvasWidgetProvider::class.java)
        val requested = appWidgetManager.requestPinAppWidget(provider, null, successCallback)
        if (!requested) {
            WidgetConfig.consumePendingPin(context, token)
            call.reject("This launcher doesn't support pinning home-screen widgets.")
            return
        }
        call.resolve()
    }

    @PluginMethod
    fun syncBotCredentials(call: PluginCall) {
        val botId = call.getString("botId")?.trim().orEmpty()
        val botRoot = call.getString("botRoot")?.trim().orEmpty()
        val apiKey = call.getString("apiKey").orEmpty()
        val updated = WidgetConfig.updateBotCredentials(context, botId, botRoot, apiKey)
        for (appWidgetId in updated) {
            CanvasWidgetProvider.renderWidget(context,appWidgetId)
            CanvasWidgetWorker.enqueueNow(context, appWidgetId)
        }
        call.resolve(JSObject().put("updated", updated.size))
    }

    @PluginMethod
    fun syncCanvasWidget(call: PluginCall) {
        val canvasId = call.getString("canvasId")?.trim().orEmpty()
        if (canvasId.isEmpty()) {
            call.resolve(JSObject().put("updated", 0))
            return
        }
        val title = call.getString("title")
        val refreshMinutes = if (call.hasOption("refreshMinutes")) {
            call.getInt("refreshMinutes")
        } else {
            null
        }
        val refreshNow=call.getBoolean("refreshNow",false)==true
        val updated = WidgetConfig.updateCanvasMeta(context, canvasId, title, refreshMinutes)
        for (binding in updated) {
            CanvasWidgetWorker.schedulePeriodic(context, binding.appWidgetId, binding.refreshMinutes)
            CanvasWidgetProvider.renderWidget(context, binding.appWidgetId, binding = binding)
            if(refreshNow) CanvasWidgetWorker.enqueueNow(context,binding.appWidgetId)
        }
        call.resolve(JSObject().put("updated", updated.size))
    }

    @PluginMethod
    fun syncCatalog(call: PluginCall) {
        val botId = call.getString("botId")?.trim().orEmpty()
        val botRoot = call.getString("botRoot")?.trim()?.trimEnd('/').orEmpty()
        if (botId.isEmpty() || botRoot.isEmpty()) {
            call.resolve(JSObject().put("count", 0))
            return
        }
        val botName = call.getString("botName")?.trim()?.take(80).orEmpty()
        val apiKey = call.getString("apiKey").orEmpty()
        val rawList = call.getArray("canvases")
        val entries = buildList {
            if (rawList != null) {
                for (index in 0 until rawList.length()) {
                    val row = rawList.optJSONObject(index) ?: continue
                    val spec = WidgetConfig.parseSpec(
                        row,
                        defaultBotId = botId,
                        defaultBotRoot = botRoot,
                        defaultApiKey = apiKey,
                    ) ?: continue
                    add(WidgetConfig.entryOf(spec, botName, row))
                }
            }
        }
        WidgetConfig.replaceBotCatalog(context, botId, entries)
        val known=call.getArray("knownWidgetIds")
        if(known!=null){
            val ids=(0 until known.length()).map{known.optString(it)}.toSet()
            synchronized(LocalWidgetCache){for(binding in WidgetConfig.all(context).filter { it.botId==botId && it.canvasId !in ids }){
                WidgetConfig.deleteImage(context,binding.appWidgetId)
                val updated=binding.withRemoved(true)
                WidgetConfig.put(context,updated)
                CanvasWidgetProvider.renderWidget(context,binding.appWidgetId,binding=updated)
            }}
        }
        call.resolve(JSObject().put("count", entries.size))
    }

    @PluginMethod
    fun syncTheme(call: PluginCall) {
        val changed = WidgetConfig.saveTheme(context, call.getObject("light"), call.getObject("dark"))
        if (changed) {
            for (binding in WidgetConfig.all(context).filter { !it.removed }) {
                CanvasWidgetWorker.enqueueNow(context, binding.appWidgetId)
            }
        }
        call.resolve(JSObject().put("changed", changed))
    }

    @PluginMethod
    fun removeBotCatalog(call: PluginCall) {
        val botId = call.getString("botId")?.trim().orEmpty()
        WidgetConfig.removeBotCatalog(context, botId)
        synchronized(LocalWidgetCache){for (binding in WidgetConfig.all(context).filter { it.botId == botId }) {
            CanvasWidgetWorker.cancel(context, binding.appWidgetId)
            WidgetConfig.deleteImage(context, binding.appWidgetId)
            val updated = binding.withRemoved(true).copy(apiKey = "")
            WidgetConfig.put(context, updated)
            CanvasWidgetProvider.renderWidget(context, binding.appWidgetId, binding = updated)
        }}
        call.resolve()
    }
}
