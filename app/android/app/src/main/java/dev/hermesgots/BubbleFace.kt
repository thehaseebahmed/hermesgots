package dev.hermesgots

/**
 * The states a take puts the mark in, and the only thing that decides what is drawn.
 *
 * Import-free, so the marks a face draws are a rule the JVM tests can read: the view's children
 * follow from the face and the mode, and no child keeps a branch of its own.
 */
enum class BubbleFace { Idle, Recording, Waiting, Done }

/**
 * What one face of the mark draws. A host's wait wears the bot's coin in `thinking` inside the
 * spinning ring, because the bot is the one turning the words over; a local wait draws the app's
 * working orb, because a take the phone heard is not the bot's.
 */
data class BubbleMarks(
    /** The bot's coin pose, or null where the bot is not drawn. */
    val pose: String?,
    /** The host's wait: the outside ring spinning, round the coin. */
    val ring: Boolean,
    /** The local wait: the app's own `working` orb. */
    val orb: Boolean,
    /** The neutral waveform, while Local Transcription is on and no take is running. */
    val wave: Boolean,
    /** The take's listening pill, which is the mark's whole window. */
    val pill: Boolean,
)

/** The parts of the mark one face draws, and nothing else is drawn. */
fun marksOf(face: BubbleFace, local: Boolean): BubbleMarks = when (face) {
    BubbleFace.Recording -> BubbleMarks(pose = null, ring = false, orb = false, wave = false, pill = true)
    BubbleFace.Waiting -> if (local) {
        BubbleMarks(pose = null, ring = false, orb = true, wave = false, pill = false)
    } else {
        BubbleMarks(pose = "thinking", ring = true, orb = false, wave = false, pill = false)
    }
    BubbleFace.Idle, BubbleFace.Done -> if (local) {
        BubbleMarks(pose = null, ring = false, orb = false, wave = true, pill = false)
    } else {
        BubbleMarks(
            pose = if (face == BubbleFace.Done) "done" else "ready",
            ring = false,
            orb = false,
            wave = false,
            pill = false,
        )
    }
}
