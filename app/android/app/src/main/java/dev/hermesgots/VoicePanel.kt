package dev.hermesgots

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.SystemClock
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Gots Voice Typing's panel: the voice-only keyboard's whole look (ADR 0352), drawn as the app's
 * Dune voice surface rather than a keyboard. The panel fills the keyboard window in the palette's
 * page colour with one border across its top, no card, rounded border or shadow: the bot-coloured
 * dots mound, one state line, a tabular clock while a take runs, and three controls — the round mic
 * to start, the green check to stop and type, the cross to cancel.
 *
 * The panel holds no letters. Its tap starts one **Take**; while a take runs, the dots mound rises
 * with the room's level, and while the words are written it breathes low with three thinking dots.
 */
@SuppressLint("ViewConstructor")
class VoicePanel(context: Context, private val onTap: () -> Unit) : FrameLayout(context) {

    /** The service's word that the reader cancelled the take. */
    var onCancelled: (() -> Unit)? = null

    /** The service's word that the reader finished the take. */
    var onDone: (() -> Unit)? = null

    private val density = resources.displayMetrics.density
    private val palette = VoicePalette.of(context, BubbleConfig.bot(context)?.face?.hue)
    private val card = FrameLayout(context)
    private val mound = DuneMoundView(context)
    private val label = TextView(context)
    private val placeholder = TextView(context)
    private val clock = TextView(context)
    private val cancel = FrameLayout(context)
    private val cancelIcon = ImageView(context)
    private val action = FrameLayout(context)
    private val actionIcon = ImageView(context)
    private val dots = ThinkDots(context)
    private val edge = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = palette.border
        style = Paint.Style.FILL
    }
    private var face = BubbleFace.Idle
    private var navInset = 0

    init {
        // Our own page colour fills the keyboard window; the content sits on it with no card of
        // its own, and one border runs across the top edge of the panel.
        background = GradientDrawable().apply { setColor(palette.background) }
        card.background = null

        mound.setColors(palette.mound, palette.moundInk)
        card.addView(mound, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))

        label.apply {
            text = context.getString(R.string.voice_input_label)
            textSize = 12f
            setTextColor(palette.muted)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            includeFontPadding = false
            letterSpacing = 0.01f
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            gravity = Gravity.CENTER_VERTICAL
        }
        card.addView(
            label,
            LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.START).apply {
                leftMargin = dp(18f).roundToInt()
                topMargin = dp(16f).roundToInt()
                rightMargin = dp(86f).roundToInt()
            },
        )

        placeholder.apply {
            textSize = 17f
            setTextColor(palette.text)
            typeface = Typeface.create("sans-serif", Typeface.NORMAL)
            includeFontPadding = false
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            gravity = Gravity.CENTER_VERTICAL
        }
        card.addView(
            placeholder,
            LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.START).apply {
                leftMargin = dp(18f).roundToInt()
                topMargin = dp(36f).roundToInt()
                rightMargin = dp(86f).roundToInt()
            },
        )

        clock.apply {
            text = BubbleText.clock(0)
            textSize = 14f
            setTextColor(palette.muted)
            typeface = Typeface.create("sans-serif", Typeface.NORMAL)
            fontFeatureSettings = "tnum"
            includeFontPadding = false
            gravity = Gravity.CENTER_VERTICAL or Gravity.END
            setSingleLine()
        }
        card.addView(
            clock,
            LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.END).apply {
                topMargin = dp(36f).roundToInt()
                rightMargin = dp(18f).roundToInt()
            },
        )

        // The cross: a ghost circle with the Bubble's own close glyph, shown while a take is live.
        cancel.apply {
            contentDescription = context.getString(R.string.voice_input_cancel)
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
            background = circle(palette.cancelBg, palette.ripple)
            setOnClickListener { onCancelled?.invoke() }
            addView(
                cancelIcon.apply {
                    setImageResource(R.drawable.ic_bubble_close)
                    setColorFilter(palette.cancelInk)
                    scaleType = ImageView.ScaleType.FIT_CENTER
                },
                LayoutParams(dp(20f).roundToInt(), dp(20f).roundToInt(), Gravity.CENTER),
            )
        }
        card.addView(
            cancel,
            LayoutParams(dp(48f).roundToInt(), dp(48f).roundToInt(), Gravity.BOTTOM or Gravity.START).apply {
                leftMargin = dp(12f).roundToInt()
                bottomMargin = dp(12f).roundToInt()
            },
        )

        // The one round button at the end: mic at rest, the green check while listening, dots while
        // the words are written.
        action.apply {
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
            isClickable = true
            isFocusable = true
            addView(
                actionIcon.apply {
                    scaleType = ImageView.ScaleType.FIT_CENTER
                },
                LayoutParams(dp(24f).roundToInt(), dp(24f).roundToInt(), Gravity.CENTER),
            )
            dots.setInk(palette.controlInk)
            addView(dots, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
            setOnClickListener {
                when (face) {
                    BubbleFace.Idle, BubbleFace.Done -> onTap()
                    BubbleFace.Recording -> onDone?.invoke()
                    BubbleFace.Waiting -> Unit
                }
            }
        }
        card.addView(
            action,
            LayoutParams(dp(48f).roundToInt(), dp(48f).roundToInt(), Gravity.BOTTOM or Gravity.END).apply {
                rightMargin = dp(12f).roundToInt()
                bottomMargin = dp(12f).roundToInt()
            },
        )

        addView(
            card,
            LayoutParams(LayoutParams.MATCH_PARENT, dp(160f).roundToInt()),
        )
        card.setOnClickListener { if (face == BubbleFace.Idle || face == BubbleFace.Done) onTap() }

        ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
            val bottom = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom
            if (bottom != navInset) {
                navInset = bottom
                applyFrame()
            }
            insets
        }
        applyFrame()
        show(BubbleFace.Idle)
    }

    /** The panel's single border: one hairline across the full width of its top edge. */
    override fun dispatchDraw(canvas: Canvas) {
        super.dispatchDraw(canvas)
        canvas.drawRect(0f, 0f, width.toFloat(), dp(1f).coerceAtLeast(1f), edge)
    }

    /** The panel's gutter: 8 dp on a phone, centred at no more than 560 dp wide on a bigger screen. */
    private fun applyFrame() {
        val width = resources.configuration.screenWidthDp
        val side = max(dp(8f), dp((width - MAX_PANEL_DP) / 2f))
        setPadding(side.roundToInt(), dp(8f).roundToInt(), side.roundToInt(), navInset + dp(8f).roundToInt())
    }

    /** Draws the panel for the take's face, as the Bubble's mark does. */
    fun show(next: BubbleFace) {
        val current = if (next == BubbleFace.Done) BubbleFace.Idle else next
        face = current
        mound.setPhase(current)
        placeholder.text = context.getString(
            when (current) {
                BubbleFace.Recording -> R.string.voice_input_listening
                BubbleFace.Waiting -> R.string.voice_input_writing
                else -> R.string.voice_input_talk
            },
        )
        val live = current == BubbleFace.Recording || current == BubbleFace.Waiting
        cancel.visibility = if (live) VISIBLE else GONE
        clock.visibility = if (current == BubbleFace.Recording) VISIBLE else GONE
        dots.show(current == BubbleFace.Waiting)
        when (current) {
            BubbleFace.Recording -> {
                action.background = circle(palette.done, palette.doneRipple)
                actionIcon.visibility = VISIBLE
                actionIcon.setImageResource(R.drawable.ic_bubble_check)
                actionIcon.setColorFilter(Color.WHITE)
                action.contentDescription = context.getString(R.string.voice_input_done)
                action.isEnabled = true
                cancel.contentDescription = context.getString(R.string.voice_input_cancel)
            }
            BubbleFace.Waiting -> {
                action.background = circle(palette.control, palette.ripple)
                actionIcon.visibility = GONE
                action.contentDescription = context.getString(R.string.voice_input_writing)
                action.isEnabled = false
            }
            else -> {
                action.background = circle(palette.control, palette.ripple)
                actionIcon.visibility = VISIBLE
                actionIcon.setImageResource(R.drawable.ic_bubble_mic)
                actionIcon.setColorFilter(palette.controlInk)
                action.contentDescription = context.getString(R.string.voice_input_start)
                action.isEnabled = true
                clock.text = BubbleText.clock(0)
            }
        }
        card.isClickable = current == BubbleFace.Idle || current == BubbleFace.Done
        invalidate()
    }

    /** The take's own loudness reading, as the recorder hands it. */
    fun level(loudness: Float) = mound.level(loudness)

    /** The take's clock, as `m:ss`. */
    fun elapsed(ms: Long) {
        clock.text = BubbleText.clock(ms)
    }

    private fun circle(color: Int, ripple: Int) = RippleDrawable(
        ColorStateList.valueOf(ripple),
        GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(color)
        },
        null,
    )

    private fun dp(value: Float) = value * density

    /** Three dots breathing left to right while the words are written, as the app's voice surface. */
    private class ThinkDots(context: Context) : View(context) {
        private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        private val density = resources.displayMetrics.density
        private var running = false
        private var startedAt = 0L
        private var ink = Color.WHITE

        private val tick = object : Runnable {
            override fun run() {
                if (!running) return
                invalidate()
                postOnAnimation(this)
            }
        }

        fun show(on: Boolean) {
            running = on
            visibility = if (on) VISIBLE else GONE
            if (on) {
                startedAt = SystemClock.uptimeMillis()
                removeCallbacks(tick)
                postOnAnimation(tick)
            } else {
                removeCallbacks(tick)
            }
            invalidate()
        }

        fun setInk(color: Int) {
            ink = color
            invalidate()
        }

        override fun onDetachedFromWindow() {
            running = false
            removeCallbacks(tick)
            super.onDetachedFromWindow()
        }

        override fun onDraw(canvas: android.graphics.Canvas) {
            if (!running) return
            val t = (SystemClock.uptimeMillis() - startedAt) / 1000f
            val dot = dp(4f)
            val gap = dp(4f)
            val total = dot * 3f + gap * 2f
            var x = (width - total) / 2f + dot / 2f
            val cy = height / 2f
            paint.color = ink
            for (i in 0 until 3) {
                val phase = ((t * 1.25f - i * 0.2f) % 1f + 1f) % 1f
                val eased = if (phase < 0.5f) phase * 2f else (1f - phase) * 2f
                paint.alpha = ((0.5f + 0.5f * DuneMound.smooth(0f, 0.3f, eased)) * 255f).roundToInt()
                canvas.drawCircle(x + i * (dot + gap), cy, dot / 2f, paint)
            }
        }

        private fun dp(value: Float) = value * density
    }

    private companion object {
        /** The panel's widest, as the Dune box's own cap. */
        const val MAX_PANEL_DP = 560f
    }
}

/**
 * The panel's colours, taken from the app's default AMOLED palette for the system's light or dark
 * mode (the same tokens the app's Dune view reads): the page colour behind the panel, the border at
 * its top, its text and muted inks, Catppuccin's green accent and the bot's hue on the mound. The
 * bot's hue is mapped with the same accent lightness and chroma the palette gives every bot, so the
 * mound wears the bot's colour as the Bubble's coin does.
 */
internal data class VoicePalette(
    val background: Int,
    val border: Int,
    val text: Int,
    val muted: Int,
    val control: Int,
    val controlInk: Int,
    val cancelBg: Int,
    val cancelInk: Int,
    val done: Int,
    val ripple: Int,
    val doneRipple: Int,
    val mound: Int,
    val moundInk: Int,
) {
    companion object {
        private const val DONE = 0xFF20A04E.toInt()

        fun of(context: Context, hue: Int?): VoicePalette {
            val night = (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
            val text = if (night) 0xFFFAFAFA.toInt() else 0xFF0A0A0A.toInt()
            val background = if (night) 0xFF000000.toInt() else 0xFFFFFFFF.toInt()
            val mound = when {
                hue == null -> blend(text, background, 0.55f)
                night -> Oklch.argb(0.8577, 0.1092, hue.toDouble())
                else -> Oklch.argb(0.625, 0.1772, hue.toDouble())
            }
            return if (night) {
                VoicePalette(
                    background = background,
                    border = 0xFF1F1F1F.toInt(),
                    text = text,
                    muted = 0xFFB7B7B7.toInt(),
                    control = 0xFF161616.toInt(),
                    controlInk = text,
                    cancelBg = 0x1FFFFFFF,
                    cancelInk = text,
                    done = DONE,
                    ripple = 0x33FFFFFF,
                    doneRipple = 0x66FFFFFF,
                    mound = mound,
                    moundInk = blend(text, mound, 0.76f),
                )
            } else {
                VoicePalette(
                    background = background,
                    border = 0xFFD7D7D7.toInt(),
                    text = text,
                    muted = 0xFF525252.toInt(),
                    control = 0xFFF0F0F0.toInt(),
                    controlInk = text,
                    cancelBg = 0x14000000,
                    cancelInk = text,
                    done = DONE,
                    ripple = 0x1F000000,
                    doneRipple = 0x66FFFFFF,
                    mound = mound,
                    moundInk = blend(text, mound, 0.76f),
                )
            }
        }

        /** A share of one colour over another in sRGB, `first` being its share. */
        fun blend(first: Int, second: Int, share: Float): Int {
            val s = share.coerceIn(0f, 1f)
            fun channel(a: Int, b: Int) = (a * s + b * (1f - s)).roundToInt().coerceIn(0, 255)
            return Color.argb(
                channel(Color.alpha(first), Color.alpha(second)),
                channel(Color.red(first), Color.red(second)),
                channel(Color.green(first), Color.green(second)),
                channel(Color.blue(first), Color.blue(second)),
            )
        }
    }
}
