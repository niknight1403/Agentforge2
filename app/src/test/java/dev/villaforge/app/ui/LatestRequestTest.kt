package dev.villaforge.app.ui

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LatestRequestTest {
    @Test fun outOfOrderResponsesAreRejected() {
        val requests = LatestRequest()
        val firstA = requests.next()
        val b = requests.next()
        val secondA = requests.next()
        assertFalse(requests.isCurrent(firstA))
        assertFalse(requests.isCurrent(b))
        assertTrue(requests.isCurrent(secondA))
    }

    @Test fun closeOrAccessChangeInvalidatesOutstandingRequest() {
        val requests = LatestRequest()
        val outstanding = requests.next()
        requests.next()
        assertFalse(requests.isCurrent(outstanding))
        assertTrue(requests.isCurrent(requests.current))
    }
}
