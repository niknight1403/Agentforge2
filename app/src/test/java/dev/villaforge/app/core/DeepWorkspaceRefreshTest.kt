package dev.villaforge.app.core

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class DeepWorkspaceRefreshTest {
    private val lastCompletion = JSONObject().put("ready", true)
    private val start = DeepWorkspaceState().completionLoaded(lastCompletion)
        .inventoryLoaded(JSONObject().put("note", "Admin inventory"))

    @Test fun keepsLastGoodProjectOnTemporaryFailuresButClearsAdminInventory() {
        for (code in listOf(null, 408, 429, 500, 503)) {
            val current = start.completionFailed(transportFailure = code == null, httpCode = code)
            assertSame(lastCompletion, current.completion)
            assertTrue(current.refreshFailed)
            assertNull(current.inventory)
        }
    }

    @Test fun neverKeepsPreviousProjectOnDeniedMissingOrUnrecognizedResponse() {
        for (code in listOf(null, 400, 401, 403, 404, 410)) {
            val current = start.completionFailed(transportFailure = false, httpCode = code)
            assertNull(current.completion)
            assertNull(current.inventory)
        }
    }

    @Test fun separateInventoryFailuresCannotHideOrMarkProjectCompletionStale() {
        for (code in listOf(401, 403, 503, null)) {
            val current = start.inventoryFailed(code)
            assertSame(lastCompletion, current.completion)
            assertNull(current.inventory)
            assertFalse(current.refreshFailed)
            val expected = if (code == 401 || code == 403) DeepInventoryStatus.RESTRICTED
                else DeepInventoryStatus.UNAVAILABLE
            assertEquals(expected, current.inventoryStatus)
        }
    }

    @Test fun aSuccessfulRefreshClearsStaleMarkerAndShowsNewEvidence() {
        val result = JSONObject().put("ready", false)
        val current = start.completionFailed(true, null).completionLoaded(result)
        assertSame(result, current.completion)
        assertFalse(current.refreshFailed)
    }
}
