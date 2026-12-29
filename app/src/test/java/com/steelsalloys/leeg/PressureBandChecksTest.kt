package com.steelsalloys.leeg

import com.steelsalloys.leeg.service.EegBands
import com.steelsalloys.leeg.service.PressureBandChecks
import com.steelsalloys.leeg.service.PressureHintResult
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PressureBandChecksTest {
    @Test
    fun clampsOutOfRangeAndNonFiniteEegBands() {
        val checked = PressureBandChecks.checkEegBands(
            EegBands(delta = -0.2, theta = 0.45, alpha = Double.NaN, beta = 1.6, gamma = 0.5),
        )
        assertEquals(0.05, checked.value.delta, 0.0001)
        assertEquals(0.45, checked.value.theta, 0.0001)
        assertEquals(0.05, checked.value.alpha, 0.0001)
        assertEquals(1.0, checked.value.beta, 0.0001)
        assertEquals(0.5, checked.value.gamma, 0.0001)
        assertEquals(3, checked.corrections.size)
    }

    @Test
    fun magPressureHonorsEnforcementFlag() {
        val bypassed = PressureBandChecks.checkMagPressure(4.2, enforceRange = false)
        assertEquals(4.2, bypassed.value, 0.0001)
        assertTrue(bypassed.corrections.isEmpty())

        val clamped = PressureBandChecks.checkMagPressure(4.2, enforceRange = true)
        assertEquals(3.0, clamped.value, 0.0001)
        assertEquals(1, clamped.corrections.size)
    }

    @Test
    fun symbolicHintLookupMatchesKnownAndRejectsUnknown() {
        val known = PressureBandChecks.lookupPressureHint("  1++ ")
        assertTrue(known is PressureHintResult.Found)
        assertEquals(PressureBandChecks.DEFAULT_HINT_TEXT, (known as PressureHintResult.Found).hint)

        val unknown = PressureBandChecks.lookupPressureHint("unknown")
        assertTrue(unknown is PressureHintResult.NotFound)
    }
}
