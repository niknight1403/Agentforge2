package dev.villaforge.app.net

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Test
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class MutationTransportTest {
    private fun respond(socket: Socket): String {
        socket.soTimeout = 5000
        val reader = socket.getInputStream().bufferedReader()
        val line = requireNotNull(reader.readLine())
        while (!reader.readLine().isNullOrEmpty()) {
            // Both the GET and the POST below have zero request-body bytes.
        }
        val headers = "HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: keep-alive\r\n\r\n"
        socket.getOutputStream().write(headers.toByteArray(Charsets.US_ASCII))
        return line
    }

    @Test
    fun mutationDoesNotReuseAnIdleReadSocketOrEnableAmbiguousRetries() {
        val reads = OkHttpClient.Builder().callTimeout(8, TimeUnit.SECONDS).build()
        val writes = freshMutationClient(reads)
        assertFalse(writes.retryOnConnectionFailure)
        assertNotSame(reads.connectionPool, writes.connectionPool)
        assertNotSame(writes.connectionPool, freshMutationClient(reads).connectionPool)
        ServerSocket(0, 2, InetAddress.getByName("127.0.0.1")).use { server ->
            server.soTimeout = 5000
            val executor = Executors.newSingleThreadExecutor()
            try {
                val exchange = executor.submit<List<String>> {
                    server.accept().use { first ->
                        val read = respond(first)
                        // Keep this socket idle while requiring an independent
                        // connection for the next operation.
                        server.accept().use { second -> listOf(read, respond(second)) }
                    }
                }
                val url = "http://127.0.0.1:" + server.localPort
                reads.newCall(Request.Builder().url("$url/api/proposals").build())
                    .execute().use { assertEquals(200, it.code) }
                assertEquals(1, reads.connectionPool.idleConnectionCount())
                val reject = Request.Builder().url("$url/api/proposals/1/reject")
                    .post("".toRequestBody()).build()
                writes.newCall(reject).execute().use { assertEquals(200, it.code) }
                assertEquals(
                    listOf("GET /api/proposals HTTP/1.1", "POST /api/proposals/1/reject HTTP/1.1"),
                    exchange.get(6, TimeUnit.SECONDS)
                )
            } finally {
                executor.shutdownNow()
                reads.connectionPool.evictAll()
                writes.connectionPool.evictAll()
            }
        }
    }
}
