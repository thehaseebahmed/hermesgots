package dev.hermesgots

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.animation.ValueAnimator
import android.os.Build
import android.os.SystemClock
import android.view.View
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * The Bubble bot's coin drawn on Canvas, as the design canvas's BotCoin draws it: the lobed coin,
 * two eyes (or one visor) that pose with what the bot is doing, and its finish — matte, chalk,
 * glass, clay, metal or neon. The overlay always sits on the dark disc, so the colours are the
 * canvas's `dark` set.
 */
internal object BubbleCoin {

    private const val BOX = 48f

    /** Eye shapes on the 48 box: width, height, corner, rotation. */
    private val SHAPES = mapOf(
        "pill" to floatArrayOf(3.6f, 7.2f, 1.8f, 0f),
        "dot" to floatArrayOf(4.6f, 4.6f, 2.3f, 0f),
        "square" to floatArrayOf(5f, 5f, 1.1f, 0f),
        "oval" to floatArrayOf(6.6f, 4.2f, 2.1f, 0f),
        "diamond" to floatArrayOf(4.6f, 4.6f, 0.9f, 45f),
        "line" to floatArrayOf(6.4f, 1.9f, 0.95f, 0f),
        "visor" to floatArrayOf(15.6f, 4f, 2f, 0f),
    )

    /** Each state's eye pose: width and height scale, look offset and cut (1 smile, -1 droop). */
    private val POSES = mapOf(
        "ready" to floatArrayOf(1f, 1f, 0f, 0f),
        "thinking" to floatArrayOf(1f, 1f, -1.8f, 0f),
        "writing" to floatArrayOf(1f, 0.9f, 1.4f, 0f),
        "tool" to floatArrayOf(1.05f, 0.5f, 0f, 0f),
        "working" to floatArrayOf(1f, 1f, 0f, 0f),
        "needs" to floatArrayOf(1.18f, 1.18f, 0f, 0f),
        "done" to floatArrayOf(1.12f, 1.12f, -0.6f, 1f),
        "failed" to floatArrayOf(1.05f, 1.05f, 1.4f, -1f),
        "listening" to floatArrayOf(1.1f, 1.1f, 0.6f, 0f),
        "offline" to floatArrayOf(1.05f, 0f, 0.6f, 0f),
    )

    /** What a state is called after the bot's name. */
    fun word(state: String) = when (state) {
        "ready" -> "ready"
        "thinking" -> "thinking"
        "writing" -> "writing"
        "tool" -> "using a tool"
        "working" -> "working"
        "needs" -> "needs you"
        "done" -> "done"
        "failed" -> "stopped"
        "listening" -> "listening"
        "offline" -> "offline"
        else -> "ready"
    }

    /** Whether a state moves on its own; a still coin is one nobody needs to wake up for. */
    fun animates(state: String) = state != "offline" && state != "failed"

    /**
     * Draws the coin centred at (`cx`, `cy`) in `size` pixels. `elapsedMs` drives the state's motion
     * (the blink, the listening lids, the thinking look and arc, the done hop) from the face's start.
     */
    fun draw(
        canvas: Canvas,
        cx: Float,
        cy: Float,
        size: Float,
        face: BubbleConfig.Face,
        state: String,
        elapsedMs: Long,
    ) {
        val scale = size / BOX
        canvas.save()
        canvas.translate(cx - size / 2f, cy - size / 2f)
        canvas.scale(scale, scale)
        drawBox(canvas, face, state, elapsedMs)
        canvas.restore()
    }

    private fun drawBox(canvas: Canvas, face: BubbleConfig.Face, state: String, elapsedMs: Long) {
        val hue = face.hue.coerceIn(0, 359).toFloat()
        val grey = state == "offline"
        val light = face.tone == "light"
        val finish = face.finish
        val c = if (hue >= 70f && hue <= 130f) 0.12f else 0.15f

        val main = if (grey) oklch(0.5f, 0.01f, hue) else oklch(0.56f, c, hue)
        val pale = if (grey) oklch(0.3f, 0.006f, hue) else oklch(0.33f, c * 0.4f, hue)
        val deep = if (grey) oklch(0.75f, 0.01f, hue) else oklch(0.86f, c * 0.6f, hue)
        val white = if (grey) oklch(0.85f, 0f, 0f) else oklch(0.99f, 0.01f, hue)

        val fill = when {
            finish == "glass" -> if (grey) pale else oklch(if (light) 0.3f else 0.38f, c * 0.6f, hue)
            finish == "neon" -> if (grey) oklch(0.25f, 0f, 0f) else oklch(0.2f, c * 0.35f, hue)
            light -> pale
            else -> main
        }
        val edge = if (finish == "glass" || (light && finish != "neon" && finish != "chalk")) main else Color.TRANSPARENT
        val ink = when {
            finish == "glass" -> white
            finish == "neon" -> if (grey) pale else oklch(0.9f, c * 0.7f, hue)
            light -> deep
            else -> white
        }
        val grain = if (light) main else white

        val path = coinPath(face)

        // The thinking arc goes round the coin's edge while its host turns speech into words.
        if (state == "thinking" || state == "writing" || state == "tool" || state == "working") {
            val arc = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                color = deep
                strokeWidth = 2.2f
                strokeCap = Paint.Cap.ROUND
                pathEffect = DashPathEffect(floatArrayOf(30f, 112f), 0f)
            }
            canvas.save()
            canvas.rotate(((elapsedMs % 1600L) / 1600f) * 360f - 90f, 24f, 24f)
            canvas.drawCircle(24f, 24f, 22.6f, arc)
            canvas.restore()
        }

        // The coin's body: a squash while done lands, a tilt when failed.
        val hop = if (state == "done") hopOf(elapsedMs) else Hop(0f, 1f, 1f)
        canvas.save()
        if (state == "failed") canvas.rotate(-7f, 24f, 24f)
        canvas.translate(0f, hop.dy)
        canvas.scale(hop.sx, hop.sy, 24f, 24f)

        val body = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = fill }
        canvas.drawPath(path, body)
        if (edge != Color.TRANSPARENT) {
            val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                color = edge
                strokeWidth = 1.5f
            }
            canvas.drawPath(path, line)
        }

        when (finish) {
            "chalk" -> drawChalk(canvas, path, grain)
            "neon" -> drawNeon(canvas, path, if (grey) main else oklch(0.78f, c, hue))
            "clay" -> drawClay(canvas, path)
            "glass" -> drawGlass(canvas, path)
            "metal" -> drawMetal(canvas, path)
        }

        drawEyes(canvas, face, state, ink, fill, elapsedMs)
        canvas.restore()

        // The done dot sits on the coin's corner, as the canvas's BotCoin draws it.
        if (state == "done" || state == "failed") {
            val dot = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = if (state == "failed") oklch(0.58f, 0.2f, 27f) else oklch(0.55f, 0.17f, 255f)
            }
            val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                color = oklch(0.145f, 0f, 0f)
                strokeWidth = 2f
            }
            canvas.drawCircle(39.5f, 39.5f, 5f, dot)
            canvas.drawCircle(39.5f, 39.5f, 5f, ring)
        }
    }

    private fun coinPath(face: BubbleConfig.Face): Path {
        val lobes = face.lobes.coerceIn(0, 12)
        val phase = (face.turn.coerceIn(0f, 1f) * Math.PI * 2.0).toFloat()
        val amp = if (lobes > 0) 0.075f else 0f
        val path = Path()
        for (i in 0 until 120) {
            val t = (i / 120f) * Math.PI.toFloat() * 2f
            val r = 17f * (1f + amp * sin(lobes * t + phase))
            val x = 24f + r * sin(t)
            val y = 24f - r * cos(t)
            if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        path.close()
        return path
    }

    private data class Hop(val dy: Float, val sx: Float, val sy: Float)

    /** The done hop's squash and lift, on its 2.6 s cycle. */
    private fun hopOf(elapsedMs: Long): Hop {
        val p = (elapsedMs % 2600L) / 2600f
        return when {
            p < 0.64f || p >= 1f -> Hop(0f, 1f, 1f)
            p < 0.74f -> {
                val k = (p - 0.64f) / 0.10f
                Hop(-3f * k, 1f + 0.04f * k, 1f - 0.03f * k)
            }
            p < 0.84f -> {
                val k = (p - 0.74f) / 0.10f
                Hop(-3f * (1f - k), 1.04f - 0.01f * k, 0.97f - 0.01f * k)
            }
            p < 0.92f -> {
                val k = (p - 0.84f) / 0.08f
                Hop(-1f * k, 1.03f - 0.01f * k, 0.96f + 0.02f * k)
            }
            else -> {
                val k = (p - 0.92f) / 0.08f
                Hop(-1f * (1f - k), 1.02f - 0.02f * k, 0.98f + 0.02f * k)
            }
        }
    }

    /** The blink, on the canvas's 5.2 s cycle (closed at 95.5%). */
    private fun blinkOf(elapsedMs: Long): Float {
        val p = (elapsedMs % 5200L) / 5200f
        return when {
            p < 0.93f -> 1f
            p < 0.955f -> 1f - (1f - 0.12f) * ((p - 0.93f) / 0.025f)
            else -> 0.12f + (1f - 0.12f) * ((p - 0.955f) / 0.045f)
        }
    }

    /** The listening lids' breath, 1 → 1.14 → 1 on 1.1 s. */
    private fun breatheOf(elapsedMs: Long): Float {
        val p = (elapsedMs % 1100L) / 1100f
        return 1f + 0.14f * (0.5f - 0.5f * cos(p * Math.PI.toFloat() * 2f))
    }

    /** The thinking eyes' slow look left and right, on 3.2 s. */
    private fun ponderOf(elapsedMs: Long): Float {
        val p = (elapsedMs % 3200L) / 3200f
        return -1.5f + 3f * (0.5f - 0.5f * cos(p * Math.PI.toFloat() * 2f))
    }

    private fun drawEyes(
        canvas: Canvas,
        face: BubbleConfig.Face,
        state: String,
        ink: Int,
        fill: Int,
        elapsedMs: Long,
    ) {
        val shape = SHAPES[face.eyes] ?: SHAPES.getValue("pill")
        val pose = POSES[state] ?: POSES.getValue("ready")
        val single = face.eyes == "visor"
        val bw = shape[0]
        val bh = shape[1]
        val br = shape[2]
        val rot = shape[3]
        val fw = pose[0]
        val fh = pose[1]
        val dy = pose[2]
        val cut0 = pose[3]
        val cut = if (single) 0f else cut0
        val look = if (state == "thinking") ponderOf(elapsedMs) else 0f
        val blink = when (state) {
            "ready", "working", "thinking", "needs" -> blinkOf(elapsedMs)
            else -> 1f
        }
        val breath = if (state == "listening") breatheOf(elapsedMs) else 1f
        val centres = if (single) listOf(24f) else listOf(18.8f, 29.2f)
        for (cx in centres) {
            val ey = 22.4f + dy
            val w = bw * fw
            val h = if (rot != 0f) bh * fw else max(1.3f, bh * fh)
            val r = min(br * fw, h / 2f)
            val off = cut * h * (if (rot != 0f) 0.75f else 0.52f)

            val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ink }
            val cutPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = fill }
            canvas.save()
            canvas.translate(cx + look, ey)
            canvas.scale(breath, blink * breath)
            canvas.translate(-cx, -ey)
            if (rot != 0f) {
                canvas.save()
                canvas.translate(cx, ey)
                canvas.scale(1f, max(0.28f, fh))
                canvas.rotate(rot)
                canvas.translate(-cx, -ey)
            }
            val box = RectF(cx - w / 2f, ey - h / 2f, cx + w / 2f, ey + h / 2f)
            canvas.drawRoundRect(box, r, r, paint)
            if (rot != 0f) canvas.restore()
            if (cut != 0f) {
                canvas.translate(0f, off)
                if (rot != 0f) {
                    canvas.save()
                    canvas.translate(cx, ey)
                    canvas.scale(1f, max(0.28f, fh))
                    canvas.rotate(rot)
                    canvas.translate(-cx, -ey)
                }
                val trim = RectF(cx - w / 2f - 0.6f, ey - h / 2f, cx + w / 2f + 0.6f, ey + h / 2f)
                canvas.drawRoundRect(trim, r, r, cutPaint)
                if (rot != 0f) canvas.restore()
            }
            canvas.restore()
        }
    }

    private fun drawChalk(canvas: Canvas, path: Path, grain: Int) {
        canvas.save()
        canvas.clipPath(path)
        val wash = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = grain
            alpha = 97
        }
        canvas.drawPaint(wash)
        val scratch = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = grain
            alpha = 217
            strokeWidth = 1.3f
            strokeCap = Paint.Cap.ROUND
            pathEffect = DashPathEffect(floatArrayOf(6f, 1.4f, 3.5f, 1f, 8f, 1.6f), 0f)
        }
        canvas.scale(0.9f, 0.9f, 24f, 24f)
        canvas.drawPath(path, scratch)
        canvas.restore()
    }

    private fun drawNeon(canvas: Canvas, path: Path, colour: Int) {
        val glow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = colour
            alpha = 70
            strokeWidth = 4.2f
            strokeJoin = Paint.Join.ROUND
        }
        canvas.drawPath(path, glow)
        val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = colour
            strokeWidth = 1.7f
            strokeJoin = Paint.Join.ROUND
        }
        canvas.drawPath(path, line)
    }

    private fun drawClay(canvas: Canvas, path: Path) {
        canvas.save()
        canvas.clipPath(path)
        val shadow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = Color.argb(61, 0, 0, 0)
            strokeWidth = 2.6f
        }
        canvas.translate(1.2f, 1.6f)
        canvas.drawPath(path, shadow)
        canvas.restore()
        val light = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = Color.argb(102, 255, 255, 255)
            strokeWidth = 1.4f
        }
        canvas.save()
        canvas.clipPath(path)
        canvas.translate(-1.3f, -1.8f)
        canvas.drawPath(path, light)
        canvas.restore()
    }

    private fun drawGlass(canvas: Canvas, path: Path) {
        val inner = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = Color.argb(191, 255, 255, 255)
            strokeWidth = 0.9f
        }
        canvas.save()
        canvas.scale(0.86f, 0.86f, 24f, 24f)
        canvas.drawPath(path, inner)
        canvas.restore()
        val shine = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = Color.argb(230, 255, 255, 255)
            strokeWidth = 1.8f
            strokeCap = Paint.Cap.ROUND
        }
        val arc = Path().apply {
            moveTo(12.6f, 21.2f)
            quadTo(15.6f, 15.7f, 20.6f, 12.9f)
        }
        canvas.drawPath(arc, shine)
        canvas.drawCircle(23.6f, 12.2f, 0.95f, Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(230, 255, 255, 255)
        })
        canvas.drawOval(RectF(22.3f, 33.9f, 34.7f, 37.3f), Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(102, 255, 255, 255)
        })
    }

    private fun drawMetal(canvas: Canvas, path: Path) {
        val metal = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            shader = LinearGradient(
                0f, 0f, 48f, 48f,
                intArrayOf(
                    Color.argb(128, 255, 255, 255),
                    Color.argb(0, 255, 255, 255),
                    Color.argb(51, 0, 0, 0),
                    Color.argb(97, 255, 255, 255),
                    Color.argb(31, 0, 0, 0),
                    Color.argb(56, 255, 255, 255),
                ),
                floatArrayOf(0f, 0.3f, 0.48f, 0.6f, 0.82f, 1f),
                Shader.TileMode.CLAMP,
            )
        }
        canvas.drawPath(path, metal)
    }

    /** An OKLCH colour as the sRGB its screen shows, alpha 1. */
    private fun oklch(l: Float, c: Float, h: Float): Int {
        val rad = Math.toRadians(h.toDouble())
        val a = c * cos(rad).toFloat()
        val b = c * sin(rad).toFloat()
        val l_ = l + 0.39633778f * a + 0.21580376f * b
        val m_ = l - 0.10556135f * a - 0.06385417f * b
        val s_ = l - 0.08948418f * a - 1.2914855f * b
        val ll = l_.pow(3)
        val mm = m_.pow(3)
        val ss = s_.pow(3)
        val red = 4.0767417f * ll - 3.3077116f * mm + 0.23096994f * ss
        val green = -1.268438f * ll + 2.6097574f * mm - 0.3413194f * ss
        val blue = -0.0041960863f * ll - 0.7034186f * mm + 1.7076147f * ss
        return Color.rgb(channel(red), channel(green), channel(blue))
    }

    private fun channel(value: Float): Int {
        val x = value.coerceIn(0f, 1f)
        val srgb = if (x <= 0.0031308f) 12.92f * x else 1.055f * x.pow(1f / 2.4f) - 0.055f
        return (srgb.coerceIn(0f, 1f) * 255f).roundToInt()
    }
}

/** A coin view that draws its state's motion while it is attached and the phone lets things move. */
internal class BubbleCoinView(context: Context) : View(context) {
    private var face = BubbleConfig.Face()
    private var state = "ready"
    private var label = "Bubble"
    private var started = SystemClock.elapsedRealtime()

    private val tick = object : Runnable {
        override fun run() {
            invalidate()
            if (BubbleCoin.animates(state) && isAttachedToWindow && isShown && moving()) {
                postDelayed(this, FRAME_MS)
            }
        }
    }

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
    }

    fun show(face: BubbleConfig.Face, state: String, label: String) {
        this.face = face
        this.state = state
        this.label = label
        started = SystemClock.elapsedRealtime()
        contentDescription = "$label, ${BubbleCoin.word(state)}"
        removeCallbacks(tick)
        invalidate()
        if (BubbleCoin.animates(state) && isAttachedToWindow && isShown && moving()) {
            postDelayed(tick, FRAME_MS)
        }
    }

    private fun moving(): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) return ValueAnimator.areAnimatorsEnabled()
        return true
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (BubbleCoin.animates(state) && isShown && moving()) postDelayed(tick, FRAME_MS)
    }

    /** A coin behind another face is not drawn, so it must not wake the phone every frame. */
    override fun onVisibilityAggregated(isVisible: Boolean) {
        super.onVisibilityAggregated(isVisible)
        removeCallbacks(tick)
        if (isVisible && BubbleCoin.animates(state) && isAttachedToWindow && moving()) {
            postDelayed(tick, FRAME_MS)
        }
    }

    override fun onDetachedFromWindow() {
        removeCallbacks(tick)
        super.onDetachedFromWindow()
    }

    override fun onDraw(canvas: Canvas) {
        val size = min(width, height).toFloat()
        if (size <= 0f) return
        BubbleCoin.draw(
            canvas,
            width / 2f,
            height / 2f,
            size,
            face,
            state,
            SystemClock.elapsedRealtime() - started,
        )
    }

    private companion object {
        const val FRAME_MS = 33L
    }
}
