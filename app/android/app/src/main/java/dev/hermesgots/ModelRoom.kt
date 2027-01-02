package dev.hermesgots

/**
 * Whether the phone has room to keep one on-device model loaded while it loads the other. Keeping
 * both saves the reload every take otherwise pays (the transcription model before the words, the
 * Smart model after them), but a phone that runs out of memory kills the app or the Bubble, so the
 * rule is cautious: both stay only when what the phone has free, less what the next model needs,
 * still leaves the system its own margin. Otherwise the other model is released first, which is what
 * every take did before this. No Android imports, so the JVM tier pins the rule.
 */
object ModelRoom {
    private const val MB = 1024L * 1024

    /** Never less than this left over for everything else on the phone. */
    const val MIN_SPARE_BYTES = 768 * MB

    /**
     * What the transcription model needs beyond its files: mtmd's audio encoder buffers and llama
     * context for a 35 s window beside the 0.5 GB of weights. Measured on a host: Nano peaks near
     * 1 GB resident, so files plus this margin.
     */
    const val SPEECH_WORK_BYTES = 512 * MB

    /**
     * Whether a model needing `needBytes` once loaded can load beside one already in memory: a Smart
     * engine's measured resident size, or the transcription files plus [SPEECH_WORK_BYTES].
     *
     * `availableBytes`, `thresholdBytes` and `lowMemory` are `ActivityManager.MemoryInfo`'s
     * `availMem`, `threshold` and `lowMemory`: the system's own word on how close it is to killing
     * apps. The margin left over has to cover twice its threshold and never less than
     * [MIN_SPARE_BYTES].
     */
    fun fits(availableBytes: Long, thresholdBytes: Long, lowMemory: Boolean, needBytes: Long): Boolean {
        if (lowMemory || availableBytes <= 0 || needBytes <= 0) return false
        val spare = maxOf(thresholdBytes * 2, MIN_SPARE_BYTES)
        return availableBytes - needBytes >= spare
    }

    /**
     * Whether an idle model should be released for a `ComponentCallbacks2.onTrimMemory` level: any
     * level from `TRIM_MEMORY_RUNNING_LOW` (10) up while running, and every background level
     * (`TRIM_MEMORY_BACKGROUND` is 40). `TRIM_MEMORY_RUNNING_MODERATE` (5) and the UI-hidden level
     * (20) keep it.
     */
    fun releaseOnTrim(level: Int): Boolean = level == 10 || level == 15 || level >= 40
}
