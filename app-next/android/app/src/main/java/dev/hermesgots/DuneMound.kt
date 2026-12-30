package dev.hermesgots

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Shader
import android.os.Build
import android.os.SystemClock
import android.view.View
import kotlin.math.ceil
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The app's Dune view's mound as a rule: the height profile, the dots look's cell shares and the
 * meter's floor, ported from `src/components/ui/dictation-dune.tsx` so the voice-only keyboard's
 * panel wears the same voice surface as the app's composer and the Mac's hold overlay.
 *
 * Pure arithmetic, so the JVM tests pin the profile, the dot shares and the meter without a phone.
 */
object DuneMound {

    /** The dots look's cell, in design dp: one square cell per dot. */
    const val DOT_DP = 5f

    /** The dots look's floor line above the bottom edge, in design dp. */
    const val DOT_FLOOR_DP = 3.7f

    /** How far each side of the centre the dots look's floor row reaches, as a share of the width. */
    const val DOT_FLOOR_SHARE = 0.405f

    /** The floor row's coverage in the dots look, the rest of the floor being loose grains. */
    const val DOT_FLOOR_FADE = 0.07f

    /** A big dot's radius, a mid dot's radius and a tiny dot's half-side, as shares of the cell. */
    const val DOT_BIG_RADIUS = 0.38f
    const val DOT_MID_RADIUS = 0.25f
    const val DOT_TINY_HALF = 0.12f

    /** How a cell's coverage lifts the share of cells that carry a big or mid dot. */
    const val DOT_LIFT = 0.46f

    /** Loose grains above the surface start at this noise reading. */
    const val DOT_GRAIN_SHARE = 0.5f

    /** The width the design's 16 px type is drawn at: narrower phones scale down to [MIN_SCALE]. */
    const val BASE_WIDTH_DP = 390f
    const val MIN_SCALE = 0.82f
    const val MAX_SCALE = 1.1f

    /** One transcript line at a scale of 1. */
    const val LINE_DP = 20.5f

    /** The distance above the room's floor that earns a full meter share: ordinary speech. */
    const val SPEECH_RATIO = 24f

    /** No reading is measured against a floor quieter than this, so a silent room has one. */
    const val QUIETEST = 0.0004f

    /** How fast the floor follows a louder room, per reading. */
    const val CREEP = 0.002f

    private val NOISE = FloatArray(512).also { table ->
        var seed = 1234567L
        for (index in table.indices) {
            seed = (seed * 1664525L + 1013904223L) and 0xFFFFFFFFL
            table[index] = seed / 4294967296f
        }
    }

    /** Small seeded value noise, the same values the JS draws its mound with. */
    fun noise3(x: Float, y: Float, z: Float): Float {
        val xi = floor(x).toInt()
        val yi = floor(y).toInt()
        val zi = floor(z).toInt()
        var fx = x - xi
        var fy = y - yi
        var fz = z - zi
        fx = fx * fx * (3f - 2f * fx)
        fy = fy * fy * (3f - 2f * fy)
        fz = fz * fz * (3f - 2f * fz)
        val a = hash(xi, yi, zi) + (hash(xi + 1, yi, zi) - hash(xi, yi, zi)) * fx
        val b = hash(xi, yi + 1, zi) + (hash(xi + 1, yi + 1, zi) - hash(xi, yi + 1, zi)) * fx
        val c = hash(xi, yi, zi + 1) + (hash(xi + 1, yi, zi + 1) - hash(xi, yi, zi + 1)) * fx
        val d = hash(xi, yi + 1, zi + 1) + (hash(xi + 1, yi + 1, zi + 1) - hash(xi, yi + 1, zi + 1)) * fx
        val e = a + (b - a) * fy
        val f = c + (d - c) * fy
        return e + (f - e) * fz
    }

    /** One hash reading of the noise table, indexed as the JS indexes it. */
    private fun hash(i: Int, j: Int, k: Int): Float = NOISE[(i * 73 + j * 151 + k * 211) and 511]

    /** The type scale for a panel `widthDp` wide, between 0.82 and 1.1. */
    fun scaleFor(widthDp: Float): Float =
        (widthDp / BASE_WIDTH_DP).coerceIn(MIN_SCALE, MAX_SCALE)

    /** The mound's peak for a panel `height` tall, in the same px, at a level and rise (0 to 1). */
    fun moundHeight(height: Float, unit: Float, level: Float, rise: Float): Float =
        max(0f, height * (0.085f + 0.43f * clamp01(level)) - LINE_DP * unit) * clamp01(rise)

    /** The mound's half-width grows a little with the room's level. */
    fun moundWidth(width: Float, level: Float): Float =
        width * (0.225f + 0.03f * clamp01(level))

    /**
     * The surface height at `x` for a mound centred on `cx`, `unit` being one design px in view
     * pixels. A triangle that heaves with the room, a wandering lump and a short spout after a word
     * lands, as the JS draws it.
     */
    fun surfaceHeight(
        x: Float,
        cx: Float,
        moundW: Float,
        moundH: Float,
        timeSec: Float,
        spout: Float,
        unit: Float,
    ): Float {
        val u = (x - cx) / moundW
        val au = if (u < 0f) -u else u
        val sp = clamp01(spout)
        val tri = if (au < 1f) min(1f, 1.09f * (1f - au).pow(1f + 0.3f * sp)) else 0f
        val wob = 1f + 0.26f * (noise3((x * 0.022f) / unit, timeSec * 1.25f, 3.7f) - 0.5f)
        val lumpAt = 0.46f * sin(timeSec * 0.83f + 1.3f)
        val lump = 0.2f * exp(-((u - lumpAt) * (u - lumpAt)) / 0.07f) *
            (0.5f + 0.5f * sin(timeSec * 1.9f)) * (if (au < 1f) 1f else 0f)
        val spt = 0.34f * sp * exp(-(u * u) / 0.035f)
        return moundH * (tri * wob + lump + spt)
    }

    /** The share of a cell's noise that earns a big or mid dot at coverage `v`. */
    fun dotLift(v: Float): Float = DOT_LIFT * sqrt(clamp01(v))

    /** The kind of dot a cell with coverage `v` and noise `noise` wears: 2 big, 1 mid, 0 tiny. */
    fun dotKind(v: Float, noise: Float): Int {
        val share = dotLift(v)
        val n = clamp01(noise)
        return when {
            n > 1f - share -> 2
            n > 0.88f - share -> 1
            else -> 0
        }
    }

    /** A tiny dot's opacity: the heap's dust fades in with the coverage. */
    fun dotTinyAlpha(v: Float): Float = 0.42f + 0.3f * clamp01(v)

    /** The rise's own fade, softening the mound in as the take starts. */
    fun fade(rise: Float, active: Boolean): Float =
        smooth(0f, if (active) 0.8f else 0.3f, rise)

    fun smooth(a: Float, b: Float, v: Float): Float {
        val t = clamp01((v - a) / (b - a))
        return t * t * (3f - 2f * t)
    }

    fun clamp01(v: Float): Float = if (v < 0f) 0f else if (v > 1f) 1f else v

    /**
     * The room's loudness as a share of full bar, the same ratio the Bubble's level meter draws:
     * the floor follows the quietest thing heard, and a bar is the distance above it.
     */
    class Meter {
        private var floor = Float.MAX_VALUE

        fun reset() {
            floor = Float.MAX_VALUE
        }

        fun share(loudness: Float): Float {
            floor = if (loudness < floor) loudness else floor + (loudness - floor) * CREEP
            val base = (if (floor == Float.MAX_VALUE) loudness else floor).coerceAtLeast(QUIETEST)
            if (loudness <= base) return 0f
            return (ln(loudness / base) / ln(SPEECH_RATIO)).coerceIn(0f, 1f)
        }
    }
}

/**
 * The panel's Dune mound drawn on Canvas: the dots heap rises when a take starts, heaves with the
 * room while it listens, and breathes low while the words are being written. A soft glow sits
 * under the dots in the bot's colour, as the app's voice surface draws it.
 */
internal class DuneMoundView(context: Context) : View(context) {

    private val density = resources.displayMetrics.density
    private val dot = Paint(Paint.ANTI_ALIAS_FLAG)
    private val glow = Paint(Paint.ANTI_ALIAS_FLAG)
    private val glowMatrix = Matrix()
    private var glowShader: RadialGradient? = null
    private val meter = DuneMound.Meter()

    private var phase = BubbleFace.Idle
    private var moundColor = Color.GRAY
    private var inkColor = Color.WHITE
    private var targetLevel = 0f
    private var level = 0f
    private var velocity = 0f
    private var rise = 0f
    private var floorW = 0f
    private var spout = 0f
    private var timeSec = 0f
    private var lastFrame = 0L
    private var ticking = false

    private val tick = object : Runnable {
        override fun run() {
            ticking = false
            frame(SystemClock.uptimeMillis())
            schedule()
        }
    }

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    /** The take's phase: idle draws nothing, recording rises with the room, writing breathes low. */
    fun setPhase(next: BubbleFace) {
        val face = if (next == BubbleFace.Done) BubbleFace.Idle else next
        if (face == phase) return
        if (face == BubbleFace.Recording) {
            spout = 0.55f
            meter.reset()
            targetLevel = 0f
        }
        phase = face
        if (face == BubbleFace.Idle) {
            lastFrame = 0L
        } else if (lastFrame == 0L) {
            lastFrame = SystemClock.uptimeMillis()
        }
        schedule()
        invalidate()
    }

    /** A loudness reading from the take's recorder, in the room's own units. */
    fun level(loudness: Float) {
        targetLevel = meter.share(loudness)
        schedule()
    }

    fun setColors(mound: Int, ink: Int) {
        moundColor = mound
        inkColor = ink
        // A unit-radius glow, scaled and moved by a reused matrix on each draw: no allocation in
        // the frame, and the Paint's own alpha carries the rise's fade.
        glowShader = RadialGradient(
            0f,
            0f,
            1f,
            Color.argb(255, Color.red(mound), Color.green(mound), Color.blue(mound)),
            Color.argb(0, Color.red(mound), Color.green(mound), Color.blue(mound)),
            Shader.TileMode.CLAMP,
        )
        invalidate()
    }

    private fun active() = phase != BubbleFace.Idle

    private fun moving(): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ValueAnimator.areAnimatorsEnabled() else true

    private fun schedule() {
        if (ticking || !isAttachedToWindow || !isShown) return
        if (!active() && rise <= 0.004f) return
        if (!moving()) return
        ticking = true
        postOnAnimation(tick)
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (active() && lastFrame == 0L) lastFrame = SystemClock.uptimeMillis()
        schedule()
    }

    override fun onDetachedFromWindow() {
        removeCallbacks(tick)
        ticking = false
        super.onDetachedFromWindow()
    }

    override fun onVisibilityAggregated(isVisible: Boolean) {
        super.onVisibilityAggregated(isVisible)
        if (isVisible) schedule()
        else {
            removeCallbacks(tick)
            ticking = false
        }
    }

    private fun frame(now: Long) {
        val dt = if (lastFrame == 0L) 1f / 60f else min(0.05f, max(0.001f, (now - lastFrame) / 1000f))
        lastFrame = now
        timeSec += dt
        val target = when (phase) {
            BubbleFace.Recording -> targetLevel.coerceAtLeast(0.55f + 0.09f * sin(timeSec * 2.3f))
            BubbleFace.Waiting -> 0.28f + 0.06f * sin(timeSec * 3.1f)
            else -> 0f
        }
        val want = if (active()) 1f else 0f
        if (!moving()) {
            rise = want
            floorW = want
            level += (target - level) * min(1f, dt * 3f)
            spout = 0f
        } else {
            rise += (want - rise) * (1f - exp(-dt * (if (want > 0f) 5f else 4.2f)))
            if (want > 0f) floorW += (1f - floorW) * (1f - exp(-dt * 6f))
            velocity += (240f * (target - level) - 20f * velocity) * dt
            level += velocity * dt
            spout *= exp(-dt * 3.4f)
        }
        if (want == 0f && rise < 0.004f) {
            rise = 0f
            floorW = 0f
            level = 0f
            velocity = 0f
        }
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f || rise <= 0.004f) return
        val s = DuneMound.scaleFor(w / density)
        val unit = s * density
        val cw = DuneMound.DOT_DP * unit
        val ch = cw
        val cols = (floor(w / cw / 2f).toInt() * 2) + 1
        val rowsMax = ceil((h * 0.74f) / ch).toInt()
        val x0 = w / 2f - ((cols - 1) / 2f) * cw
        val yb = h - DuneMound.DOT_FLOOR_DP * unit
        val hm = DuneMound.moundHeight(h, unit, level, rise)
        val wm = DuneMound.moundWidth(w, level)
        val cx = w / 2f
        val tz = timeSec * 1.5f
        val fade = DuneMound.fade(rise, active())

        // The glow under the heap: a soft light in the bot's colour, gathered at the foot of the
        // mound and gone before the panel's top, as the app's blurred glow draws it.
        val radius = max(1f, max(wm * 1.12f, hm * 1.45f + ch * 1.2f))
        val shader = glowShader
        if (shader != null) {
            glowMatrix.setScale(radius, radius)
            glowMatrix.postTranslate(cx, yb)
            shader.setLocalMatrix(glowMatrix)
            glow.shader = shader
            glow.alpha = (0.24f * fade * 255f).roundToInt().coerceIn(0, 255)
            canvas.drawRect(0f, 0f, w, h, glow)
        }

        dot.color = inkColor
        val floorHalf = w * DuneMound.DOT_FLOOR_SHARE * floorW
        for (i in 0 until cols) {
            val gx = x0 + i * cw
            val surface = DuneMound.surfaceHeight(gx, cx, wm, hm, timeSec, spout, unit)
            val hr = (surface + (DuneMound.noise3(i * 0.9f, tz * 1.4f, 9.1f) - 0.5f) * ch * 0.7f) / ch
            val fu = if (floorHalf > 1f) kotlin.math.abs(gx - w / 2f) / floorHalf else 9f
            val top = min(rowsMax - 1, ceil(hr).toInt() + 3)
            for (j in 0..top) {
                var v = -1f
                if (hr > j - 0.12f && (j > 0 || hr > 0.5f)) {
                    v = ((hr - j + 0.45f) / 1.6f).coerceIn(0f, 1f)
                }
                if (j == 0 && fu < 1f) {
                    val fd = DuneMound.DOT_FLOOR_FADE * (1f - fu.pow(5))
                    if (fd > v) v = fd
                }
                val n = ((DuneMound.noise3(i * 1.73f, j * 1.37f + 20f, tz) - 0.5f) * 1.7f + 0.5f)
                    .coerceIn(0f, 1f)
                val gy = yb - j * ch
                if (v < 0f) {
                    // Loose grains just above the surface, unless the noise says none float here.
                    val over = j - hr
                    if (j == 0 || over > 2.6f || hr < 0.55f) continue
                    if (n > DuneMound.DOT_GRAIN_SHARE + over * 0.17f) {
                        drawSquare(canvas, gx, gy, cw * DuneMound.DOT_TINY_HALF, 0.3f * fade)
                    }
                    continue
                }
                when (DuneMound.dotKind(v, n)) {
                    2 -> drawDot(canvas, gx, gy, cw * DuneMound.DOT_BIG_RADIUS, fade)
                    1 -> drawDot(canvas, gx, gy, cw * DuneMound.DOT_MID_RADIUS, 0.82f * fade)
                    else -> drawSquare(
                        canvas,
                        gx,
                        gy,
                        cw * DuneMound.DOT_TINY_HALF,
                        DuneMound.dotTinyAlpha(v) * fade,
                    )
                }
            }
        }
    }

    private fun drawDot(canvas: Canvas, x: Float, y: Float, radius: Float, alpha: Float) {
        dot.alpha = (DuneMound.clamp01(alpha) * 255f).roundToInt()
        canvas.drawCircle(x, y, radius, dot)
    }

    private fun drawSquare(canvas: Canvas, x: Float, y: Float, half: Float, alpha: Float) {
        dot.alpha = (DuneMound.clamp01(alpha) * 255f).roundToInt()
        canvas.drawRect(x - half, y - half, x + half, y + half, dot)
    }
}
