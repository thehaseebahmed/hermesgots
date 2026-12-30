package dev.hermesgots

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.view.animation.LinearInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.ln
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * What the Bubble looks like, one face at a time.
 *
 * Idle it is the Bubble bot's coin on a dark disc — or, while Local Transcription is on, a neutral
 * waveform; done is the same disc with the coin's smile for a moment after words land. A take is a
 * pill with cancel, the room's level, a clock and Done: no bot image, and a neutral meter. A take
 * being heard spins the ring round the bot's coin in `thinking`, because the bot is the one turning
 * the words over, or draws the app's working orb while the local model transcribes. Nothing is said
 * on the mark itself — what went wrong is a toast, where the phone already says things.
 */
class BubbleView(
    context: Context,
    /** The size Settings' Resize gave the mark, against its own dp: every part is built at it. */
    val size: Float = 1f,
) : FrameLayout(context) {

    var onCancel: (() -> Unit)? = null
    var onDone: (() -> Unit)? = null

    private val ui = Handler(Looper.getMainLooper())

    /** A length of the mark's own, in dp at a size of 1, as pixels at its size. */
    private fun dp(value: Int) = context.px(value * size).roundToInt()
    private val disc = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = dp(MARK_DP / 2).toFloat()
    }
    private val circle: FrameLayout
    private val ring: SpinRing
    private val coin: BubbleCoinView
    private val wave: ImageView
    private val orb: WorkingOrbView
    private val pill: LinearLayout
    private val cancel: ImageView
    private val meter: LevelMeter
    private val clock: TextView
    private val done: ImageView
    private var face = BubbleFace.Idle
    private var startedAt = 0L

    private val ticker = object : Runnable {
        override fun run() {
            if (face != BubbleFace.Recording) return
            clock.text = BubbleText.clock(SystemClock.elapsedRealtime() - startedAt)
            ui.postDelayed(this, CLOCK_MS)
        }
    }

    init {
        background = disc

        coin = BubbleCoinView(context)
        // CENTER_INSIDE never draws a glyph past its own 24 dp, so the mark's three fill their boxes
        // instead and grow with it.
        wave = context.glyph(R.drawable.ic_bubble_waveform, "Bubble", 0).apply {
            scaleType = ImageView.ScaleType.FIT_CENTER
        }
        orb = WorkingOrbView(context)
        ring = SpinRing(context, size)
        circle = FrameLayout(context).apply {
            addView(ring, LayoutParams(dp(MARK_DP), dp(MARK_DP), Gravity.CENTER))
            addView(coin, LayoutParams(dp(40), dp(40), Gravity.CENTER))
            addView(orb, LayoutParams(dp(38), dp(38), Gravity.CENTER))
            addView(wave, LayoutParams(dp(24), dp(24), Gravity.CENTER))
        }
        addView(circle, LayoutParams(dp(MARK_DP), dp(MARK_DP)))

        cancel = context.glyph(R.drawable.ic_bubble_close, "Cancel recording", 0).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(0x1FFFFFFF)
            }
            setPadding(dp(11), dp(11), dp(11), dp(11))
            scaleType = ImageView.ScaleType.FIT_CENTER
        }
        done = context.glyph(R.drawable.ic_bubble_check, "Stop and type", 0).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(0xFF20A04E.toInt())
            }
            setPadding(dp(10), dp(10), dp(10), dp(10))
            scaleType = ImageView.ScaleType.FIT_CENTER
        }
        meter = LevelMeter(context, size)
        clock = TextView(context).apply {
            text = BubbleText.clock(0)
            setTextColor(0xFFD7D7D7.toInt())
            textSize = 14f * size
            typeface = Typeface.create("sans-serif", Typeface.NORMAL)
            fontFeatureSettings = "tnum"
            includeFontPadding = false
            gravity = Gravity.CENTER_VERTICAL
            setSingleLine()
        }

        pill = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(6), 0, dp(6), 0)
        }
        pill.addView(cancel, LinearLayout.LayoutParams(dp(40), dp(40)))
        pill.addView(
            meter,
            LinearLayout.LayoutParams(0, dp(28), 1f).apply {
                marginStart = dp(10)
                marginEnd = dp(6)
                gravity = Gravity.CENTER_VERTICAL
            },
        )
        pill.addView(clock, LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
        pill.addView(
            done,
            LinearLayout.LayoutParams(dp(40), dp(40)).apply {
                marginStart = dp(6)
            },
        )
        addView(pill, LayoutParams(LayoutParams.MATCH_PARENT, dp(MARK_DP)))

        cancel.setOnClickListener { onCancel?.invoke() }
        done.setOnClickListener { onDone?.invoke() }
        show(BubbleFace.Idle)
    }

    fun show(face: BubbleFace) {
        this.face = face
        val recording = face == BubbleFace.Recording
        val waiting = face == BubbleFace.Waiting
        val local = BubbleConfig.localTranscription(context)
        val marks = marksOf(face, local)
        // The disc is darker over someone else's app at rest, and a touch more solid as a pill; the
        // transparency Settings gave it fades the disc alone, so the coin and the controls stay solid.
        val alpha = if (recording || waiting) 0xDB else 0xC6
        val clear = 1f - BubbleConfig.frame(context).transparency
        disc.setColor(((alpha * clear).roundToInt() shl 24) or 0x161616)
        circle.visibility = if (marks.pill) GONE else VISIBLE
        pill.visibility = if (marks.pill) VISIBLE else GONE
        // A host's wait is the ring round the bot's coin; a local wait is the app's own orb.
        ring.visibility = if (marks.ring) VISIBLE else GONE
        ring.spin(marks.ring)
        orb.visibility = if (marks.orb) VISIBLE else GONE
        orb.spin(marks.orb)
        coin.visibility = if (marks.pose != null) VISIBLE else GONE
        wave.visibility = if (marks.wave) VISIBLE else GONE
        val bot = BubbleConfig.bot(context)
        val coinFace = bot?.face ?: BubbleConfig.Face()
        val name = bot?.name?.takeIf { it.isNotBlank() } ?: "Bubble"
        marks.pose?.let { coin.show(coinFace, it, name) }
        ui.removeCallbacks(ticker)
        if (recording) {
            meter.restart()
            startedAt = SystemClock.elapsedRealtime()
            clock.text = BubbleText.clock(0)
            ui.post(ticker)
        }
    }

    /** The bot's face or name changed under a drawing mark: the same face, redrawn. */
    fun refresh() = show(face)

    /** The newest loudness of the take, in the room's own units. */
    fun level(loudness: Float) {
        meter.push(loudness)
    }

    override fun onDetachedFromWindow() {
        ui.removeCallbacks(ticker)
        ring.stop()
        super.onDetachedFromWindow()
    }

    companion object {
        /**
         * The mark's diameter: a control that floats over another app's text is read past, so it is
         * drawn at the size a person's thumb still finds and a line of text still reads under.
         */
        const val MARK_DP = 52

        /** The listening pill's width: cancel, the level, the clock and Done. */
        const val PILL_DP = 252

        /**
         * The gap between the mark and the screen's edge it is docked to. A mark flush against the
         * side is one the app underneath cannot be read beside, and one the phone's own edge gesture
         * fights for.
         */
        const val EDGE_DP = 20

        /** How often a take's clock is redrawn: often enough that a second never shows late. */
        private const val CLOCK_MS = 200L

        /**
         * The window a face asks for, in the view's own arithmetic: the mark is a circle, and a pill
         * is its children and its padding, so a child that changes size moves its window with it.
         */
        fun widthOf(context: Context, face: BubbleFace, size: Float) = when (face) {
            BubbleFace.Idle, BubbleFace.Waiting, BubbleFace.Done -> markOf(context, size)
            BubbleFace.Recording -> context.px(PILL_DP * size).roundToInt()
        }

        /** The mark's diameter, and the height of every face, at a size. */
        fun markOf(context: Context, size: Float) = context.px(MARK_DP * size).roundToInt()
    }
}

/**
 * Where a dragged mark is dropped: the same circle and the same cross as the mark, in the mark's own
 * colour, so it reads as "put it here" and not as a warning. It turns red only when the mark is
 * actually over it, which is the one moment the drop will turn the Bubble off.
 */
class Bin(context: Context) : FrameLayout(context) {
    private val circle = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(COLD)
    }

    init {
        background = circle
        addView(
            context.glyph(R.drawable.ic_bubble_close, "Turn the Bubble off", 0),
            LayoutParams(context.px(36), context.px(36), Gravity.CENTER),
        )
    }

    fun over(on: Boolean) {
        circle.setColor(if (on) HOT else COLD)
    }

    private companion object {
        /** The mark's own shade: over someone else's app, the bin is another mark, not a warning. */
        val COLD = 0xC6161616.toInt()
        /** The drop that will land, and nothing else. */
        val HOT = 0xE6C9302D.toInt()
    }
}

/**
 * The one-time tip beside the mark, before the Bubble has ever been tapped: what the mark does and
 * how to turn it off. Shown once, then never again.
 */
class BubbleTipView(context: Context) : LinearLayout(context) {
    init {
        orientation = VERTICAL
        background = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = context.px(14).toFloat()
            setColor(0xE6161616.toInt())
        }
        setPadding(context.px(14), context.px(10), context.px(14), context.px(10))
        addView(label(context, "Tap to talk", 0xFFFFFFFF.toInt(), true))
        addView(label(context, "Drag to the bottom to turn off", 0xFFC4C4C4.toInt(), false))
    }

    private fun label(context: Context, words: String, colour: Int, bold: Boolean) =
        TextView(context).apply {
            text = words
            setTextColor(colour)
            textSize = 14f
            typeface = Typeface.create("sans-serif", if (bold) Typeface.BOLD else Typeface.NORMAL)
            includeFontPadding = false
            setSingleLine()
        }
}

internal fun Context.px(value: Int) = (value * resources.displayMetrics.density).roundToInt()

internal fun Context.px(value: Float) = value * resources.displayMetrics.density

/** One glyph of the mark: white, centred, and padded to the target it is pressed through. */
private fun Context.glyph(drawable: Int, label: String, pad: Int) = ImageView(this).apply {
    setImageResource(drawable)
    setColorFilter(Color.WHITE)
    contentDescription = label
    scaleType = ImageView.ScaleType.CENTER_INSIDE
    setPadding(px(pad), px(pad), px(pad), px(pad))
}

/**
 * The take's own pulse: how loud the room is, which is the only thing that is true while it runs.
 *
 * Eighteen neutral bars filling the width the pill hands the meter, every sample pushed through:
 * the floor follows the quietest thing heard and a bar is the distance above it, so a quiet speaker
 * in a quiet room moves the meter as far as a loud one in a noisy room. Silence is the floor and
 * draws the shortest bar rather than a gap.
 */
private class LevelMeter(context: Context, size: Float) : View(context) {
    private val bars = FloatArray(TakeMeter.BARS) { 0f }
    private val barWidth = context.px(TakeMeter.BAR_DP * size)
    private val minBar = context.px(6f * size)
    private val maxBar = context.px(26f * size)
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFFD7D7D7.toInt()
        strokeCap = Paint.Cap.ROUND
        strokeWidth = barWidth
    }

    /** The quietest the room has been heard: what every later level is a distance above. */
    private var floor = Float.MAX_VALUE

    /** Back to silence across the whole width, for a take about to start. */
    fun restart() {
        bars.fill(0f)
        floor = Float.MAX_VALUE
        invalidate()
    }

    /** The room as it arrives, unscaled: the height it draws at is this view's to decide. */
    fun push(loudness: Float) {
        // A quieter reading is the room; a louder one only creeps the floor up, so a cough cannot
        // leave the meter deaf for the rest of the take.
        floor = if (loudness < floor) loudness else floor + (loudness - floor) * CREEP
        System.arraycopy(bars, 1, bars, 0, TakeMeter.BARS - 1)
        bars[TakeMeter.BARS - 1] = loudness
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        if (width <= 0 || height <= 0) return
        val middle = height / 2f
        val tallest = min(maxBar, height.toFloat())
        for (index in 0 until TakeMeter.BARS) {
            val x = TakeMeter.left(index, width.toFloat(), barWidth) + barWidth / 2f
            val bar = minBar + share(bars[index]) * (tallest - minBar).coerceAtLeast(0f)
            canvas.drawLine(x, middle - bar / 2f, x, middle + bar / 2f, paint)
        }
    }

    /**
     * How far a reading stands above the room, from nothing at the floor to one at the ratio speech
     * is above it. A ratio, so the microphone's gain and the phone's own loudness cancel.
     */
    private fun share(loudness: Float): Float {
        val base = (if (floor == Float.MAX_VALUE) loudness else floor).coerceAtLeast(QUIETEST)
        if (loudness <= base) return 0f
        return (ln(loudness / base) / ln(SPEECH_RATIO)).coerceIn(0f, 1f)
    }

    private companion object {
        /** The distance above the room that earns a full bar: ordinary speech at arm's length. */
        const val SPEECH_RATIO = 24f
        /** No bar is read against a floor quieter than this, so a silent room still has one. */
        const val QUIETEST = 0.0004f
        /** How fast the floor follows a louder room, per reading: slowly, as the recorder's does. */
        const val CREEP = 0.002f
    }
}

/** The wait, drawn: a green arc going round the bot's thinking coin while the host hears the take. */
private class SpinRing(context: Context, size: Float) : View(context) {
    private var angle = 0f
    private var wanted = false
    private val stroke = context.px(3f * size)
    private val radius = context.px(23.5f * size)
    private val spin = ValueAnimator.ofFloat(0f, 360f).apply {
        duration = SPIN_MS
        repeatCount = ValueAnimator.INFINITE
        interpolator = LinearInterpolator()
        addUpdateListener {
            angle = it.animatedValue as Float
            invalidate()
        }
    }
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = 0xFF7CDD93.toInt()
        strokeCap = Paint.Cap.ROUND
        strokeWidth = stroke
    }
    private val box = RectF()
    private val ringPath = Path()
    private val measure = PathMeasure()

    /**
     * Runs only while it is the wait. An infinite animator left running behind a hidden child is a
     * main-thread wakeup every frame for something nobody can see, for as long as the Bubble is on.
     */
    fun spin(on: Boolean) {
        wanted = on
        if (on && !spin.isStarted) spin.start()
        if (!on && spin.isStarted) spin.cancel()
    }

    fun stop() {
        wanted = false
        if (spin.isStarted) spin.cancel()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (wanted) spin.start()
    }

    override fun onDetachedFromWindow() {
        spin.cancel()
        super.onDetachedFromWindow()
    }

    override fun onDraw(canvas: Canvas) {
        if (width <= 0 || height <= 0) return
        val x = width / 2f
        val y = height / 2f
        box.set(x - radius, y - radius, x + radius, y + radius)
        ringPath.reset()
        ringPath.addArc(box, 0f, 359.9f)
        measure.setPath(ringPath, false)
        val length = measure.length
        if (length <= 0f) return
        paint.pathEffect = android.graphics.DashPathEffect(
            floatArrayOf(length * ON_SHARE, length * (1f - ON_SHARE)),
            0f,
        )
        canvas.save()
        canvas.rotate(angle, x, y)
        canvas.drawArc(box, 0f, 359.9f, false, paint)
        canvas.restore()
    }

    private companion object {
        const val SPIN_MS = 1100L
        /** The design's dash `36 148` on the ring's own circumference: about a quarter lit. */
        const val ON_SHARE = 36f / 148f
    }
}
