package com.ficbook.app

import android.net.Uri
import java.util.Locale

internal object UrlPolicy {
    fun scheme(value: String): String? = runCatching {
        Uri.parse(value).scheme?.lowercase(Locale.ROOT)
    }.getOrNull()

    fun httpUri(value: String): Uri? = runCatching {
        val uri = Uri.parse(value)
        val scheme = uri.scheme?.lowercase(Locale.ROOT)
        if (scheme !in setOf("http", "https") || uri.host.isNullOrBlank() || uri.userInfo != null) null else uri
    }.getOrNull()

    fun isFicbook(value: String): Boolean {
        val uri = httpUri(value) ?: return false
        val host = uri.host?.lowercase(Locale.ROOT) ?: return false
        return host == "ficbook.net" || host.endsWith(".ficbook.net")
    }

    fun isAuthStart(value: String): Boolean = isFicbook(value) &&
        (httpUri(value)?.path?.startsWith("/social_login/") == true)

    fun externalIntentScheme(value: String): Boolean = scheme(value) in
        setOf("mailto", "tel", "sms", "geo", "market", "intent")
}
