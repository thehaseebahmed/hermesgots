package dev.hermesgots

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Settings

/**
 * Brings the Bubble back after a phone reboot or an app update when the user left it on. The
 * window-only start type is the one Android lets a boot receiver create.
 */
class BubbleBootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        if (!BubbleRules.restoresAtBoot(BubbleConfig.enabled(context), Settings.canDrawOverlays(context))) return
        // A ROM that refuses the foreground start must not crash the receiver; app open retries.
        runCatching { BubbleService.boot(context) }
    }
}
