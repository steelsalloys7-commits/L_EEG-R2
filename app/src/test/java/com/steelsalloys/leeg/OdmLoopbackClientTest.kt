package com.steelsalloys.leeg

import com.steelsalloys.leeg.service.OdmLoopbackClient
import com.sun.net.httpserver.HttpServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetSocketAddress

class OdmLoopbackClientTest {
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
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val port = server.address.port
        server.createContext("/api/health") { exchange ->
            val payload = """{"status":"ok","mode":"loopback"}""".toByteArray()
            exchange.responseHeaders.add("Content-Type", "application/json")
            exchange.sendResponseHeaders(200, payload.size.toLong())
            exchange.responseBody.use { it.write(payload) }
        }
        server.start()
        try {
            val client = OdmLoopbackClient(baseUrl = "http://127.0.0.1:$port", connectTimeoutMs = 1500, readTimeoutMs = 1500)
            val res = client.checkHealth()
            assertTrue(res.ok)
            assertEquals(200, res.statusCode)
            assertTrue(res.body.contains("loopback"))
        } finally {
            server.stop(0)
        }
    }

    @Test
    fun failsClosedWhenLoopbackPortIsUnreachable() {
        val temp = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val unusedPort = temp.address.port
        temp.stop(0)

        val client = OdmLoopbackClient(baseUrl = "http://127.0.0.1:$unusedPort", connectTimeoutMs = 500, readTimeoutMs = 500)
        val res = client.checkHealth()
        assertFalse(res.ok)
        assertEquals(0, res.statusCode)
    }
}
