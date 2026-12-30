package dev.hermesgots

/**
 * The take's meter as a rule: how many bars it has and how far apart they sit.
 *
 * Import-free, so the JVM tests read the same arithmetic the view draws. The bars fill the width
 * the pill hands the meter, edge to edge, because a cluster centred in that width leaves a dead
 * band beside the cross — the room a listening coin used to hold.
 */
object TakeMeter {
    const val BARS = 18

    /** A bar's own width, in dp at a size of 1, as the design's three-pixel stroke. */
    const val BAR_DP = 3f

    /**
     * The space between two bars, so the row spans `width` exactly. A slot too narrow for the floor
     * stops shrinking at half a bar, because bars that touch read as one block.
     */
    fun gap(width: Float, barWidth: Float) =
        ((width - BARS * barWidth) / (BARS - 1)).coerceAtLeast(barWidth / 2f)

    /** A bar's left edge, measured from the meter's own left edge. */
    fun left(index: Int, width: Float, barWidth: Float) = index * (barWidth + gap(width, barWidth))

    /** The right edge of the last bar: the width the row fills. */
    fun span(width: Float, barWidth: Float) = left(BARS - 1, width, barWidth) + barWidth
}
