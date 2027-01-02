package com.steelsalloys.leeg

import com.steelsalloys.leeg.service.OdmLoopbackClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import kotlin.concurrent.thread

class OdmLoopbackClientTest {
    private val loopback: InetAddress = InetAddress.getByName("127.0.0.1")

    @Test
    fun rejectsNonLoopbackEndpointWithoutNetworkCall() {
        val client = OdmLoopbackClient(baseUrl = "http://0.0.0.0:3000")
        assertNull(client.resolveHealthUrl())
        val res = client.checkHealth()
        assertFalse(res.ok)
        assertEquals(0, res.statusCode)
        assertTrue(res.error?.contains("non-loopback") == true)
    }

    @Test
    fun readsHealthFromRealLoopbackServer() {
        val payload = """{"status":"ok","mode":"loopback"}"""
        val server = ServerSocket(0, 1, loopback)
        val worker = thread(isDaemon = true) {
            try {
                server.accept().use { socket -> respondToHealthRequest(socket, payload) }
            } catch (_: IOException) {
                // Server socket closed by the test's finally block.
            }
        }
        try {
            val client = OdmLoopbackClient(
                baseUrl = "http://127.0.0.1:${server.localPort}",
                connectTimeoutMs = 1500,
                readTimeoutMs = 1500
            )
            val res = client.checkHealth()
            assertTrue(res.ok)
            assertEquals(200, res.statusCode)
            assertTrue(res.body.contains("loopback"))
        } finally {
            server.close()
            worker.join(1000)
        }
    }

    @Test
    fun failsClosedWhenLoopbackPortIsUnreachable() {
        val unusedPort = ServerSocket(0, 1, loopback).use { it.localPort }

        val client = OdmLoopbackClient(
            baseUrl = "http://127.0.0.1:$unusedPort",
            connectTimeoutMs = 500,
            readTimeoutMs = 500
        )
        val res = client.checkHealth()
        assertFalse(res.ok)
        assertEquals(0, res.statusCode)
    }

    @Test
    fun rejectsNonLoopbackProbeMirrorEndpoint() {
        val client = OdmLoopbackClient(baseUrl = "https://example.com")
        assertNull(client.resolveProbeFrameUrl())
        val res = client.postProbeFrame("""{"source":"MIC"}""")
        assertFalse(res.ok)
        assertEquals(0, res.statusCode)
    }

    @Test
    fun postsProbeFrameToRealLoopbackServer() {
        val server = ServerSocket(0, 1, loopback)
        var capturedRequest = ""
        val worker = thread(isDaemon = true) {
            try {
                server.accept().use { socket ->
                    val reader = socket.getInputStream().bufferedReader(Charsets.ISO_8859_1)
                    val requestLine = reader.readLine().orEmpty()
                    var contentLength = 0
                    while (true) {
                        val line = reader.readLine() ?: break
                        if (line.isEmpty()) break
                        if (line.lowercase().startsWith("content-length:")) {
                            contentLength = line.substringAfter(':').trim().toIntOrNull() ?: 0
                        }
                    }
                    val buf = CharArray(contentLength)
                    if (contentLength > 0) reader.read(buf, 0, contentLength)
                    capturedRequest = "$requestLine|${String(buf)}"
                    val body = """{"accepted":true}""".toByteArray(Charsets.UTF_8)
                    val header = "HTTP/1.1 200 OK\r\n" +
                        "Content-Type: application/json\r\n" +
                        "Content-Length: ${body.size}\r\n" +
                        "Connection: close\r\n\r\n"
                    socket.getOutputStream().apply {
                        write(header.toByteArray(Charsets.ISO_8859_1))
                        write(body)
                        flush()
                    }
                }
            } catch (_: IOException) {
                // Server socket closed by finally block
            }
        }
        try {
            val client = OdmLoopbackClient(
                baseUrl = "http://127.0.0.1:${server.localPort}",
                connectTimeoutMs = 1500,
                readTimeoutMs = 1500,
            )
            val res = client.postProbeFrame("""{"source":"MIC","sampleRate":44100}""")
            assertTrue(res.ok)
            assertEquals(200, res.statusCode)
            assertTrue(capturedRequest.startsWith("POST /api/probe/frame"))
            assertTrue(capturedRequest.contains("\"sampleRate\":44100"))
        } finally {
            server.close()
            worker.join(1000)
        }
    }

    private fun respondToHealthRequest(socket: Socket, jsonBody: String) {
        val reader = socket.getInputStream().bufferedReader(Charsets.ISO_8859_1)
        val requestLine = reader.readLine().orEmpty()
        while (true) {
            val line = reader.readLine() ?: break
            if (line.isEmpty()) break
        }

        val isHealthRequest = requestLine.startsWith("GET /api/health")
        val body = (if (isHealthRequest) jsonBody else """{"error":"not found"}""")
            .toByteArray(Charsets.UTF_8)
        val status = if (isHealthRequest) "200 OK" else "404 Not Found"
        val header = "HTTP/1.1 $status\r\n" +
            "Content-Type: application/json\r\n" +
            "Content-Length: ${body.size}\r\n" +
            "Connection: close\r\n\r\n"

        socket.getOutputStream().apply {
            write(header.toByteArray(Charsets.ISO_8859_1))
            write(body)
            flush()
        }
    }
}
