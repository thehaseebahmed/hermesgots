package dev.hermesgots

import android.graphics.BitmapFactory
import android.os.Build
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Pins a canvas to the phone's home screen (ADR 0233): one shortcut per canvas, wearing the mark the
 * page drew and opening `gots://canvas?id=`, which the page turns into the canvas's own address as an
 * app of its own.
 *
 * The icon is drawn on the page as a PNG, since Android cannot read the app's lucide set; a press
 * whose icon cannot be read keeps the app's own icon rather than a blank shortcut. `ShortcutCompat`
 * keeps the request safe on the app's Android 24 floor: older phones and launchers that refuse
 * pinned shortcuts are refused here, in words the page says.
 */
@CapacitorPlugin(name = "HomeShortcut")
class HomeShortcutPlugin : Plugin() {

    @PluginMethod
    fun pin(call: PluginCall) {
        val id = call.getString("id")?.trim()
        if (id.isNullOrEmpty()) {
            call.reject("A shortcut needs a canvas.")
            return
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
            !ShortcutManagerCompat.isRequestPinShortcutSupported(getContext())
        ) {
            call.reject("This launcher doesn't support home-screen shortcuts.")
            return
        }
        val said = call.getString("label")?.trim()?.take(LABEL_CHARS)
        val label = if (said.isNullOrEmpty()) "Canvas" else said
        val bot = call.getString("bot")?.trim()
        // One shortcut per canvas, so pinning again after a rename or a new mark updates the one on
        // the home screen rather than adding a second.
        val shortcut = ShortcutInfoCompat.Builder(getContext(), "canvas:$id")
            .setShortLabel(label)
            .setLongLabel(label)
            .setIcon(icon(call.getString("icon")))
            .setIntent(CanvasOpen.intent(getContext(), id, bot))
            .build()
        if (!ShortcutManagerCompat.requestPinShortcut(getContext(), shortcut, null)) {
            call.reject("This launcher doesn't support home-screen shortcuts.")
            return
        }
        call.resolve()
    }

    /**
     * The page's PNG as the shortcut's icon, or the app's own where the bytes are no image: a
     * shortcut must carry an icon, and the app's face is a better fallback than nothing.
     */
    private fun icon(data: String?): IconCompat {
        val bytes = PngBytes.of(data)
        val bitmap = bytes?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
        return if (bitmap != null) {
            IconCompat.createWithBitmap(bitmap)
        } else {
            IconCompat.createWithResource(getContext(), R.mipmap.ic_launcher)
        }
    }

    companion object {
        /** What a shortcut's label carries, the cap `ShortcutInfo` itself keeps. */
        private const val LABEL_CHARS = 40
    }
}
