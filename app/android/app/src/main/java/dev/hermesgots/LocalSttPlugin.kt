package dev.hermesgots

import android.content.ComponentCallbacks2
import android.content.res.Configuration
import android.os.Handler
import android.os.Looper
import android.util.Base64
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject

/**
 * The page's side of on-device transcription: whether each model is downloaded, the writes that
 * download, delete or choose one, and the one call the composer's mic makes to turn its recorded WAV
 * into words. A download runs in a foreground service with an ongoing notification, progress and Cancel.
 */
@CapacitorPlugin(name = "LocalStt")
class LocalSttPlugin : Plugin() {
    private val trim = object : ComponentCallbacks2 {
        override fun onTrimMemory(level: Int) = LocalSttEngine.onTrim(level)

        override fun onConfigurationChanged(newConfig: Configuration) = Unit

        @Deprecated("Deprecated in Java")
        override fun onLowMemory() = LocalSttEngine.onTrim(ComponentCallbacks2.TRIM_MEMORY_COMPLETE)
    }

    override fun load() {
        context.applicationContext.registerComponentCallbacks(trim)
    }

    @PluginMethod
    fun state(call: PluginCall) {
        call.resolve(stateObject())
    }

    @PluginMethod
    fun download(call: PluginCall) {
        val id = call.getString("model").orEmpty()
        if (LocalSttModels.model(id) == null) {
            call.reject("Unknown model.")
            return
        }
        if (LocalModelDownloadService.isBusy() ||
            LocalModelStore.state(context).models.any { it.phase == "downloading" }
        ) {
            call.reject("A model download is already running.")
            return
        }
        LocalModelDownloadService.start(context, id)
        // The page polls `state` for progress; the download answers in the notification.
        call.resolve()
    }

    @PluginMethod
    fun remove(call: PluginCall) {
        val id = call.getString("model").orEmpty()
        if (LocalSttModels.model(id) == null) {
            call.reject("Unknown model.")
            return
        }
        LocalModelStore.remove(context, id)
        call.resolve()
    }

    @PluginMethod
    fun select(call: PluginCall) {
        val id = call.getString("model").orEmpty()
        val model = LocalSttModels.model(id)
        if (model == null) {
            call.reject("Unknown model.")
            return
        }
        if (model.kind != "speech") {
            call.reject("${model.title} is a cleanup model, not a transcription model.")
            return
        }
        if (!LocalModelStore.setSelected(context, id)) {
            call.reject("Download ${model.title} first.")
            return
        }
        call.resolve()
    }

    /**
     * Turns one recorded piece into words on the phone: `wav` is base64 of a 16 kHz mono 16-bit WAV.
     * The model runs off Capacitor's plugin thread, and the answer comes back on the main thread.
     */
    @PluginMethod
    fun transcribe(call: PluginCall) {
        val wav = call.getString("wav").orEmpty()
        if (wav.isBlank()) {
            call.reject("No audio to transcribe.")
            return
        }
        LocalSttEngine.ready(context).onFailure { error ->
            call.reject(error.message ?: "Download the transcription model first.")
            return
        }
        Thread(
            {
                try {
                    LocalSttEngine.makeRoom(context)
                    val bytes = Base64.decode(wav, Base64.DEFAULT)
                    val text = LocalSttEngine.transcribeWav(context, bytes).text
                    Handler(Looper.getMainLooper()).post { call.resolve(JSObject().put("text", text)) }
                } catch (error: Exception) {
                    Handler(Looper.getMainLooper()).post {
                        call.reject(error.message ?: "Local transcription failed.", error)
                    }
                }
            },
            "gots-local-stt",
        ).start()
    }

    /**
     * Tidies one finished local take's words on the phone with Muesli when Smart cleanup is chosen
     * and its model is ready, otherwise the words as heard. The model's reply is answered exactly as
     * it came back, and `smart` says whether the model answered at all: a reply that is the words it
     * was given is cleanup having run, not cleanup having failed. A failed cleanup answers the heard
     * words so a take never loses them.
     */
    @PluginMethod
    fun clean(call: PluginCall) {
        val text = call.getString("text").orEmpty()
        if (text.isBlank()) {
            call.resolve(JSObject().put("text", text).put("smart", false))
            return
        }
        Thread(
            {
                val cleaned = if (LocalModelStore.cleanup(context) == "smart") {
                    runCatching { LocalSmartEngine.clean(context, text) }.getOrNull()
                } else {
                    null
                }
                Handler(Looper.getMainLooper()).post {
                    call.resolve(JSObject().put("text", cleaned ?: text).put("smart", cleaned != null))
                }
            },
            "gots-local-smart",
        ).start()
    }

    @PluginMethod
    fun setCleanup(call: PluginCall) {
        val mode = call.getString("mode").orEmpty()
        if (mode != "normal" && mode != "smart") {
            call.reject("Unknown cleanup mode.")
            return
        }
        if (!LocalModelStore.setCleanup(context, mode)) {
            call.reject("Download Muesli Cleanup 0.8B first.")
            return
        }
        call.resolve()
    }

    private fun statuses(list: List<LocalSttModels.ModelStatus>): JSArray {
        val models = JSArray()
        for (one in list) {
            val item = JSObject().put("id", one.id).put("phase", one.phase)
            one.progress?.let { item.put("progress", it) }
            one.error?.let { item.put("error", it) }
            models.put(item)
        }
        return models
    }

    private fun stateObject(): JSObject {
        val state = LocalModelStore.state(context)
        return JSObject()
            .put("recommended", state.recommended)
            .put("selected", state.selected ?: JSONObject.NULL)
            .put("models", statuses(state.models))
            .put("cleanup", state.cleanup)
    }
}
