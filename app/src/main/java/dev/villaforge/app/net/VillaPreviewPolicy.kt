package dev.villaforge.app.net

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

internal object VillaPreviewPolicy {
    private fun prefix(villaId: Long) = "/api/villas/$villaId/preview/"

    fun entry(base: String, villaId: Long, path: String): HttpUrl? {
        if (!path.startsWith(prefix(villaId))) return null
        val origin = base.toHttpUrlOrNull() ?: return null
        val target = origin.resolve(path) ?: return null
        return resource(base, villaId, target.toString())
    }

    fun resource(base: String, villaId: Long, url: String): HttpUrl? {
        if (villaId <= 0L) return null
        val origin = base.toHttpUrlOrNull() ?: return null
        val target = url.toHttpUrlOrNull() ?: return null
        if (target.scheme != origin.scheme || target.host != origin.host || target.port != origin.port) return null
        if (target.username.isNotEmpty() || target.password.isNotEmpty()) return null
        val relative = target.encodedPath.removePrefix(prefix(villaId))
        if (relative == target.encodedPath || relative.isEmpty()) return null
        if (target.pathSegments.drop(4).any { segment ->
            segment.any { it == '/' || it == '\\' || it == '%' || it.code < 32 || it.code == 127 }
        }) return null
        return target
    }
}
