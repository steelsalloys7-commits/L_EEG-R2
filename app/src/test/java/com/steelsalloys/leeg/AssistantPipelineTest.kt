package com.steelsalloys.leeg

import com.steelsalloys.leeg.assistant.AllowlistedDeviceActionExecutor
import com.steelsalloys.leeg.assistant.ApprovalStatus
import com.steelsalloys.leeg.assistant.AssistantNodeId
import com.steelsalloys.leeg.assistant.AssistantSession
import com.steelsalloys.leeg.assistant.CapabilityAvailability
import com.steelsalloys.leeg.assistant.CapabilityRegistry
import com.steelsalloys.leeg.assistant.DeviceAdjustmentOverrides
import com.steelsalloys.leeg.assistant.DeviceCapabilityProfile
import com.steelsalloys.leeg.assistant.IntentRiskLevel
import com.steelsalloys.leeg.assistant.IntentSource
import com.steelsalloys.leeg.assistant.RoutedIntent
import com.steelsalloys.leeg.service.TripartiteGateInput
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AssistantPipelineTest {
    private val sampleProfile = DeviceCapabilityProfile(
        deviceSignature = "test-pixel-api36",
        platformLabel = "Android 16 (API 36)",
        sdkApiLevel = 36,
        speechSttAvailable = true,
        ttsAvailable = true,
        roleAssistantEligible = true,
        offlineOnly = true,
    )

    @Test
    fun readOnlyQueryAutoExecutesWithoutApprovalPrompt() {
        val session = AssistantSession(sampleProfile, DeviceAdjustmentOverrides("Pixel Test"))
        val turn = session.submit("status", IntentSource.TEXT)

        assertNull(turn.approvalRequest)
        assertEquals(IntentRiskLevel.READ_ONLY, turn.intent.riskLevel)
        assertTrue(turn.replyText.contains("Local status OK"))
        assertTrue(turn.ttsStatus.contains("TTS queued"))
        assertTrue(turn.trace.any { it.startsWith("H->D") })
        assertTrue(turn.trace.any { it.startsWith("G->C") })
    }

    @Test
    fun mutatingActionPausesAtUserApprovalGateUntilApproved() {
        val session = AssistantSession(sampleProfile, DeviceAdjustmentOverrides("Pixel Test"))
        val pendingTurn = session.submit("switch shader fractal", IntentSource.TEXT)

        assertEquals(AssistantNodeId.APPROVAL_GATE, pendingTurn.activeNode)
        assertNotNull(pendingTurn.approvalRequest)
        assertEquals(ApprovalStatus.PENDING, pendingTurn.approvalRequest?.status)
        assertNull(pendingTurn.actionResult)

        val approvedTurn = session.decide(pendingTurn.approvalRequest!!, approved = true)
        assertEquals(AssistantNodeId.DEVICE_ACTION, approvedTurn.activeNode)
        assertTrue(approvedTurn.actionResult?.executed == true)
        assertEquals("com.steelsalloys.leeg.ACTION_SET_SHADER", approvedTurn.actionResult?.intentAction)
    }

    @Test
    fun denyingApprovalFailsClosedWithNoExecution() {
        val session = AssistantSession(sampleProfile, DeviceAdjustmentOverrides("Pixel Test"))
        val pendingTurn = session.submit("heal lattice", IntentSource.MENU_AI)
        val deniedTurn = session.decide(pendingTurn.approvalRequest!!, approved = false)

        assertEquals(ApprovalStatus.DENIED, deniedTurn.approvalRequest?.status)
        assertNull(deniedTurn.actionResult)
        assertTrue(deniedTurn.replyText.contains("Denied"))
    }

    @Test
    fun staticAuthorityVetoBlocksEvenAfterApproval() {
        val session = AssistantSession(sampleProfile, DeviceAdjustmentOverrides("Pixel Test"))
        val pendingTurn = session.submit("export audit", IntentSource.TEXT)
        val vetoed = session.decide(
            pendingTurn.approvalRequest!!,
            approved = true,
            authorityInput = TripartiteGateInput(
                moralStandardValid = true,
                semanticIntegrityValid = true,
                institutionalAuditValid = true,
                humanCheckApproved = true,
                staticVetoActive = true,
            ),
        )

        assertEquals(ApprovalStatus.BLOCKED_BY_AUTHORITY, vetoed.approvalRequest?.status)
        assertNull(vetoed.actionResult)
    }

    @Test
    fun localDeviceOverridesDegradeSpeechMuteTtsAndBlockDisabledCapability() {
        val overrides = DeviceAdjustmentOverrides(
            deviceLabel = "API 29 Fallback",
            forceTextOnly = true,
            ttsEnabled = false,
            ttsRate = 2.5f, // should clamp to 1.4f
            requireApprovalForNavigation = true,
            disabledCapabilities = setOf("action.set_shader"),
        )
        val resolved = CapabilityRegistry.resolve(sampleProfile, overrides)
        assertEquals(CapabilityAvailability.FALLBACK, resolved.first { it.descriptor.id == "adapter.speech_stt" }.availability)
        assertEquals(CapabilityAvailability.OVERRIDDEN_OFF, resolved.first { it.descriptor.id == "adapter.tts" }.availability)
        assertEquals(CapabilityAvailability.OVERRIDDEN_OFF, resolved.first { it.descriptor.id == "action.set_shader" }.availability)

        val session = AssistantSession(sampleProfile, overrides)
        val blocked = session.submit("switch shader voronoi", IntentSource.SPEECH)
        assertEquals(ApprovalStatus.BLOCKED_BY_DEVICE, blocked.approvalRequest?.status)
        assertTrue(blocked.trace.any { it.contains("text fallback") })
        assertTrue(blocked.ttsStatus.contains("muted"))

        val navTurn = session.submit("open ops", IntentSource.TEXT)
        assertEquals(IntentRiskLevel.ACTION_MUTATING, navTurn.intent.riskLevel)
        assertEquals(ApprovalStatus.PENDING, navTurn.approvalRequest?.status)
    }

    @Test
    fun unknownIntentFallsBackToLocalMenuAiAndNonAllowlistedActionRejected() {
        val session = AssistantSession(sampleProfile, DeviceAdjustmentOverrides("Pixel Test"))
        val turn = session.submit("make coffee in orbit", IntentSource.TEXT)
        assertEquals("query.menu_help", turn.intent.capabilityId)
        assertTrue(turn.replyText.contains("Local Menu AI ready"))

        val unsafe = AllowlistedDeviceActionExecutor.execute(
            RoutedIntent(
                id = "bad-1",
                rawText = "wipe",
                capabilityId = "action.wipe",
                label = "Unsafe Wipe",
                riskLevel = IntentRiskLevel.ACTION_MUTATING,
                params = emptyMap(),
                source = IntentSource.TEXT,
                androidIntentAction = "android.intent.action.MASTER_CLEAR",
            ),
        )
        assertFalse(unsafe.executed)
    }
}
