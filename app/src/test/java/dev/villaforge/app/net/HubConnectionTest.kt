package dev.villaforge.app.net

import org.junit.Assert.*
import org.junit.Test

class HubConnectionTest {
    @Test fun profilesAreIsolatedAndCanonical() {
        val hub = HubConnection.normalize(" https://EXAMPLE.org:443/ ")!!
        assertEquals("https://example.org", hub)
        for (other in listOf("https://other.example.org", "$hub/sub", "$hub:4433", "http://example.org")) {
            assertNotEquals(HubConnection.profile(hub), HubConnection.profile(other))
        }
        for (invalid in listOf("file:///tmp", "https://user:pass@example.org", "$hub?token=x", "$hub#part")) {
            assertNull(HubConnection.normalize(invalid))
        }
    }

    @Test fun healthRequiresPositiveHubResponse() {
        val valid = """{"ok":true,"version":"1.71.1","routes":0}"""
        assertEquals(0, HubConnection.parseHealth(valid).getInt("routes"))
        for (bad in listOf("{}", "<html/>", valid.replace("true", "false"),
            valid.replace("true", "\"true\""), valid.replace(":0", ":-1"))) {
            assertTrue(runCatching { HubConnection.parseHealth(bad) }.isFailure)
        }
    }

    @Test fun onlyTransientHttpFailuresRetry() {
        for (code in listOf(401, 403, 404)) assertFalse(HubConnection.shouldRetry(code))
        for (code in listOf(408, 429, 502, 503)) assertTrue(HubConnection.shouldRetry(code))
    }
}
