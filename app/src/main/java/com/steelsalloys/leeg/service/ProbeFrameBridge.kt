package com.steelsalloys.leeg.service

import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

enum class ProbeServiceState(val wireValue: String) {
    IDLE("idle"),
    STARTING("starting"),
    CAPTURING("capturing"),
    STOPPING("stopping"),
    ERROR("error"),
}

data class ProbeBridgeSnapshot(
    val state: ProbeServiceState,
    val statusMessage: String,
    val running: Boolean,
    val frameCount: Long,
    val loopbackMirrorEnabled: Boolean,
    val lastError: String?,
    val lastFrame: ProbeTelemetryFrame?,
    val lastFrameJson: String?,
)

/**
 * In-process singleton bridge connecting ProbeCaptureService to MainActivity's
 * native control bar and the WebView `AndroidProbe` JS interface.
 */
object ProbeFrameBridge {
    private val stateRef = AtomicReference(ProbeServiceState.IDLE)
    private val statusRef = AtomicReference("Probe idle")
    private val errorRef = AtomicReference<String?>(null)
    private val frameRef = AtomicReference<ProbeTelemetryFrame?>(null)
    private val frameJsonRef = AtomicReference<String?>(null)
    private val frameCount = AtomicLong(0L)
    private val loopbackEnabled = AtomicBoolean(false)

    private val listeners = CopyOnWriteArraySet<(ProbeBridgeSnapshot) -> Unit>()

    fun isRunning(): Boolean = stateRef.get() == ProbeServiceState.CAPTURING

    fun isLoopbackMirrorEnabled(): Boolean = loopbackEnabled.get()

    fun setLoopbackMirrorEnabled(enabled: Boolean) {
        loopbackEnabled.set(enabled)
        notifyListeners()
    }

    fun snapshot(): ProbeBridgeSnapshot {
        val state = stateRef.get()
        return ProbeBridgeSnapshot(
            state = state,
            statusMessage = statusRef.get(),
            running = state == ProbeServiceState.CAPTURING,
            frameCount = frameCount.get(),
            loopbackMirrorEnabled = loopbackEnabled.get(),
            lastError = errorRef.get(),
            lastFrame = frameRef.get(),
            lastFrameJson = frameJsonRef.get(),
        )
    }

    fun updateState(
        state: ProbeServiceState,
        statusMessage: String,
        error: String? = null,
    ) {
        stateRef.set(state)
        statusRef.set(statusMessage)
        errorRef.set(error)
        notifyListeners()
    }

    fun publishFrame(frame: ProbeTelemetryFrame, json: String = frame.toJsonString()) {
        frameRef.set(frame)
        frameJsonRef.set(json)
        frameCount.incrementAndGet()
        notifyListeners()
    }

    fun resetSession() {
        frameCount.set(0L)
        frameRef.set(null)
        frameJsonRef.set(null)
        errorRef.set(null)
        stateRef.set(ProbeServiceState.IDLE)
        statusRef.set("Probe idle")
        notifyListeners()
    }

    fun addListener(listener: (ProbeBridgeSnapshot) -> Unit) {
        listeners.add(listener)
        listener(snapshot())
    }

    fun removeListener(listener: (ProbeBridgeSnapshot) -> Unit) {
        listeners.remove(listener)
    }

    private fun notifyListeners() {
        val snap = snapshot()
        for (listener in listeners) {
            try {
                listener(snap)
            } catch (_: Exception) {
                // Keep bridge resilient if a listener fails during teardown
            }
        }
    }
}
