package dev.hermesgots

import android.content.Context
import android.os.Build
import android.util.Log
import com.google.ai.edge.litert.Accelerator
import com.google.ai.edge.litert.CompiledModel
import com.google.ai.edge.litert.Environment
import com.google.ai.edge.litert.TensorBuffer
import java.io.File

/**
 * The on-device Fluid Speech Pro pipeline: mel front end, encoder and greedy TDT decoder through
 * LiteRT, behind one thread-safe API. Each window goes to the smallest bucket that holds it; the
 * accelerator falls back from the Qualcomm NPU to the GPU to the CPU, and the CPU is always the last
 * resort. Loading and inference run on one lock, and [close] releases every native handle.
 */
object LocalSttEngine {
    data class SttResult(
        val text: String,
        val tokens: Int,
        val audioMs: Long,
        val elapsedMs: Long,
        val rtf: Float,
        val backend: String,
    )

    private const val MEL_INPUTS = "audio,n_valid"
    private const val TOKENIZER = "tokenizer.json"
    private const val DECODER = "fluid_speech_pro_decoder_i8.tflite"

    private var environment: Environment? = null
    private var loaded: Loaded? = null

    /** Whether a model is ready on the phone; false says what is missing. */
    fun ready(context: Context, model: String? = LocalModelStore.selected(context)): Result<Unit> {
        val id = model
            ?: return Result.failure(IllegalStateException("Choose a transcription model first."))
        val model = LocalSttModels.model(id)
            ?: return Result.failure(IllegalStateException("Choose a transcription model first."))
        if (model.files.isEmpty() || !LocalModelStore.isReady(context, id)) {
            return Result.failure(
                IllegalStateException("Download ${model.title} in Settings › Dictation first."),
            )
        }
        return Result.success(Unit)
    }

    /** Hears a recording's words locally and answers the text. */
    @Synchronized
    fun transcribeWav(
        context: Context,
        wav: ByteArray,
        model: String? = LocalModelStore.selected(context),
    ): SttResult = transcribe(context, LocalSttAudio.floatFromWav(wav), model)

    /** Hears the samples with `model`: the chosen one, unless Developer's Dictation test names another. */
    @Synchronized
    fun transcribe(
        context: Context,
        samples: FloatArray,
        model: String? = LocalModelStore.selected(context),
    ): SttResult {
        val id = model ?: throw IllegalStateException("Choose a transcription model first.")
        val chosen = LocalSttModels.model(id)
            ?: throw IllegalStateException("Choose a transcription model first.")
        if (chosen.engine == LocalSttModels.ENGINE_ONNX) return transcribePeel(context, chosen, samples)
        val active = ensureLoaded(context, id)
        val started = System.nanoTime()
        val texts = ArrayList<String>()
        var tokenCount = 0
        var start = 0
        while (start < samples.size) {
            val count = minOf(LocalSttAudio.WINDOW, samples.size - start)
            if (count >= LocalSttAudio.MIN_SAMPLES) {
                val (text, tokens) = transcribeWindow(active, samples, start, count)
                if (text.isNotBlank()) texts.add(text)
                tokenCount += tokens
            }
            start += LocalSttAudio.WINDOW
        }
        val elapsedMs = (System.nanoTime() - started) / 1_000_000
        val audioMs = samples.size * 1000L / LocalSttAudio.RATE
        val rtf = if (audioMs <= 0) 0f else (elapsedMs.toFloat() / audioMs.toFloat())
        return SttResult(
            text = texts.joinToString(" "),
            tokens = tokenCount,
            audioMs = audioMs,
            elapsedMs = elapsedMs,
            rtf = rtf,
            backend = active.backend,
        )
    }

    /** Whether the transcription model is loaded in this process right now. */
    @Synchronized
    fun loaded(): Boolean = loaded != null || PeelEngine.loaded()

    /**
     * Frees room for the transcription model before a take is heard. This model is 0.6–1.2 GB and the
     * Smart model holds another 0.5–1.3 GB: the Smart model stays loaded from the last take only while
     * the phone has room for both ([ModelRoom]), and is released first otherwise.
     */
    fun makeRoom(context: Context, model: String? = LocalModelStore.selected(context)) {
        if (loaded() || !LocalSmartEngine.isLoaded()) return
        val bytes = model
            ?.let { LocalSttModels.model(it) }
            ?.let { LocalSttModels.totalBytes(it) + ModelRoom.SPEECH_WORK_BYTES }
            ?: return
        if (LocalModelStore.roomBeside(context, bytes)) {
            Log.i("gots-smart", "Keeping the cleanup model loaded beside the transcription.")
            return
        }
        Log.i("gots-smart", "Releasing the cleanup model to make room for the transcription.")
        LocalSmartEngine.close()
    }

    /**
     * Gives back both on-device models when the system asks for memory (`onTrimMemory`), so a phone
     * that runs short frees them before it kills anything. Off the caller's thread: a model in use
     * finishes its take first, and the next take loads it again.
     */
    fun onTrim(level: Int) {
        if (!ModelRoom.releaseOnTrim(level)) return
        if (!loaded() && !LocalSmartEngine.isLoaded()) return
        Thread(
            {
                Log.i("gots-smart", "The system asked for memory (level $level); releasing the on-device models.")
                close()
                LocalSmartEngine.close()
            },
            "gots-model-trim",
        ).start()
    }

    @Synchronized
    fun close() {
        loaded?.close()
        loaded = null
        PeelEngine.close()
        environment?.let { runCatching { it.close() } }
        environment = null
    }

    /**
     * The experimental Peel Listen 1 hears the take through its own three ONNX graphs, so nothing of
     * the LiteRT pipeline is loaded beside it — a phone holds one on-device model at a time (ADR 0284).
     */
    private fun transcribePeel(
        context: Context,
        model: LocalSttModels.SttModel,
        samples: FloatArray,
    ): SttResult {
        ready(context, model.id).getOrThrow()
        loaded?.close()
        loaded = null
        val heard = PeelEngine.transcribe(LocalModelStore.dir(context, model.id), samples)
        return SttResult(
            text = heard.text,
            tokens = heard.tokens,
            audioMs = heard.audioMs,
            elapsedMs = heard.elapsedMs,
            rtf = if (heard.audioMs <= 0) 0f else heard.elapsedMs.toFloat() / heard.audioMs,
            backend = "onnxruntime",
        )
    }

    /** Releases the model where it is not `id`: the test is over, so its weights only take room. */
    @Synchronized
    fun closeUnless(id: String?) {
        if (loaded != null && loaded?.id != id) close()
        // The test's model is over too when it is not the experimental one.
        if (PeelEngine.loaded() && id != LocalSttModels.PEEL_ID) PeelEngine.close()
    }

    private fun ensureLoaded(context: Context, id: String): Loaded {
        loaded?.let { if (it.id == id) return it }
        loaded?.close()
        loaded = null
        // One on-device model at a time: the experimental model's graphs go before these load.
        PeelEngine.close()
        val model = LocalSttModels.model(id)
            ?: throw IllegalStateException("Choose a transcription model first.")
        ready(context, id).getOrThrow()
        val folder = LocalModelStore.dir(context, id)
        val tokenizer = LocalSttTokenizer.fromFile(File(folder, TOKENIZER))
        val env = environment ?: createEnvironment(context).also { environment = it }
        val accelerators = ArrayList<Accelerator>()
        if (LocalSttModels.isGpu(model)) {
            if (isQualcomm()) accelerators.add(Accelerator.NPU)
            accelerators.add(Accelerator.GPU)
        }
        accelerators.add(Accelerator.CPU)
        var last: Throwable? = null
        for (accelerator in accelerators) {
            try {
                val built = build(model, folder, env, accelerator, tokenizer)
                loaded = built
                return built
            } catch (error: Throwable) {
                last = error
            }
        }
        throw IllegalStateException(
            "Local transcription couldn't start: ${last?.message ?: "unknown error"}",
            last,
        )
    }

    private fun isQualcomm(): Boolean {
        val hardware = Build.HARDWARE.orEmpty().lowercase()
        val soc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Build.SOC_MANUFACTURER.orEmpty().lowercase()
        } else {
            ""
        }
        return hardware.contains("qcom") || soc.contains("qualcomm")
    }

    private fun createEnvironment(context: Context): Environment {
        val libs = context.applicationInfo.nativeLibraryDir
        if (libs.isNotBlank()) {
            val options = mapOf(
                Environment.Option.DispatchLibraryDir to libs,
                Environment.Option.CompilerPluginLibraryDir to libs,
            )
            runCatching { return Environment.create(context, options) }
        }
        return Environment.create(context)
    }

    private fun options(accelerator: Accelerator): CompiledModel.Options {
        return when (accelerator) {
            Accelerator.CPU -> CompiledModel.Options(Accelerator.CPU).apply {
                cpuOptions = CompiledModel.CpuOptions(
                    numThreads = Runtime.getRuntime().availableProcessors().coerceIn(2, 8),
                )
            }
            Accelerator.GPU -> CompiledModel.Options(Accelerator.GPU).apply {
                gpuOptions = CompiledModel.GpuOptions()
            }
            Accelerator.NPU -> CompiledModel.Options(Accelerator.NPU).apply {
                qualcommOptions = CompiledModel.QualcommOptions()
            }
            else -> CompiledModel.Options(accelerator)
        }
    }

    private fun build(
        model: LocalSttModels.SttModel,
        folder: File,
        env: Environment,
        accelerator: Accelerator,
        tokenizer: LocalSttTokenizer,
    ): Loaded {
        val opts = options(accelerator)
        val cpu = options(Accelerator.CPU)
        val buckets = ArrayList<Bucket>()
        var decoder: Decoder? = null
        try {
            for (secs in LocalSttAudio.BUCKETS) {
                val melFile = File(folder, "fluid_speech_pro_mel_${secs}s.tflite")
                val encName = model.encoders.first { it.contains("_${secs}s_") }
                val encFile = File(folder, encName)
                val melModel = CompiledModel.create(melFile.path, cpu, env)
                val mel = try {
                    Signature(melModel, listOf("serving_default", ""), listOf("audio", "n_valid"), listOf("features", "mel_mask", "frame_mask"))
                } catch (error: Throwable) {
                    runCatching { melModel.close() }
                    throw error
                }
                val encModel = try {
                    CompiledModel.create(encFile.path, opts, env)
                } catch (error: Throwable) {
                    mel.close()
                    runCatching { melModel.close() }
                    throw error
                }
                val enc = try {
                    Signature(encModel, listOf("serving_default", ""), listOf("features", "mel_mask"), listOf("enc"))
                } catch (error: Throwable) {
                    mel.close()
                    runCatching { melModel.close() }
                    runCatching { encModel.close() }
                    throw error
                }
                buckets.add(Bucket(secs, melModel, mel, encModel, enc))
            }
            val decModel = CompiledModel.create(File(folder, DECODER).path, cpu, env)
            decoder = try {
                Decoder(
                    decModel,
                    Signature(decModel, listOf("predict"), listOf("token", "h", "c"), listOf("dec_out", "h_out", "c_out")),
                    Signature(decModel, listOf("joint"), listOf("enc_frame", "dec_out"), listOf("logits")),
                )
            } catch (error: Throwable) {
                runCatching { decModel.close() }
                throw error
            }
            return Loaded(model.id, accelerator.name, tokenizer, buckets, decoder)
        } catch (error: Throwable) {
            decoder?.close()
            buckets.forEach { runCatching { it.close() } }
            throw error
        }
    }

    private fun transcribeWindow(
        active: Loaded,
        samples: FloatArray,
        start: Int,
        count: Int,
    ): Pair<String, Int> {
        val bucket = active.bucketFor(count)
        val bucketSamples = bucket.seconds * LocalSttAudio.RATE
        val padded = LocalSttAudio.padWindow(samples, start, count, bucketSamples)
        bucket.mel.inputs["audio"]!!.writeFloat(padded)
        bucket.mel.inputs["n_valid"]!!.writeInt(intArrayOf(count))
        bucket.mel.run()
        val features = bucket.mel.outputs["features"]!!.readFloat()
        val melMask = bucket.mel.outputs["mel_mask"]!!.readFloat()
        val frameMask = bucket.mel.outputs["frame_mask"]!!.readFloat()
        val frames = frameMask.sum().toInt().coerceAtLeast(0)
        bucket.encoder.inputs["features"]!!.writeFloat(features)
        bucket.encoder.inputs["mel_mask"]!!.writeFloat(melMask)
        bucket.encoder.run()
        val enc = bucket.encoder.outputs["enc"]!!.readFloat()
        val framesHeld = minOf(frames, enc.size / TdtDecoder.DIM)
        if (framesHeld <= 0) return "" to 0
        val decoder = active.decoder
        val model = object : TdtDecoder.Model {
            override fun predict(token: Int, h: FloatArray, c: FloatArray): FloatArray {
                decoder.predict.inputs["token"]!!.writeInt(intArrayOf(token))
                decoder.predict.inputs["h"]!!.writeFloat(h)
                decoder.predict.inputs["c"]!!.writeFloat(c)
                decoder.predict.run()
                val decOut = decoder.predict.outputs["dec_out"]!!.readFloat()
                decoder.predict.outputs["h_out"]!!.readFloat().copyInto(h)
                decoder.predict.outputs["c_out"]!!.readFloat().copyInto(c)
                return decOut
            }

            override fun joint(encFrame: FloatArray, offset: Int, decOut: FloatArray): FloatArray {
                decoder.joint.inputs["enc_frame"]!!.writeFloat(
                    enc.copyOfRange(offset, offset + TdtDecoder.DIM),
                )
                decoder.joint.inputs["dec_out"]!!.writeFloat(decOut)
                decoder.joint.run()
                return decoder.joint.outputs["logits"]!!.readFloat()
            }
        }
        val result = TdtDecoder.decode(enc, framesHeld, model)
        return active.tokenizer.decode(result.tokenIds) to result.tokenIds.size
    }

    private class Signature(
        model: CompiledModel,
        keys: List<String>,
        inputNames: List<String>,
        outputNames: List<String>,
    ) : AutoCloseable {
        private val model = model
        val key: String
        val inputs: Map<String, TensorBuffer>
        val outputs: Map<String, TensorBuffer>

        init {
            var chosen: String? = null
            var inBuffers: Map<String, TensorBuffer>? = null
            for (candidate in keys) {
                val made = LinkedHashMap<String, TensorBuffer>()
                try {
                    for (name in inputNames) {
                        made[name] = model.createInputBuffer(inputName = name, signature = candidate)
                    }
                    chosen = candidate
                    inBuffers = made
                    break
                } catch (_: Throwable) {
                    made.values.forEach { runCatching { it.close() } }
                }
            }
            val picked = chosen
            val wrote = inBuffers
            if (picked == null || wrote == null) {
                throw IllegalStateException("No matching signature (${keys.joinToString()}).")
            }
            key = picked
            inputs = wrote
            val out = LinkedHashMap<String, TensorBuffer>()
            try {
                for (name in outputNames) {
                    out[name] = model.createOutputBuffer(outputName = name, signature = picked)
                }
            } catch (error: Throwable) {
                out.values.forEach { runCatching { it.close() } }
                wrote.values.forEach { runCatching { it.close() } }
                throw error
            }
            outputs = out
        }

        fun run() {
            model.run(inputs, outputs, key)
        }

        override fun close() {
            inputs.values.forEach { runCatching { it.close() } }
            outputs.values.forEach { runCatching { it.close() } }
        }
    }

    private class Bucket(
        val seconds: Int,
        private val melModel: CompiledModel,
        val mel: Signature,
        private val encModel: CompiledModel,
        val encoder: Signature,
    ) : AutoCloseable {
        override fun close() {
            runCatching { mel.close() }
            runCatching { melModel.close() }
            runCatching { encoder.close() }
            runCatching { encModel.close() }
        }
    }

    private class Decoder(
        private val model: CompiledModel,
        val predict: Signature,
        val joint: Signature,
    ) : AutoCloseable {
        override fun close() {
            runCatching { predict.close() }
            runCatching { joint.close() }
            runCatching { model.close() }
        }
    }

    private class Loaded(
        val id: String,
        val backend: String,
        val tokenizer: LocalSttTokenizer,
        private val buckets: List<Bucket>,
        val decoder: Decoder,
    ) : AutoCloseable {
        fun bucketFor(samples: Int): Bucket {
            val seconds = LocalSttAudio.bucketFor(samples)
            return buckets.firstOrNull { it.seconds == seconds } ?: buckets.last()
        }

        override fun close() {
            buckets.forEach { runCatching { it.close() } }
            runCatching { decoder.close() }
        }
    }
}
