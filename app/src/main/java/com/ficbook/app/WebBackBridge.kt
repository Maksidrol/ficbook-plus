package com.ficbook.app

import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.WebExtension

/** Only answers to a pending Back request are accepted; content cannot invoke native actions. */
internal class WebBackBridge(private val activeSession: () -> GeckoSession?, private val fallback: () -> Unit) {
    private val handler = Handler(Looper.getMainLooper())
    private val ports = mutableMapOf<GeckoSession, WebExtension.Port>()
    private var sequence = 0
    private var pending: Pending? = null
    private var queued = 0
    private var closed = false
    private data class Pending(val id: Int, val session: GeckoSession, val port: WebExtension.Port)
    private val timeout = Runnable { finish(false) }

    fun attach(extension: WebExtension, session: GeckoSession) {
        session.webExtensionController.setMessageDelegate(extension, object : WebExtension.MessageDelegate {
            override fun onConnect(port: WebExtension.Port) {
                val sender = port.sender
                if (closed || sender.session !== session || !sender.isTopLevel() ||
                    sender.environmentType != WebExtension.MessageSender.ENV_TYPE_CONTENT_SCRIPT ||
                    sender.webExtension.id != extension.id || !UrlPolicy.isFicbook(sender.url)) {
                    port.disconnect()
                    return
                }
                ports.put(session, port)?.disconnect()
                port.setDelegate(object : WebExtension.PortDelegate {
                    override fun onPortMessage(message: Any, port: WebExtension.Port) {
                        val data = message as? JSONObject ?: return
                        val request = pending ?: return
                        if (data.optString("type") != "back-result" || data.opt("handled") !is Boolean ||
                            data.optInt("id", -1) != request.id || port !== request.port) return
                        finish(data.getBoolean("handled"))
                    }
                    override fun onDisconnect(port: WebExtension.Port) {
                        if (ports[session] === port) ports.remove(session)
                        if (pending?.port === port) finish(false)
                    }
                })
            }
        }, "ficbook")
    }

    fun request() {
        if (closed) return
        if (pending != null) { queued = (queued + 1).coerceAtMost(8); return }
        val session = activeSession() ?: return
        val port = ports[session]
        if (port == null) { fallback(); return }
        sequence = if (sequence == Int.MAX_VALUE) 1 else sequence + 1
        pending = Pending(sequence, session, port)
        handler.postDelayed(timeout, 350)
        try { port.postMessage(JSONObject().put("type", "back").put("id", sequence)) }
        catch (_: Exception) { finish(false) }
    }

    private fun finish(handled: Boolean) {
        val completed = pending ?: return
        pending = null
        handler.removeCallbacks(timeout)
        if (!closed && activeSession() === completed.session && !handled) fallback()
        if (!closed && queued > 0) { queued--; handler.post { request() } }
    }

    fun cancelPending() {
        pending = null; queued = 0
        handler.removeCallbacksAndMessages(null)
    }

    fun detach(session: GeckoSession) {
        if (pending?.session === session) cancelPending()
        ports.remove(session)?.let { runCatching { it.disconnect() } }
    }

    fun close() {
        closed = true; cancelPending()
        val connections = ports.values.toList()
        ports.clear()
        connections.forEach { runCatching { it.disconnect() } }
    }
}
