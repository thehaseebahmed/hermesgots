package dev.hermesgots

/**
 * The Bubble's own words and clock, kept apart from the service so a JVM test can pin the copy the
 * design asks for and the `m:ss` a take's pill counts in.
 */
object BubbleText {
    const val HEARD_NOTHING = "Didn’t hear anything"
    const val NOT_TYPED = "Couldn’t type here. Saved to History."
    const val TURNED_OFF = "Bubble turned off"
    const val NO_BOT = "Choose a bot in Gots."
    const val NO_TYPING = "Turn on accessibility to insert text."
    const val SLOW = "The host is not keeping up."

    /** The notification's line: the bot's name where one is chosen, else the reason there is none. */
    fun ready(botName: String?): String {
        val name = botName?.trim().orEmpty()
        return if (name.isEmpty()) NO_BOT else "$name is ready for dictation"
    }

    /** A take's clock: seconds since it started, as `m:ss`, capped at its ten-minute bound. */
    fun clock(elapsedMs: Long): String {
        val seconds = (elapsedMs / 1000L).coerceIn(0L, MAX_TAKE_SECONDS).toInt()
        val rest = seconds % 60
        return "${seconds / 60}:${rest.toString().padStart(2, '0')}"
    }

    private const val MAX_TAKE_SECONDS = 600L
}
