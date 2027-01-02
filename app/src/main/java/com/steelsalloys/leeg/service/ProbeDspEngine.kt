package com.steelsalloys.leeg.service

/**
 * Process-wide, fully local DSP engine. It is warmed when the app loads so the first capture
 * has no setup latency; microphone capture itself still starts only from an explicit user action.
 *
 * The analyzer is stateful and not thread-safe: only the active capture loop may call it.
 */
object ProbeDspEngine {
    const val READY_STATUS = "DSP engine ready (local)"

    val analyzer: ProbeDspAnalyzer by lazy {
        ProbeDspAnalyzer(ProbeCaptureService.SAMPLE_RATE_HZ, ProbeCaptureService.FFT_SIZE)
    }

    @Volatile
    var isWarm: Boolean = false
        private set

    /** Initializes the analyzer and runs one silent frame; never touches the microphone. */
    @Synchronized
    fun warmUp() {
        if (isWarm) return
        analyzer.analyzePcm16(ShortArray(ProbeCaptureService.FFT_SIZE))
        analyzer.reset()
        isWarm = true
        if (ProbeFrameBridge.snapshot().state == ProbeServiceState.IDLE) {
            ProbeFrameBridge.updateState(ProbeServiceState.IDLE, READY_STATUS)
        }
    }
}
