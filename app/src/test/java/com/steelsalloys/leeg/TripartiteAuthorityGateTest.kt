package com.steelsalloys.leeg

import com.steelsalloys.leeg.service.AuthorityTier
import com.steelsalloys.leeg.service.PipelineStage
import com.steelsalloys.leeg.service.TripartiteAuthorityGate
import com.steelsalloys.leeg.service.TripartiteGateAction
import com.steelsalloys.leeg.service.TripartiteGateInput
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TripartiteAuthorityGateTest {
    @Test
    fun allowSignWhenAllTiersAndHumanConsentPass() {
        val result = TripartiteAuthorityGate.evaluate(
            TripartiteGateInput(
                moralStandardValid = true,
                semanticIntegrityValid = true,
                institutionalAuditValid = true,
                humanCheckApproved = true,
            ),
        )
        assertEquals(TripartiteGateAction.ALLOW_SIGN, result.action)
        assertEquals(PipelineStage.ANALYTICAL_SIGN, result.nextStage)
        assertNull(result.blockingTier)
    }

    @Test
    fun staticVetoAlwaysFailsClosed() {
        val result = TripartiteAuthorityGate.evaluate(
            TripartiteGateInput(
                moralStandardValid = true,
                semanticIntegrityValid = true,
                institutionalAuditValid = true,
                humanCheckApproved = true,
                staticVetoActive = true,
            ),
        )
        assertEquals(TripartiteGateAction.FORCE_DENY, result.action)
        assertEquals(PipelineStage.DEFENSE, result.nextStage)
        assertEquals(AuthorityTier.OMEGA, result.blockingTier)
    }

    @Test
    fun missingHumanConsentFailsClosed() {
        val result = TripartiteAuthorityGate.evaluate(
            TripartiteGateInput(
                moralStandardValid = true,
                semanticIntegrityValid = true,
                institutionalAuditValid = true,
                humanCheckApproved = false,
            ),
        )
        assertEquals(TripartiteGateAction.FORCE_DENY, result.action)
        assertEquals(AuthorityTier.OMEGA, result.blockingTier)
        assertTrue(result.reason.contains("human check"))
    }

    @Test
    fun reroutesUpToMaxLoopCyclesThenDenies() {
        val first = TripartiteAuthorityGate.evaluate(
            TripartiteGateInput(
                moralStandardValid = true,
                semanticIntegrityValid = false,
                institutionalAuditValid = true,
                loopCycleCount = 0,
            ),
        )
        assertEquals(TripartiteGateAction.REROUTE_TO_FLUID, first.action)
        assertEquals(1, first.nextLoopCycleCount)
        assertEquals(AuthorityTier.DELTA, first.blockingTier)

        val finalAttempt = TripartiteAuthorityGate.evaluate(
            TripartiteGateInput(
                moralStandardValid = true,
                semanticIntegrityValid = false,
                institutionalAuditValid = true,
                loopCycleCount = TripartiteAuthorityGate.MAX_LOOP_CYCLES,
            ),
        )
        assertEquals(TripartiteGateAction.FORCE_DENY, finalAttempt.action)
        assertEquals(PipelineStage.DEFENSE, finalAttempt.nextStage)
    }

    @Test
    fun intercycleRetainsAnnotatedRecordWhenDeltaPrevailsOverDiamond() {
        val report = TripartiteAuthorityGate.runFourPhaseIntercycle(
            input = TripartiteGateInput(
                moralStandardValid = true,
                semanticIntegrityValid = false,
                institutionalAuditValid = true,
            ),
        )
        assertTrue(report.contradictionFound)
        assertEquals(AuthorityTier.DELTA, report.prevailingTier)
        assertTrue(report.retainedAnnotatedRecord)
        assertEquals(4, report.phasesCompleted.size)
        assertFalse(report.elenchusProbes[1].passed)
    }
}
