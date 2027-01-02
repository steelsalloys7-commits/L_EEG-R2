package com.steelsalloys.leeg.service

import java.net.HttpURLConnection
import java.net.URL

data class OdmHealthResponse(
    val ok: Boolean,
    val statusCode: Int,
    val endpoint: String,
    val body: String,
    val error: String? = null,
)

/**
 * Fail-closed loopback-only HTTP client for the local ODM daemon (default http://127.0.0.1:8420).
 * Rejects non-loopback hosts, embedded credentials, and redirects before opening any socket.
 */
class OdmLoopbackClient(
    private val baseUrl: String = DEFAULT_BASE_URL,
    private val connectTimeoutMs: Int = DEFAULT_TIMEOUT_MS,
    private val readTimeoutMs: Int = DEFAULT_TIMEOUT_MS,
) {
    companion object {
        const val DEFAULT_BASE_URL = "http://127.0.0.1:8420"
        const val HEALTH_PATH = "/api/health"
        const val PROBE_FRAME_PATH = "/api/probe/frame"
        const val DEFAULT_TIMEOUT_MS = 2000
    }

    fun resolveHealthUrl(): String? {
        val trimmed = baseUrl.trimEnd('/')
        val candidate = "$trimmed$HEALTH_PATH"
        return if (NetworkPolicy.isLoopbackOdmUrlAllowed(candidate)) candidate else null
    }

    fun resolveProbeFrameUrl(): String? {
        val trimmed = baseUrl.trimEnd('/')
        val candidate = "$trimmed$PROBE_FRAME_PATH"
        return if (NetworkPolicy.isLoopbackOdmUrlAllowed(candidate)) candidate else null
    }

    fun checkHealth(): OdmHealthResponse {
        val endpoint = resolveHealthUrl()
            ?: return OdmHealthResponse(
                ok = false,
                statusCode = 0,
                endpoint = "$baseUrl$HEALTH_PATH",
                body = "",
                error = "Rejected non-loopback or invalid ODM endpoint (must be 127.0.0.1, localhost, or [::1]).",
            )

        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = connectTimeoutMs
                readTimeout = readTimeoutMs
                instanceFollowRedirects = false
                setRequestProperty("Accept", "application/json")
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader()?.use { it.readText() } ?: ""
            OdmHealthResponse(
                ok = code in 200..299,
                statusCode = code,
                endpoint = endpoint,
                body = body,
                error = if (code in 200..299) null else "HTTP $code",
            )
        } catch (ex: Exception) {
            OdmHealthResponse(
                ok = false,
                statusCode = 0,
                endpoint = endpoint,
                body = "",
                error = ex.message ?: ex.javaClass.simpleName,
            )
        } finally {
            conn?.disconnect()
        }
    }

    fun postProbeFrame(jsonPayload: String): OdmHealthResponse {
        val endpoint = resolveProbeFrameUrl()
            ?: return OdmHealthResponse(
                ok = false,
                statusCode = 0,
                endpoint = "$baseUrl$PROBE_FRAME_PATH",
                body = "",
                error = "Rejected non-loopback or invalid ODM endpoint (must be 127.0.0.1, localhost, or [::1]).",
            )

        val payloadBytes = jsonPayload.toByteArray(Charsets.UTF_8)
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                connectTimeout = connectTimeoutMs
                readTimeout = readTimeoutMs
                instanceFollowRedirects = false
                setFixedLengthStreamingMode(payloadBytes.size)
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Accept", "application/json")
            }
            conn.outputStream.use { it.write(payloadBytes) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader()?.use { it.readText() } ?: ""
            OdmHealthResponse(
                ok = code in 200..299,
                statusCode = code,
                endpoint = endpoint,
                body = body,
                error = if (code in 200..299) null else "HTTP $code",
            )
        } catch (ex: Exception) {
            OdmHealthResponse(
                ok = false,
                statusCode = 0,
                endpoint = endpoint,
                body = "",
                error = ex.message ?: ex.javaClass.simpleName,
            )
        } finally {
            conn?.disconnect()
        }
    }
}
