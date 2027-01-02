package com.steelsalloys.leeg.service

import java.util.Locale
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

data class ProbeBandSpec(
    val label: String,
    val hzRange: String,
    val minHz: Double,
    val maxHz: Double,
)

data class ProbeBandMetric(
    val label: String,
    val hzRange: String,
    val minHz: Double,
    val maxHz: Double,
    val value: Double,
    val peakHold: Double,
    val db: Double,
)

/**
 * On-device telemetry frame matching the exact field names and units of
 * `AudioTelemetryFrame` in `src/services/audioTelemetryService.ts`.
 */
data class ProbeTelemetryFrame(
    val source: String,
    val active: Boolean,
    val sampleRate: Int,
    val fftSize: Int,
    val rmsDb: Double,
    val peakDb: Double,
    val dominantHz: Double,
    val centroidHz: Double,
    val zcrPct: Double,
    val clipping: Boolean,
    val timestampMs: Long,
    val bands: List<ProbeBandMetric>,
    val waveform: FloatArray,
    val spectrum: FloatArray,
) {
    fun toJsonString(): String {
        val sb = StringBuilder(2048)
        sb.append('{')
        sb.append("\"source\":\"").append(escapeJson(source)).append("\",")
        sb.append("\"active\":").append(active).append(',')
        sb.append("\"sampleRate\":").append(sampleRate).append(',')
        sb.append("\"fftSize\":").append(fftSize).append(',')
        sb.append("\"rmsDb\":").append(fmt(rmsDb, 2)).append(',')
        sb.append("\"peakDb\":").append(fmt(peakDb, 2)).append(',')
        sb.append("\"dominantHz\":").append(fmt(dominantHz, 1)).append(',')
        sb.append("\"centroidHz\":").append(fmt(centroidHz, 1)).append(',')
        sb.append("\"zcrPct\":").append(fmt(zcrPct, 2)).append(',')
        sb.append("\"clipping\":").append(clipping).append(',')
        sb.append("\"timestampMs\":").append(timestampMs).append(',')

        sb.append("\"bands\":[")
        for (i in bands.indices) {
            if (i > 0) sb.append(',')
            val b = bands[i]
            sb.append('{')
            sb.append("\"label\":\"").append(escapeJson(b.label)).append("\",")
            sb.append("\"hzRange\":\"").append(escapeJson(b.hzRange)).append("\",")
            sb.append("\"minHz\":").append(fmt(b.minHz, 0)).append(',')
            sb.append("\"maxHz\":").append(fmt(b.maxHz, 0)).append(',')
            sb.append("\"value\":").append(fmt(b.value, 4)).append(',')
            sb.append("\"peakHold\":").append(fmt(b.peakHold, 4)).append(',')
            sb.append("\"db\":").append(fmt(b.db, 2))
            sb.append('}')
        }
        sb.append("],")

        sb.append("\"waveform\":[")
        for (i in waveform.indices) {
            if (i > 0) sb.append(',')
            sb.append(fmt(waveform[i].toDouble(), 4))
        }
        sb.append("],")

        sb.append("\"spectrum\":[")
        for (i in spectrum.indices) {
            if (i > 0) sb.append(',')
            sb.append(fmt(spectrum[i].toDouble(), 4))
        }
        sb.append(']')
        sb.append('}')
        return sb.toString()
    }

    private fun fmt(v: Double, decimals: Int): String {
        val safe = if (v.isFinite()) v else 0.0
        return String.format(Locale.US, "%.${decimals}f", safe)
    }

    private fun escapeJson(raw: String): String =
        raw.replace("\\", "\\\\").replace("\"", "\\\"")

    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is ProbeTelemetryFrame) return false
        return source == other.source &&
            active == other.active &&
            sampleRate == other.sampleRate &&
            fftSize == other.fftSize &&
            rmsDb == other.rmsDb &&
            peakDb == other.peakDb &&
            dominantHz == other.dominantHz &&
            centroidHz == other.centroidHz &&
            zcrPct == other.zcrPct &&
            clipping == other.clipping &&
            timestampMs == other.timestampMs &&
            bands == other.bands &&
            waveform.contentEquals(other.waveform) &&
            spectrum.contentEquals(other.spectrum)
    }

    override fun hashCode(): Int {
        var result = source.hashCode()
        result = 31 * result + active.hashCode()
        result = 31 * result + sampleRate
        result = 31 * result + fftSize
        result = 31 * result + rmsDb.hashCode()
        result = 31 * result + peakDb.hashCode()
        result = 31 * result + dominantHz.hashCode()
        result = 31 * result + centroidHz.hashCode()
        result = 31 * result + zcrPct.hashCode()
        result = 31 * result + clipping.hashCode()
        result = 31 * result + timestampMs.hashCode()
        result = 31 * result + bands.hashCode()
        result = 31 * result + waveform.contentHashCode()
        result = 31 * result + spectrum.contentHashCode()
        return result
    }
}

/**
 * Pure Kotlin 7-band radix-2 FFT analyzer with Hann window and reusable scratch arrays.
 * Zero Android framework imports so unit tests execute directly on the JVM.
 */
class ProbeDspAnalyzer(
    val sampleRate: Int = DEFAULT_SAMPLE_RATE,
    val fftSize: Int = DEFAULT_FFT_SIZE,
) {
    init {
        require(sampleRate >= 8000) { "sampleRate must be >= 8000 Hz" }
        require(fftSize >= 256 && (fftSize and (fftSize - 1)) == 0) {
            "fftSize must be a power of 2 >= 256"
        }
    }

    private val halfBins = fftSize / 2
    private val real = DoubleArray(fftSize)
    private val imag = DoubleArray(fftSize)
    private val magnitudes = DoubleArray(halfBins)
    private val hannWindow = DoubleArray(fftSize)
    private val windowSum: Double
    private val peakHolds = DoubleArray(SEVEN_BANDS.size)

    private val waveformOut = FloatArray(WAVEFORM_POINTS)
    private val spectrumOut = FloatArray(SPECTRUM_BINS)

    init {
        var sum = 0.0
        val denom = (fftSize - 1).toDouble()
        for (i in 0 until fftSize) {
            val w = 0.5 * (1.0 - cos((2.0 * PI * i) / denom))
            hannWindow[i] = w
            sum += w
        }
        windowSum = max(1.0, sum)
    }

    fun reset() {
        peakHolds.fill(0.0)
        real.fill(0.0)
        imag.fill(0.0)
        magnitudes.fill(0.0)
        waveformOut.fill(0f)
        spectrumOut.fill(0f)
    }

    /**
     * Analyzes normalized mono PCM samples in [-1.0, 1.0]. Length may be >= or < [fftSize].
     */
    fun analyzePcm(
        samples: FloatArray,
        sampleCount: Int = samples.size,
        timestampMs: Long = System.currentTimeMillis(),
        source: String = "MIC",
    ): ProbeTelemetryFrame {
        val count = min(sampleCount, min(samples.size, fftSize))
        var sumSq = 0.0
        var peakAbs = 0.0
        var zeroCrossings = 0
        var prevSample = 0.0

        for (i in 0 until fftSize) {
            val s = if (i < count) {
                val raw = samples[i].toDouble()
                if (raw.isFinite()) raw.coerceIn(-1.0, 1.0) else 0.0
            } else {
                0.0
            }
            if (i < count) {
                sumSq += s * s
                val a = abs(s)
                if (a > peakAbs) peakAbs = a
                if (i > 0 && ((prevSample >= 0.0 && s < 0.0) || (prevSample < 0.0 && s >= 0.0))) {
                    zeroCrossings += 1
                }
                prevSample = s
            }
            real[i] = s * hannWindow[i]
            imag[i] = 0.0
        }

        val rms = if (count > 0) sqrt(sumSq / count) else 0.0
        val rmsDb = toDb(rms)
        val peakDb = toDb(peakAbs)
        val clipping = peakAbs >= 0.985
        val zcrPct = if (count > 1) (zeroCrossings.toDouble() / (count - 1).toDouble()) * 100.0 else 0.0

        // Downsample time-domain waveform to 128 points
        for (i in 0 until WAVEFORM_POINTS) {
            val srcIdx = if (count > 1) {
                ((i.toDouble() / (WAVEFORM_POINTS - 1)) * (count - 1)).toInt().coerceIn(0, count - 1)
            } else {
                0
            }
            waveformOut[i] = if (count > 0) samples[srcIdx].coerceIn(-1f, 1f) else 0f
        }

        fftInPlace(real, imag)

        val binHz = sampleRate.toDouble() / fftSize.toDouble()
        val scale = 2.0 / windowSum
        var magSum = 0.0
        var weightedFreqSum = 0.0
        var domBin = 1
        var domMag = 0.0

        for (bin in 0 until halfBins) {
            val re = real[bin]
            val im = imag[bin]
            val mag = sqrt(re * re + im * im) * scale
            magnitudes[bin] = mag
            if (bin >= 1) {
                val freq = bin * binHz
                if (freq in 20.0..16000.0) {
                    magSum += mag
                    weightedFreqSum += mag * freq
                    if (mag > domMag) {
                        domMag = mag
                        domBin = bin
                    }
                }
            }
        }

        val dominantHz = if (domMag > 1e-5) domBin * binHz else 0.0
        val centroidHz = if (magSum > 1e-5) weightedFreqSum / magSum else 0.0

        // Compute 7 frequency bands matching DEFAULT_AUDIO_BANDS
        val bands = ArrayList<ProbeBandMetric>(SEVEN_BANDS.size)
        for (idx in SEVEN_BANDS.indices) {
            val spec = SEVEN_BANDS[idx]
            val lowBin = max(1, (spec.minHz / binHz).toInt())
            val highBin = min(halfBins - 1, max(lowBin, (spec.maxHz / binHz).toInt()))
            var bandEnergySum = 0.0
            var binCount = 0
            for (b in lowBin..highBin) {
                bandEnergySum += magnitudes[b] * magnitudes[b]
                binCount += 1
            }
            val bandRms = if (binCount > 0) sqrt(bandEnergySum / binCount) else 0.0
            val bandDb = toDb(bandRms)
            // Map [-84 dBFS .. -12 dBFS] into normalized [0 .. 1]
            val norm = ((bandDb + 84.0) / 72.0).coerceIn(0.0, 1.0)
            val decayed = max(norm, peakHolds[idx] * PEAK_DECAY_PER_FRAME)
            peakHolds[idx] = decayed
            bands.add(
                ProbeBandMetric(
                    label = spec.label,
                    hzRange = spec.hzRange,
                    minHz = spec.minHz,
                    maxHz = spec.maxHz,
                    value = norm,
                    peakHold = decayed,
                    db = bandDb,
                ),
            )
        }

        // Compute 64 log-spaced spectrum bars from 24 Hz to 16 kHz
        val logMin = ln(24.0)
        val logMax = ln(min(16000.0, sampleRate / 2.0 - 1.0))
        for (i in 0 until SPECTRUM_BINS) {
            val t0 = i.toDouble() / SPECTRUM_BINS
            val t1 = (i + 1).toDouble() / SPECTRUM_BINS
            val f0 = exp(logMin + (logMax - logMin) * t0)
            val f1 = exp(logMin + (logMax - logMin) * t1)
            val b0 = max(1, (f0 / binHz).toInt())
            val b1 = min(halfBins - 1, max(b0, (f1 / binHz).toInt()))
            var peak = 0.0
            for (b in b0..b1) {
                if (magnitudes[b] > peak) peak = magnitudes[b]
            }
            val barDb = toDb(peak)
            spectrumOut[i] = ((barDb + 84.0) / 72.0).coerceIn(0.0, 1.0).toFloat()
        }

        return ProbeTelemetryFrame(
            source = source,
            active = rmsDb > -88.0,
            sampleRate = sampleRate,
            fftSize = fftSize,
            rmsDb = rmsDb,
            peakDb = peakDb,
            dominantHz = dominantHz,
            centroidHz = centroidHz,
            zcrPct = zcrPct,
            clipping = clipping,
            timestampMs = timestampMs,
            bands = bands,
            waveform = waveformOut.copyOf(),
            spectrum = spectrumOut.copyOf(),
        )
    }

    /**
     * Converts 16-bit PCM Shorts into normalized FloatArray [-1.0, 1.0] and runs [analyzePcm].
     */
    fun analyzePcm16(
        pcm: ShortArray,
        sampleCount: Int = pcm.size,
        timestampMs: Long = System.currentTimeMillis(),
        source: String = "MIC",
    ): ProbeTelemetryFrame {
        val count = min(sampleCount, min(pcm.size, fftSize))
        val floats = FloatArray(count)
        for (i in 0 until count) {
            floats[i] = (pcm[i].toFloat() / 32768.0f).coerceIn(-1f, 1f)
        }
        return analyzePcm(floats, count, timestampMs, source)
    }

    private fun fftInPlace(re: DoubleArray, im: DoubleArray) {
        val n = re.size
        // Bit-reversal permutation
        var j = 0
        for (i in 1 until n) {
            var bit = n shr 1
            while ((j and bit) != 0) {
                j = j xor bit
                bit = bit shr 1
            }
            j = j xor bit
            if (i < j) {
                val tr = re[i]
                re[i] = re[j]
                re[j] = tr
                val ti = im[i]
                im[i] = im[j]
                im[j] = ti
            }
        }

        // Iterative Danielson-Lanczos butterflies
        var len = 2
        while (len <= n) {
            val ang = -2.0 * PI / len
            val wLenRe = cos(ang)
            val wLenIm = sin(ang)
            val half = len / 2
            var i = 0
            while (i < n) {
                var wRe = 1.0
                var wIm = 0.0
                for (k in 0 until half) {
                    val uRe = re[i + k]
                    val uIm = im[i + k]
                    val vRe = re[i + k + half] * wRe - im[i + k + half] * wIm
                    val vIm = re[i + k + half] * wIm + im[i + k + half] * wRe
                    re[i + k] = uRe + vRe
                    im[i + k] = uIm + vIm
                    re[i + k + half] = uRe - vRe
                    im[i + k + half] = uIm - vIm
                    val nextRe = wRe * wLenRe - wIm * wLenIm
                    wIm = wRe * wLenIm + wIm * wLenRe
                    wRe = nextRe
                }
                i += len
            }
            len = len shl 1
        }
    }

    private fun toDb(linear: Double): Double {
        if (!linear.isFinite() || linear <= 1e-5) return MIN_DB
        return max(MIN_DB, min(0.0, 20.0 * log10(linear)))
    }

    companion object {
        const val DEFAULT_SAMPLE_RATE = 44100
        const val DEFAULT_FFT_SIZE = 2048
        const val WAVEFORM_POINTS = 128
        const val SPECTRUM_BINS = 64
        const val MIN_DB = -96.0
        private const val PEAK_DECAY_PER_FRAME = 0.985

        /** Exact 7-band layout mirroring DEFAULT_AUDIO_BANDS in audioTelemetryService.ts. */
        val SEVEN_BANDS: List<ProbeBandSpec> = listOf(
            ProbeBandSpec("SUB", "20-60 Hz", 20.0, 60.0),
            ProbeBandSpec("BASS", "60-250 Hz", 60.0, 250.0),
            ProbeBandSpec("L-MID", "250-500 Hz", 250.0, 500.0),
            ProbeBandSpec("MID", "500-2 kHz", 500.0, 2000.0),
            ProbeBandSpec("U-MID", "2-4 kHz", 2000.0, 4000.0),
            ProbeBandSpec("PRES", "4-6 kHz", 4000.0, 6000.0),
            ProbeBandSpec("BRIL", "6-16 kHz", 6000.0, 16000.0),
        )
    }
}
