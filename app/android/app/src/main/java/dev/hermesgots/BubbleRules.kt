package dev.hermesgots

/**
 * The Bubble's lifecycle rules, without Android: what a start does to the mark, whether it may
 * hold the microphone, and which events may clear the user's saved On choice.
 */
object BubbleRules {
    enum class Action { Stop, Start, Refresh, Boot }

    data class Plan(
        /** Post the ongoing notification again. */
        val announce: Boolean,
        /** Redraw the mark's face before the keyboard state settles it. */
        val draw: Boolean,
        /** Read the keyboard from the accessibility service and apply it. */
        val syncKeyboard: Boolean,
        /** Keep looking at the grants and the keyboard while the service runs. */
        val watch: Boolean,
        /** Ask Android for the microphone foreground service type. */
        val microphone: Boolean,
    )

    fun plan(action: Action): Plan = when (action) {
        Action.Stop -> Plan(false, false, false, false, false)
        Action.Boot -> Plan(announce = true, draw = false, syncKeyboard = true, watch = true, microphone = false)
        Action.Refresh -> Plan(announce = true, draw = true, syncKeyboard = true, watch = true, microphone = true)
        Action.Start -> Plan(announce = true, draw = false, syncKeyboard = true, watch = true, microphone = true)
    }

    /** Only the user's own off action clears the switch, never a refused or interrupted start. */
    fun clearsEnabled(action: Action): Boolean = action == Action.Stop

    /** The boot receiver restores the Bubble only when the user switched it on and the overlay is allowed. */
    fun restoresAtBoot(enabled: Boolean, overlay: Boolean): Boolean = enabled && overlay

    /** A rebind while Gots is closed may start the Bubble again without asking for the microphone. */
    fun recoversInBackground(enabled: Boolean, overlay: Boolean, running: Boolean): Boolean =
        enabled && overlay && !running

    /** Reopening Gots starts the Bubble with the microphone only when every grant is there. */
    fun reconciles(
        enabled: Boolean,
        overlay: Boolean,
        accessibility: Boolean,
        microphone: Boolean,
        running: Boolean,
    ): Boolean = enabled && overlay && accessibility && microphone && !running

    /** A take after a boot start asks Android for the microphone type from the bubble tap. */
    fun takeNeedsMicrophone(microphoneReady: Boolean): Boolean = !microphoneReady
}
