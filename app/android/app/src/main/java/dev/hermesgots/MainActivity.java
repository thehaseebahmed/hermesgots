package dev.hermesgots;

import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    /** The longest the system splash waits for the page's first paint. */
    private static final long SPLASH_CAP_MS = 1500;

    private volatile boolean pageVisible = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The system splash (AppTheme.NoActionBarLaunch): the Face mark, then the app's own theme.
        // It stays until the page has painted its intro (`#boot` in index.html), which draws the
        // same mark in the same place on the same colour, so the hand-over has no seam and no white.
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        long shown = SystemClock.uptimeMillis();
        splash.setKeepOnScreenCondition(
            () -> !pageVisible && SystemClock.uptimeMillis() - shown < SPLASH_CAP_MS
        );
        registerPlugin(ShareTargetPlugin.class);
        registerPlugin(OpenImagePlugin.class);
        registerPlugin(NotificationSettingsPlugin.class);
        registerPlugin(ToastPlugin.class);
        registerPlugin(ClipboardPlugin.class);
        registerPlugin(BubblePlugin.class);
        registerPlugin(LocalSttPlugin.class);
        registerPlugin(TrayPlugin.class);
        registerPlugin(HomeShortcutPlugin.class);
        registerPlugin(CanvasWidgetPlugin.class);
        registerPlugin(PredictiveBackPlugin.class);
        registerPlugin(SaveFilePlugin.class);
        registerPlugin(EarScreenPlugin.class);
        registerPlugin(UpdatePlugin.class);
        super.onCreate(savedInstanceState);
        UpdateManager.start(this);
        // A WebView is white until its page paints; the splash's colour keeps a dark phone dark.
        getBridge().getWebView().setBackgroundColor(ContextCompat.getColor(this, R.color.splash_background));
        getBridge()
            .addWebViewListener(
                new WebViewListener() {
                    @Override
                    public void onPageCommitVisible(WebView view, String url) {
                        pageVisible = true;
                    }
                }
            );
    }

    @Override
    public void onResume() {
        super.onResume();
        UpdateManager.attach(this);
        UpdateManager.promptIfReady(this);
    }

    @Override
    public void onPause() {
        UpdateManager.detach(this);
        super.onPause();
    }
}
