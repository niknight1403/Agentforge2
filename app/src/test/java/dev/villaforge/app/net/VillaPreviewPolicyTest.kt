package dev.villaforge.app.net

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class VillaPreviewPolicyTest {
    private val base = "https://hub.example.test"
    private val path = "/api/villas/17/preview/dist/index.html"

    @Test
    fun acceptsScopedEntriesAndRelativeAssetResolution() {
        assertEquals("$base$path", VillaPreviewPolicy.entry(base, 17, path)?.toString())
        assertNotNull(VillaPreviewPolicy.resource(base, 17, "$base/api/villas/17/preview/dist/assets/logo%20wide.svg?v=3"))
        assertNotNull(VillaPreviewPolicy.resource(base, 17, "https://hub.example.test:443$path"))
        assertNotNull(VillaPreviewPolicy.entry("http://10.0.2.2:3001", 17, path))
    }

    @Test
    fun rejectsOtherOriginsAndOtherResourceScopes() {
        val denied = listOf(
            "https://other.example.test$path",
            "https://hub.example.test:8443$path",
            "http://hub.example.test$path",
            "https://user@hub.example.test$path",
            "$base/api/villas/171/preview/dist/index.html",
            "$base/api/villas/17/messages",
            "$base/api/villas/17/preview-other/index.html",
            "$base/api/villas/17/preview/",
            "$base/api/villas/17/preview/../messages",
            "$base/api/villas/17/preview/dist/folder%2Fasset.js",
            "$base/api/villas/17/preview/dist/folder%5Casset.js",
            "$base/api/villas/17/preview/dist/folder%252Fasset.js",
            "$base/api/villas/17/preview/dist/asset%00.js"
        )
        denied.forEach { assertNull(it, VillaPreviewPolicy.resource(base, 17, it)) }
        assertNull(VillaPreviewPolicy.entry(base, 17, "//hub.example.test$path"))
        assertNull(VillaPreviewPolicy.entry(base, 0, path))
    }
}
