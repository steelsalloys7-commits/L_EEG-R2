package com.steelsalloys.leeg

import com.steelsalloys.leeg.service.NetProfile
import com.steelsalloys.leeg.service.NetworkPolicy
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NetworkPolicyTest {
    @Test
    fun offlineProfileDeniesAllUrls() {
        assertFalse(NetworkPolicy.isUrlAllowed(NetProfile.OFFLINE, "https://discoveryprovider.audius.co/v1/health"))
        assertFalse(NetworkPolicy.isUrlAllowed(NetProfile.OFFLINE, "http://127.0.0.1:8420/api/health"))
    }

    @Test
    fun lanProfileAllowsLoopbackAndPrivateSubnetsOnly() {
        assertTrue(NetworkPolicy.isUrlAllowed(NetProfile.LAN, "http://127.0.0.1:8420/api/health"))
        assertTrue(NetworkPolicy.isUrlAllowed(NetProfile.LAN, "http://192.168.1.10:3000/"))
        assertFalse(NetworkPolicy.isUrlAllowed(NetProfile.LAN, "https://example.com/api"))
    }

    @Test
    fun onlineProfileRequiresHttpsAndAllowlistedHost() {
        assertTrue(NetworkPolicy.isUrlAllowed(NetProfile.ONLINE, "https://discoveryprovider.audius.co/v1/health"))
        assertFalse(NetworkPolicy.isUrlAllowed(NetProfile.ONLINE, "http://discoveryprovider.audius.co/v1/health"))
        assertFalse(NetworkPolicy.isUrlAllowed(NetProfile.ONLINE, "https://evil.example.com/"))
    }

    @Test
    fun loopbackOdmGuardRejectsLanPublicAndUserInfoUrls() {
        assertTrue(NetworkPolicy.isLoopbackOdmUrlAllowed("http://127.0.0.1:8420/api/health"))
        assertTrue(NetworkPolicy.isLoopbackOdmUrlAllowed("http://localhost:8420/api/health"))
        assertFalse(NetworkPolicy.isLoopbackOdmUrlAllowed("http://192.168.1.10:8420/api/health"))
        assertFalse(NetworkPolicy.isLoopbackOdmUrlAllowed("http://0.0.0.0:3000/api/health"))
        assertFalse(NetworkPolicy.isLoopbackOdmUrlAllowed("https://user:pass@127.0.0.1:8420/api/health"))
        assertFalse(NetworkPolicy.isLoopbackOdmUrlAllowed("ftp://127.0.0.1/file"))
    }
}
