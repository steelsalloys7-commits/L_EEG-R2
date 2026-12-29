package com.steelsalloys.leeg.service

data class ShieldDualSecurityInput(
    val localPath: String,
    val onlineUrl: String? = null,
    val allowOnlineEgress: Boolean = false,
    val intentExtrasKeys: List<String> = emptyList(),
    val gateInput: TripartiteGateInput,
)

data class ShieldDualSecurityVerdict(
    val localPathAllowed: Boolean,
    val onlineEgressAllowed: Boolean,
    val sanitizedForbiddenKeys: List<String>,
    val gateResult: TripartiteGateResult,
    val dualSecured: Boolean,
    val summary: String,
)

/**
 * Three-plane policy verifier: local path containment, outbound egress gate, and intent-key hygiene.
 */
object ShieldLowstackPolicy {
    private val FORBIDDEN_INTENT_KEY_TOKENS = listOf(
        "api_key",
        "apikey",
        "secret",
        "token",
        "password",
        "auth_header",
        "bearer",
    )

    private val FORBIDDEN_REMOTE_PREFIXES = listOf(
        "http://",
        "https://",
        "ws://",
        "wss://",
        "ftp://",
        "s3://",
        "gs://",
    )

    private val ALLOWED_LOCAL_PREFIXES = listOf(
        "\$home/.core-relay",
        "/sdcard/",
        "/data/",
        "/own/dev/logic_states",
        "1+ /own/dev/logic_states",
        "sqlite:///",
        "file:///",
        "127.0.0.1",
    )

    fun isPathStrictlyLocal(path: String): Boolean {
        val trimmed = path.trim().lowercase()
        if (trimmed.isEmpty()) return false
        if (FORBIDDEN_REMOTE_PREFIXES.any { trimmed.startsWith(it) }) return false
        return ALLOWED_LOCAL_PREFIXES.any { trimmed.startsWith(it) }
    }

    fun isLocalPathSecured(path: String): Boolean {
        val trimmed = path.trim()
        if (trimmed.isEmpty() || trimmed.contains("..")) return false
        return isPathStrictlyLocal(trimmed)
    }

    fun isOnlineUrlSecured(url: String?, allowOnlineEgress: Boolean): Boolean {
        if (!allowOnlineEgress || url.isNullOrBlank()) return false
        return NetworkPolicy.isUrlAllowed(NetProfile.ONLINE, url)
    }

    fun findForbiddenIntentKeys(keys: List<String>): List<String> =
        keys.filter { key ->
            val lower = key.lowercase()
            FORBIDDEN_INTENT_KEY_TOKENS.any { token -> lower.contains(token) }
        }.sorted()

    fun evaluateDualSecured(input: ShieldDualSecurityInput): ShieldDualSecurityVerdict {
        val localOk = isLocalPathSecured(input.localPath)
        val onlineOk = if (input.allowOnlineEgress) isOnlineUrlSecured(input.onlineUrl, true) else true
        val forbiddenKeys = findForbiddenIntentKeys(input.intentExtrasKeys)
        val intercycle = TripartiteAuthorityGate.runFourPhaseIntercycle(input.gateInput)
        val gateAllowed = intercycle.gateResult.action == TripartiteGateAction.ALLOW_SIGN
        val dualSecured = localOk && onlineOk && forbiddenKeys.isEmpty() && gateAllowed

        val onlineStatus = when {
            !input.allowOnlineEgress -> "AIRGAPPED"
            onlineOk -> "ALLOWLISTED_HTTPS"
            else -> "BLOCKED"
        }
        val summary = "LOCAL=${if (localOk) "SECURED" else "BLOCKED"} | ONLINE=$onlineStatus | INTENT_STRIPPED=${forbiddenKeys.size} | GATE=${intercycle.gateResult.action}"

        return ShieldDualSecurityVerdict(
            localPathAllowed = localOk,
            onlineEgressAllowed = input.allowOnlineEgress && onlineOk && gateAllowed,
            sanitizedForbiddenKeys = forbiddenKeys,
            gateResult = intercycle.gateResult,
            dualSecured = dualSecured,
            summary = summary,
        )
    }
}
