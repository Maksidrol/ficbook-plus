package com.ficbook.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.core.content.ContextCompat
import org.json.JSONObject
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.WebRequestError
import java.util.UUID

/** One application-owned Gecko session runs the existing downloader independently of UI pages. */
internal class BackgroundDownloads(private val context: Context) {
    private val handler = Handler(Looper.getMainLooper())
    private val observers = mutableMapOf<Any,(JSONObject) -> Unit>()
    private var extension: WebExtension? = null
    private var workerSession: GeckoSession? = null
    private var workerUrl: String? = null
    private var workerOpening = false
    private var messageDelegate: WebExtension.MessageDelegate? = null
    @Volatile private var port: WebExtension.Port? = null
    private var ready = false
    private var lease: String? = null
    private var jobs = 0
    private var revision = 0L
    private var lastActivity = 0L
    private var pending: JSONObject? = null
    private val preferences=context.getSharedPreferences("background_download",Context.MODE_PRIVATE)
    private var state = restorePending()
    private fun restorePending(): JSONObject {
        val saved=runCatching { JSONObject(preferences.getString("pending",null) ?: "{}") }.getOrNull()
        if (saved!=null && OfflinePolicy.id(saved.optString("work"))) return JSONObject().put("work",saved.optString("work"))
            .put("title",saved.optString("title").take(2000)).put("error",saved.optString("error").take(500).ifEmpty { if (saved.optBoolean("paused")) "" else "Загрузка прервана. Продолжите её вручную" })
            .put("state","paused").put("update",saved.optBoolean("update")).put("busy",false).put("stored",false).put("saved",0).put("total",0).put("revision",revision)
        return JSONObject().put("busy",false).put("revision",revision)
    }
    private fun pendingRecord() = JSONObject().put("work",state.optString("work")).put("title",state.optString("title")).put("error",state.optString("error")).put("paused",!state.optBoolean("busy") && state.optString("state")=="paused").put("update",state.optBoolean("update"))
    fun forgetWork(work: String) {
        if (state.optBoolean("busy") || state.optString("work")!=work) return
        pending=null; preferences.edit().remove("pending").apply()
        state=JSONObject().put("busy",false); publish()
        context.getSystemService(android.app.NotificationManager::class.java).cancel(104)
    }
    private val watchdog = object: Runnable {
        override fun run() {
            if (!state.optBoolean("busy")) return
            if (SystemClock.elapsedRealtime()-lastActivity>180000) fail("Загрузка не отвечает. Продолжите её вручную")
            else handler.postDelayed(this,30000)
        }
    }
    fun snapshot(): JSONObject = JSONObject(state.toString()).put("workerReady",port!=null && !workerOpening)
    fun observe(owner: Any, observer: (JSONObject) -> Unit) { observers[owner]=observer; observer(snapshot()) }
    fun forget(owner: Any) { observers.remove(owner) }
    fun isBusy(work: String) = state.optBoolean("busy") && state.optString("work")==work
    private fun publish() {
        if (!state.optBoolean("busy")) { state.put("stopping",false); state.remove("stopError"); handler.removeCallbacks(watchdog) }
        state.put("revision",++revision)
        if (state.optBoolean("stored")) { if (preferences.contains("pending")) preferences.edit().remove("pending").apply() }
        else if (!state.optBoolean("busy") && state.optString("work").isNotEmpty()) preferences.edit().putString("pending",pendingRecord().toString()).apply()
        observers.values.toList().forEach { observer -> runCatching { observer(snapshot()) } }
    }
    fun attach(value: WebExtension) {
        if (extension!=null && extension?.metaData?.baseUrl!=value.metaData.baseUrl) workerFailed("Загрузчик обновлён. Продолжите скачивание")
        extension=value
        val delegate=object: WebExtension.MessageDelegate {
            override fun onConnect(incoming: WebExtension.Port) {
                val sender=incoming.sender
                if ((context.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)!=0) android.util.Log.d("FicbookDownloads","Worker connection: environment=${sender.environmentType}, sessionMatches=${sender.session==null || sender.session===workerSession}, urlMatches=${sender.url==workerUrl}")
                if (sender.webExtension.id!=value.id || (sender.session!=null && sender.session!==workerSession) ||
                    sender.environmentType!=WebExtension.MessageSender.ENV_TYPE_EXTENSION ||
                    workerUrl==null || sender.url!=workerUrl) {
                    incoming.disconnect(); return
                }
                if (port!=null && port!==incoming) { incoming.disconnect(); return }
                port=incoming; ready=false
                incoming.setDelegate(object: WebExtension.PortDelegate {
                    override fun onPortMessage(message: Any, source: WebExtension.Port) {
                        if (port!==source) return
                        val data=message as? JSONObject ?: return
                        when(data.optString("type")) {
                            "capabilities-request" -> greet(source)
                            "worker-ready" -> { ready=true; workerOpening=false; publish(); dispatch() }
                            "offline-request" -> request(source,data)
                            "download-status" -> progress(data,false)
                            "worker-finished" -> progress(data,true)
                        }
                    }
                    override fun onDisconnect(source: WebExtension.Port) { disconnected(source) }
                })
                greet(incoming)
            }
        }
        messageDelegate=delegate
        value.setMessageDelegate(delegate,"ficbook_downloads")
        workerSession?.takeIf { it.isOpen }?.webExtensionController?.setMessageDelegate(value,delegate,"ficbook_downloads")
        runCatching { openWorker() }.onFailure { workerFailed("Не удалось открыть загрузчик") }
    }
    private fun openWorker() {
        val value=extension ?: error("Расширение ещё не установлено")
        if (workerSession?.isOpen==true && (port!=null || workerOpening)) return
        closeWorker()
        val target=GeckoSession()
        workerSession=target; workerOpening=true
        workerUrl=Uri.parse(value.metaData.baseUrl+"download_worker.html").buildUpon().appendQueryParameter("native",UUID.randomUUID().toString()).build().toString()
        target.webExtensionController.setMessageDelegate(value,messageDelegate,"ficbook_downloads")
        target.contentDelegate=object: GeckoSession.ContentDelegate {
            override fun onCrash(session: GeckoSession) { if (session===workerSession) workerFailed("Загрузка прервана движком. Продолжите её вручную") }
        }
        target.navigationDelegate=object: GeckoSession.NavigationDelegate {
            override fun onLoadRequest(session: GeckoSession, request: GeckoSession.NavigationDelegate.LoadRequest): GeckoResult<AllowOrDeny> =
                GeckoResult.fromValue(if (session===workerSession && (request.uri==workerUrl || request.uri=="about:blank")) AllowOrDeny.ALLOW else AllowOrDeny.DENY)
            override fun onLoadError(session: GeckoSession, uri: String?, error: WebRequestError): GeckoResult<String>? {
                if (session===workerSession) workerFailed("Не удалось открыть загрузчик")
                return null
            }
        }
        target.progressDelegate=object: GeckoSession.ProgressDelegate {
            override fun onPageStop(session: GeckoSession, success: Boolean) {
                if ((context.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)!=0) android.util.Log.d("FicbookDownloads","Worker page loaded: $success")
                if (session===workerSession && !success) workerFailed("Не удалось открыть загрузчик")
            }
        }
        target.open(App.runtime); target.setActive(true); target.setFocused(false); target.loadUri(workerUrl!!)
    }
    private fun closeWorker() {
        val target=workerSession; workerSession=null; workerUrl=null; workerOpening=false; ready=false
        val old=port; port=null; runCatching { old?.disconnect() }
        runCatching { if (target?.isOpen==true) target.close() }
    }
    private fun workerFailed(message: String) {
        closeWorker()
        if (state.optBoolean("busy")) fail(message) else publish()
        android.util.Log.w("FicbookDownloads",message)
    }
    private fun greet(source: WebExtension.Port) {
        runCatching { source.postMessage(JSONObject().put("type","native-capabilities").put("offline",true)) }
    }
    private fun disconnected(source: WebExtension.Port) {
        if (port!==source) return
        port=null; ready=false; pending=null
        interruptLease()
        if (state.optBoolean("busy")) {
            if (state.optString("state")=="complete") state.put("busy",false).put("error","").put("text","Скачано")
            else state.put("busy",false).put("state","paused").put("error","Загрузка прервана. Продолжите её вручную").put("text","Загрузка прервана")
            publish()
        }
        closeWorker()
    }
    private fun interruptLease() {
        val token=lease ?: return; lease=null
        val completed=state.optString("state")=="complete"
        App.offlineStore.executor.execute { runCatching { if (completed) App.offlineStore.requests.release(token,true) else App.offlineStore.interrupt(token) } }
    }
    fun command(data: JSONObject): JSONObject {
        when(data.optString("op")) {
            "state" -> return snapshot()
            "pause" -> { if (isBusy(data.optString("work")) && (!data.has("runId") || data.optString("runId")==state.optString("runId"))) pause(); return snapshot() }
            "start" -> {
                val work=data.optString("work"); require(OfflinePolicy.id(work)) { "Неверная работа" }
                if (state.optBoolean("busy")) {
                    check(state.optString("work")==work) { "Другая работа уже скачивается" }
                    return snapshot()
                }
                val run=UUID.randomUUID().toString()
                state=JSONObject().put("work",work).put("runId",run).put("busy",true).put("state","preparing")
                    .put("saved",0).put("total",0).put("stored",false).put("update",data.optBoolean("update")).put("stopping",false).put("error","").put("text","Скачивание").put("title",data.optString("title").take(2000))
                pending=JSONObject().put("type","download-command").put("op","start").put("work",work)
                    .put("runId",run).put("update",data.optBoolean("update"))
                try { check(preferences.edit().putString("pending",pendingRecord().toString()).commit()) { "Не удалось сохранить состояние загрузки" }; openWorker(); ContextCompat.startForegroundService(context,Intent(context,DownloadService::class.java)) }
                catch (error: Exception) { pending=null; state.put("busy",false).put("state","paused").put("error","Не удалось запустить фоновую загрузку"); publish(); throw error }
                lastActivity=SystemClock.elapsedRealtime()
                handler.removeCallbacks(watchdog); handler.postDelayed(watchdog,30000)
                publish(); dispatch()
                handler.postDelayed({ if (pending?.optString("runId")==run) workerFailed("Не удалось открыть загрузчик. Повторите попытку") },12000)
                return snapshot()
            }
            else -> error("Неизвестное действие загрузки")
        }
    }
    private fun dispatch() {
        val command=pending ?: return; val destination=port ?: return
        if (!ready || !state.optBoolean("busy")) return
        ready=false; pending=null
        runCatching { destination.postMessage(command) }.onFailure { disconnected(destination) }
    }
    fun pause(error: String = "") {
        if (!state.optBoolean("busy")) return
        if (state.optString("state")=="complete") { state.put("busy",false); interruptLease(); publish(); return }
        if (pending!=null) { pending=null; state.put("busy",false).put("state","paused").put("error",error).put("text","Загрузка приостановлена"); publish(); return }
        state.put("stopping",true); publish()
        if (error.isNotEmpty()) state.put("stopError",error)
        runCatching { port?.postMessage(JSONObject().put("type","download-command").put("op","pause")
            .put("work",state.optString("work")).put("runId",state.optString("runId"))) }
        interruptLease()
    }
    fun fail(error: String) {
        if (!state.optBoolean("busy")) return
        pending=null
        interruptLease()
        closeWorker()
        state.put("busy",false)
        if (state.optString("state")=="complete") state.put("error","").put("text","Скачано")
        else state.put("state","paused").put("error",error).put("text",error)
        publish()
    }
    private fun progress(message: JSONObject, finished: Boolean) {
        val detail=message.optJSONObject("detail") ?: return
        if (!state.optBoolean("busy") || message.optString("runId")!=state.optString("runId") || detail.optString("work")!=state.optString("work")) return
        val phase=detail.optString("state")
        if (phase !in listOf("preparing","waiting","loading","complete","paused")) return
        val saved=detail.optInt("saved",0)
        val total=detail.optInt("total",0)
        if (saved<0 || total<0 || saved>total || total>100000) return
        lastActivity=SystemClock.elapsedRealtime()
        if (detail.has("update")) state.put("update",detail.optBoolean("update"))
        state.put("state",phase).put("saved",saved).put("total",total).put("stored",detail.optBoolean("stored"))
            .put("title",detail.optString("title").ifEmpty { state.optString("title") }.take(2000))
            .put("error",state.optString("stopError").ifEmpty { detail.optString("error").take(500) })
            .put("text",detail.optString("text").take(500))
        if (finished) { state.put("busy",false).put("stopping",false); ready=false; interruptLease() }
        publish()
    }
    private fun request(source: WebExtension.Port, data: JSONObject) {
        if (data.opt("id") !is Number || data.optLong("id") !in 1..Int.MAX_VALUE.toLong()) return
        val id=data.getInt("id")
        val action=data.optString("action")
        val payload=data.optJSONObject("data") ?: JSONObject()
        val run=state.optString("runId")
        fun reply(ok: Boolean, result: JSONObject? = null, error: String = "") {
            if (port===source) runCatching { source.postMessage(JSONObject().put("type","offline-result").put("id",id)
                .put("ok",ok).put("result",result ?: JSONObject()).put("error",error)) }
        }
        val allowed=setOf("download-control","image","work","download-state","begin","put","finish","pause")
        if (action !in allowed || !state.optBoolean("busy") || payload.toString().length>12*1024*1024 || jobs>=16 ||
            (payload.has("work") && payload.optString("work")!=state.optString("work"))) {
            reply(false,error="Загрузка остановлена"); return
        }
        lastActivity=SystemClock.elapsedRealtime(); jobs++
        val executor=if (action=="image") App.offlineStore.imageExecutor else App.offlineStore.executor
        executor.execute {
            val result=runCatching { check(port===source && state.optBoolean("busy") && state.optString("runId")==run) { "Загрузка остановлена" }; App.offlineStore.request(action,payload) }
            handler.post {
                jobs--
                if (port===source && state.optString("runId")==run) lastActivity=SystemClock.elapsedRealtime()
                if (action=="download-control" && payload.optString("op")=="acquire") {
                    val token=result.getOrNull()?.optString("lease").orEmpty()
                    if (token.isNotEmpty() && token!="null") {
                        if (port===source && state.optBoolean("busy") && state.optString("runId")==run) lease=token
                        else App.offlineStore.executor.execute { runCatching { App.offlineStore.interrupt(token) } }
                    }
                }
                if (action=="download-control" && payload.optString("op")=="release" && lease==payload.optString("lease")) lease=null
                result.fold({ reply(true,it) },{ reply(false,error=it.message ?: "Ошибка загрузки") })
            }
        }
    }
}
