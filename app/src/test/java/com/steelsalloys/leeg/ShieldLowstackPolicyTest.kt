package com.steelsalloys.leeg

import com.steelsalloys.leeg.service.ShieldDualSecurityInput
import com.steelsalloys.leeg.service.ShieldLowstackPolicy
import com.steelsalloys.leeg.service.TripartiteGateInput
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ShieldLowstackPolicyTest {
    @Test
    fun rejectsTraversalAndRemoteLocalPaths() {
        assertTrue(ShieldLowstackPolicy.isLocalPathSecured("/data/local/tmp/odm.db"))
        assertTrue(ShieldLowstackPolicy.isLocalPathSecured("sqlite:///data/user/0/app/spect.db"))
        assertFalse(ShieldLowstackPolicy.isLocalPathSecured("/data/../etc/passwd"))
        assertFalse(ShieldLowstackPolicy.isLocalPathSecured("https://example.com/payload.json"))
    }

    @Test
    fun stripsForbiddenSecretIntentKeys() {
        val found = ShieldLowstackPolicy.findForbiddenIntentKeys(
            listOf("safe_flag", "API_KEY", "bearer_token", "user_secret", "label"),
        )
        assertEquals(listOf("API_KEY", "bearer_token", "user_secret"), found)
    }

    @Test
    fun dualSecuredPassesWhenAirgappedCleanAndGateAllows() {
        val verdict = ShieldLowstackPolicy.evaluateDualSecured(
            ShieldDualSecurityInput(
                localPath = "/data/user/0/com.steelsalloys.leeg/files/state.json",
                allowOnlineEgress = false,
                intentExtrasKeys = listOf("screen_mode"),
                gateInput = TripartiteGateInput(
                    moralStandardValid = true,
                    semanticIntegrityValid = true,
                    institutionalAuditValid = true,
                ),
            ),
        )
        assertTrue(verdict.dualSecured)
        assertFalse(verdict.onlineEgressAllowed)
        assertTrue(verdict.summary.contains("AIRGAPPED"))
    }

    @Test
    fun dualSecuredBlocksForbiddenIntentKeys() {
        val verdict = ShieldLowstackPolicy.evaluateDualSecured(
            ShieldDualSecurityInput(
                localPath = "/data/user/0/com.steelsalloys.leeg/files/state.json",
                allowOnlineEgress = false,
                intentExtrasKeys = listOf("auth_header"),
                gateInput = TripartiteGateInput(
                    moralStandardValid = true,
                    semanticIntegrityValid = true,
                    institutionalAuditValid = true,
                ),
            ),
        )
        assertFalse(verdict.dualSecured)
        assertEquals(listOf("auth_header"), verdict.sanitizedForbiddenKeys)
    }
}
