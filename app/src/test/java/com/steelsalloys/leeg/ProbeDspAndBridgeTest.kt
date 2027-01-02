package com.steelsalloys.leeg

import com.steelsalloys.leeg.service.ProbeDspAnalyzer
import com.steelsalloys.leeg.service.ProbeDspEngine
import com.steelsalloys.leeg.service.ProbeFrameBridge
import com.steelsalloys.leeg.service.ProbeServiceState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin

class ProbeDspAndBridgeTest {
    @Test
    fun sevenBandLayoutMatchesSharedContract() {
        val expected = listOf(
            "SUB" to "20-60 Hz",
            "BASS" to "60-250 Hz",
            "L-MID" to "250-500 Hz",
            "MID" to "500-2 kHz",
            "U-MID" to "2-4 kHz",
            "PRES" to "4-6 kHz",
            "BRIL" to "6-16 kHz",
        )
        val actual = ProbeDspAnalyzer.SEVEN_BANDS.map { it.label to it.hzRange }
        assertEquals(expected, actual)
    }

    @Test
    fun detects1000HzSineWaveAndMidBandEnergy() {
        val sampleRate = ProbeDspAnalyzer.DEFAULT_SAMPLE_RATE
        val fftSize = ProbeDspAnalyzer.DEFAULT_FFT_SIZE
        val analyzer = ProbeDspAnalyzer(sampleRate, fftSize)
        val pcm = FloatArray(fftSize) { i ->
            (0.5 * sin(2.0 * PI * 1000.0 * i / sampleRate)).toFloat()
        }

        val frame = analyzer.analyzePcm(pcm, timestampMs = 123456789L)
        assertEquals("MIC", frame.source)
        assertTrue(frame.active)
        assertFalse(frame.clipping)
        assertEquals(sampleRate, frame.sampleRate)
        assertEquals(fftSize, frame.fftSize)
        assertEquals(7, frame.bands.size)
        assertEquals(128, frame.waveform.size)
        assertEquals(64, frame.spectrum.size)

        // Bin spacing is ~21.53 Hz, so dominantHz should land close to 1000 Hz
        assertTrue("dominantHz=${frame.dominantHz}", abs(frame.dominantHz - 1000.0) < 35.0)
        assertTrue("centroidHz=${frame.centroidHz}", abs(frame.centroidHz - 1000.0) < 120.0)
        assertTrue("rmsDb=${frame.rmsDb}", frame.rmsDb > -12.0 && frame.rmsDb < -6.0)

        val midBand = frame.bands[3]
        assertEquals("MID", midBand.label)
        assertTrue("MID band should dominate at 1 kHz, got ${midBand.value}", midBand.value > 0.65)
        assertTrue("SUB band should stay low at 1 kHz, got ${frame.bands[0].value}", frame.bands[0].value < 0.25)

        val json = frame.toJsonString()
        listOf(
            "\"source\":\"MIC\"",
            "\"active\":true",
            "\"sampleRate\":44100",
            "\"fftSize\":2048",
            "\"rmsDb\":",
            "\"peakDb\":",
            "\"dominantHz\":",
            "\"centroidHz\":",
            "\"zcrPct\":",
            "\"clipping\":false",
            "\"timestampMs\":123456789",
            "\"bands\":[",
            "\"waveform\":[",
            "\"spectrum\":[",
        ).forEach { token ->
            assertTrue("Missing JSON field $token", json.contains(token))
        }
    }

    @Test
    fun detectsSilenceAndClippingAccurately() {
        val analyzer = ProbeDspAnalyzer()
        val silent = analyzer.analyzePcm16(ShortArray(ProbeDspAnalyzer.DEFAULT_FFT_SIZE))
        assertFalse(silent.active)
        assertFalse(silent.clipping)
        assertEquals(-96.0, silent.rmsDb, 0.01)

        val clippedPcm = ShortArray(ProbeDspAnalyzer.DEFAULT_FFT_SIZE) { Short.MAX_VALUE }
        val clipped = analyzer.analyzePcm16(clippedPcm)
        assertTrue(clipped.active)
        assertTrue(clipped.clipping)
    }

    @Test
    fun engineWarmsUpLocallyWithoutCapture() {
        ProbeFrameBridge.resetSession()
        ProbeDspEngine.warmUp()
        assertTrue(ProbeDspEngine.isWarm)
        assertFalse(ProbeFrameBridge.isRunning())
        assertEquals(ProbeDspEngine.READY_STATUS, ProbeFrameBridge.snapshot().statusMessage)
    }

    @Test
    fun bridgeTracksStateAndOptInLoopbackDefault() {
        ProbeFrameBridge.resetSession()
        ProbeFrameBridge.setLoopbackMirrorEnabled(false)
        assertFalse(ProbeFrameBridge.isRunning())
        assertFalse(ProbeFrameBridge.isLoopbackMirrorEnabled())

        ProbeFrameBridge.updateState(ProbeServiceState.ERROR, "Permission denied", "RECORD_AUDIO_DENIED")
        val errSnap = ProbeFrameBridge.snapshot()
        assertEquals(ProbeServiceState.ERROR, errSnap.state)
        assertFalse(errSnap.running)
        assertEquals("RECORD_AUDIO_DENIED", errSnap.lastError)

        ProbeFrameBridge.setLoopbackMirrorEnabled(true)
        assertTrue(ProbeFrameBridge.isLoopbackMirrorEnabled())

        ProbeFrameBridge.resetSession()
        ProbeFrameBridge.setLoopbackMirrorEnabled(false)
        assertEquals(ProbeServiceState.IDLE, ProbeFrameBridge.snapshot().state)
    }
}
