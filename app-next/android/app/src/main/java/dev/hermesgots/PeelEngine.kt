package dev.hermesgots

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OnnxValue
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import java.io.File
import java.nio.FloatBuffer
import java.nio.LongBuffer

/**
 * Peel Listen 1 on the phone: a zipformer transducer exported as three ONNX graphs, run through
 * ONNX Runtime with [PeelFbank]'s 80-bin frames in front of it and the greedy loop in
 * [PeelTransducer]. Its int8 weights are 71 MB and one window is one encoder call: no streaming
 * state and nothing to warm up between takes.
 *
 * One model is loaded at a time, behind the lock on this object, and [close] releases every native
 * handle — the same rule Fluid Speech Pro and Coot Scribe live under. No Android imports, so the
 * class runs under a plain JVM beside `bench/peel`'s Python mirror, which is how it was checked
 * against the recordings the model card publishes (ADR 0349).
 */
object PeelEngine {
    const val ENCODER = "encoder.int8.onnx"
    const val DECODER = "decoder.int8.onnx"
    const val JOINER = "joiner.int8.onnx"
    const val TOKENS = "tokens.txt"

    /** The encoder's hidden width, and so the joiner's one row. */
    private const val WIDTH = 512

    data class SttResult(
        val text: String,
        val tokens: Int,
        val audioMs: Long,
        val elapsedMs: Long,
        val frames: Int,
    )

    private var loaded: Loaded? = null

    /** Whether Peel Listen 1 is in memory right now. */
    @Synchronized
    fun loaded(): Boolean = loaded != null

    @Synchronized
    fun close() {
        loaded?.close()
        loaded = null
    }

    /**
     * Hears `samples` (16 kHz mono floats) in windows of at most [LocalSttAudio.WINDOW], a short
     * recording padded to the second the model card says it needs. Words come back as the model
     * heard them, its capital and punctuation marks folded on by [PeelTokens].
     */
    @Synchronized
    fun transcribe(folder: File, samples: FloatArray): SttResult {
        val active = loaded ?: load(folder).also { loaded = it }
        val audio = if (samples.size >= PeelFbank.RATE) {
            samples
        } else {
            FloatArray(PeelFbank.RATE).also { samples.copyInto(it) }
        }
        val started = System.nanoTime()
        val texts = ArrayList<String>()
        var tokens = 0
        var frames = 0
        var start = 0
        while (start < audio.size) {
            val count = minOf(LocalSttAudio.WINDOW, audio.size - start)
            if (count >= LocalSttAudio.MIN_SAMPLES) {
                val window = active.transcribe(audio, start, count)
                if (window.text.isNotBlank()) texts.add(window.text)
                tokens += window.tokens
                frames += window.frames
            }
            start += LocalSttAudio.WINDOW
        }
        val elapsedMs = (System.nanoTime() - started) / 1_000_000
        return SttResult(
            text = texts.joinToString(" "),
            tokens = tokens,
            audioMs = audio.size * 1000L / PeelFbank.RATE,
            elapsedMs = elapsedMs,
            frames = frames,
        )
    }

    private fun load(folder: File): Loaded {
        val environment = OrtEnvironment.getEnvironment()
        val threads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4)
        val options = OrtSession.SessionOptions().apply {
            setIntraOpNumThreads(threads)
            setInterOpNumThreads(1)
        }
        return try {
            val encoder = environment.createSession(File(folder, ENCODER).path, options)
            val decoder = environment.createSession(File(folder, DECODER).path, options)
            val joiner = environment.createSession(File(folder, JOINER).path, options)
            val tokens = PeelTokens.fromFile(File(folder, TOKENS))
            Loaded(environment, encoder, decoder, joiner, tokens)
        } catch (error: Throwable) {
            throw IllegalStateException(
                "Peel Listen 1 couldn't start: ${error.message ?: "unknown error"}",
                error,
            )
        } finally {
            options.close()
        }
    }

    private class Loaded(
        private val environment: OrtEnvironment,
        private val encoder: OrtSession,
        private val decoder: OrtSession,
        private val joiner: OrtSession,
        private val tokens: PeelTokens,
    ) : AutoCloseable {
        private val decoderOut = FloatArray(WIDTH)
        private val frame = FloatArray(WIDTH)
        private val logits = FloatArray(tokens.vocabSize)

        data class Window(val text: String, val tokens: Int, val frames: Int)

        fun transcribe(samples: FloatArray, from: Int, count: Int): Window {
            val made = PeelFbank.frames(count)
            if (made <= 0) return Window("", 0, 0)
            val features = FloatArray(made * PeelFbank.BINS)
            PeelFbank.features(samples, from, count, features)
            val output = encode(features, made)
            val model = object : PeelTransducer.Model {
                override fun predict(ids: IntArray): FloatArray {
                    val tensor = OnnxTensor.createTensor(
                        environment,
                        LongBuffer.wrap(ids.map { it.toLong() }.toLongArray()),
                        longArrayOf(1, ids.size.toLong()),
                    )
                    tensor.use {
                        decoder.run(mapOf("y" to it)).use { answer ->
                            read(answer.get(0), decoderOut)
                        }
                    }
                    return decoderOut
                }

                override fun joint(frame: Int, decOut: FloatArray): FloatArray {
                    output.copyInto(this@Loaded.frame, 0, frame * WIDTH, (frame + 1) * WIDTH)
                    val encoderRow = OnnxTensor.createTensor(
                        environment,
                        FloatBuffer.wrap(this@Loaded.frame),
                        longArrayOf(1, WIDTH.toLong()),
                    )
                    val decoderRow = OnnxTensor.createTensor(
                        environment,
                        FloatBuffer.wrap(decOut),
                        longArrayOf(1, WIDTH.toLong()),
                    )
                    encoderRow.use { one ->
                        decoderRow.use { two ->
                            joiner.run(mapOf("encoder_out" to one, "decoder_out" to two)).use { answer ->
                                read(answer.get(0), logits)
                            }
                        }
                    }
                    return logits
                }
            }
            val result = PeelTransducer.decode(output.size / WIDTH, model)
            return Window(tokens.text(result.tokenIds), result.tokenIds.size, result.frames)
        }

        private fun encode(features: FloatArray, made: Int): FloatArray {
            val input = OnnxTensor.createTensor(
                environment,
                FloatBuffer.wrap(features),
                longArrayOf(1, made.toLong(), PeelFbank.BINS.toLong()),
            )
            val lengths = OnnxTensor.createTensor(
                environment,
                LongBuffer.wrap(longArrayOf(made.toLong())),
                longArrayOf(1),
            )
            input.use { x ->
                lengths.use { lens ->
                    encoder.run(mapOf("x" to x, "x_lens" to lens)).use { answer ->
                        val frames = answer.get(1).let { held ->
                            val buffer = held.asLongs()
                            buffer.get(0).toInt().coerceIn(0, made)
                        }
                        val out = FloatArray(frames * WIDTH)
                        read(answer.get(0), out)
                        return out
                    }
                }
            }
        }

        /** Copies an answer's floats into `into`, leaving the rest of it alone. */
        private fun read(value: OnnxValue, into: FloatArray) {
            val buffer = (value as? OnnxTensor)?.floatBuffer
                ?: throw IllegalStateException("The model answered no row of floats.")
            buffer.get(into, 0, minOf(buffer.remaining(), into.size))
        }

        private fun OnnxValue.asLongs(): LongBuffer {
            val held = this as? OnnxTensor ?: throw IllegalStateException("The model answered no lengths.")
            return held.longBuffer
        }

        override fun close() {
            runCatching { encoder.close() }
            runCatching { decoder.close() }
            runCatching { joiner.close() }
        }
    }
}
