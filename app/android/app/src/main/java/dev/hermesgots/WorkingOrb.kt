package dev.hermesgots

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The app's `working` thinking orb, as the Bubble's local-transcription wait draws it: a dotted
 * Fibonacci sphere under a ring of light that sweeps down it every 1.7 s. A port of the `working`
 * state in `src/components/ui/thinking-orbs.tsx`. Pure arithmetic, so the JVM tests pin the dots
 * and the sweep without a phone.
 */
object WorkingOrb {
    /** One dot at a moment: its centre in the box, its radius and its opacity (0 to 1). */
    data class Dot(val x: Float, val y: Float, val r: Float, val a: Float)

    private const val PERIOD_MS = 3000f
    private const val SWEEP_MS = 1700f
    private const val SWEEP_RUN = 1200f
    private const val SWEEP_TAIL = 800f
    private val TAU = (2 * Math.PI).toFloat()
    private val TILT = (20 * Math.PI / 180).toFloat()
    private val GOLDEN = (Math.PI * (3 - sqrt(5.0))).toFloat()

    /** Working's ring axis: tipped 30° toward you, then rolled 10° so its right end rides higher. */
    private val AXIS = run {
        val tip = (30 * PI / 180).toFloat()
        val roll = (10 * PI / 180).toFloat()
        floatArrayOf(-sin(roll) * cos(tip), cos(roll) * cos(tip), sin(tip))
    }

    /** The points on the unit sphere: a Fibonacci spiral, as thinking-orbs lays its dots out. */
    fun points(count: Int): List<FloatArray> = cached.getOrPut(count) {
        List(count) { i ->
            val y = 1f - (2f * (i + 0.5f)) / count
            val r = sqrt(max(0f, 1f - y * y))
            val th = i * GOLDEN
            floatArrayOf(r * cos(th), y, r * sin(th))
        }
    }

    /** The spiral does not depend on time, so a wait redrawing every frame reuses one list. */
    private val cached = HashMap<Int, List<FloatArray>>()

    /** How many dots an orb of this size draws (four per pixel, never under eight). */
    fun dotCount(size: Float): Int = max(8, (size * 4).toInt())

    private fun ease(x: Float): Float = (1f - cos(PI.toFloat() * x)) / 2f

    /** Every dot at `elapsedMs`, placed in a `size` × `size` box. */
    fun dots(size: Float, elapsedMs: Long): List<Dot> {
        if (size <= 0f) return emptyList()
        val count = dotCount(size)
        val c = size / 2f
        val radius = c * 0.8f
        val dotRadius = ((size / 64f).pow(0.6f)) * 0.72f
        val t = elapsedMs.toFloat()
        val yaw = (t / PERIOD_MS) * TAU
        val sy = sin(yaw)
        val cy = cos(yaw)
        val st = sin(TILT)
        val ct = cos(TILT)
        val u = t % SWEEP_MS
        val at = 1.3f - 2.6f * ease(min(1f, u / SWEEP_RUN))
        val live = u < SWEEP_RUN
        val out = ArrayList<Dot>(count)
        for (point in points(count)) {
            val x = point[0]
            val y = point[1]
            val z = point[2]
            val z1 = -x * sy + z * cy
            var vx = x * cy + z * sy
            var vy = y * ct - z1 * st
            val vz = y * st + z1 * ct
            val d = (vz + 1f) / 2f
            var r = (0.5f + 1.4f * d) * dotRadius
            var a = max(0f, (d - 0.3f) / 0.7f)
            // Every 1.7 s a ring of light runs down the sphere over 1.2 s: what it passes swells to
            // full and pulls in 8%, shrinks 15%, then lets go over 0.5 s.
            val q = vx * AXIS[0] + vy * AXIS[1] + vz * AXIS[2]
            val off = (q - at) / 0.2f
            val g = if (live) exp(-(off * off)) else 0f
            r *= 1f + 0.6f * g
            a += (1f - a) * g
            val w = min(1f, max(0f, (q - at) / 0.2f)) *
                (if (live) 1f else 1f - min(1f, 1.6f * ((u - SWEEP_RUN) / SWEEP_TAIL)))
            vx *= 1f - 0.08f * w
            vy *= 1f - 0.08f * w
            r *= 1f - 0.15f * w
            out.add(Dot(c + vx * radius, c - vy * radius, r, a.coerceIn(0f, 1f)))
        }
        return out
    }
}
