package dev.hermesgots

/** Pure sizing, clamping, and fallback rules for Canvas home-screen widgets. */
object WidgetRules {
    const val SIZE_2X2 = "2x2"
    const val SIZE_4X2 = "4x2"
    const val SIZE_4X4 = "4x4"
    const val DEFAULT_SIZE = SIZE_4X2
    const val DEFAULT_TITLE = "Canvas"
    const val MIN_REFRESH_MINUTES = 15
    const val MAX_REFRESH_MINUTES = 1440
    const val DEFAULT_REFRESH_MINUTES = 30
    const val STALE_PIN_MS = 10 * 60 * 1000L

    val ALL_SIZES = listOf(SIZE_2X2, SIZE_4X2, SIZE_4X4)

    /**
     * Maps Android launcher dp dimensions to the closest host-rendered widget size class.
     * Width is checked first so narrow widgets (`< 220dp`) always pick `2x2` rather than `4x2`.
     */
    fun sizeClassForDp(minWidthDp: Int, minHeightDp: Int): String {
        if (minWidthDp <= 0 || minHeightDp <= 0) return DEFAULT_SIZE
        return when {
            minWidthDp < 220 -> SIZE_2X2
            minHeightDp < 220 -> SIZE_4X2
            else -> SIZE_4X4
        }
    }

    fun normalizeSizeClass(size: String?): String = when (size?.trim()?.lowercase()) {
        SIZE_2X2 -> SIZE_2X2
        SIZE_4X2 -> SIZE_4X2
        SIZE_4X4 -> SIZE_4X4
        else -> DEFAULT_SIZE
    }

    fun normalizeSizes(raw: Collection<String>?): List<String> {
        val valid = raw
            ?.mapNotNull { candidate ->
                val cleaned = candidate.trim().lowercase()
                cleaned.takeIf { it in ALL_SIZES }
            }
            ?.distinct()
            .orEmpty()
        return valid.ifEmpty { ALL_SIZES }
    }

    /** Clamps a desired size class to the sizes a canvas widget actually declares. */
    fun clampSizeClass(desired: String, supported: List<String>): String {
        val normalized = normalizeSizeClass(desired)
        val allowed = normalizeSizes(supported)
        if (normalized in allowed) return normalized
        val order = when (normalized) {
            SIZE_2X2 -> listOf(SIZE_4X2, SIZE_4X4)
            SIZE_4X2 -> listOf(SIZE_4X4, SIZE_2X2)
            else -> listOf(SIZE_4X2, SIZE_2X2)
        }
        return order.firstOrNull { it in allowed } ?: allowed.first()
    }

    /** `0` means manual-only; positive values are clamped to `[15, 1440]` minutes. */
    fun clampRefreshMinutes(minutes: Int): Int {
        if (minutes <= 0) return 0
        return minutes.coerceIn(MIN_REFRESH_MINUTES, MAX_REFRESH_MINUTES)
    }
}
