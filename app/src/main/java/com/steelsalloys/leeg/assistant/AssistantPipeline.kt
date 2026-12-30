package com.steelsalloys.leeg.assistant

import com.steelsalloys.leeg.service.TripartiteAuthorityGate
import com.steelsalloys.leeg.service.TripartiteGateAction
import com.steelsalloys.leeg.service.TripartiteGateInput

/**
 * Pure Kotlin cross-compatible Assistant pipeline mirroring the React web track:
 *
 *   INVOCATION (A) -> ROLE_ENTRY / ACTION_ASSIST (B) -> SESSION (C) -> INTENT_ROUTER (D)
 *     -> CAPABILITY_REGISTRY (E) -> { SPEECH_ADAPTER (F) -> D,
 *                                     KNOWLEDGE_MENU_AI (H) -> D,
 *                                     TTS_ADAPTER (G) -> C }
 *     -> APPROVAL_GATE (I) -> DEVICE_ACTION (J)
 */
enum class AssistantNodeId(val code: String) {
    INVOCATION("A"),
    ROLE_ENTRY("B"),
    SESSION("C"),
    INTENT_ROUTER("D"),
    CAPABILITY_REGISTRY("E"),
    SPEECH_ADAPTER("F"),
    TTS_ADAPTER("G"),
    KNOWLEDGE_MENU_AI("H"),
    APPROVAL_GATE("I"),
    DEVICE_ACTION("J"),
}

enum class IntentRiskLevel {
    READ_ONLY,
    ACTION_MUTATING,
}

enum class CapabilityAvailability {
    READY,
    FALLBACK,
    OVERRIDDEN_OFF,
    UNAVAILABLE,
}

enum class IntentSource {
    SPEECH,
    TEXT,
    MENU_AI,
}

enum class ApprovalStatus {
    PENDING,
    APPROVED,
    DENIED,
    BLOCKED_BY_DEVICE,
    BLOCKED_BY_AUTHORITY,
}

data class DeviceCapabilityProfile(
    val deviceSignature: String,
    val platformLabel: String,
    val sdkApiLevel: Int,
    val speechSttAvailable: Boolean,
    val ttsAvailable: Boolean,
    val roleAssistantEligible: Boolean,
    val offlineOnly: Boolean = true,
)

data class DeviceAdjustmentOverrides(
    val deviceLabel: String,
    val forceTextOnly: Boolean = false,
    val ttsEnabled: Boolean = true,
    val ttsRate: Float = 1.0f,
    val requireApprovalForNavigation: Boolean = false,
    val targetApiHint: Int? = null,
    val disabledCapabilities: Set<String> = emptySet(),
) {
    fun clamped(): DeviceAdjustmentOverrides = copy(
        ttsRate = ttsRate.coerceIn(0.7f, 1.4f),
        targetApiHint = targetApiHint?.coerceIn(29, 36),
    )
}

data class CapabilityDescriptor(
    val id: String,
    val title: String,
    val riskLevel: IntentRiskLevel,
    val androidIntentAction: String?,
    val minApiLevel: Int = 29,
)

data class ResolvedCapability(
    val descriptor: CapabilityDescriptor,
    val availability: CapabilityAvailability,
    val reason: String,
)

data class RoutedIntent(
    val id: String,
    val rawText: String,
    val capabilityId: String,
    val label: String,
    val riskLevel: IntentRiskLevel,
    val params: Map<String, String>,
    val source: IntentSource,
    val androidIntentAction: String?,
)

data class ApprovalRequest(
    val requestId: String,
    val intent: RoutedIntent,
    val status: ApprovalStatus,
    val reason: String,
)

data class ActionExecutionResult(
    val executed: Boolean,
    val intentAction: String?,
    val message: String,
)

data class AssistantTurnResult(
    val activeNode: AssistantNodeId,
    val intent: RoutedIntent,
    val replyText: String,
    val approvalRequest: ApprovalRequest?,
    val actionResult: ActionExecutionResult?,
    val ttsStatus: String,
    val trace: List<String>,
)

interface OfflineSpeechAdapter {
    fun isAvailable(profile: DeviceCapabilityProfile, overrides: DeviceAdjustmentOverrides): Boolean
    fun fallbackTextPrompt(rawInput: String): String = rawInput.trim()
}

interface TextToSpeechAdapter {
    fun speak(
        text: String,
        profile: DeviceCapabilityProfile,
        overrides: DeviceAdjustmentOverrides,
    ): String
}

interface LocalKnowledgeAdapter {
    fun respond(intent: RoutedIntent, profile: DeviceCapabilityProfile, overrides: DeviceAdjustmentOverrides): String
}

interface DeviceActionExecutor {
    fun execute(intent: RoutedIntent): ActionExecutionResult
}

object DefaultOfflineSpeechAdapter : OfflineSpeechAdapter {
    override fun isAvailable(profile: DeviceCapabilityProfile, overrides: DeviceAdjustmentOverrides): Boolean =
        profile.speechSttAvailable && !overrides.forceTextOnly
}

object DefaultTextToSpeechAdapter : TextToSpeechAdapter {
    override fun speak(
        text: String,
        profile: DeviceCapabilityProfile,
        overrides: DeviceAdjustmentOverrides,
    ): String {
        val safe = overrides.clamped()
        return when {
            !safe.ttsEnabled -> "TTS muted by local device override"
            !profile.ttsAvailable -> "TTS engine unavailable — text reply only"
            text.isBlank() -> "TTS skipped (empty reply)"
            else -> "TTS queued (${safe.ttsRate}x) → Session"
        }
    }
}

object DefaultLocalKnowledgeAdapter : LocalKnowledgeAdapter {
    override fun respond(
        intent: RoutedIntent,
        profile: DeviceCapabilityProfile,
        overrides: DeviceAdjustmentOverrides,
    ): String = when (intent.capabilityId) {
        "query.workspace_status" ->
            "Local status OK · SDK API ${profile.sdkApiLevel} · Offline=${profile.offlineOnly}"
        "query.device_profile" ->
            "Device \"${overrides.deviceLabel}\" · API ${overrides.targetApiHint ?: profile.sdkApiLevel} · " +
                "STT=${if (profile.speechSttAvailable && !overrides.forceTextOnly) "READY" else "TEXT_FALLBACK"} · " +
                "TTS=${if (profile.ttsAvailable && overrides.ttsEnabled) "READY" else "OFF"}"
        "nav.switch_tab" ->
            "Navigation target resolved: ${intent.params["tab"] ?: "TUNNEL"}"
        else -> {
            val unmatched = intent.params["unmatched"]
            val prefix = if (!unmatched.isNullOrBlank()) "No direct match for \"$unmatched\". " else ""
            "${prefix}Local Menu AI ready: status, device profile, open tunnel, open ops, switch shader, heal lattice."
        }
    }
}

object AllowlistedDeviceActionExecutor : DeviceActionExecutor {
    val ALLOWED_ACTIONS: Set<String> = setOf(
        "com.steelsalloys.leeg.ACTION_OPEN_MODULE",
        "com.steelsalloys.leeg.ACTION_SET_SHADER",
        "com.steelsalloys.leeg.ACTION_SET_RGB_MODE",
        "com.steelsalloys.leeg.ACTION_HEAL_LATTICE",
        "com.steelsalloys.leeg.ACTION_PROTOCOL_O",
        "android.intent.action.CREATE_DOCUMENT",
    )

    override fun execute(intent: RoutedIntent): ActionExecutionResult {
        val action = intent.androidIntentAction
            ?: return ActionExecutionResult(
                executed = false,
                intentAction = null,
                message = "Fail-closed: intent has no allowlisted Android action.",
            )
        if (action !in ALLOWED_ACTIONS) {
            return ActionExecutionResult(
                executed = false,
                intentAction = action,
                message = "Fail-closed: action \"$action\" is not in the device allowlist.",
            )
        }
        return ActionExecutionResult(
            executed = true,
            intentAction = action,
            message = "Executed allowlisted action $action (${intent.label}).",
        )
    }
}

object CapabilityRegistry {
    val CATALOG: List<CapabilityDescriptor> = listOf(
        CapabilityDescriptor("adapter.speech_stt", "Offline Speech Adapter", IntentRiskLevel.READ_ONLY, "android.speech.action.RECOGNIZE_SPEECH"),
        CapabilityDescriptor("adapter.tts", "Text-to-Speech Adapter", IntentRiskLevel.READ_ONLY, "android.intent.action.TTS_SERVICE"),
        CapabilityDescriptor("query.menu_help", "Local Knowledge / Menu AI", IntentRiskLevel.READ_ONLY, null),
        CapabilityDescriptor("query.workspace_status", "Workspace Status Query", IntentRiskLevel.READ_ONLY, null),
        CapabilityDescriptor("query.device_profile", "Device Capability Readout", IntentRiskLevel.READ_ONLY, null),
        CapabilityDescriptor("nav.switch_tab", "Open HUD Subsystem", IntentRiskLevel.READ_ONLY, "com.steelsalloys.leeg.ACTION_OPEN_MODULE"),
        CapabilityDescriptor("action.set_shader", "Switch GLSL Shader", IntentRiskLevel.ACTION_MUTATING, "com.steelsalloys.leeg.ACTION_SET_SHADER"),
        CapabilityDescriptor("action.set_rgb_mode", "Switch RGB Cognitive Mode", IntentRiskLevel.ACTION_MUTATING, "com.steelsalloys.leeg.ACTION_SET_RGB_MODE"),
        CapabilityDescriptor("action.heal_lattice", "Repackage & Heal Lattice", IntentRiskLevel.ACTION_MUTATING, "com.steelsalloys.leeg.ACTION_HEAL_LATTICE"),
        CapabilityDescriptor("action.open_export", "Open Audit & Export Hub", IntentRiskLevel.ACTION_MUTATING, "android.intent.action.CREATE_DOCUMENT"),
        CapabilityDescriptor("action.protocol_o", "Open Protocol O Probes", IntentRiskLevel.ACTION_MUTATING, "com.steelsalloys.leeg.ACTION_PROTOCOL_O"),
    )

    fun resolve(
        profile: DeviceCapabilityProfile,
        overrides: DeviceAdjustmentOverrides,
    ): List<ResolvedCapability> {
        val safe = overrides.clamped()
        val effectiveApi = safe.targetApiHint ?: profile.sdkApiLevel
        return CATALOG.map { cap ->
            when {
                cap.id in safe.disabledCapabilities ->
                    ResolvedCapability(cap, CapabilityAvailability.OVERRIDDEN_OFF, "Disabled in local device adjustments")
                effectiveApi < cap.minApiLevel ->
                    ResolvedCapability(cap, CapabilityAvailability.UNAVAILABLE, "Requires API ${cap.minApiLevel}+")
                cap.id == "adapter.speech_stt" && (safe.forceTextOnly || !profile.speechSttAvailable) ->
                    ResolvedCapability(cap, CapabilityAvailability.FALLBACK, "Using text input fallback")
                cap.id == "adapter.tts" && !safe.ttsEnabled ->
                    ResolvedCapability(cap, CapabilityAvailability.OVERRIDDEN_OFF, "Muted in local device adjustments")
                cap.id == "adapter.tts" && !profile.ttsAvailable ->
                    ResolvedCapability(cap, CapabilityAvailability.UNAVAILABLE, "TTS unavailable on device")
                else ->
                    ResolvedCapability(
                        cap,
                        CapabilityAvailability.READY,
                        if (cap.riskLevel == IntentRiskLevel.READ_ONLY) "Auto-runs locally" else "Requires User Approval Gate",
                    )
            }
        }
    }
}

object LocalIntentRouter {
    private var seq = 0

    fun route(
        rawText: String,
        source: IntentSource,
        overrides: DeviceAdjustmentOverrides,
    ): RoutedIntent {
        seq += 1
        val clean = rawText.trim()
        val q = clean.lowercase()
        val id = "kt-intent-$seq"

        return when {
            q.isEmpty() || listOf("help", "menu", "commands", "guide").any { q.contains(it) } ->
                RoutedIntent(id, clean.ifEmpty { "help" }, "query.menu_help", "Show Local Knowledge Menu", IntentRiskLevel.READ_ONLY, emptyMap(), source, null)
            listOf("device", "capability", "api level", "override", "hardware").any { q.contains(it) } ->
                RoutedIntent(id, clean, "query.device_profile", "Read Device Capability Profile", IntentRiskLevel.READ_ONLY, emptyMap(), source, null)
            listOf("status", "health", "summary", "integrity").any { q.contains(it) } ->
                RoutedIntent(id, clean, "query.workspace_status", "Check Workspace Status", IntentRiskLevel.READ_ONLY, emptyMap(), source, null)
            q.contains("open ") || q.contains("go to ") -> {
                val tab = when {
                    q.contains("ops") || q.contains("android") -> "OPS"
                    q.contains("tunnel") -> "TUNNEL"
                    q.contains("codex") -> "CODEX"
                    q.contains("ofsm") -> "OFSM"
                    q.contains("spect") -> "SPECT"
                    q.contains("control") -> "CONTROL"
                    else -> null
                }
                if (tab != null) {
                    val risk = if (overrides.requireApprovalForNavigation) {
                        IntentRiskLevel.ACTION_MUTATING
                    } else {
                        IntentRiskLevel.READ_ONLY
                    }
                    RoutedIntent(id, clean, "nav.switch_tab", "Open $tab Tab", risk, mapOf("tab" to tab), source, "com.steelsalloys.leeg.ACTION_OPEN_MODULE")
                } else {
                    RoutedIntent(id, clean, "query.menu_help", "Fallback -> Local Menu AI", IntentRiskLevel.READ_ONLY, mapOf("unmatched" to clean), IntentSource.MENU_AI, null)
                }
            }
            q.contains("shader") || q.contains("fractal") || q.contains("voronoi") -> {
                val shader = when {
                    q.contains("fractal") -> "fractal"
                    q.contains("voronoi") -> "voronoi"
                    q.contains("crystal") -> "crystal_neural"
                    else -> "hex_reflex"
                }
                RoutedIntent(id, clean, "action.set_shader", "Switch Shader -> $shader", IntentRiskLevel.ACTION_MUTATING, mapOf("shader" to shader), source, "com.steelsalloys.leeg.ACTION_SET_SHADER")
            }
            q.contains("heal") || q.contains("repackage") ->
                RoutedIntent(id, clean, "action.heal_lattice", "Repackage & Heal Lattice", IntentRiskLevel.ACTION_MUTATING, emptyMap(), source, "com.steelsalloys.leeg.ACTION_HEAL_LATTICE")
            q.contains("export") || q.contains("audit") ->
                RoutedIntent(id, clean, "action.open_export", "Open Audit & Export Hub", IntentRiskLevel.ACTION_MUTATING, emptyMap(), source, "android.intent.action.CREATE_DOCUMENT")
            q.contains("protocol") || q.contains("probe") ->
                RoutedIntent(id, clean, "action.protocol_o", "Open Protocol O Diagnostics", IntentRiskLevel.ACTION_MUTATING, emptyMap(), source, "com.steelsalloys.leeg.ACTION_PROTOCOL_O")
            else ->
                RoutedIntent(id, clean, "query.menu_help", "Fallback -> Local Menu AI", IntentRiskLevel.READ_ONLY, mapOf("unmatched" to clean), IntentSource.MENU_AI, null)
        }
    }
}

object UserApprovalGate {
    fun evaluate(
        intent: RoutedIntent,
        resolved: ResolvedCapability?,
        humanApproved: Boolean = false,
        authorityInput: TripartiteGateInput = TripartiteGateInput(
            moralStandardValid = true,
            semanticIntegrityValid = true,
            institutionalAuditValid = true,
            humanCheckApproved = humanApproved,
        ),
    ): ApprovalRequest {
        if (resolved == null ||
            resolved.availability == CapabilityAvailability.OVERRIDDEN_OFF ||
            resolved.availability == CapabilityAvailability.UNAVAILABLE
        ) {
            return ApprovalRequest(
                requestId = "gate-${intent.id}",
                intent = intent,
                status = ApprovalStatus.BLOCKED_BY_DEVICE,
                reason = resolved?.reason ?: "Capability not registered on this device",
            )
        }

        val gateResult = TripartiteAuthorityGate.evaluate(
            authorityInput.copy(humanCheckApproved = humanApproved),
        )
        if (gateResult.action == TripartiteGateAction.FORCE_DENY && authorityInput.staticVetoActive) {
            return ApprovalRequest(
                requestId = "gate-${intent.id}",
                intent = intent,
                status = ApprovalStatus.BLOCKED_BY_AUTHORITY,
                reason = gateResult.reason,
            )
        }

        if (!humanApproved && intent.riskLevel == IntentRiskLevel.ACTION_MUTATING) {
            return ApprovalRequest(
                requestId = "gate-${intent.id}",
                intent = intent,
                status = ApprovalStatus.PENDING,
                reason = "Explicit user approval required before executing ${intent.label}",
            )
        }

        return ApprovalRequest(
            requestId = "gate-${intent.id}",
            intent = intent,
            status = ApprovalStatus.APPROVED,
            reason = "Approved via User Approval Gate",
        )
    }
}

class AssistantSession(
    val profile: DeviceCapabilityProfile,
    var overrides: DeviceAdjustmentOverrides,
    private val speechAdapter: OfflineSpeechAdapter = DefaultOfflineSpeechAdapter,
    private val ttsAdapter: TextToSpeechAdapter = DefaultTextToSpeechAdapter,
    private val knowledgeAdapter: LocalKnowledgeAdapter = DefaultLocalKnowledgeAdapter,
    private val actionExecutor: DeviceActionExecutor = AllowlistedDeviceActionExecutor,
) {
    val traceHistory: MutableList<String> = mutableListOf()

    fun submit(
        rawInput: String,
        source: IntentSource = IntentSource.TEXT,
        authorityInput: TripartiteGateInput = TripartiteGateInput(
            moralStandardValid = true,
            semanticIntegrityValid = true,
            institutionalAuditValid = true,
            humanCheckApproved = false,
        ),
    ): AssistantTurnResult {
        val trace = mutableListOf("A->B Invocation/ACTION_ASSIST", "B->C Session")
        val normalized = if (source == IntentSource.SPEECH && !speechAdapter.isAvailable(profile, overrides)) {
            trace += "F->D Speech unavailable, text fallback"
            speechAdapter.fallbackTextPrompt(rawInput)
        } else {
            if (source == IntentSource.SPEECH) trace += "F->D Speech transcript"
            rawInput
        }

        val intent = LocalIntentRouter.route(normalized, source, overrides.clamped())
        trace += "C->D Router(${intent.capabilityId})"

        val resolved = CapabilityRegistry.resolve(profile, overrides).find { it.descriptor.id == intent.capabilityId }
        trace += "D->E Registry(${resolved?.availability ?: "MISSING"})"

        // Device/override block takes precedence even for read-only intents
        if (resolved == null ||
            resolved.availability == CapabilityAvailability.OVERRIDDEN_OFF ||
            resolved.availability == CapabilityAvailability.UNAVAILABLE
        ) {
            val blocked = UserApprovalGate.evaluate(intent, resolved, humanApproved = false, authorityInput = authorityInput)
            val reply = "Blocked on this device: ${blocked.reason}"
            val ttsStatus = ttsAdapter.speak(reply, profile, overrides)
            trace += "D->I Gate(${blocked.status})"
            trace += "G->C $ttsStatus"
            traceHistory.addAll(trace)
            return AssistantTurnResult(AssistantNodeId.APPROVAL_GATE, intent, reply, blocked, null, ttsStatus, trace)
        }

        if (intent.riskLevel == IntentRiskLevel.READ_ONLY) {
            val reply = knowledgeAdapter.respond(intent, profile, overrides)
            trace += "H->D Menu/Knowledge reply"
            val ttsStatus = ttsAdapter.speak(reply, profile, overrides)
            trace += "G->C $ttsStatus"
            traceHistory.addAll(trace)
            return AssistantTurnResult(AssistantNodeId.TTS_ADAPTER, intent, reply, null, null, ttsStatus, trace)
        }

        val gate = UserApprovalGate.evaluate(intent, resolved, humanApproved = false, authorityInput = authorityInput)
        trace += "D->I Gate(${gate.status})"
        val reply = "Awaiting user approval for ${intent.label}."
        val ttsStatus = ttsAdapter.speak(reply, profile, overrides)
        trace += "G->C $ttsStatus"
        traceHistory.addAll(trace)
        return AssistantTurnResult(AssistantNodeId.APPROVAL_GATE, intent, reply, gate, null, ttsStatus, trace)
    }

    fun decide(
        pending: ApprovalRequest,
        approved: Boolean,
        authorityInput: TripartiteGateInput = TripartiteGateInput(
            moralStandardValid = true,
            semanticIntegrityValid = true,
            institutionalAuditValid = true,
            humanCheckApproved = approved,
        ),
    ): AssistantTurnResult {
        val trace = mutableListOf("I Approval decision=$approved")
        if (!approved) {
            val denied = pending.copy(status = ApprovalStatus.DENIED, reason = "Denied by user")
            val reply = "Denied ${pending.intent.label} — no action executed."
            val ttsStatus = ttsAdapter.speak(reply, profile, overrides)
            trace += "G->C $ttsStatus"
            traceHistory.addAll(trace)
            return AssistantTurnResult(AssistantNodeId.APPROVAL_GATE, pending.intent, reply, denied, null, ttsStatus, trace)
        }

        val resolved = CapabilityRegistry.resolve(profile, overrides).find { it.descriptor.id == pending.intent.capabilityId }
        val gate = UserApprovalGate.evaluate(pending.intent, resolved, humanApproved = true, authorityInput = authorityInput)
        if (gate.status != ApprovalStatus.APPROVED) {
            val reply = "Fail-closed: ${gate.reason}"
            val ttsStatus = ttsAdapter.speak(reply, profile, overrides)
            trace += "G->C $ttsStatus"
            traceHistory.addAll(trace)
            return AssistantTurnResult(AssistantNodeId.APPROVAL_GATE, pending.intent, reply, gate, null, ttsStatus, trace)
        }

        val exec = actionExecutor.execute(pending.intent)
        trace += "I->J Action(executed=${exec.executed})"
        val ttsStatus = ttsAdapter.speak(exec.message, profile, overrides)
        trace += "G->C $ttsStatus"
        traceHistory.addAll(trace)
        return AssistantTurnResult(AssistantNodeId.DEVICE_ACTION, pending.intent, exec.message, gate, exec, ttsStatus, trace)
    }
}
