package dev.hermesgots

import android.content.Intent
import android.os.Bundle
import android.speech.RecognitionService
import android.speech.RecognitionService.Callback
import android.speech.SpeechRecognizer
import android.util.Log

/**
 * Gots as the phone's voice input: the service another keyboard's own microphone key binds to.
 *
 * The first step of this surface is the probe. It answers one fixed sentence and opens no
 * microphone, so the phone can be asked whether a keyboard reaches a recognizer that is not
 *  Google's before any listening work is built on the answer (ADR 0350).
 */
class GotsRecognitionService : RecognitionService() {

    override fun onStartListening(recognizerIntent: Intent?, listener: Callback?) {
        val callback = listener ?: return
        answer(callback, PROBE)
    }

    override fun onStopListening(listener: Callback?) = Unit

    override fun onCancel(listener: Callback?) = Unit

    /** The words the client draws in its field. A client that has gone answers nothing at all. */
    private fun answer(listener: Callback, words: String) {
        val answer = Bundle().apply {
            putStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION, arrayListOf(words))
            putFloatArray(SpeechRecognizer.CONFIDENCE_SCORES, floatArrayOf(1f))
        }
        runCatching { listener.results(answer) }.onFailure {
            Log.w(TAG, "the voice input's client took no words", it)
        }
    }

    companion object {
        private const val TAG = "gots-voice"

        /** What the probe says, so a log line and a screenshot agree on the words. */
        const val PROBE = "Gots heard this."
    }
}
