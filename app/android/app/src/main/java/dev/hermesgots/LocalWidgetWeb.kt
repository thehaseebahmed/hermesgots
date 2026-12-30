package dev.hermesgots

import android.annotation.SuppressLint
import android.app.Presentation
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.Image
import android.media.ImageReader
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebMessage
import android.webkit.WebMessagePort
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Draws a widget's own HTML into a bitmap with the app closed (ADR 0315): a short-lived WebView, in a
 * window on a private virtual display nobody sees, loads the app's own widget page (`widget.html`)
 * from the APK, is told what to draw, and is torn down once the picture is taken. The virtual display
 * is the way Chromium names for reading a WebView's pixels; drawing one onto a bitmap is deprecated
 * and stands in only when the display gave no frame.
 *
 * The page reaches no network at all. What the widget asks of its host comes back here as a call and
 * is made with the bot's key, which the page never holds.
 */
object LocalWidgetWeb {
    /** One read the widget made of its host: the answer in the page's shape, or an IOException when unreachable. */
    fun interface Host {
        @Throws(IOException::class)
        fun call(shape: String, args: JSONObject): JSONObject
    }

    /**
     * What came of it. [missed] says a read never reached the host, so the picture may hold the
     * widget's own error rather than its data and an older good one is worth more.
     */
    class Drawing(val bitmap: Bitmap?, val missed: Boolean, val error: String?)

    private const val ORIGIN_HOST = "widget.localhost"
    private const val ORIGIN = "https://$ORIGIN_HOST"
    private const val PAGE = "$ORIGIN/widget.html"

    /** Past the page's own ceiling (10s) with room for a cold WebView and slow host reads. */
    private const val LIMIT_MS = 30_000L
    private const val FRAME_MS = 100L
    private const val FRAME_TRIES = 8

    /** One at a time: each holds a renderer and a screen's worth of pixels. Never on the main thread. */
    @Synchronized
    fun draw(
        context: Context,
        canvasId: String,
        source: JSONObject,
        size: String,
        mode: String,
        tokens: String?,
        cell: WidgetFit.Cell,
        host: Host,
    ): Drawing {
        check(Looper.myLooper() != Looper.getMainLooper()) { "A widget is drawn off the main thread." }
        val job = JSONObject()
            .put("type", "draw").put("id", canvasId).put("source", source).put("mode", mode).put("size", size)
            .put("tokens", tokens?.let { runCatching { JSONObject(it) }.getOrNull() } ?: JSONObject())
        val main = Handler(Looper.getMainLooper())
        val calls = Executors.newFixedThreadPool(2)
        val session = Session(context.applicationContext, main, calls, job.toString(), cell, host)
        main.post { session.start() }
        val inTime = runCatching { session.done.await(LIMIT_MS, TimeUnit.MILLISECONDS) }.getOrDefault(false)
        val closed = CountDownLatch(1)
        main.post {
            session.close()
            closed.countDown()
        }
        runCatching { closed.await(5, TimeUnit.SECONDS) }
        calls.shutdownNow()
        return if (inTime) Drawing(session.bitmap, session.missed, session.error)
        else Drawing(null, session.missed, "took too long")
    }

    /** One drawing. Everything but the host's calls runs on the main thread, as a WebView asks. */
    private class Session(
        private val context: Context,
        private val main: Handler,
        private val calls: ExecutorService,
        private val job: String,
        private val cell: WidgetFit.Cell,
        private val host: Host,
    ) {
        val done = CountDownLatch(1)
        @Volatile var bitmap: Bitmap? = null
        @Volatile var error: String? = null
        @Volatile var missed = false

        private var reader: ImageReader? = null
        private var display: VirtualDisplay? = null
        private var window: Presentation? = null
        private var web: WebView? = null
        private var port: WebMessagePort? = null
        private var frame: Image? = null
        private var capturing = false
        private var closed = false

        fun start() {
            if (closed) return
            try {
                open()
            } catch (cause: Throwable) {
                // A WebView being updated, or a phone without one, throws from its constructor.
                finish(cause.javaClass.simpleName + (cause.message?.let { ": $it" } ?: ""))
            }
        }

        @SuppressLint("SetJavaScriptEnabled")
        private fun open() {
            val pictures = ImageReader.newInstance(cell.widthPx, cell.heightPx, PixelFormat.RGBA_8888, 3)
            reader = pictures
            pictures.setOnImageAvailableListener({ from ->
                val next = runCatching { from.acquireLatestImage() }.getOrNull() ?: return@setOnImageAvailableListener
                frame?.close()
                frame = next
            }, main)
            val screens = context.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
            // No flags: private to this app, showing only its own window.
            val screen = screens.createVirtualDisplay(
                "gots-widget", cell.widthPx, cell.heightPx, Math.round(cell.density * 160), pictures.surface, 0,
            )
            display = screen
            val shown = Presentation(context, screen.display)
            window = shown
            shown.window?.addFlags(
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                    WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            )
            val view = WebView(shown.context)
            web = view
            view.settings.apply {
                javaScriptEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                // The picture is the widget's own size: the reader's font scale would push it out of its cell.
                textZoom = 100
            }
            view.isVerticalScrollBarEnabled = false
            view.isHorizontalScrollBarEnabled = false
            view.webViewClient = Client()
            // Timers are the process's: the app's own WebView may have paused them as it left the screen.
            view.resumeTimers()
            shown.setContentView(
                view,
                ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
            )
            shown.show()
            view.loadUrl(PAGE)
        }

        private inner class Client : WebViewClient() {
            // Off the main thread. The page's own files come from the APK and nothing else is let out.
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                val url = request.url
                val path = url.path.orEmpty()
                if (url.scheme == "https" && url.host == ORIGIN_HOST && request.method == "GET") {
                    val type = when (path.substringAfterLast('.', "")) {
                        "html" -> "text/html"
                        "js" -> "text/javascript"
                        "css" -> "text/css"
                        else -> null
                    }
                    val file = type?.let { runCatching { context.assets.open("public$path") }.getOrNull() }
                    if (file != null) return WebResourceResponse(type, "utf-8", file)
                }
                return WebResourceResponse(
                    "text/plain", "utf-8", 403, "Refused", emptyMap(), ByteArrayInputStream(ByteArray(0)),
                )
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

            override fun onPageFinished(view: WebView, url: String) {
                if (closed || port != null || url != PAGE) return
                val ports = view.createWebMessageChannel()
                port = ports[0]
                ports[0].setWebMessageCallback(object : WebMessagePort.WebMessageCallback() {
                    override fun onMessage(from: WebMessagePort, message: WebMessage) = heard(message.data.orEmpty())
                }, main)
                view.postWebMessage(WebMessage("gots:widget", arrayOf(ports[1])), Uri.parse(ORIGIN))
                ports[0].postMessage(WebMessage(job))
            }

            // Unanswered, a renderer that died takes the whole app with it.
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                finish(if (android.os.Build.VERSION.SDK_INT >= 26 && detail.didCrash()) "the page crashed" else "Android took the page's memory")
                return true
            }
        }

        private fun heard(raw: String) {
            if (closed) return
            val message = runCatching { JSONObject(raw) }.getOrNull() ?: return
            when (message.optString("type")) {
                "call" -> {
                    val shape = message.optString("shape")
                    val args = message.optJSONObject("args") ?: JSONObject()
                    val number = message.optInt("call")
                    calls.execute {
                        val answer = try {
                            host.call(shape, args)
                        } catch (_: Exception) {
                            missed = true
                            JSONObject().put("ok", false).put("error", "The host can't be reached.")
                        }
                        val said = answer.put("type", "answer").put("call", number).toString()
                        main.post { if (!closed) port?.postMessage(WebMessage(said)) }
                    }
                }
                "ready" -> {
                    val view = web ?: return
                    view.postVisualStateCallback(0, object : WebView.VisualStateCallback() {
                        override fun onComplete(requestId: Long) = capture()
                    })
                    // A display that isn't drawing never calls back.
                    main.postDelayed({ capture() }, 1_000)
                }
                "failed" -> finish(message.optString("error").ifEmpty { "the page failed" })
            }
        }

        private fun capture() {
            if (closed || capturing) return
            capturing = true
            // The callback says the next frame carries the page; give it the time to land.
            main.postDelayed({ take(FRAME_TRIES) }, FRAME_MS)
        }

        private fun take(left: Int) {
            if (closed || done.count == 0L) return
            val picture = frame?.let { runCatching { copy(it) }.getOrNull() }
            if (picture != null && !plain(picture)) {
                bitmap = picture
                finish(null)
                return
            }
            picture?.recycle()
            if (left > 0) {
                main.postDelayed({ take(left - 1) }, FRAME_MS)
                return
            }
            val drawn = web?.takeIf { it.width > 0 && it.height > 0 }?.let { view ->
                runCatching {
                    Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
                }.getOrNull()
            }
            if (drawn != null && !plain(drawn)) {
                bitmap = drawn
                finish(null)
            } else {
                drawn?.recycle()
                finish("nothing was drawn")
            }
        }

        private fun copy(image: Image): Bitmap {
            val plane = image.planes[0]
            val stride = plane.rowStride / plane.pixelStride
            val whole = Bitmap.createBitmap(stride, image.height, Bitmap.Config.ARGB_8888)
            plane.buffer.rewind()
            whole.copyPixelsFromBuffer(plane.buffer)
            if (stride == image.width) return whole
            return Bitmap.createBitmap(whole, 0, 0, image.width, image.height).also { whole.recycle() }
        }

        private fun finish(why: String?) {
            if (done.count == 0L) return
            error = why
            done.countDown()
        }

        fun close() {
            closed = true
            runCatching { port?.close() }
            runCatching { web?.apply { stopLoading(); (parent as? ViewGroup)?.removeView(this); destroy() } }
            runCatching { window?.dismiss() }
            runCatching { display?.release() }
            runCatching { frame?.close() }
            runCatching { reader?.close() }
        }
    }

    /** One colour from edge to edge: the page hadn't painted yet, or never did. */
    internal fun plain(picture: Bitmap): Boolean {
        val row = IntArray(picture.width)
        val first = picture.getPixel(0, 0)
        for (y in 0 until picture.height step 2) {
            picture.getPixels(row, 0, picture.width, 0, y, picture.width, 1)
            if (row.any { it != first }) return false
        }
        return true
    }
}
