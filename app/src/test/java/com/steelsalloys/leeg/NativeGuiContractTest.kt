package com.steelsalloys.leeg

import com.steelsalloys.leeg.service.EegBands
import com.steelsalloys.leeg.service.PressureBandChecks
import com.steelsalloys.leeg.service.PressureHintResult
import com.steelsalloys.leeg.service.ProbeDspAnalyzer
import com.steelsalloys.leeg.service.ShieldDualSecurityInput
import com.steelsalloys.leeg.service.ShieldLowstackPolicy
import com.steelsalloys.leeg.service.TripartiteGateAction
import com.steelsalloys.leeg.service.TripartiteGateInput
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Verifies the native service contracts consumed directly by the pure-Android GUI panels
 * (Probe, Bands/Pressure, Shield/Tripartite) without any WebView or JS bridge layer.
 */
class NativeGuiContractTest {
    @Test
    fun sevenBandIdleDefaultsAndPressureClampingStayConsistent() {
        assertEquals(7, ProbeDspAnalyzer.SEVEN_BANDS.size)
        val clamped = PressureBandChecks.checkEegBands(
            EegBands(delta = -0.2, theta = 0.5, alpha = 0.8, beta = 1.4, gamma = 0.2),
        )
        assertEquals(PressureBandChecks.MIN_BAND, clamped.value.delta, 0.0001)
        assertEquals(PressureBandChecks.MAX_BAND, clamped.value.beta, 0.0001)
        assertEquals(2, clamped.corrections.size)

        val hint = PressureBandChecks.lookupPressureHint(PressureBandChecks.DEFAULT_HINT_SYMBOL)
        assertTrue(hint is PressureHintResult.Found)
    }

    @Test
    fun shieldDualSecurityFailsClosedOnStaticVeto() {
        val blocked = ShieldLowstackPolicy.evaluateDualSecured(
            ShieldDualSecurityInput(
                localPath = "/data/user/0/com.steelsalloys.leeg/files/state.db",
                allowOnlineEgress = false,
                gateInput = TripartiteGateInput(
                    moralStandardValid = true,
                    semanticIntegrityValid = true,
                    institutionalAuditValid = true,
                    humanCheckApproved = true,
                    staticVetoActive = true,
                ),
            ),
        )
        assertFalse(blocked.dualSecured)
        assertEquals(TripartiteGateAction.FORCE_DENY, blocked.gateResult.action)
    }
}
