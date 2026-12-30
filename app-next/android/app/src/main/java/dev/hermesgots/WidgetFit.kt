package dev.hermesgots

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.res.Configuration
import android.os.Build
import android.util.SizeF

/**
 * The cell a launcher really gives one widget, in dp, and the phone's density: what a picture is
 * drawn for so Android shows it as drawn, with nothing cropped off and nothing stretched. A size
 * class (2×2, 4×2, 4×4) is only which layout the widget picks; the cell is its shape.
 */
object WidgetFit {
    const val MIN_DP = 80
    const val MAX_DP = 800
    /** A launcher bitmap's longest edge: RemoteViews caps a widget's bitmaps near 1.5 screens. */
    const val MAX_EDGE_PX = 1440

    data class Cell(val widthDp: Int, val heightDp: Int, val density: Float) {
        val widthPx: Int get() = Math.round(widthDp * density)
        val heightPx: Int get() = Math.round(heightDp * density)
    }

    /**
     * A launcher reports a range: in portrait a widget is its min width by its max height, in
     * landscape its max width by its min height (AppWidgetManager's own documented reading).
     */
    fun pick(minW: Int, minH: Int, maxW: Int, maxH: Int, portrait: Boolean, density: Float): Cell? {
        val w = if (portrait) minW else maxOf(maxW, minW)
        val h = if (portrait) maxOf(maxH, minH) else minH
        if (w <= 0 || h <= 0) return null
        val wd = w.coerceIn(MIN_DP, MAX_DP)
        val hd = h.coerceIn(MIN_DP, MAX_DP)
        // Quarter steps, never past the bitmap edge.
        val fits = MAX_EDGE_PX.toFloat() / maxOf(wd, hd)
        val scale = (Math.floor(minOf(density, fits).toDouble() * 4) / 4).toFloat().coerceIn(1f, 4f)
        return Cell(wd, hd, scale)
    }

    fun of(context: Context, appWidgetId: Int, manager: AppWidgetManager = AppWidgetManager.getInstance(context)): Cell? {
        val opts = runCatching { manager.getAppWidgetOptions(appWidgetId) }.getOrNull() ?: return null
        val portrait = context.resources.configuration.orientation != Configuration.ORIENTATION_LANDSCAPE
        return pick(
            opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0),
            opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0),
            opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 0),
            opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0),
            portrait,
            context.resources.displayMetrics.density,
        )
    }

    /** The cell of a size class, as the app's board draws it, for a launcher that has named none yet. */
    fun ofSizeClass(size: String, density: Float): Cell {
        val (w, h) = when (size) {
            "2x2" -> 170 to 170
            "4x2" -> 356 to 170
            else -> 356 to 356
        }
        return pick(w, h, w, h, portrait = true, density = density)!!
    }

    /** The most cells a widget keeps a picture for: RemoteViews holds every one in memory at once. */
    const val MAX_CELLS = 2

    /**
     * Every cell the launcher may show the widget at, the one it shows now first. Android 12 lists
     * them (`OPTION_APPWIDGET_SIZES`: portrait and landscape on a phone, more on a foldable).
     */
    fun cells(context: Context, appWidgetId: Int, manager: AppWidgetManager = AppWidgetManager.getInstance(context)): List<Cell> {
        val now = of(context, appWidgetId, manager) ?: return emptyList()
        val opts = runCatching { manager.getAppWidgetOptions(appWidgetId) }.getOrNull() ?: return listOf(now)
        // Before Android 12 a widget has one view, so one picture: the cell it shows now.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return listOf(now)
        val density = context.resources.displayMetrics.density
        @Suppress("DEPRECATION")
        val sizes = opts.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES).orEmpty()
        val others = sizes.mapNotNull { pick(Math.round(it.width), Math.round(it.height), 0, 0, portrait = true, density = density) }
        return distinct(listOf(now) + others)
    }

    /** Cells that differ by a dp or two are one picture; the first of each stays, up to [MAX_CELLS]. */
    fun distinct(cells: List<Cell>): List<Cell> {
        val kept = mutableListOf<Cell>()
        for (cell in cells) {
            if (kept.none { kotlin.math.abs(it.widthDp - cell.widthDp) <= 2 && kotlin.math.abs(it.heightDp - cell.heightDp) <= 2 }) kept += cell
            if (kept.size == MAX_CELLS) break
        }
        return kept
    }
}
