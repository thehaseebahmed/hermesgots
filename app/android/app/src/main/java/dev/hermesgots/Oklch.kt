package dev.hermesgots

import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin

/** An `oklch()` colour as the sRGB int a View draws with: how the picker wears a canvas's hue. */
object Oklch {
    fun argb(l: Double, c: Double, hueDegrees: Double): Int {
        val h = Math.toRadians(hueDegrees)
        val a = c * cos(h)
        val b = c * sin(h)
        val l1 = (l + 0.3963377774 * a + 0.2158037573 * b).pow(3)
        val m1 = (l - 0.1055613458 * a - 0.0638541728 * b).pow(3)
        val s1 = (l - 0.0894841775 * a - 1.2914855480 * b).pow(3)
        val r = 4.0767416621 * l1 - 3.3077115913 * m1 + 0.2309699292 * s1
        val g = -1.2684380046 * l1 + 2.6097574011 * m1 - 0.3413193965 * s1
        val bl = -0.0041960863 * l1 - 0.7034186147 * m1 + 1.7076147010 * s1
        return (0xFF shl 24) or (channel(r) shl 16) or (channel(g) shl 8) or channel(bl)
    }

    private fun channel(linear: Double): Int {
        val v = linear.coerceIn(0.0, 1.0)
        val encoded = if (v <= 0.0031308) 12.92 * v else 1.055 * v.pow(1 / 2.4) - 0.055
        return (encoded * 255).roundToInt().coerceIn(0, 255)
    }
}
