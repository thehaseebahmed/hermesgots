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
 * The page's side of on-device transcription: which model this phone recommends and picked,
 * whether each is downloaded, the writes that download, delete or choose one, and the one call the
 * composer's mic makes to turn its recorded WAV into words. A download runs in a foreground service
 * with an ongoing notification, progress and Cancel.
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
            call.reject("Unknown transcription model.")
            return
        }
        if (LocalModelDownloadService.isBusy() ||
            LocalModelStore.state(context).let { it.models + it.engines }.any { it.phase == "downloading" }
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
            call.reject("Unknown transcription model.")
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
            call.reject("Unknown transcription model.")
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
     * Tidies one finished local take's words on the phone with the Smart model when Smart cleanup's
     * switch is on, it is chosen and its model is ready, otherwise the words as heard. The model's
     * reply is answered exactly as it came back, and `smart` says whether the model answered at all:
     * a reply that is the words it was given is cleanup having run, not cleanup having failed. A
     * failed cleanup answers the heard words so a take never loses them.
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
            call.reject(
                if (mode == "smart" && !BubbleConfig.smartCleanup(context)) {
                    "Smart cleanup is off."
                } else {
                    "Download Smart first."
                },
            )
            return
        }
        call.resolve()
    }

    /** Points Smart at another engine (Developer › Smart model); its download is the Model sheet's. */
    @PluginMethod
    fun setSmartEngine(call: PluginCall) {
        val engine = call.getString("engine").orEmpty()
        if (LocalSttModels.SMART_ENGINES.none { it.id == engine }) {
            call.reject("Unknown Smart model.")
            return
        }
        LocalModelStore.setSmartEngine(context, engine)
        call.resolve()
    }

    /**
     * Developer › Dictation test: one sample's words through the Smart engine named, downloaded or not
     * picked, with how long it took once loaded. The engine Smart is on doesn't change.
     */
    @PluginMethod
    fun testClean(call: PluginCall) {
        val engine = LocalSttModels.SMART_ENGINES.firstOrNull { it.id == call.getString("engine") }
        val text = call.getString("text").orEmpty()
        if (engine == null || text.isBlank()) {
            call.reject("Unknown Smart model.")
            return
        }
        if (!LocalModelStore.isReady(context, LocalSttModels.engineModelId(engine))) {
            call.reject("Download ${engine.title} first.")
            return
        }
        inBackground(call, "gots-test-clean") {
            val tidied = LocalSmartEngine.cleanWith(context, engine, text)
            JSObject()
                .put("text", tidied?.text ?: text)
                .put("answered", tidied != null)
                .put("ms", tidied?.ms ?: 0L)
        }
    }

    /** Developer › Dictation test: one sample's audio through the transcription model named. */
    @PluginMethod
    fun testHear(call: PluginCall) {
        val model = call.getString("model")
        val wav = call.getString("wav").orEmpty()
        LocalSttEngine.ready(context, model).onFailure { error ->
            call.reject(error.message ?: "Download the transcription model first.")
            return
        }
        inBackground(call, "gots-test-hear") {
            LocalSttEngine.makeRoom(context, model)
            val heard = LocalSttEngine.transcribeWav(context, Base64.decode(wav, Base64.DEFAULT), model)
            JSObject().put("text", heard.text).put("ms", heard.elapsedMs)
        }
    }

    /** The test stopped or finished: only the models this phone dictates with may stay in memory. */
    @PluginMethod
    fun testDone(call: PluginCall) {
        inBackground(call, "gots-test-done") {
            LocalSmartEngine.closeUnless(BubbleConfig.smartEngine(context).id)
            LocalSttEngine.closeUnless(LocalModelStore.selected(context))
            JSObject()
        }
    }

    /** Runs `work` off Capacitor's plugin thread and answers the call with it on the main one. */
    private fun inBackground(call: PluginCall, name: String, work: () -> JSObject) {
        Thread(
            {
                val answer = runCatching(work)
                Handler(Looper.getMainLooper()).post {
                    answer
                        .onSuccess { call.resolve(it) }
                        .onFailure { call.reject(it.message ?: "The model couldn't run.") }
                }
            },
            name,
        ).start()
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
            .put("engines", statuses(state.engines))
            .put("cleanup", state.cleanup)
            .put("smartEngine", BubbleConfig.smartEngine(context).id)
    }
}
