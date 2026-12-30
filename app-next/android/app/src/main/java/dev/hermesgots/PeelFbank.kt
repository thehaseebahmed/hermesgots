package dev.hermesgots

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.pow

/**
 * The 80 log-mel energies a zipformer encoder is trained on, in kaldi's own frame rules: a 25 ms
 * Povey-windowed frame every 10 ms, DC removed, pre-emphasised at 0.97, and 80 triangular mel
 * filters between 20 Hz and 400 Hz below Nyquist over a 512-point spectrum, then the natural log
 * with kaldi's floor. Peel Listen 1's three ONNX graphs take these frames, not audio.
 *
 * Pure arithmetic and no Android imports, so the JVM tests pin the framing and the floor without a
 * phone, and `bench/peel/` runs the same class against the model.
 */
object PeelFbank {
    const val RATE = 16_000
    /** 25 ms. */
    const val FRAME = 400
    /** 10 ms. */
    const val SHIFT = 160
    const val FFT = 512
    const val BINS = 80
    const val LOW_HZ = 20.0
    /** Below Nyquist. */
    const val HIGH_HZ = -400.0
    /** `std::numeric_limits<float>::epsilon()`, kaldi's log floor. */
    const val EPSILON = 1.19209290e-07f

    /** The frames a recording of `samples` samples makes, an edge-snipped frame never shortened. */
    fun frames(samples: Int): Int = if (samples < FRAME) 0 else (samples - FRAME) / SHIFT + 1

    private val window = DoubleArray(FRAME) { index ->
        (0.5 - 0.5 * cos(2.0 * PI * index / (FRAME - 1))).pow(0.85)
    }

    private fun mel(hz: Double): Double = 1127.0 * ln(1.0 + hz / 700.0)

    private fun hertz(from: Double): Double = 700.0 * (kotlin.math.exp(from / 1127.0) - 1.0)

    /** Each mel bin's weights over the positive-frequency spectrum, as non-zero spans. */
    private val banks: Array<Pair<IntArray, DoubleArray>> = run {
        val nyquist = 0.5 * RATE
        val high = if (HIGH_HZ <= 0.0) nyquist + HIGH_HZ else HIGH_HZ
        val lowMel = mel(LOW_HZ)
        val highMel = mel(high)
        val centres = DoubleArray(BINS + 2) { lowMel + (highMel - lowMel) * it / (BINS + 1) }
        val size = FFT / 2 + 1
        Array(BINS) { bin ->
            val left = centres[bin]
            val middle = centres[bin + 1]
            val right = centres[bin + 2]
            val index = IntArray(size)
            val weight = DoubleArray(size)
            var held = 0
            for (k in 0 until size) {
                val at = mel(k.toDouble() * RATE / FFT)
                if (at > left && at < right) {
                    index[held] = k
                    weight[held] = if (at <= middle) {
                        (at - left) / (middle - left)
                    } else {
                        (right - at) / (right - middle)
                    }
                    held += 1
                }
            }
            index.copyOf(held) to weight.copyOf(held)
        }
    }

    /**
     * Writes the features of `count` samples from `samples[from]` into `out`, row-major
     * `frames × BINS`. `out` must hold `frames(count) * BINS` floats.
     */
    fun features(samples: FloatArray, from: Int, count: Int, out: FloatArray) {
        val made = frames(count)
        require(made * BINS <= out.size) {
            "A feature buffer of ${out.size} floats cannot hold $made frames."
        }
        val real = DoubleArray(FFT)
        val imaginary = DoubleArray(FFT)
        val power = DoubleArray(FFT / 2 + 1)
        for (frame in 0 until made) {
            val start = from + frame * SHIFT
            var mean = 0.0
            for (index in 0 until FRAME) mean += samples[start + index]
            mean /= FRAME
            var previous = 0.0
            for (index in 0 until FRAME) {
                val at = samples[start + index] - mean
                real[index] = (if (index == 0) at else at - 0.97 * previous) * window[index]
                previous = at
                imaginary[index] = 0.0
            }
            for (index in FRAME until FFT) {
                real[index] = 0.0
                imaginary[index] = 0.0
            }
            fft(real, imaginary)
            for (k in power.indices) {
                power[k] = real[k] * real[k] + imaginary[k] * imaginary[k]
            }
            for (bin in 0 until BINS) {
                val (index, weight) = banks[bin]
                var energy = 0.0
                for (at in index.indices) energy += weight[at] * power[index[at]]
                out[frame * BINS + bin] = ln(maxOf(energy, EPSILON.toDouble())).toFloat()
            }
        }
    }

    /** In-place radix-2 FFT of [FFT] samples. */
    private fun fft(real: DoubleArray, imaginary: DoubleArray) {
        val size = real.size
        var j = 0
        for (i in 1 until size) {
            var bit = size shr 1
            while (j and bit != 0) {
                j = j xor bit
                bit = bit shr 1
            }
            j = j or bit
            if (i < j) {
                real[i] = real[j].also { real[j] = real[i] }
                imaginary[i] = imaginary[j].also { imaginary[j] = imaginary[i] }
            }
        }
        var half = 1
        while (half < size) {
            val step = -PI / half
            for (start in 0 until size step 2 * half) {
                for (k in 0 until half) {
                    val angle = step * k
                    val cosAt = cos(angle)
                    val sinAt = kotlin.math.sin(angle)
                    val even = start + k
                    val odd = even + half
                    val oddReal = real[odd] * cosAt - imaginary[odd] * sinAt
                    val oddImaginary = real[odd] * sinAt + imaginary[odd] * cosAt
                    real[odd] = real[even] - oddReal
                    imaginary[odd] = imaginary[even] - oddImaginary
                    real[even] += oddReal
                    imaginary[even] += oddImaginary
                }
            }
            half = half shl 1
        }
    }
}
