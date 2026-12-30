package dev.hermesgots

import android.graphics.Bitmap
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.FileOutputStream
import java.io.IOException

/**
 * The phone draws a widget's own HTML with no screen of the app open (ADR 0315): the page is built by
 * the APK's own `widget.html`, its reads come back through the bridge, and the picture is the cell's
 * pixels. Run against a phone or an emulator:
 *   ./gradlew :app:connectedDebugAndroidTest -Pandroid.testInstrumentationRunnerArguments.class=dev.hermesgots.LocalWidgetWebTest
 * The pictures are left in the app's external files, under `widget-test`.
 */
@RunWith(AndroidJUnit4::class)
class LocalWidgetWebTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val app = instrumentation.targetContext
    private val cell = WidgetFit.Cell(372, 178, 2f)
    private val tokens = JSONObject().put("background", "#102030").put("foreground", "#ffffff").toString()

    private val html = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Usage</title></head>
        <body class="bg-background text-foreground"><div class="p-4"><h1 class="text-2xl font-bold">AI usage</h1>
        <p id="said">waiting</p><div id="bar" style="position:fixed;left:0;bottom:0;height:40px;width:0;background:#00ff00"></div></div>
        <script>addEventListener("load", async () => {
          const usage = await canvas.read("usage", {})
          document.getElementById("said").textContent = usage.percent + "% used, " + (await canvas.data.count("log")) + " rows"
          document.getElementById("bar").style.width = usage.percent + "%"
          canvas.widgetReady()
        })</script></body></html>"""

    private fun source() = JSONObject().put("id", "c1").put("version", 1).put("html", html).put("partial", false)
        .put("whole", true).put("documents", JSONArray().put(
            JSONObject().put("collection", "log").put("id", "a").put("at", 1).put("doc", JSONObject().put("n", 1))))

    private fun draw(host: LocalWidgetWeb.Host) =
        LocalWidgetWeb.draw(app, "c1", source(), "4x2", "dark", tokens, cell, host)

    private val usage = LocalWidgetWeb.Host { shape, _ ->
        assertEquals("usage", shape)
        JSONObject().put("ok", true).put("value", JSONObject().put("percent", 50))
    }

    private fun check(drawing: LocalWidgetWeb.Drawing, name: String) {
        assertNull(drawing.error)
        val picture = drawing.bitmap!!
        FileOutputStream(File(app.getExternalFilesDir("widget-test"), "$name.png")).use {
            picture.compress(Bitmap.CompressFormat.PNG, 100, it)
        }
        assertEquals(cell.widthPx, picture.width)
        assertEquals(cell.heightPx, picture.height)
        // The theme's background, and the bar the page drew only once its read was answered.
        assertEquals(0xFF102030.toInt(), picture.getPixel(cell.widthPx - 4, 4))
        assertEquals(0xFF00FF00.toInt(), picture.getPixel(cell.widthPx / 4, cell.heightPx - 20))
        assertEquals(0xFF102030.toInt(), picture.getPixel(cell.widthPx * 3 / 4, cell.heightPx - 20))
    }

    private fun shell(command: String) {
        instrumentation.uiAutomation.executeShellCommand(command).close()
        Thread.sleep(3_000)
    }

    @After
    fun wake() = shell("input keyevent KEYCODE_WAKEUP")

    @Test
    fun aWidgetIsDrawnWithNoScreenOpen() {
        val drawing = draw(usage)
        check(drawing, "screen-on")
        assertEquals(false, drawing.missed)
    }

    @Test
    fun aWidgetIsDrawnWithTheScreenOff() {
        shell("input keyevent KEYCODE_SLEEP")
        check(draw(usage), "screen-off")
    }

    @Test
    fun aReadThatNeverReachedTheHostIsSaid() {
        assertTrue(draw { _, _ -> throw IOException("away") }.missed)
    }
}
