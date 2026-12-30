package dev.hermesgots

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.Semaphore
import java.util.concurrent.atomic.AtomicInteger

/**
 * One take's pipeline, shared by the two surfaces that hear one: the **Bubble** and **Gots Voice
 * Typing** (ADR 0352). The engine owns the take's microphone, its Pieces, the host's confirm (or the
 * on-device model), its History row and its ten-minute cap. The surface owns the look and the field
 * the words land in: it hands the engine a [sink] and hears the take's phase, level, words and
 * errors.
 */
class TakeEngine(
    private val context: Context,
    /** Where a finished take's words land. False when the surface cannot take them right now. */
    private val sink: (BubbleNet.Answer) -> Boolean,
    /** A take's phase: Recording, Waiting or Idle. Any thread. */
    private val onPhase: (BubbleFace) -> Unit,
    /** How loud the room is, as the recorder reads it. Any thread. */
    private val onLevel: (Float) -> Unit,
    /** A take's finished words, and whether the surface took them. Any thread. */
    private val onWords: (BubbleNet.Answer, Boolean) -> Unit,
    /** A take's own error line, after the engine is idle again. Any thread. */
    private val onError: (String) -> Unit,
) {

    private val uploads = Executors.newSingleThreadExecutor()

    /** How many Pieces may be on their way at once: a stalled host must not become a held minute. */
    private val inFlight = Semaphore(PIECES_IN_FLIGHT)
    private val pieces = AtomicInteger(0)

    @Volatile private var take: String? = null
    @Volatile private var phase = BubbleFace.Idle
    @Volatile private var local = false
    @Volatile private var failure: String? = null
    @Volatile private var recorder: BubbleRecorder? = null
    @Volatile private var net: BubbleNet? = null
    private val localPieces = mutableListOf<Pair<ByteArray, Int>>()

    /**
     * Starts one take, or answers why it cannot: no bot when On this device is off, no microphone
     * grant, or an on-device model that is not ready. The surface checks its own grants first.
     */
    fun start(): String? {
        if (take != null) return null
        val useLocal = BubbleConfig.localTranscription(context)
        val chosen = BubbleConfig.bot(context)
        if (!useLocal && chosen == null) return BubbleText.NO_BOT
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            return "Allow the microphone first."
        }
        if (useLocal) {
            LocalSttEngine.ready(context).onFailure { error ->
                return error.message ?: "Download the transcription model first."
            }
        }
        val current = UUID.randomUUID().toString()
        val client = chosen?.let { BubbleNet(it) }
        local = useLocal
        synchronized(localPieces) { localPieces.clear() }
        // A local model, loaded before the first Piece: on its own thread, because a slow loader must
        // not hold the Piece that is already on its way.
        if (!useLocal && client != null && chosen?.cloud == false) {
            Thread({ client.warm() }, "gots-take-warm").start()
        }
        net = client
        take = current
        failure = null
        pieces.set(0)
        val fresh = BubbleRecorder(
            onPiece = { wav, ms -> cut(client, current, useLocal, wav, ms) },
            onLevel = onLevel,
            onError = { message ->
                // The recorder has stopped reading, so it has to be released like any other take's:
                // `abandon` stops it on a thread that can join its own.
                if (take == current) {
                    reset(notify = true)
                    abandon("error")
                    onError(message)
                }
            },
        )
        if (!fresh.start()) {
            // The recorder has said why; what it cannot do is unset the take it never heard, and a
            // take with no microphone behind it is one nothing can end.
            reset(notify = false)
            return null
        }
        recorder = fresh
        phase = BubbleFace.Recording
        onPhase(BubbleFace.Recording)
        return null
    }

    /**
     * Stops the running take and hears it: the recorder joins its own thread off the caller's, and
     * the Confirm is queued behind the Piece it flushed, because the queue is single-threaded.
     */
    fun stop() {
        val reading = recorder ?: return
        val current = take ?: return
        val takeLocal = local
        recorder = null
        phase = BubbleFace.Waiting
        onPhase(BubbleFace.Waiting)
        Thread(
            {
                runCatching { reading.stop() }
                enqueue { finish(current, takeLocal) }
            },
            "gots-take-stop",
        ).start()
    }

    /** A take the user abandoned: the host is told, and nothing is typed. */
    fun cancel() {
        abandon("cancel")
        reset(notify = true)
    }

    /**
     * Gives a take back: the microphone is stopped off the main thread, because joining the reader is
     * what flushes its last Piece, and the host is told to drop the take. `queued` puts that drop
     * behind the Pieces already on their way, which is what a teardown wants and a cancel does not.
     */
    fun abandon(label: String = "teardown", queued: Boolean = false) {
        val dying = recorder
        val client = net
        val current = take
        val wasLocal = local
        recorder = null
        take = null
        local = false
        synchronized(localPieces) { localPieces.clear() }
        if (dying == null && current == null) return
        // A local take never reached the host, so there is nothing there to drop.
        if (queued) {
            if (!wasLocal) current?.let { id -> client?.let { one -> enqueue { runCatching { one.cancel(id) } } } }
            Thread({ dying?.stop() }, "gots-take-$label").start()
            return
        }
        Thread(
            {
                runCatching { dying?.stop() }
                if (!wasLocal) current?.let { id -> client?.cancel(id) }
            },
            "gots-take-$label",
        ).start()
    }

    /** Releases the engine's threads when the surface goes away. */
    fun close() {
        uploads.shutdown()
    }

    /**
     * A Piece is uploaded while the user is still talking, and at most [PIECES_IN_FLIGHT] of them are
     * ever in hand: a host that takes half a minute per Piece would otherwise let a queue grow into
     * megabytes of audio nobody is waiting for.
     */
    private fun cut(client: BubbleNet?, id: String, useLocal: Boolean, wav: ByteArray, ms: Int) {
        if (useLocal) {
            // A Piece flushed after a cancel or a new take belongs to no take: drop it.
            if (take != id) return
            synchronized(localPieces) { localPieces.add(wav to ms) }
            pieces.incrementAndGet()
            return
        }
        val sender = client ?: return
        if (!inFlight.tryAcquire()) {
            if (failure == null) failure = BubbleText.SLOW
            if (phase == BubbleFace.Recording) stop()
            return
        }
        enqueue {
            try {
                // Counted where it is accepted: a Piece the executor refused was never a Piece.
                val index = pieces.getAndIncrement()
                val problem = sender.upload(id, index, ms, wav)
                if (problem != null && failure == null) failure = problem
            } finally {
                inFlight.release()
            }
        }
    }

    private fun finish(current: String, useLocal: Boolean) {
        if (useLocal) {
            val problem = when {
                failure != null -> "Couldn't hear that: $failure"
                pieces.get() <= 0 -> BubbleText.HEARD_NOTHING
                else -> null
            }
            if (problem != null) {
                give(current, problem, local = true)
                return
            }
            finishLocal(current)
            return
        }
        val client = net
        val problem = when {
            client == null -> BubbleText.NO_BOT
            failure != null -> "Couldn't hear that: $failure"
            pieces.get() <= 0 -> BubbleText.HEARD_NOTHING
            else -> null
        }
        if (client == null || problem != null) {
            give(current, problem ?: BubbleText.NO_BOT)
            return
        }
        client.confirm(current, pieces.get()).fold(
            { answer ->
                if (answer.text.isBlank()) {
                    give(current, BubbleText.HEARD_NOTHING)
                } else {
                    deliver(answer)
                }
            },
            { give(current, it.message ?: "The host didn't answer.") },
        )
    }

    /**
     * A take heard on the phone: every Piece's audio runs through the local transcription model, and
     * the joined words go straight into the cleanup model when Smart is chosen, with its reply typed
     * exactly as it came back. Nothing goes to a host model for tidying.
     */
    private fun finishLocal(current: String) {
        if (take != current) return
        val audio = synchronized(localPieces) {
            val copy = localPieces.toList()
            localPieces.clear()
            copy
        }
        val heard: String
        val ms = audio.sumOf { it.second }
        try {
            // The last take's Smart model stays only while the phone has room for both.
            LocalSttEngine.makeRoom(context)
            val texts = ArrayList<String>()
            for ((wav, _) in audio) {
                if (take != current) return
                val text = LocalSttEngine.transcribeWav(context, wav).text.trim()
                if (text.isNotEmpty()) texts.add(text)
            }
            heard = texts.joinToString(" ")
        } catch (error: Exception) {
            if (take == current) {
                give(current, "Local transcription failed: ${error.message ?: "unknown"}", local = true)
            }
            return
        }
        if (take != current) return
        if (heard.isBlank()) {
            give(current, BubbleText.HEARD_NOTHING, local = true)
            return
        }
        val smart = LocalModelStore.cleanup(context) == "smart"
        val cleaned = if (smart) runCatching { LocalSmartEngine.clean(context, heard) }.getOrNull() else null
        // A reply that is the words it was given is cleanup having run, not cleanup that never did:
        // the row keeps `smart` as its level and says the words did not change.
        val recorded = LocalSttModels.recordedTake(cleaned, heard)
        // Who heard the take for its History row: the phone, with the model that ran it; a Smart
        // cleanup is named on the level, so the transcription model stays the provider/model.
        val answer = BubbleNet.Answer(
            text = recorded.text,
            heard = heard,
            ms = ms,
            level = recorded.level,
            cleaned = recorded.cleaned,
            provider = "Local",
            model = LocalSttModels.model(LocalModelStore.selected(context))?.title,
        )
        deliver(answer)
    }

    /**
     * A take the surface gives back: dropped on the host so the bot is free for the next one, said
     * to the surface, and the engine reset. One epilogue, because the ways a take fails all end here.
     */
    private fun give(current: String, message: String, local: Boolean = false) {
        if (!local) net?.cancel(current)
        reset(notify = false)
        onError(message)
        onPhase(BubbleFace.Idle)
    }

    /**
     * A finished take, twice over: its words into the surface's field, and the take into its bot's
     * log either way.
     *
     * The log is the app's record of what a bot heard, and a take heard from another app's field is
     * one of them. Nothing else can write that row: the app posts a row when a take lands in its own
     * composer, which a take outside it never touches. A botless local take types its words and
     * leaves no log row. The row goes to the log's own bot where the page named one — a take the
     * phone heard belongs to the sync server's default profile — while the words still go where the
     * surface is.
     */
    private fun deliver(answer: BubbleNet.Answer) {
        val client = net
        val log = client?.let { BubbleNet(it.bot.logTarget()) }
        val id = UUID.randomUUID().toString()
        val landed = sink(answer)
        if (log != null) {
            if (landed) {
                // Nothing is said: the words are in the field, and the row is written behind them. On
                // a thread of its own, because a host slow to take the row must not hold the first
                // Piece of the next take — the upload queue is the take's, not the log's.
                Thread(
                    { if (!log.record(id, answer)) keep(log.bot, id, answer) },
                    "gots-take-log",
                ).start()
            } else {
                keep(log.bot, id, answer)
            }
        }
        reset(notify = !landed)
        onWords(answer, landed)
    }

    /**
     * The take is held for the page, which writes it — under this same id, so a row the host already
     * has is not written twice — the next time the app is open.
     */
    private fun keep(bot: BubbleConfig.Bot, id: String, answer: BubbleNet.Answer) {
        BubbleConfig.keep(
            context,
            BubbleConfig.Kept(
                at = System.currentTimeMillis(),
                profileId = bot.profileId,
                text = answer.text,
                heard = answer.heard,
                ms = answer.ms,
                level = answer.level,
                cleaned = answer.cleaned,
                provider = answer.provider,
                model = answer.model,
                id = id,
            ),
        )
    }

    /** Back to no take: the fields cleared, the phase Idle, and the surface told when asked. */
    private fun reset(notify: Boolean) {
        val was = phase
        take = null
        failure = null
        local = false
        synchronized(localPieces) { localPieces.clear() }
        pieces.set(0)
        phase = BubbleFace.Idle
        if (notify && was != BubbleFace.Idle) onPhase(BubbleFace.Idle)
    }

    private fun enqueue(task: () -> Unit) {
        try {
            uploads.execute(task)
        } catch (_: RejectedExecutionException) {
            // The surface is on its way out: the take it belonged to is gone with it.
        }
    }

    private companion object {
        /** How many Pieces may be on their way at once: a stalled host must not become a held minute. */
        const val PIECES_IN_FLIGHT = 4
    }
}
