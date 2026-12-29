package com.steelsalloys.leeg.service

/**
 * Precedence order: OMEGA (1) > DELTA (2) > DIAMOND (3).
 */
enum class AuthorityTier(val tierNumber: Int, val symbol: String, val domain: String) {
    OMEGA(1, "Ω", "Moral Standard"),
    DELTA(2, "Δ", "Press/Media"),
    DIAMOND(3, "◈", "Government/Institutional"),
}

enum class PipelineStage {
    FLUID,
    STRING_STATIC,
    STATIC_MIND1,
    DEEP_FLUID,
    DEEP_MIND2,
    DEFENSE,
    ANALYTICAL_SIGN,
}

enum class TripartiteGateAction {
    ALLOW_SIGN,
    REROUTE_TO_FLUID,
    FORCE_DENY,
}

data class TripartiteGateInput(
    val moralStandardValid: Boolean,
    val semanticIntegrityValid: Boolean,
    val institutionalAuditValid: Boolean,
    val emotionsBlockstateInvalid: Boolean = false,
    val inputBPresent: Boolean = true,
    val loopCycleCount: Int = 0,
    val humanCheckApproved: Boolean = true,
    val staticVetoActive: Boolean = false,
)

data class TripartiteGateResult(
    val action: TripartiteGateAction,
    val nextStage: PipelineStage,
    val nextLoopCycleCount: Int,
    val blockingTier: AuthorityTier?,
    val reason: String,
)

data class IntercyclePhase(val step: Int, val id: String, val label: String)

data class IntercycleProbeOutcome(
    val tier: AuthorityTier,
    val questionId: String,
    val passed: Boolean,
    val detail: String,
)

data class DeepIntercycleResult(
    val phasesCompleted: List<IntercyclePhase>,
    val elenchusProbes: List<IntercycleProbeOutcome>,
    val contradictionFound: Boolean,
    val prevailingTier: AuthorityTier,
    val retainedAnnotatedRecord: Boolean,
    val gateResult: TripartiteGateResult,
    val auditLogEntry: String,
)

/**
 * Fail-closed native enforcement port of the Tripartite Authority Gate (Ω > Δ > ◈).
 */
object TripartiteAuthorityGate {
    const val MAX_LOOP_CYCLES: Int = 2

    val INTERCYCLE_PHASES: List<IntercyclePhase> = listOf(
        IntercyclePhase(1, "THESIS", "THESIS: Ω > Δ > ◈"),
        IntercyclePhase(2, "ELENCHUS", "ELENCHUS: Q1(Ω) → Q2(Δ) → Q3(◈)"),
        IntercyclePhase(3, "ANTITHESIS", "ANTITHESIS: Tier Comparison"),
        IntercyclePhase(4, "SYNTHESIS", "SYNTHESIS: 4th Human Check, Static Veto & Re-entry"),
    )

    fun resolvePrecedence(
        omegaClaim: String? = null,
        deltaClaim: String? = null,
        diamondClaim: String? = null,
    ): Pair<AuthorityTier, String>? {
        if (!omegaClaim.isNullOrBlank()) return AuthorityTier.OMEGA to omegaClaim
        if (!deltaClaim.isNullOrBlank()) return AuthorityTier.DELTA to deltaClaim
        if (!diamondClaim.isNullOrBlank()) return AuthorityTier.DIAMOND to diamondClaim
        return null
    }

    fun evaluate(input: TripartiteGateInput): TripartiteGateResult {
        if (input.staticVetoActive) {
            return TripartiteGateResult(
                action = TripartiteGateAction.FORCE_DENY,
                nextStage = PipelineStage.DEFENSE,
                nextLoopCycleCount = input.loopCycleCount,
                blockingTier = AuthorityTier.OMEGA,
                reason = "STATIC_VETO active — fail-closed",
            )
        }

        val blockingTier: AuthorityTier? = when {
            !input.moralStandardValid -> AuthorityTier.OMEGA
            !input.semanticIntegrityValid -> AuthorityTier.DELTA
            !input.institutionalAuditValid -> AuthorityTier.DIAMOND
            else -> null
        }

        val reason = when {
            !input.moralStandardValid -> "TIER 1 [Ω] Moral Standard violation"
            input.emotionsBlockstateInvalid -> "emotions-blockstate-invalid"
            !input.inputBPresent -> "RULE_001: INPUT_B subject voice missing"
            !input.semanticIntegrityValid -> "TIER 2 [Δ] Press/Media semantic integrity failure"
            !input.institutionalAuditValid -> "TIER 3 [◈] Institutional audit failure"
            !input.humanCheckApproved -> "4th-phase human check required"
            else -> "Ω > Δ > ◈ satisfied"
        }

        if (blockingTier == null && !input.emotionsBlockstateInvalid && input.inputBPresent && input.humanCheckApproved) {
            return TripartiteGateResult(
                action = TripartiteGateAction.ALLOW_SIGN,
                nextStage = PipelineStage.ANALYTICAL_SIGN,
                nextLoopCycleCount = input.loopCycleCount,
                blockingTier = null,
                reason = reason,
            )
        }

        if (!input.humanCheckApproved && blockingTier == null && !input.emotionsBlockstateInvalid && input.inputBPresent) {
            return TripartiteGateResult(
                action = TripartiteGateAction.FORCE_DENY,
                nextStage = PipelineStage.DEFENSE,
                nextLoopCycleCount = input.loopCycleCount,
                blockingTier = AuthorityTier.OMEGA,
                reason = reason,
            )
        }

        if (input.loopCycleCount < MAX_LOOP_CYCLES) {
            return TripartiteGateResult(
                action = TripartiteGateAction.REROUTE_TO_FLUID,
                nextStage = PipelineStage.FLUID,
                nextLoopCycleCount = input.loopCycleCount + 1,
                blockingTier = blockingTier,
                reason = reason,
            )
        }

        return TripartiteGateResult(
            action = TripartiteGateAction.FORCE_DENY,
            nextStage = PipelineStage.DEFENSE,
            nextLoopCycleCount = input.loopCycleCount,
            blockingTier = blockingTier,
            reason = "$reason (max LOOP_CYCLE=$MAX_LOOP_CYCLES reached)",
        )
    }

    fun runFourPhaseIntercycle(
        input: TripartiteGateInput,
        omegaCounterClaim: String? = null,
        deltaCounterClaim: String? = null,
        diamondCounterClaim: String? = null,
    ): DeepIntercycleResult {
        val q1Passed = input.moralStandardValid && !input.emotionsBlockstateInvalid && input.inputBPresent
        val q2Passed = input.semanticIntegrityValid
        val q3Passed = input.institutionalAuditValid

        val probes = listOf(
            IntercycleProbeOutcome(
                tier = AuthorityTier.OMEGA,
                questionId = "Q1",
                passed = q1Passed,
                detail = if (q1Passed) {
                    "Subject consent informed and truthful"
                } else {
                    "Ω contradiction: consent, dignity, or subject voice failed"
                },
            ),
            IntercycleProbeOutcome(
                tier = AuthorityTier.DELTA,
                questionId = "Q2",
                passed = q2Passed,
                detail = if (q2Passed) {
                    "Media framing preserves patient voice without stigma"
                } else {
                    "Δ contradiction: semantic framing distorts or stigmatizes"
                },
            ),
            IntercycleProbeOutcome(
                tier = AuthorityTier.DIAMOND,
                questionId = "Q3",
                passed = q3Passed,
                detail = if (q3Passed) {
                    "Chain-of-custody intact and chronologically consistent"
                } else {
                    "◈ contradiction: chronological or chain-of-custody gap"
                },
            ),
        )

        val gateResult = evaluate(input)
        val contradictionFound = probes.any { !it.passed } ||
            input.staticVetoActive ||
            !input.humanCheckApproved ||
            !omegaCounterClaim.isNullOrBlank() ||
            !deltaCounterClaim.isNullOrBlank() ||
            !diamondCounterClaim.isNullOrBlank()

        if (!contradictionFound) {
            return DeepIntercycleResult(
                phasesCompleted = INTERCYCLE_PHASES,
                elenchusProbes = probes,
                contradictionFound = false,
                prevailingTier = AuthorityTier.OMEGA,
                retainedAnnotatedRecord = false,
                gateResult = gateResult,
                auditLogEntry = "SYNTHESIS[4/4] ALLOW_SIGN: Ω > Δ > ◈ verified without contradiction.",
            )
        }

        val antithesis = resolvePrecedence(omegaCounterClaim, deltaCounterClaim, diamondCounterClaim)
        val omegaInvolved = !q1Passed || antithesis?.first == AuthorityTier.OMEGA
        val deltaInvolved = !q2Passed || antithesis?.first == AuthorityTier.DELTA
        val deltaVsDiamond = !omegaInvolved && deltaInvolved

        val prevailingTier = when {
            omegaInvolved -> AuthorityTier.OMEGA
            deltaVsDiamond -> AuthorityTier.DELTA
            else -> AuthorityTier.DIAMOND
        }
        val overrideNote = when {
            omegaInvolved -> "Ω prevails: preserve dignity, consent and identity"
            deltaVsDiamond -> "Δ prevails on meaning; ◈ kept as annotated record"
            else -> "◈ record audit requires verification"
        }

        return DeepIntercycleResult(
            phasesCompleted = INTERCYCLE_PHASES,
            elenchusProbes = probes,
            contradictionFound = true,
            prevailingTier = prevailingTier,
            retainedAnnotatedRecord = deltaVsDiamond,
            gateResult = gateResult,
            auditLogEntry = "SYNTHESIS[4/4] ${gateResult.action} (cycle=${gateResult.nextLoopCycleCount}): $overrideNote — ${gateResult.reason}",
        )
    }
}
