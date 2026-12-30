package dev.hermesgots

/**
 * The phone's answers about Gots as its voice input, kept pure so the JVM tests can read them. A
 * phone names the chosen keyboard in `Settings.Secure.DEFAULT_INPUT_METHOD`, as
 * `package/class` (ADR 0352).
 */
object VoiceInputRules {

    /** The component Android writes when the reader picks Gots Voice Typing as the keyboard. */
    const val IME_CLASS = "dev.hermesgots.GotsVoiceInputMethod"

    /** Whether the phone's stored keyboard names Gots Voice Typing in this package. */
    fun isOwnKeyboard(flattened: String?, packageName: String): Boolean {
        val value = flattened?.trim().orEmpty()
        val slash = value.indexOf('/')
        if (slash <= 0 || slash == value.length - 1) return false
        val pkg = value.substring(0, slash)
        if (pkg != packageName) return false
        val raw = value.substring(slash + 1)
        val cls = if (raw.startsWith(".")) pkg + raw else raw
        return cls == IME_CLASS
    }
}
