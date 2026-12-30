package dev.hermesgots

import android.util.Base64

/** Decodes a `data:image/png;base64,...` data URL (or bare base64 string) into raw bytes. */
object PngBytes {
    fun of(dataUrl: String?): ByteArray? {
        if (dataUrl.isNullOrBlank()) return null
        val payload = dataUrl.substringAfter(",", dataUrl)
        if (payload.isBlank()) return null
        return runCatching { Base64.decode(payload, Base64.DEFAULT) }
            .getOrNull()
            ?.takeIf { it.isNotEmpty() }
    }
}
