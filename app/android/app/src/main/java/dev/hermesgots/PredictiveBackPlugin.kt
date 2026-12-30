package dev.hermesgots

import androidx.activity.BackEventCompat
import androidx.activity.OnBackPressedCallback
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Hands the page Android's predictive back gesture through the activity's OnBackPressedDispatcher,
 * which bridges to OnBackInvokedDispatcher on Android 13+ (and to the classic back key below).
 * `progress` while the finger moves, `cancel` when it lets go the other way, and `commit` when the
 * press lands; the page closes its top overlay or steps history on commit.
 */
@CapacitorPlugin(name = "PredictiveBack")
class PredictiveBackPlugin : Plugin() {

    private var callback: OnBackPressedCallback? = null

    override fun load() {
        super.load()
        val activity = getActivity() ?: return
        val back = object : OnBackPressedCallback(true) {
            override fun handleOnBackStarted(backEvent: BackEventCompat) {
                notifyProgress("start", backEvent.progress)
            }

            override fun handleOnBackProgressed(backEvent: BackEventCompat) {
                notifyProgress("progress", backEvent.progress)
            }

            override fun handleOnBackCancelled() {
                notifyListeners("cancel", JSObject())
            }

            override fun handleOnBackPressed() {
                notifyListeners("commit", JSObject())
            }
        }
        activity.onBackPressedDispatcher.addCallback(activity, back)
        callback = back
    }

    private fun notifyProgress(event: String, progress: Float) {
        notifyListeners(event, JSObject().put("progress", progress.toDouble()))
    }

    override fun handleOnDestroy() {
        callback?.remove()
        callback = null
        super.handleOnDestroy()
    }
}
