package dev.hermesgots;

import android.content.Context;
import android.os.PowerManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Turns the screen off while the phone is held to the ear during a call, as the dialer does, so a
 * cheek can't press Mute or End. The page holds it only while a call plays through the earpiece.
 */
@CapacitorPlugin(name = "EarScreen")
public class EarScreenPlugin extends Plugin {

    /** Longer than any call (two hours), so a page that dies mid-call can't hold it for good. */
    private static final long LONGEST_MS = 130 * 60 * 1000L;

    private PowerManager.WakeLock lock;

    @PluginMethod
    public synchronized void hold(PluginCall call) {
        if (lock == null) {
            PowerManager power = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            if (power != null && power.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) {
                lock = power.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "gots:ear-screen");
                lock.setReferenceCounted(false);
            }
        }
        if (lock != null) lock.acquire(LONGEST_MS);
        call.resolve();
    }

    @PluginMethod
    public void release(PluginCall call) {
        letGo();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        letGo();
    }

    private synchronized void letGo() {
        // Waits for the phone to leave the ear, so the screen never lights up against a cheek.
        if (lock != null && lock.isHeld()) lock.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY);
    }
}
