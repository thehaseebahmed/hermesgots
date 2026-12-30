package dev.hermesgots

import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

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

        setContentView(R.layout.activity_canvas_widget_config)

        val listContainer = findViewById<LinearLayout>(R.id.widget_config_list)
        val emptyView = findViewById<TextView>(R.id.widget_config_empty)
        val cancelButton = findViewById<Button>(R.id.widget_config_cancel)
        cancelButton.setOnClickListener { finish() }

        val entries = WidgetConfig.catalog(this)
        if (entries.isEmpty()) {
            emptyView.visibility = View.VISIBLE
            listContainer.visibility = View.GONE
            return
        }

        emptyView.visibility = View.GONE
        listContainer.visibility = View.VISIBLE
        val inflater = LayoutInflater.from(this)
        for (entry in entries) {
            val row = inflater.inflate(R.layout.item_canvas_widget_option, listContainer, false)
            val titleView = row.findViewById<TextView>(R.id.widget_option_title)
            val metaView = row.findViewById<TextView>(R.id.widget_option_meta)
            titleView.text = entry.spec.title
            val sizesLabel = entry.spec.supportedSizes.joinToString(", ") { it.replace('x', '×') }
            metaView.text = if (entry.botName.isNotBlank()) {
                "${entry.botName} · $sizesLabel"
            } else {
                sizesLabel
            }
            row.setOnClickListener { select(entry) }
            listContainer.addView(row)
        }
    }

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
        CanvasWidgetProvider.bindAndSchedule(this, binding, fetchNow = true)

        val result = Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
        setResult(RESULT_OK, result)
        finish()
    }
}
