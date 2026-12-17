package com.ficbook.app

import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.WebExtension

/** Validated ports report UI state and answer pending requests; content cannot invoke native actions. */
internal class WebBackBridge(
    private val activeSession: () -> GeckoSession?,
    private val fallback: () -> Unit,
    private val pageStatus: (GeckoSession, String, Boolean, Boolean?) -> Unit = { _, _, _, _ -> },
    private val wantsReader: (GeckoSession, String) -> Boolean = { _, _ -> false },
    private val trustedLocal: (String) -> Boolean = { false },
    private val offlineRequest: (GeckoSession, JSONObject, (JSONObject) -> Unit) -> Unit = { _, _, _ -> },
    private val homeStatus: (GeckoSession, Int, String, String) -> Unit = { _, _, _, _ -> },
    private val disconnected: (String) -> Unit = {},
) {
    private val handler = Handler(Looper.getMainLooper())
    private val ports = mutableMapOf<GeckoSession, WebExtension.Port>()
    private val connectionIds = mutableMapOf<WebExtension.Port,String>()
    private val liveConnections = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    fun connected(id: String) = liveConnections.contains(id)
    fun connectionId(session: GeckoSession?) = session?.let { ports[it] }?.let { connectionIds[it] }
    private fun forget(port: WebExtension.Port) {
        val id=connectionIds.remove(port) ?: return
        liveConnections.remove(id); disconnected(id)
    }
    private var sequence = 0
    private var pending: Pending? = null
    private var queued = 0
    private var closed = false
    private var localReceiver: Pair<WebExtension, GeckoSession>? = null
    private data class Pending(val id: Int, val session: GeckoSession, val port: WebExtension.Port)
    private val timeout = Runnable { finish(false) }
    private data class Probe(val id: Int, val session: GeckoSession, val port: WebExtension.Port, val result: (Boolean) -> Unit)
    private var pendingProbe: Probe? = null
    private val probeTimeout = Runnable { finishProbe(false) }

    fun attach(extension: WebExtension, session: GeckoSession, localPage: Boolean = false) {
        val delegate = object : WebExtension.MessageDelegate {
            override fun onConnect(port: WebExtension.Port) {
                val sender = port.sender
                // Extension pages use the global delegate and may omit sender.session.
                // Only our active local page, carrying its private session token, may do so.
                val local = localPage && sender.environmentType == WebExtension.MessageSender.ENV_TYPE_EXTENSION && trustedLocal(sender.url.orEmpty())
                if (closed || (sender.session !== session && !(sender.session == null && local && session.isOpen && activeSession() === session)) || !sender.isTopLevel() ||
                    sender.webExtension.id != extension.id ||
                    !((sender.environmentType == WebExtension.MessageSender.ENV_TYPE_CONTENT_SCRIPT && UrlPolicy.isFicbook(sender.url)) ||
                        local)) {
                    port.disconnect()
                    return
                }
                ports.put(session, port)?.let { old -> forget(old); old.disconnect() }
                val connection=java.util.UUID.randomUUID().toString()
                connectionIds[port]=connection; liveConnections.add(connection)
                port.setDelegate(object : WebExtension.PortDelegate {
                    override fun onPortMessage(message: Any, port: WebExtension.Port) {
                        val data = message as? JSONObject ?: return
                        if (localPage && !trustedLocal(port.sender.url.orEmpty())) return
                        if (data.optString("type") == "capabilities-request") {
                            if (ports[session] === port) runCatching { port.postMessage(JSONObject().put("type","native-capabilities").put("offline",true).put("uiScale",App.uiScaleState()).put("backgroundDownloads",true).put("downloads",App.downloads.snapshot())) }
                            return
                        }
                        if (data.optString("type") == "offline-request") {
                            if (ports[session] !== port || data.opt("id") !is Number || data.optLong("id") !in 1..Int.MAX_VALUE.toLong()) return
                            offlineRequest(session, JSONObject(data.toString()).put("connection",connection)) { response ->
                                if (!closed && ports[session] === port) runCatching { port.postMessage(response) }
                            }
                            return
                        }
                        if (data.optString("type") == "page-state") {
                            val url = data.optString("url")
                            if (ports[session] === port && data.opt("reader") is Boolean && UrlPolicy.isFicbook(url)) pageStatus(session, url, data.getBoolean("reader"), if (data.opt("nav") is Boolean) data.getBoolean("nav") else null)
                            return
                        }
                        if (data.optString("type") == "home-state-result") {
                            val state=data.optString("state"); val url=data.optString("url")
                            if (ports[session]===port && data.opt("id") is Number && data.optLong("id") in 1..Int.MAX_VALUE.toLong() &&
                                UrlPolicy.isFicbook(url) && state in listOf("ready","challenge","error","loading")) homeStatus(session,data.getInt("id"),url,state)
                            return
                        }
                        if (data.optString("type") == "health-result") {
                            val request = pendingProbe ?: return
                            if (data.optInt("id", -1) != request.id || port !== request.port || data.opt("healthy") !is Boolean) return
                            val url = data.optString("url")
                            if (data.getBoolean("healthy") && data.opt("reader") is Boolean && UrlPolicy.isFicbook(url)) pageStatus(session, url, data.getBoolean("reader"), if (data.opt("nav") is Boolean) data.getBoolean("nav") else null)
                            finishProbe(data.getBoolean("healthy"))
                            return
                        }
                        val request = pending ?: return
                        if (data.optString("type") != "back-result" || data.opt("handled") !is Boolean ||
                            data.optInt("id", -1) != request.id || port !== request.port) return
                        finish(data.getBoolean("handled"))
                    }
                    override fun onDisconnect(port: WebExtension.Port) {
                        forget(port)
                        if (ports[session] === port) ports.remove(session)
                        if (pending?.port === port) finish(false)
                        if (pendingProbe?.port === port) finishProbe(false)
                    }
                })
                val sourceUrl = sender.url.orEmpty()
                runCatching { port.postMessage(JSONObject().put("type", "native-capabilities").put("offline", true).put("uiScale",App.uiScaleState()).put("backgroundDownloads",true).put("downloads",App.downloads.snapshot())) }
                if (wantsReader(session, sourceUrl)) {
                    sequence = if (sequence == Int.MAX_VALUE) 1 else sequence + 1
                    runCatching { port.postMessage(JSONObject().put("type", "restore-reader").put("id", sequence).put("url", sourceUrl)) }
                }
            }
        }
        session.webExtensionController.setMessageDelegate(extension, delegate, "ficbook")
        if (localPage) { localReceiver = extension to session; extension.setMessageDelegate(delegate, "ficbook") }
    }

    fun publishDownloadState(state: JSONObject) {
        for (port in ports.values.toList()) runCatching { port.postMessage(JSONObject().put("type","background-download-state").put("state",state)) }
    }

    fun publishUiScale(source: GeckoSession, state: JSONObject) {
        for ((session,port) in ports) if (session !== source) runCatching {
            port.postMessage(JSONObject().put("type","ui-scale").put("state",state))
        }
    }

    fun probe(session: GeckoSession, restoreReader: Boolean = false, result: (Boolean) -> Unit) {
        cancelProbe()
        val port = ports[session]
        if (closed || activeSession() !== session || port == null) { result(false); return }
        sequence = if (sequence == Int.MAX_VALUE) 1 else sequence + 1
        pendingProbe = Probe(sequence, session, port, result)
        handler.postDelayed(probeTimeout, 1200)
        try { port.postMessage(JSONObject().put("type", "health").put("id", sequence).put("restoreReader", restoreReader)) }
        catch (_: Exception) { finishProbe(false) }
    }

    private fun finishProbe(value: Boolean) {
        val request = pendingProbe ?: return
        pendingProbe = null
        handler.removeCallbacks(probeTimeout)
        if (!closed && activeSession() === request.session) request.result(value)
    }

    fun cancelProbe() {
        pendingProbe = null
        handler.removeCallbacks(probeTimeout)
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
    fun send(session: GeckoSession, message: JSONObject): Boolean {
        val port = ports[session] ?: return false
        return !closed && runCatching { port.postMessage(message) }.isSuccess
    }

    private fun finish(handled: Boolean) {
        val completed = pending ?: return
        pending = null
        handler.removeCallbacks(timeout)
        if (!closed && activeSession() === completed.session && !handled) fallback()
        if (!closed && queued > 0) { queued--; handler.post { request() } }
    }

    fun cancelPending() {
        cancelProbe()
        pending = null; queued = 0
        handler.removeCallbacksAndMessages(null)
    }

    fun detach(session: GeckoSession) {
        localReceiver?.takeIf { it.second === session }?.let { it.first.setMessageDelegate(null, "ficbook"); localReceiver = null }
        if (pendingProbe?.session === session) cancelProbe()
        if (pending?.session === session) cancelPending()
        ports.remove(session)?.let { forget(it); runCatching { it.disconnect() } }
    }

    fun close() {
        closed = true; cancelPending()
        localReceiver?.first?.setMessageDelegate(null, "ficbook"); localReceiver = null
        val connections = ports.values.toList()
        ports.clear()
        connections.forEach { forget(it); runCatching { it.disconnect() } }
    }
}
