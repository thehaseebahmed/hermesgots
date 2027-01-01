package dev.hermesgots

import android.os.Handler
import android.os.Looper
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * The page's side of the app's updates: the channel in Settings, a check now and the version it
 * found. The checks, download and installer dialog are `UpdateManager`'s.
 */
@CapacitorPlugin(name = "Updates")
class UpdatePlugin : Plugin() {

    @PluginMethod
    fun channel(call: PluginCall) {
        call.resolve(JSObject().put("channel", UpdateManager.channel(context).word()))
    }

    @PluginMethod
    fun setChannel(call: PluginCall) {
        val word = call.getString("channel").orEmpty()
        if (!UpdateManager.setChannel(context, word)) {
            call.reject("no such channel")
            return
        }
        call.resolve()
    }

    @PluginMethod
    fun setDeveloper(call: PluginCall) {
        UpdateManager.setDeveloper(context, call.getBoolean("on") ?: false)
        call.resolve()
    }

    @PluginMethod
    fun checkForUpdate(call: PluginCall) {
        UpdateManager.checkNow(context) { result ->
            Handler(Looper.getMainLooper()).post {
                when (result) {
                    UpdateResult.Current -> call.resolve(JSObject())
                    is UpdateResult.Ready -> call.resolve(JSObject().put("version", result.version))
                    is UpdateResult.Failed -> call.reject(result.message)
                }
            }
        }
    }
}
