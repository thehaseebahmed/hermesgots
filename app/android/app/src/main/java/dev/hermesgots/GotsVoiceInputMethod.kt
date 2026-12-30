package dev.hermesgots

import android.inputmethodservice.InputMethodService
import android.os.Handler
import android.os.Looper
import android.view.View
import android.widget.Toast

/**
 * Gots Voice Typing: Gots as the phone's voice input, a voice-only keyboard the reader picks in the
 * phone's keyboard list beside Google Voice Typing and Samsung Keyboard (ADR 0352).
 *
 * Its panel starts one **Take** on a tap, through the same [TakeEngine] the **Bubble** hears with:
 * the chosen Transcription Bot hears the Pieces, or the on-device model transcribes them, the words
 * land in the focused field through the input connection, and the take writes its History row as a
 * Bubble take does. The panel holds no letters.
 */
class GotsVoiceInputMethod : InputMethodService() {

    private val ui = Handler(Looper.getMainLooper())
    private var panel: VoicePanel? = null
    private var engine: TakeEngine? = null
    @Volatile private var phase = BubbleFace.Idle
    private var startedAt = 0L

    private val clock = object : Runnable {
        override fun run() {
            panel?.elapsed(System.currentTimeMillis() - startedAt)
            if (phase == BubbleFace.Recording) ui.postDelayed(this, CLOCK_MS)
        }
    }

    private val halt = Runnable {
        if (phase == BubbleFace.Recording) {
            toast("A take stops at ten minutes.")
            engine?.stop()
        }
    }

    override fun onCreate() {
        super.onCreate()
        engine = TakeEngine(
            context = this,
            sink = { answer -> commit(answer.text) },
            onPhase = { next -> onPhase(next) },
            onLevel = { loudness -> ui.post { panel?.level(loudness) } },
            onWords = { _, landed ->
                ui.post {
                    show(BubbleFace.Idle)
                    if (!landed) toast(BubbleText.NOT_TYPED)
                }
            },
            onError = { message -> toast(message) },
        )
    }

    override fun onCreateInputView(): View {
        val fresh = VoicePanel(this) { tap() }.apply {
            onDone = { engine?.stop() }
            onCancelled = { engine?.cancel() }
        }
        panel = fresh
        fresh.show(phase)
        return fresh
    }

    override fun onStartInputView(info: android.view.inputmethod.EditorInfo?, restarting: Boolean) {
        super.onStartInputView(info, restarting)
        show(phase)
    }

    /** A panel going away mid-take gives the take back as the Bubble's cancel does. */
    override fun onFinishInput() {
        if (phase != BubbleFace.Idle) engine?.cancel()
        super.onFinishInput()
    }

    override fun onDestroy() {
        ui.removeCallbacksAndMessages(null)
        engine?.cancel()
        engine?.close()
        engine = null
        panel = null
        super.onDestroy()
    }

    /** The panel's one tap: at rest it starts a take, while waiting it gives the take back. */
    private fun tap() {
        when (phase) {
            BubbleFace.Idle, BubbleFace.Done -> {
                val problem = engine?.start()
                if (problem != null) toast(problem)
            }
            BubbleFace.Waiting -> engine?.cancel()
            BubbleFace.Recording -> engine?.stop()
        }
    }

    /** What the take's engine reports, drawn on the panel, the clock and the ten-minute cap. */
    private fun onPhase(next: BubbleFace) {
        ui.post {
            when (next) {
                BubbleFace.Recording -> {
                    startedAt = System.currentTimeMillis()
                    ui.removeCallbacks(clock)
                    ui.post(clock)
                    ui.removeCallbacks(halt)
                    ui.postDelayed(halt, MAX_TAKE_MS)
                }
                BubbleFace.Waiting, BubbleFace.Idle -> {
                    ui.removeCallbacks(clock)
                    ui.removeCallbacks(halt)
                }
                BubbleFace.Done -> Unit
            }
            show(next)
        }
    }

    private fun show(face: BubbleFace) {
        phase = face
        panel?.show(face)
    }

    /** Types the take's words where the panel's field is: the input connection replaces a selection. */
    private fun commit(words: String): Boolean {
        if (words.isBlank()) return false
        val field = currentInputConnection ?: return false
        return runCatching { field.commitText(words, 1) }.getOrDefault(false)
    }

    private fun toast(message: String) {
        ui.post {
            runCatching { Toast.makeText(applicationContext, message, Toast.LENGTH_LONG).show() }
        }
    }

    private companion object {
        /** The clock's tick while a take runs: the panel shows whole seconds. */
        const val CLOCK_MS = 250L
        /** The page's own cap on one recording, so a take cannot grow without end. */
        const val MAX_TAKE_MS = 10 * 60 * 1000L
    }
}
