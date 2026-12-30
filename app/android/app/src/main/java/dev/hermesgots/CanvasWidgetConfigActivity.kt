package dev.hermesgots

import android.appwidget.AppWidgetManager
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

/**
 * Native configuration activity launched when a user adds or reconfigures a Gots Canvas widget
 * from Android's home-screen widget picker. Reads the mirrored catalog from [WidgetConfig] so it
 * works without booting the WebView.
 */
class CanvasWidgetConfigActivity : AppCompatActivity() {

    private var appWidgetId: Int = AppWidgetManager.INVALID_APPWIDGET_ID

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setResult(RESULT_CANCELED)

        appWidgetId = intent?.getIntExtra(
            AppWidgetManager.EXTRA_APPWIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID,
        ) ?: AppWidgetManager.INVALID_APPWIDGET_ID
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish()
            return
        }

        // Edge to edge on every version, as Android 15 already draws it, so the insets read the same.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        setContentView(R.layout.activity_canvas_widget_config)

        val scrim = findViewById<View>(R.id.widget_config_scrim)
        val sheet = findViewById<LinearLayout>(R.id.widget_config_sheet)
        val listContainer = findViewById<LinearLayout>(R.id.widget_config_list)
        val scroll = findViewById<ScrollView>(R.id.widget_config_scroll)
        val emptyView = findViewById<TextView>(R.id.widget_config_empty)
        scrim.setOnClickListener { finish() }
        fitSheet(scrim, sheet, scroll)

        val entries = WidgetConfig.catalog(this)
        if (entries.isEmpty()) {
            emptyView.visibility = View.VISIBLE
            scroll.visibility = View.GONE
            return
        }

        emptyView.visibility = View.GONE
        scroll.visibility = View.VISIBLE
        val dark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
        val inflater = LayoutInflater.from(this)
        for (entry in entries) {
            val row = inflater.inflate(R.layout.item_canvas_widget_option, listContainer, false)
            row.findViewById<TextView>(R.id.widget_option_title).text = entry.spec.title
            val sizes = entry.spec.supportedSizes.joinToString(", ") { it.replace('x', '×') }
            row.findViewById<TextView>(R.id.widget_option_meta).text =
                if (entry.botName.isNotBlank()) "${entry.botName} · $sizes" else sizes
            paintMark(row.findViewById(R.id.widget_option_mark), entry, dark)
            row.contentDescription = "${entry.spec.title}, ${entry.botName}".trimEnd(' ', ',')
            row.setOnClickListener { select(entry) }
            listContainer.addView(row)
        }
    }

    /**
     * The sheet stands on the screen's foot above the navigation bar, no wider than 640dp (as the
     * app's own sheets on a tablet), and no taller than 85% of the screen: past that its rows scroll.
     */
    private fun fitSheet(scrim: View, sheet: LinearLayout, scroll: ScrollView) {
        val width = resources.displayMetrics.widthPixels
        val cap = dp(640)
        if (width > cap) sheet.layoutParams = (sheet.layoutParams as FrameLayout.LayoutParams).apply { this.width = cap }
        val scrollBottom = scroll.paddingBottom
        ViewCompat.setOnApplyWindowInsetsListener(scrim) { _, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            scroll.setPadding(scroll.paddingLeft, scroll.paddingTop, scroll.paddingRight, scrollBottom + bars.bottom)
            scrim.setPadding(0, bars.top, 0, 0)
            insets
        }
        sheet.post {
            val most = (resources.displayMetrics.heightPixels * 0.85f).toInt()
            if (sheet.height > most) {
                scroll.layoutParams = scroll.layoutParams.apply { height = scroll.height - (sheet.height - most) }
            }
        }
    }

    /** The canvas's mark as the app draws it: its emoji, or its initial, on its own pale hue. */
    private fun paintMark(mark: TextView, entry: WidgetConfig.CatalogEntry, dark: Boolean) {
        val emoji = entry.mark?.takeIf { it.any { ch -> !ch.isLetterOrDigit() && ch != '-' } }
        mark.text = emoji ?: entry.spec.title.trim().take(1).uppercase().ifEmpty { "C" }
        if (emoji != null) mark.textSize = 19f
        val hue = if (dark) entry.hueDark else entry.hueLight
        if (hue != null) {
            // canvas-hue.ts: the mark's plate is --cv-pale, its ink --cv-ink, per mode.
            val pale = if (dark) Oklch.argb(0.33, 0.05, hue) else Oklch.argb(0.94, 0.04, hue)
            val ink = if (dark) Oklch.argb(0.82, 0.1, hue) else Oklch.argb(0.42, 0.12, hue)
            mark.background.mutate().setTint(pale)
            mark.setTextColor(ink)
        }
    }

    private fun dp(value: Int) = Math.round(value * resources.displayMetrics.density)

    private fun select(entry: WidgetConfig.CatalogEntry) {
        val options = AppWidgetManager.getInstance(this).getAppWidgetOptions(appWidgetId)
        val minW = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0)
        val minH = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0)
        val initialSize = if (minW > 0 && minH > 0) {
            WidgetRules.sizeClassForDp(minW, minH)
        } else {
            entry.spec.sizeClass
        }

        val binding = WidgetConfig.Binding.from(
            spec = entry.spec,
            appWidgetId = appWidgetId,
            sizeClass = initialSize,
        )
        WidgetConfig.deleteImage(this, appWidgetId)
        CanvasWidgetProvider.bindAndSchedule(this, binding)

        val result = Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
        setResult(RESULT_OK, result)
        finish()
    }
}
