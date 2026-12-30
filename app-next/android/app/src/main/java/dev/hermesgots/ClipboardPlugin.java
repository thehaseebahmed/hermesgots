package dev.hermesgots;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Reads the text on the phone's clipboard for a Paste button. Android's WebView never asks for the
 * page's clipboard permission and turns `navigator.clipboard.readText` down without a word, so the
 * page asks the phone instead. Android lets the app in front read it; the system says so itself.
 */
@CapacitorPlugin(name = "Clipboard")
public class ClipboardPlugin extends Plugin {

    @PluginMethod
    public void read(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            ClipboardManager board =
                (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
            ClipData clip = board == null ? null : board.getPrimaryClip();
            JSObject read = new JSObject();
            if (clip == null || clip.getItemCount() == 0) {
                read.put("text", "");
            } else {
                CharSequence text = clip.getItemAt(0).coerceToText(getContext());
                read.put("text", text == null ? "" : text.toString());
            }
            call.resolve(read);
        });
    }
}
