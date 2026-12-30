package dev.hermesgots

import android.appwidget.AppWidgetHost
import android.appwidget.AppWidgetHostView
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.ImageView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.FileOutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.SocketException
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/**
 * A resize on a real launcher's terms (ADR 0317): this test holds the widget as a launcher does, tells
 * Android its new size, and looks at what the widget shows, with a host on this device answering for it.
 * The pictures are left beside `LocalWidgetWebTest`'s.
 */
@RunWith(AndroidJUnit4::class)
class WidgetResizeTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val app = instrumentation.targetContext
    private val manager = AppWidgetManager.getInstance(app)
    private val launcher = AppWidgetHost(app, 1317)
    private val density = app.resources.displayMetrics.density
    private val reads = AtomicInteger()
    private val html = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Usage</title></head>
        <body style="margin:0;background:#102030;color:#fff"><h1>AI usage</h1>
        <div style="position:fixed;right:0;bottom:0;width:40px;height:40px;background:#00ff00"></div></body></html>"""

    private var id = AppWidgetManager.INVALID_APPWIDGET_ID
    private lateinit var server: ServerSocket
    private lateinit var view: AppWidgetHostView

    @Before
    fun pin() {
        shell("appwidget grantbind --package ${app.packageName} --user 0")
        server = ServerSocket(0, 8, InetAddress.getByName("127.0.0.1"))
        thread(isDaemon = true) { serve() }
        id = launcher.allocateAppWidgetId()
        val provider = ComponentName(app, CanvasWidgetProvider::class.java)
        assertTrue("the test may hold a widget", manager.bindAppWidgetIdIfAllowed(id, provider))
        instrumentation.runOnMainSync {
            view = launcher.createView(app, id, manager.getAppWidgetInfo(id))
            launcher.startListening()
        }
        CanvasWidgetProvider.bindAndSchedule(
            app,
            WidgetConfig.Binding(
                appWidgetId = id, canvasId = "c1", botId = "b1", title = "AI usage",
                botRoot = "http://127.0.0.1:${server.localPort}", apiKey = "k", sizeClass = "4x2", refreshMinutes = 0,
            ),
        )
    }

    @After
    fun unpin() {
        instrumentation.runOnMainSync { launcher.stopListening() }
        launcher.deleteAppWidgetId(id)
        server.close()
    }

    @Test
    fun aResizeShowsTheMarkThenThePictureForItsNewShape() {
        resize(356, 170)
        await("the first picture") { drawnFor(356, 170) }
        val before = reads.get()

        // Slow enough an answer that what stands meanwhile can be looked at.
        delayMs = 3_000
        resize(300, 200)
        resize(300, 320)
        await("the mark while it is drawn") { picture() == null && !drawnFor(300, 320) }
        keep("resizing")
        await("the picture for the new shape") { drawnFor(300, 320) }
        keep("resized")
        assertEquals("only the shape the finger stopped at is drawn", 1, reads.get() - before)
        assertEquals("the old shape's picture is gone", false, file(356, 170).isFile)
    }

    @Test
    fun aResizeThatCannotBeDrawnGetsItsPictureBack() {
        resize(356, 170)
        await("the first picture") { drawnFor(356, 170) }
        status = 500
        delayMs = 3_000
        resize(300, 320)
        await("the mark while it is tried") { picture() == null }
        await("the picture it had") { picture() != null }
    }

    @Volatile private var delayMs = 0L
    @Volatile private var status = 200

    private fun resize(width: Int, height: Int) {
        manager.updateAppWidgetOptions(id, Bundle().apply {
            putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, width)
            putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, width)
            putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, height)
            putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, height)
            putParcelableArrayList(
                AppWidgetManager.OPTION_APPWIDGET_SIZES, arrayListOf(SizeF(width.toFloat(), height.toFloat())),
            )
        })
        instrumentation.runOnMainSync { layout(width, height) }
        shown = width to height
    }

    private var shown = 0 to 0

    private fun layout(width: Int, height: Int) {
        val w = Math.round(width * density)
        val h = Math.round(height * density)
        view.measure(
            View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY),
        )
        view.layout(0, 0, w, h)
    }

    private fun file(width: Int, height: Int) = WidgetConfig.cellImageFile(app, id, WidgetFit.Cell(width, height, density))

    /** The widget's picture as the launcher shows it now, or null while something else stands there. */
    private fun picture(): ImageView? {
        var found: ImageView? = null
        instrumentation.runOnMainSync {
            found = view.findViewById<ImageView>(R.id.widget_image)?.takeIf { it.visibility == View.VISIBLE }
        }
        return found
    }

    private fun drawnFor(width: Int, height: Int): Boolean {
        val drawable = picture()?.drawable ?: return false
        if (!file(width, height).isFile) return false
        val shape = drawable.intrinsicWidth.toFloat() / drawable.intrinsicHeight
        return Math.abs(shape - width.toFloat() / height) < 0.02f
    }

    private fun keep(name: String) = instrumentation.runOnMainSync {
        layout(shown.first, shown.second)
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        FileOutputStream(File(app.getExternalFilesDir("widget-test"), "$name.png")).use {
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    private fun await(what: String, ready: () -> Boolean) {
        val until = System.currentTimeMillis() + 60_000
        while (!ready()) {
            assertTrue("$what never came", System.currentTimeMillis() < until)
            Thread.sleep(50)
        }
    }

    private fun shell(command: String) {
        instrumentation.uiAutomation.executeShellCommand(command).close()
        Thread.sleep(1_000)
    }

    /** The host: one widget source, however it is asked for. */
    private fun serve() {
        while (true) {
            val client = try { server.accept() } catch (_: SocketException) { return }
            client.use {
                val asked = it.getInputStream().bufferedReader()
                while (!asked.readLine().isNullOrEmpty()) Unit
                reads.incrementAndGet()
                Thread.sleep(delayMs)
                val source = JSONObject().put("id", "c1").put("version", 1).put("html", html)
                    .put("partial", false).put("documents", JSONArray())
                val body = JSONObject().put("widget", source).toString().toByteArray()
                runCatching {
                    it.getOutputStream().apply {
                        write("HTTP/1.1 $status Said\r\nContent-Type: application/json\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray())
                        write(body)
                        flush()
                    }
                }
            }
        }
    }
}
