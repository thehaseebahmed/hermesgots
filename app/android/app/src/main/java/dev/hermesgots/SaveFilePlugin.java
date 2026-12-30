package dev.hermesgots;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Saves a file where the reader chooses: Android's own save picker (Storage Access Framework) asks
 * where the bytes go. The page hands over either a web address the plugin streams into the chosen
 * file or the bytes themselves in base64. The plugin answers whether the reader saved or cancelled.
 */
@CapacitorPlugin(name = "SaveFile")
public class SaveFilePlugin extends Plugin {

    @PluginMethod
    public void save(PluginCall call) {
        String data = call.getString("dataBase64");
        String address = call.getString("url");
        boolean hasData = data != null && !data.isEmpty();
        boolean hasUrl = address != null && !address.isEmpty();
        if (!hasData && !hasUrl) {
            call.reject("No file");
            return;
        }
        if (hasUrl && !isWebAddress(address)) {
            call.reject("Only a web address can be streamed");
            return;
        }
        String name = call.getString("name");
        // Only the leaf: the name comes from the page and goes on disk.
        name = name == null ? "" : new File(name).getName();
        if (name.isEmpty()) name = "file";
        String type = call.getString("type");
        String mime = type == null || type.isEmpty() ? "application/octet-stream" : type;

        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime);
        intent.putExtra(Intent.EXTRA_TITLE, name);
        startActivityForResult(call, intent, "saveTo");
    }

    @ActivityCallback
    private void saveTo(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK) {
            JSObject answer = new JSObject();
            answer.put("saved", false);
            call.resolve(answer);
            return;
        }
        Intent data = result.getData();
        Uri uri = data == null ? null : data.getData();
        String bytes = call.getString("dataBase64");
        String address = call.getString("url");
        boolean hasUrl = address != null && !address.isEmpty();
        if (uri == null || (!hasUrl && (bytes == null || bytes.isEmpty()))) {
            call.reject("No place chosen");
            return;
        }
        new Thread(() -> {
            try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new IllegalStateException("No stream for the chosen file");
                if (hasUrl) {
                    copyFrom(address, out);
                } else {
                    out.write(Base64.decode(bytes, Base64.DEFAULT));
                }
                out.flush();
                JSObject answer = new JSObject();
                answer.put("saved", true);
                call.resolve(answer);
            } catch (Exception error) {
                Logger.error("SaveFile", "Couldn't save the file", error);
                call.reject("Couldn't save the file");
            }
        }).start();
    }

    /** Copies a web address's bytes straight into the chosen file, a buffer at a time. */
    private static void copyFrom(String address, OutputStream out) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(15_000);
        connection.setReadTimeout(60_000);
        connection.setInstanceFollowRedirects(true);
        try {
            int code = connection.getResponseCode();
            if (code < 200 || code >= 300) throw new IOException("The host refused the file.");
            try (InputStream in = connection.getInputStream()) {
                byte[] buffer = new byte[64 * 1024];
                int read;
                while ((read = in.read(buffer)) >= 0) out.write(buffer, 0, read);
            }
        } finally {
            connection.disconnect();
        }
    }

    private static boolean isWebAddress(String address) {
        String scheme = Uri.parse(address).getScheme();
        return "http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme);
    }
}
