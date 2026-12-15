package dev.villaforge.app.net

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import org.junit.Assert.assertEquals
import org.junit.Test
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

class SseHandshakeTest {
    @Test
    fun rejectsSuccessfulHtmlLoginPage() {
        assertFirstConnectionState("200 OK", "text/html", false)
    }

    @Test
    fun rejectsEmptySuccessResponse() {
        assertFirstConnectionState("204 No Content", "text/event-stream", false)
    }

    @Test
    fun acceptsEventStreamWithCharset() {
        assertFirstConnectionState("200 OK", "text/event-stream; charset=utf-8", true)
    }

    private fun assertFirstConnectionState(status: String, type: String, expected: Boolean) {
        ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { server ->
            server.soTimeout = 5000
            val states = LinkedBlockingQueue<Boolean>()
            val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
            val client = SseClient(
                urlProvider = { "http://127.0.0.1:${server.localPort}" },
                scope = scope,
                onEvent = {},
                onConnectionChange = { states.add(it) }
            )
            try {
                client.start()
                server.accept().use { socket ->
                    socket.soTimeout = 5000
                    val reader = socket.getInputStream().bufferedReader()
                    while (!reader.readLine().isNullOrEmpty()) {
                        // Consume request headers before sending the response.
                    }
                    val headers = "HTTP/1.1 $status\r\nContent-Type: $type\r\n" +
                        "Content-Length: 0\r\nConnection: close\r\n\r\n"
                    socket.getOutputStream().write(headers.toByteArray(Charsets.US_ASCII))
                }
                assertEquals(expected, states.poll(5, TimeUnit.SECONDS))
            } finally {
                client.stop()
                scope.cancel()
            }
        }
    }
}
