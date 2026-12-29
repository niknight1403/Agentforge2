package dev.villaforge.app.net

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import org.json.JSONObject
import java.io.IOException
import java.security.MessageDigest

internal object HubConnection {
    fun normalize(input: String): String? {
        val url = input.trim().toHttpUrlOrNull() ?: return null
        if (url.username.isNotEmpty() || url.password.isNotEmpty() ||
            url.query != null || url.fragment != null) return null
        return url.toString().trimEnd('/')
    }

    fun profile(base: String): String = MessageDigest.getInstance("SHA-256")
        .digest(base.toByteArray()).joinToString("") { "%02x".format(it) }

    fun parseHealth(body: String): JSONObject {
        val payload = JSONObject(body)
        if (payload.opt("ok") != true || payload.optString("version").isBlank() ||
            payload.opt("routes") !is Number || payload.optInt("routes") < 0) {
            throw IOException("Hub meldet keinen gültigen Betriebsstatus")
        }
        return payload
    }

    fun shouldRetry(code: Int): Boolean = code == 408 || code == 429 || code in 500..599
}
