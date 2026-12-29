package com.steelsalloys.leeg.service

import java.net.URI

enum class NetProfile {
    OFFLINE,
    LAN,
    ONLINE,
}

/**
 * Profile-scoped host and URL enforcement used by both ShieldLowstackPolicy and OdmLoopbackClient.
 */
object NetworkPolicy {
    val ALLOWED_ONLINE_HOSTS: Set<String> = setOf("discoveryprovider.audius.co")

    fun isLoopbackOnly(host: String?): Boolean {
        if (host.isNullOrBlank()) return false
        val normalized = host.trim().lowercase()
        return normalized == "localhost" || normalized == "127.0.0.1" || normalized == "[::1]" || normalized == "::1"
    }

    fun isLoopbackOrPrivate(host: String?): Boolean {
        if (host.isNullOrBlank()) return false
        val normalized = host.trim().lowercase()
        if (isLoopbackOnly(normalized) || normalized.endsWith(".local")) return true
        val parts = normalized.split(".")
        if (parts.size != 4) return false
        val nums = parts.map { part ->
            if (part.all { it.isDigit() } && part.isNotEmpty()) part.toIntOrNull() ?: -1 else -1
        }
        if (nums.any { it !in 0..255 }) return false
        return nums[0] == 10 || (nums[0] == 172 && nums[1] in 16..31) || (nums[0] == 192 && nums[1] == 168)
    }

    fun isUrlAllowed(profile: NetProfile, rawUrl: String?): Boolean {
        if (rawUrl.isNullOrBlank()) return false
        val uri = try {
            URI(rawUrl.trim())
        } catch (_: Exception) {
            return false
        }
        if (!uri.userInfo.isNullOrEmpty()) return false
        val scheme = uri.scheme?.lowercase() ?: return false
        val host = uri.host?.lowercase() ?: return false
        return when (profile) {
            NetProfile.OFFLINE -> false
            NetProfile.LAN -> (scheme == "http" || scheme == "https") && isLoopbackOrPrivate(host)
            NetProfile.ONLINE -> scheme == "https" && ALLOWED_ONLINE_HOSTS.contains(host)
        }
    }

    fun isLoopbackOdmUrlAllowed(rawUrl: String?): Boolean {
        if (rawUrl.isNullOrBlank()) return false
        val uri = try {
            URI(rawUrl.trim())
        } catch (_: Exception) {
            return false
        }
        if (!uri.userInfo.isNullOrEmpty()) return false
        val scheme = uri.scheme?.lowercase() ?: return false
        val host = uri.host?.lowercase() ?: return false
        return (scheme == "http" || scheme == "https") && isLoopbackOnly(host)
    }
}
