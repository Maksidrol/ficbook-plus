package com.ficbook.app

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Network
import org.json.JSONObject
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.ViewGroup
import android.view.View
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.WebExtensionController
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.WebRequestError
import java.util.ArrayDeque
import java.util.UUID

class MainActivity : ComponentActivity() {

    private var session: GeckoSession? = null
    private var geckoView: GeckoView? = null
    private var offlineSession: GeckoSession? = null
    private var offlineUrl: String? = null
    private var offlinePageToken: String? = null
    private var pendingOffline = false
    private var pendingDownload: JSONObject? = null
    private var offlineJobs = 0
    private val downloadLeases = java.util.concurrent.ConcurrentHashMap<String,String>()
    private var nativeBottomInset = 0
    private fun displayedSession() = offlineSession ?: session
    private fun displayedView() = geckoView
    private var canGoBack = false
    @Volatile private var currentUrl: String = HOME_URL
    private val handler = Handler(Looper.getMainLooper())
    private var networkRegistered = false
    private var lastNetworkOnline = false
    private var sitePreparationPending = false
    private var preparingSite = false
    private var siteNeedsNetworkReload = false
    private var siteLoadedAt = 0L
    private var siteLoadedNetwork: Network? = null
    private data class SiteCheck(val sequence: Int, val rpcId: Int, val source: GeckoSession, val main: GeckoSession,
        val sourceUrl: String?, val reply: (JSONObject) -> Unit, val deadline: Long, var loaded: Boolean, var stopped: Boolean, val restoring: Boolean = false)
    private data class ReadySite(val source: GeckoSession, val main: GeckoSession, val sourceUrl: String?, val url: String, val ticket: String)
    private var siteCheck: SiteCheck? = null
    private var readySite: ReadySite? = null
    private var siteCheckSequence = 0
    private val siteCheckPoll = Runnable { pollSiteCheck() }
    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) { handler.post { networkChanged() } }
        override fun onLost(network: Network) { handler.post { networkChanged() } }
        override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) { handler.post { networkChanged() } }
    }
    private var destroyed = false
    private var started = false
    private var resumed = false
    private var extensionReady = false
    private var contentRoot: FrameLayout? = null
    private var offlineFrame: ImageView? = null
    private var offlineFrameGeneration = 0
    private var offlineFrameConnection: String? = null
    private val offlineFrameTimeout = Runnable { clearOfflineFrame() }
    private var recoveryNotice: View? = null
    private var splashDone = false
    private val messages = AppMessages(this)
    private val prompts = BrowserPrompts(this, { handler.post { updateVisibility() } }, { it === displayedSession() }, messages)
    private val parentSessions = ArrayDeque<GeckoSession>()
    private val sessionUrls = mutableMapOf<GeckoSession, String>()
    private val sessionBack = mutableMapOf<GeckoSession, Boolean>()
    private val sessionStates = mutableMapOf<GeckoSession, String>()
    private val readerUrls = mutableMapOf<GeckoSession, String>()
    private val pendingReaderRestores = mutableMapOf<GeckoSession, String>()
    private var installedExtension: WebExtension? = null
    private var initialLoadPending = true
    private var pendingStartUrl = HOME_URL
    private var pendingRestoreState: GeckoSession.SessionState? = null
    private val backBridge = WebBackBridge({ displayedSession() }, { navigateBack() },
        pageStatus = { target, url, reader, _ ->
            if (ownsSession(target) && sessionUrls[target] == url) {
                if (reader) readerUrls[target] = url else readerUrls.remove(target)
            }
        }, wantsReader = { target, url -> pendingReaderRestores[target] == url },
        trustedLocal = { isLocalPage(it) },
        offlineRequest = { target, data, reply -> handleOfflineRequest(target, data, reply) },
        homeStatus = { target,id,url,state -> checkedHomeState(target,id,url,state) },
        disconnected = { connection -> interruptDownload(connection) })
    private val recovery = SessionRecovery<GeckoSession>(
        post = { task, delay -> handler.postDelayed(task, delay) },
        cancel = { task -> handler.removeCallbacks(task) },
        selected = { displayedSession() },
        isOpen = { it.isOpen },
        probe = { target, result ->
            if (installedExtension == null || (target !== offlineSession && !isFicbookUrl(sessionUrls[target] ?: ""))) result(true)
            else backBridge.probe(target, pendingReaderRestores[target] == sessionUrls[target]) { value ->
                handler.post {
                    if (value && started && resumed && target === session && window.decorView.hasWindowFocus()) pendingReaderRestores.remove(target)
                    result(value)
                }
            }
        },
        reattach = { target -> attachDisplay(target) },
        restore = { target -> restoreSession(target) },
        healthy = { target -> if (target === displayedSession()) { Log.d("FicbookRecovery", "Page responsive"); hideRecoveryNotice() } },
        failed = { target, reason -> if (ownsSession(target) && target === displayedSession()) showRecoveryNotice(reason) },
    )
    private val backCallback = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() { backBridge.request() }
    }
    @Volatile private var inAuthFlow = false
    private var authFlowDeadline = 0L
    private val authFlowTimeout = Runnable { inAuthFlow = false; authFlowDeadline = 0L }

    companion object {
        const val ACTION_DOWNLOADS = "com.ficbook.app.OPEN_DOWNLOADS"
        private const val EXTENSION_ID = "ficbook-reader@app"
        private const val EXTENSION_PATH = "resource://android/assets/ficbook_extension/"
        private const val HOME_URL = "https://ficbook.net"
        private const val AUTH_FLOW_TIMEOUT_MS = 5 * 60 * 1000L
        private const val BG_COLOR = "#141414"
        private const val MAX_STATE_SIZE = 200_000
    }

    private fun stateFor(target: GeckoSession, url: String): GeckoSession.SessionState? =
        sessionStates[target]?.let { parseState(it, url) }

    private fun parseState(raw: String?, url: String): GeckoSession.SessionState? {
        if (raw == null || raw.length > MAX_STATE_SIZE) return null
        return runCatching {
            GeckoSession.SessionState.fromString(raw)?.takeIf { it[it.currentIndex].uri == url }
        }.getOrNull()
    }

    private fun updateVisibility() {
        if (destroyed) return
        geckoView?.let { view ->
            (view.layoutParams as? FrameLayout.LayoutParams)?.let { params ->
                val margin=if (offlineSession!=null) nativeBottomInset else 0
                if (params.bottomMargin!=margin) { params.bottomMargin=margin; view.layoutParams=params }
            }
        }
        offlineFrame?.let { frame ->
            (frame.layoutParams as? FrameLayout.LayoutParams)?.let { params ->
                if (params.bottomMargin != nativeBottomInset) { params.bottomMargin=nativeBottomInset; frame.layoutParams=params }
            }
        }
        session?.takeIf { offlineSession != null }?.let { it.setActive(false); it.setFocused(false) }
        displayedSession()?.let { target ->
            target.setActive(started)
            val view = displayedView()
            if (started && resumed && window.decorView.hasWindowFocus() && !prompts.hasActivePrompt && recoveryNotice == null &&
                view != null && view.isAttachedToWindow && view.isShown) {
                if (!view.isFocused) view.requestFocus()
                target.setFocused(view.isFocused)
            } else target.setFocused(false)
        }
        val ready = started && resumed && extensionReady && window.decorView.hasWindowFocus() && !prompts.hasActivePrompt
        recovery.setReady(ready)
        if (!ready) backBridge.cancelProbe()
    }

    private fun attachDisplay(target: GeckoSession) {
        check(!destroyed && target === displayedSession() && started && resumed)
        val view = displayedView() ?: error("View unavailable")
        Log.i("FicbookRecovery", "Reattaching display")
        view.releaseSession()
        view.setSession(target)
        updateVisibility()
    }

    private fun restoreSession(target: GeckoSession) {
        check(!destroyed && target === displayedSession() && started && resumed)
        if (target === offlineSession) {
            val view = geckoView ?: error("View unavailable")
            backBridge.detach(target); view.releaseSession()
            if (!target.isOpen) target.open(App.runtime)
            installedExtension?.let { backBridge.attach(it, target, true) }
            view.setSession(target); updateVisibility()
            target.loadUri(offlineUrl ?: error("Offline page unavailable"))
            return
        }
        val url = sessionUrls[target]?.takeIf { isFicbookUrl(it) || (inAuthFlow && UrlPolicy.httpUri(it) != null) } ?: HOME_URL
        val state = stateFor(target, url)
        Log.i("FicbookRecovery", "Restoring session; saved state=" + (state != null))
        if (readerUrls[target] == url) pendingReaderRestores[target] = url
        val view = geckoView ?: error("View unavailable")
        backBridge.detach(target)
        view.releaseSession()
        if (!target.isOpen) target.open(App.runtime)
        installedExtension?.let { backBridge.attach(it, target) }
        view.setSession(target)
        view.coverUntilFirstPaint(Color.parseColor(BG_COLOR))
        updateVisibility()
        if (initialLoadPending) loadInitial(target)
        else if (state != null) target.restoreState(state)
        else target.loadUri(url)
    }

    private fun hideRecoveryNotice() {
        recoveryNotice?.let { contentRoot?.removeView(it) }
        recoveryNotice = null
        updateVisibility()
    }

    private fun showRecoveryNotice(reason: SessionRecovery.Failure) {
        if (offlineSession != null) clearOfflineFrame()
        if (recoveryNotice != null || !started || !resumed) return
        fun dp(value: Int)=(value*resources.displayMetrics.density+0.5f).toInt()
        fun action(label: String, primary: Boolean, click: () -> Unit)=Button(this).apply {
            text=label; isAllCaps=false; textSize=14f * App.uiScale(); letterSpacing=0f
            typeface=android.graphics.Typeface.create("sans-serif-medium",android.graphics.Typeface.NORMAL)
            setTextColor(Color.parseColor(if (primary) "#381E72" else "#D0BCFF"))
            backgroundTintList=null; stateListAnimator=null; elevation=0f
            val shape=android.graphics.drawable.GradientDrawable().apply {
                cornerRadius=dp(24).toFloat()
                setColor(Color.parseColor(if (primary) "#D0BCFF" else "#1B1B1B"))
                if (!primary) setStroke(dp(1),Color.parseColor("#938F99"))
            }
            background=android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(Color.parseColor(if (primary) "#33381E72" else "#33D0BCFF")),shape,null)
            minWidth=0; minimumWidth=0; minHeight=dp(48); minimumHeight=dp(48)
            setPadding(dp(18),dp(12),dp(18),dp(12))
            layoutParams=LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin=dp(12) }
            setOnClickListener { click() }
        }
        val card=LinearLayout(this).apply {
            orientation=LinearLayout.VERTICAL; setPadding(dp(24),dp(24),dp(24),dp(24))
            background=android.graphics.drawable.GradientDrawable().apply {
                cornerRadius=dp(28).toFloat(); setColor(Color.parseColor("#1B1B1B")); setStroke(dp(1),Color.parseColor("#49454F"))
            }
            addView(TextView(this@MainActivity).apply {
                text=if (reason==SessionRecovery.Failure.PAGE_LOAD) "Не удалось загрузить страницу" else "Страница не отвечает"
                textSize=20f * App.uiScale(); gravity=Gravity.CENTER; setTextColor(Color.parseColor("#E6E1E5"))
                setLineSpacing(dp(4).toFloat(),1f); setPadding(0,0,0,dp(8))
            })
            addView(action("Повторить",true) { recovery.retry() })
            addView(action("Скачанное",false) { openOffline() })
        }
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(24),dp(24),dp(24),dp(24))
            setBackgroundColor(Color.parseColor(BG_COLOR))
            addView(card,LinearLayout.LayoutParams(minOf(dp(360),(resources.displayMetrics.widthPixels-dp(48)).coerceAtLeast(1)),ViewGroup.LayoutParams.WRAP_CONTENT))
        }
        recoveryNotice = panel
        contentRoot?.addView(panel, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    private fun openExternally(uri: String): Boolean {
        if (destroyed) return false
        return try {
            val intent = if (UrlPolicy.scheme(uri) == "intent") {
                Intent.parseUri(uri, Intent.URI_INTENT_SCHEME).apply {
                    component = null
                    selector = null
                    addCategory(Intent.CATEGORY_BROWSABLE)
                }
            } else Intent(Intent.ACTION_VIEW, Uri.parse(uri))
            startActivity(intent)
            true
        } catch (_: ActivityNotFoundException) {
            messages.show("Нет приложения для открытия ссылки")
            false
        } catch (_: Exception) {
            messages.show("Не удалось открыть ссылку")
            false
        }
    }

    private fun isFicbookUrl(uri: String): Boolean {
        return UrlPolicy.isFicbook(uri)
    }

    private fun beginAuthFlow() {
        inAuthFlow = true
        authFlowDeadline = System.currentTimeMillis() + AUTH_FLOW_TIMEOUT_MS
        handler.removeCallbacks(authFlowTimeout)
        handler.postDelayed(authFlowTimeout, AUTH_FLOW_TIMEOUT_MS)
    }

    private fun navigateBack() {
        if (destroyed) return
        offlineSession?.let {
            val route = Uri.parse(offlineUrl).getQueryParameter("ficId")
            if (route != null) openOffline() else {
                val exitOfflineStart = initialLoadPending && !hasNetwork()
                closeOffline()
                if (exitOfflineStart) { backCallback.isEnabled = false; onBackPressedDispatcher.onBackPressed() }
            }
            return
        }
        val current = session ?: return
        if (!current.isOpen) {
            if (parentSessions.isNotEmpty()) closePopup(current)
            else {
                backCallback.isEnabled = false
                onBackPressedDispatcher.onBackPressed()
            }
            return
        }
        if (canGoBack) current.goBack()
        else if (parentSessions.isNotEmpty()) closePopup(current)
        else {
            backCallback.isEnabled = false
            onBackPressedDispatcher.onBackPressed()
        }
    }

    private fun ownsSession(target: GeckoSession): Boolean =
        !destroyed && (target === session || target === offlineSession || parentSessions.contains(target))

    private fun hasNetwork(): Boolean = runCatching {
        val manager = getSystemService(ConnectivityManager::class.java)
        val capabilities = manager.getNetworkCapabilities(manager.activeNetwork)
        capabilities?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true &&
            capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }.getOrDefault(true)

    private fun hasNetworkTransport(): Boolean = runCatching {
        val manager = getSystemService(ConnectivityManager::class.java)
        manager.getNetworkCapabilities(manager.activeNetwork)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
    }.getOrDefault(true)

    private fun observeNetwork() {
        lastNetworkOnline = hasNetwork()
        runCatching {
            getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(networkCallback)
            networkRegistered = true
        }
    }

    private fun networkChanged() {
        if (destroyed) return
        val online = hasNetwork()
        if (!online) siteLoadedAt=0
        if (online && !lastNetworkOnline) sitePreparationPending = true
        lastNetworkOnline = online
        offlineSession?.let { backBridge.send(it, JSONObject().put("type", "network-state").put("online", hasNetworkTransport())) }
        if (online) prepareOnlineSite()
    }

    private fun prepareOnlineSite(allowUnvalidated: Boolean = false) {
        if (siteCheck != null) return
        if (App.offlineStore.requests.blockedMs() > 0) return
        if (destroyed || !started || !resumed || offlineSession == null || !extensionReady ||
            !sitePreparationPending || preparingSite || (!hasNetwork() && !(allowUnvalidated && hasNetworkTransport()))) return
        val main = session?.takeIf { it.isOpen } ?: return
        val url = sessionUrls[main].orEmpty()
        sitePreparationPending = false
        // Keep every existing reader/form intact. Only an unloaded site or failed home needs warming.
        if (!OfflinePolicy.shouldPrepareSite(initialLoadPending,siteNeedsNetworkReload,url,pendingRestoreState != null)) return
        preparingSite = true; siteNeedsNetworkReload = false
        initialLoadPending = false; pendingRestoreState = null
        readerUrls.remove(main); pendingReaderRestores.remove(main); sessionStates.remove(main)
        sessionUrls[main] = HOME_URL + "/"; currentUrl = HOME_URL + "/"
        runCatching {
            main.setActive(false); main.setFocused(false)
            main.loadUri(HOME_URL + "/")
        }.onFailure {
            preparingSite = false; siteNeedsNetworkReload = true
            Log.w("Ficbook", "Background site preparation failed")
        }
    }

    private fun finishSiteCheck(error: String? = null, available: Boolean = true) {
        val check = siteCheck ?: return
        siteCheck = null; handler.removeCallbacks(siteCheckPoll)
        if (error!=null && error!="Переход отменён") { siteNeedsNetworkReload=true; readySite=null }
        if (check.restoring && !available) { siteNeedsNetworkReload=true; readySite=null }
        val response = JSONObject().put("type","offline-result").put("id",check.rpcId).put("ok",error==null)
        if (error!=null) response.put("error",error)
        else if (check.restoring && !available) response.put("result",JSONObject().put("opened",false))
        else response.put("result",JSONObject().put("ready",true).put("ticket",readySite?.ticket))
        check.reply(response)
    }

    private fun loadCheckedHome(check: SiteCheck) {
        check.loaded=true; check.stopped=false
        preparingSite=true; sitePreparationPending=false; siteNeedsNetworkReload=false
        initialLoadPending=false; pendingRestoreState=null
        pendingDownload=null
        readerUrls.remove(check.main); pendingReaderRestores.remove(check.main); sessionStates.remove(check.main)
        sessionUrls[check.main]=HOME_URL+"/"; currentUrl=HOME_URL+"/"
        runCatching {
            if (!check.main.isOpen) {
                backBridge.detach(check.main); geckoView?.releaseSession(); check.main.open(App.runtime)
                installedExtension?.let { backBridge.attach(it,check.main) }; geckoView?.setSession(check.main)
            }
            check.main.setActive(false); check.main.setFocused(false); check.main.loadUri(HOME_URL+"/")
        }.onFailure { preparingSite=false; siteNeedsNetworkReload=true; finishSiteCheck("Сайт временно недоступен. Попробуйте позже") }
    }

    private fun pollSiteCheck() {
        val check=siteCheck ?: return
        if (destroyed || check.source!==offlineSession || offlineUrl!=check.sourceUrl || !started || !resumed) { finishSiteCheck("Переход отменён"); return }
        if (!hasNetworkTransport()) { finishSiteCheck("Нет подключения к интернету. Скачанное доступно без сети"); return }
        if (android.os.SystemClock.elapsedRealtime()>=check.deadline) { if (check.restoring) finishSiteCheck(available=false) else finishSiteCheck("Сайт не отвечает. Попробуйте позже"); return }
        if (check.stopped && !backBridge.send(check.main,JSONObject().put("type","home-state-request").put("id",check.sequence).put("restore",check.restoring)) && !check.loaded) {
            if (check.restoring) finishSiteCheck(available=false) else loadCheckedHome(check)
        }
        if (siteCheck===check) handler.postDelayed(siteCheckPoll,250)
    }

    private fun checkedHomeState(target: GeckoSession, id: Int, url: String, state: String) {
        val check=siteCheck ?: return
        if (check.main!==target || check.sequence!=id || !check.stopped || sessionUrls[target]!=url) return
        if (check.source!==offlineSession || offlineUrl!=check.sourceUrl || !started || !resumed) { finishSiteCheck("Переход отменён"); return }
        if (!hasNetworkTransport()) { finishSiteCheck("Нет подключения к интернету. Скачанное доступно без сети"); return }
        if (state=="ready" || state=="challenge") {
            readySite=ReadySite(check.source,target,check.sourceUrl,url,UUID.randomUUID().toString()); finishSiteCheck()
        } else if (state=="error") {
            if (check.restoring) finishSiteCheck(available=false)
            else if (!check.loaded) loadCheckedHome(check) else { siteNeedsNetworkReload=true; finishSiteCheck("Сайт временно недоступен. Попробуйте позже") }
        }
    }

    private fun checkSite(target: GeckoSession, id: Int, reply: (JSONObject) -> Unit, restoring: Boolean = false) {
        fun fail(message: String) = reply(JSONObject().put("type","offline-result").put("id",id).put("ok",false).put("error",message))
        if (target!==offlineSession || Uri.parse(offlineUrl).getQueryParameter("ficId")!=null) { fail("Откройте Скачанное для перехода на сайт"); return }
        if (!started || !resumed) { fail("Переход отменён"); return }
        if (!hasNetworkTransport()) { fail("Нет подключения к интернету. Скачанное доступно без сети"); return }
        if (siteCheck!=null) { fail("Проверка сайта уже выполняется"); return }
        val main=session ?: run { fail("Сайт временно недоступен. Попробуйте позже"); return }
        if (restoring && (initialLoadPending || siteNeedsNetworkReload || preparingSite || !main.isOpen || siteLoadedAt<=0 || !isFicbookUrl(sessionUrls[main].orEmpty()))) {
            reply(JSONObject().put("type","offline-result").put("id",id).put("ok",true).put("result",JSONObject().put("opened",false))); return
        }
        readySite=null; siteCheckSequence=if (siteCheckSequence==Int.MAX_VALUE) 1 else siteCheckSequence+1
        val fresh=siteLoadedAt>0 && android.os.SystemClock.elapsedRealtime()-siteLoadedAt in 0..15000 &&
            siteLoadedNetwork==getSystemService(ConnectivityManager::class.java).activeNetwork
        val cached=fresh && main.isOpen && !initialLoadPending && !siteNeedsNetworkReload && isFicbookUrl(sessionUrls[main].orEmpty()) && Uri.parse(sessionUrls[main]).path in listOf("","/")
        val check=SiteCheck(siteCheckSequence,id,target,main,offlineUrl,reply,android.os.SystemClock.elapsedRealtime()+if (restoring) 8000 else 35000,
            preparingSite, !preparingSite, restoring)
        siteCheck=check
        if (!restoring && ((!cached && !preparingSite) || !main.isOpen)) loadCheckedHome(check)
        pollSiteCheck()
    }

    private fun interruptDownload(connection: String) {
        downloadLeases.remove(connection)?.let { lease -> App.offlineStore.executor.execute { runCatching { App.offlineStore.interrupt(lease) } } }
    }
    private fun clearOfflineFrame() {
        offlineFrameGeneration++
        handler.removeCallbacks(offlineFrameTimeout)
        offlineFrame?.let { (it.parent as? ViewGroup)?.removeView(it); it.setImageDrawable(null) }
        offlineFrame = null; offlineFrameConnection = null
    }

    private fun holdOfflineFrame(target: GeckoSession, navigation: Boolean = true): GeckoResult<AllowOrDeny> {
        val view = geckoView
        val source = backBridge.connectionId(target)
        if (destroyed || target !== offlineSession || view?.session !== target || source == null || contentRoot == null)
            return GeckoResult.fromValue(AllowOrDeny.ALLOW)
        offlineFrameConnection = if (navigation) source else null
        val generation = ++offlineFrameGeneration
        handler.removeCallbacks(offlineFrameTimeout)
        handler.postDelayed(offlineFrameTimeout,15000)
        if (offlineFrame != null) return GeckoResult.fromValue(AllowOrDeny.ALLOW)
        val decision = GeckoResult<AllowOrDeny>()
        var completed = false
        fun finish(bitmap: android.graphics.Bitmap?) {
            if (completed) return
            completed = true
            if (!destroyed && target === offlineSession && generation == offlineFrameGeneration) {
                val frame = ImageView(this).apply {
                    setBackgroundColor(Color.parseColor(BG_COLOR))
                    scaleType = ImageView.ScaleType.FIT_XY
                    setImageBitmap(bitmap)
                    isClickable = true
                    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
                }
                val params = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT)
                params.bottomMargin = nativeBottomInset
                contentRoot?.addView(frame,params); offlineFrame = frame
                decision.complete(AllowOrDeny.ALLOW)
            } else decision.complete(AllowOrDeny.DENY)
        }
        // A missing compositor must not prevent local navigation.
        val timeout = Runnable { finish(null) }
        handler.postDelayed(timeout,500)
        runCatching { view.capturePixels().accept({ bitmap ->
            handler.post { handler.removeCallbacks(timeout); finish(bitmap) }
        }, { _ -> handler.post { handler.removeCallbacks(timeout); finish(null) } }) }
            .onFailure { handler.removeCallbacks(timeout); finish(null) }
        return decision
    }

    private fun handleOfflineRequest(target: GeckoSession, data: JSONObject, reply: (JSONObject) -> Unit) {
        if (!ownsSession(target)) return
        val id = data.getInt("id")
        val action = data.optString("action")
        val payload = data.optJSONObject("data") ?: JSONObject()
        val connection = data.optString("connection")
        fun respond(result: JSONObject) = reply(JSONObject().put("type", "offline-result").put("id", id).put("ok", true).put("result", result))
        if (action == "background-download") {
            try {
                if (payload.optString("op")=="start") check(target===displayedSession() && started && resumed) { "Откройте приложение для начала загрузки" }
                val state=App.downloads.command(payload)
                respond(state)
            } catch (error: Exception) { reply(JSONObject().put("type","offline-result").put("id",id).put("ok",false).put("error",error.message ?: "Не удалось запустить загрузку")) }
            return
        }
        if (action in listOf("begin","put","finish","pause","cancel","delete") && App.downloads.isBusy(payload.optString("work"))) {
            reply(JSONObject().put("type","offline-result").put("id",id).put("ok",false).put("error","Приостановите фоновую загрузку перед этим действием")); return
        }
        if (action == "ui-scale") {
            try {
                val value = payload.opt("value")
                require(value is Number && value.toDouble().isFinite() && value.toDouble() in 0.5..2.0)
                val state = App.saveUiScale(value.toDouble(),payload.optBoolean("migrate",false))
                respond(state); backBridge.publishUiScale(target,state)
            } catch (_: Exception) {
                reply(JSONObject().put("type","offline-result").put("id",id).put("ok",false).put("error","Не удалось сохранить масштаб текста"))
            }
            return
        }
        if (action == "presentation-hold") {
            if (target === offlineSession && connection == backBridge.connectionId(target) && payload.optString("url") == sessionUrls[target]) {
                val held = holdOfflineFrame(target,false)
                val generation = offlineFrameGeneration
                held.accept({ _ -> respond(JSONObject().put("ticket",generation)) }, { _ -> respond(JSONObject()) })
            } else respond(JSONObject())
            return
        }
        if (action == "presentation-ready") {
            if (target === offlineSession && connection == backBridge.connectionId(target) &&
                connection != offlineFrameConnection && payload.optString("url") == sessionUrls[target] &&
                (payload.isNull("ticket") || payload.optInt("ticket",-1) == offlineFrameGeneration)) {
                val generation = offlineFrameGeneration
                handler.postDelayed({ if (generation == offlineFrameGeneration) clearOfflineFrame() },64)
            }
            respond(JSONObject()); return
        }
        if (action == "network-state") { respond(JSONObject().put("online",hasNetworkTransport()).put("validated",hasNetwork())); return }
        if (action == "check-site") { checkSite(target,id,reply); return }
        if (action == "retry-site") {
            sitePreparationPending = true; prepareOnlineSite(true)
            respond(JSONObject().put("online",hasNetworkTransport()).put("preparing",preparingSite)); return
        }
        if (action == "open") { if (target === displayedSession()) openOffline(payload.optString("work")); respond(JSONObject()); return }
        if (action == "back-site") {
            checkSite(target,id,reply,true)
            return
        }
        if (action == "online") {
            if (target !== offlineSession) return
            if (!hasNetworkTransport()) {
                reply(JSONObject().put("type","offline-result").put("id",id).put("ok",false).put("error","Нет подключения к интернету. Скачанное доступно без сети")); return
            }
            val path = payload.optString("path")
            val work = payload.optString("download")
            if (path=="/" && work.isEmpty()) {
                val ready=readySite
                if (ready==null || payload.optString("ticket")!=ready.ticket || ready.source!==target || ready.main!==session ||
                    ready.sourceUrl!=offlineUrl || sessionUrls[ready.main]!=ready.url || !ready.main.isOpen || siteNeedsNetworkReload || !started || !resumed) {
                    reply(JSONObject().put("type","offline-result").put("id",id).put("ok",false).put("error","Страница сайта изменилась. Повторите переход")); return
                }
                pendingDownload=null
                respond(JSONObject().put("opened",true)); closeOffline(false); sitePreparationPending=false; return
            }
            if (OfflinePolicy.id(work) && App.offlineStore.requests.blockedMs() > 0) {
                reply(JSONObject().put("type","offline-result").put("id",id).put("ok",false).put("error","Сервер ограничил запросы. Продолжите скачивание позже")); return
            }
            if (OfflinePolicy.id(work)) {
                val wait=App.offlineStore.requests.navigationWaitMs()
                if (wait>0) {
                    val seconds=wait/1000 + if (wait%1000==0L) 0 else 1
                    reply(JSONObject().put("type","offline-result").put("id",id).put("ok",false).put("error","Перед продолжением скачивания подождите ещё " + seconds + " с")); return
                }
            }
            if (path !in listOf("/", "/home/collections", "/login", "profile") && !Regex("/readfic/[0-9a-fA-F-]+").matches(path)) {
                reply(JSONObject().put("type","offline-result").put("id",id).put("ok",false).put("error","Неизвестная страница сайта")); return
            }
            if (OfflinePolicy.id(work) && path!="/readfic/"+work) {
                reply(JSONObject().put("type","offline-result").put("id",id).put("ok",false).put("error","Загрузка пока недоступна. Повторите позже")); return
            }
            fun openSite() {
            val reuseHome = path == "/" && !initialLoadPending && !siteNeedsNetworkReload &&
                session?.let { it.isOpen && isFicbookUrl(sessionUrls[it].orEmpty()) && Uri.parse(sessionUrls[it]).path in listOf("", "/") } == true
            if (path != "profile" && !reuseHome) geckoView?.coverUntilFirstPaint(Color.parseColor(BG_COLOR))
            closeOffline(false)
            sitePreparationPending = false
            if (OfflinePolicy.id(work)) pendingDownload = JSONObject().put("work",work).put("update",payload.optBoolean("update")).put("previousConnection",backBridge.connectionId(session).orEmpty())
            if (path == "profile") {
                val main = session
                if (main != null && !backBridge.send(main, JSONObject().put("type", "open-profile"))) {
                    initialLoadPending = false; if (main.isOpen) main.loadUri(HOME_URL + "/login") else recovery.crashed(main)
                }
                respond(JSONObject()); return
            }
            if (path == "/" || path == "/home/collections" || path == "/login" || Regex("/readfic/[0-9a-fA-F-]+").matches(path)) {
                initialLoadPending = false; pendingRestoreState = null
                if (!reuseHome) session?.let { if (it.isOpen) it.loadUri(HOME_URL + path) else recovery.crashed(it) }
            }
            respond(JSONObject())
            }
            if (OfflinePolicy.id(work)) {
                val sourceUrl=offlineUrl
                App.offlineStore.executor.execute {
                    val reserved=runCatching { App.offlineStore.requests.beginNavigation(work) }
                    handler.post {
                        if (!ownsSession(target) || target!==offlineSession) return@post
                        if (reserved.getOrDefault(false) && offlineUrl==sourceUrl && started && resumed && hasNetworkTransport()) openSite()
                        else reply(JSONObject().put("type","offline-result").put("id",id).put("ok",false).put("error","Загрузка пока недоступна. Повторите позже"))
                    }
                }
            } else openSite()
            return
        }
        if (action == "pending-download") {
            val work=payload.optString("work"); val pending=pendingDownload
            val matches=target===session && pending!=null && backBridge.connected(connection) &&
                OfflinePolicy.matchesPendingDownload(work,pending.optString("work"),sessionUrls[target].orEmpty(),connection,pending.optString("previousConnection"))
            if (matches) { pendingDownload=null; val result=JSONObject(pending.toString()); result.remove("previousConnection"); respond(result) } else respond(JSONObject())
            return
        }
        if (action=="progress") {
            val work=payload.optString("work")
            val url=sessionUrls[target].orEmpty()
            val source=Uri.parse(url)
            val sourceWork=if (isLocalPage(url)) source.getQueryParameter("ficId") else if (isFicbookUrl(url) && source.pathSegments.firstOrNull()=="readfic") source.pathSegments.getOrNull(1) else null
            payload.put("pendingDownload",App.downloads.isBusy(work) && sourceWork==work)
        }
        if (offlineJobs >= 16 || payload.toString().length > 12 * 1024 * 1024) {
            reply(JSONObject().put("type", "offline-result").put("id", id).put("ok", false).put("error", "Приложение занято, повторите действие")); return
        }
        offlineJobs++
        val executor = if (action == "image" || action == "download-page") App.offlineStore.imageExecutor else App.offlineStore.executor
        executor.execute {
            val result = runCatching { App.offlineStore.request(action, payload) }
            if (action=="download-control" && payload.optString("op")=="acquire") {
                val lease=result.getOrNull()?.optString("lease").orEmpty()
                if (lease.isNotEmpty() && lease!="null") {
                    downloadLeases[connection]=lease
                    if (!backBridge.connected(connection)) { downloadLeases.remove(connection,lease); runCatching { App.offlineStore.interrupt(lease) } }
                }
            }
            handler.post {
                offlineJobs--
                if (action=="delete" && result.isSuccess) App.downloads.forgetWork(payload.optString("work"))
                if (action=="download-control" && payload.optString("op")=="acquire") {
                    val lease=result.getOrNull()?.optString("lease").orEmpty()
                    if (lease.isNotEmpty() && lease!="null") {
                        if (!ownsSession(target) || !backBridge.connected(connection)) { App.offlineStore.executor.execute { runCatching { App.offlineStore.interrupt(lease) } }; return@post }
                    }
                }
                if (action=="download-control" && payload.optString("op")=="release") downloadLeases.remove(connection,payload.optString("lease"))
                if (!ownsSession(target)) return@post
                result.fold({ respond(it) }, { reply(JSONObject().put("type", "offline-result").put("id", id).put("ok", false).put("error", it.message ?: "Не удалось выполнить операцию")) })
            }
        }
    }

    private fun openOffline(work: String = "", part: String = "", card: Boolean = false) {
        if (destroyed) return
        val extension = installedExtension
        if (extension == null) { pendingOffline = true; messages.show("Подготовка читалки…"); return }
        hideRecoveryNotice(); backBridge.cancelPending()
        if (offlineSession == null) offlinePageToken = UUID.randomUUID().toString()
        val uri = Uri.parse(extension.metaData.baseUrl + "offline.html").buildUpon().appendQueryParameter("native", offlinePageToken)
        if (OfflinePolicy.id(work)) { uri.appendQueryParameter("ficId",work); if (OfflinePolicy.id(part)) uri.appendQueryParameter("partId",part) }
        if (card && OfflinePolicy.id(work)) uri.appendQueryParameter("view","card")
        val url = uri.build().toString()
        offlineUrl = url
        val local = offlineSession ?: GeckoSession().also { target ->
            offlineSession = target
            target.navigationDelegate = object : GeckoSession.NavigationDelegate {
                override fun onLoadError(session: GeckoSession, uri: String?, error: WebRequestError): GeckoResult<String>? {
                    if (ownsSession(session)) {
                        clearOfflineFrame()
                        Log.e("FicbookOffline", "Local page failed; category=" + error.category + ", code=" + error.code)
                        recovery.pageStopped(session,false)
                        splashDone=true
                    }
                    return null
                }
                override fun onLoadRequest(session: GeckoSession, request: GeckoSession.NavigationDelegate.LoadRequest): GeckoResult<AllowOrDeny> {
                    if (isLocalPage(request.uri)) {
                        if (request.uri.substringBefore('#') != sessionUrls[session]?.substringBefore('#')) return holdOfflineFrame(session)
                        return GeckoResult.fromValue(AllowOrDeny.ALLOW)
                    }
                    if (request.uri == "about:blank") return GeckoResult.fromValue(AllowOrDeny.ALLOW)
                    if (request.hasUserGesture && isFicbookUrl(request.uri)) {
                        if (!hasNetworkTransport()) { messages.show("Нет подключения к интернету"); return GeckoResult.fromValue(AllowOrDeny.DENY) }
                        geckoView?.coverUntilFirstPaint(Color.parseColor(BG_COLOR))
                        closeOffline(false); initialLoadPending = false
                        this@MainActivity.session?.let { if (it.isOpen) it.loadUri(request.uri) else recovery.crashed(it) }
                    } else if (request.hasUserGesture && UrlPolicy.httpUri(request.uri) != null) openExternally(request.uri)
                    return GeckoResult.fromValue(AllowOrDeny.DENY)
                }
                override fun onLocationChange(session: GeckoSession, url: String?, perms: List<GeckoSession.PermissionDelegate.ContentPermission>, hasUserGesture: Boolean) {
                    if (url != null && isLocalPage(url)) { offlineUrl = url; sessionUrls[session] = url }
                }
            }
            target.progressDelegate = session?.progressDelegate
            target.contentDelegate = session?.contentDelegate
            target.promptDelegate = prompts
            target.compositorController.setClearColor(Color.parseColor(BG_COLOR))
            backBridge.attach(extension, target, true); target.open(App.runtime)
        }
        // Keep one rendering surface. Two overlapping GeckoViews can retain a
        // stale/blank SurfaceView even when the local document is already ready.
        geckoView?.let { view ->
            if (view.session !== local) {
                view.releaseSession(); view.setSession(local)
                view.coverUntilFirstPaint(Color.TRANSPARENT)
            }
        }
        if (!sessionUrls.containsKey(local)) sessionUrls[local] = url
        recovery.select(); updateVisibility()
        // Local HTML paints its own opaque dark canvas. A first-paint cover can
        // outlive that initial paint while JS mounts the library/reader behind it.
        local.loadUri(url)
        if (initialLoadPending) sitePreparationPending = true
        prepareOnlineSite()
    }

    private fun closeOffline(loadInitialPage: Boolean = true) {
        clearOfflineFrame()
        finishSiteCheck("Переход отменён"); readySite=null
        val target = offlineSession ?: return
        backBridge.detach(target); geckoView?.releaseSession()
        offlineSession = null; offlineUrl = null
        offlinePageToken = null
        sessionUrls.remove(target); sessionBack.remove(target); sessionStates.remove(target)
        readerUrls.remove(target); pendingReaderRestores.remove(target)
        recovery.forget(target); if (target.isOpen) target.close()
        session?.takeIf { it.isOpen }?.let { geckoView?.setSession(it) }
        updateVisibility(); recovery.select()
        if (loadInitialPage && initialLoadPending && extensionReady && hasNetwork()) session?.let { if (it.isOpen) loadInitial(it) }
    }
    private fun isLocalPage(url: String): Boolean = offlinePageToken != null &&
        OfflinePolicy.local(url, installedExtension?.metaData?.baseUrl) && Uri.parse(url).getQueryParameter("native") == offlinePageToken

    private fun closePopup(target: GeckoSession) {
        if (target === session && parentSessions.isEmpty()) return
        backBridge.detach(target)
        if (target !== session) {
            parentSessions.remove(target)
            target.close()
        } else {
            if (parentSessions.isEmpty()) return
            backBridge.cancelPending()
            geckoView?.releaseSession()
            val parent = parentSessions.removeLast()
            session = parent
            target.close()
            geckoView?.setSession(parent)
            updateVisibility()
            recovery.select()
            currentUrl = sessionUrls[parent] ?: HOME_URL
            canGoBack = sessionBack[parent] ?: false
        }
        sessionUrls.remove(target); sessionBack.remove(target); sessionStates.remove(target)
        readerUrls.remove(target); pendingReaderRestores.remove(target)
        recovery.forget(target)
    }

    private fun loadInitial(session: GeckoSession) {
        if (destroyed || !session.isOpen || session !== this.session) return
        initialLoadPending = false
        val state = pendingRestoreState
        pendingRestoreState = null
        try {
            if (state != null) session.restoreState(state) else session.loadUri(pendingStartUrl)
        } catch (_: Exception) { session.loadUri(pendingStartUrl) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        splash.setKeepOnScreenCondition { !splashDone }
        super.onCreate(savedInstanceState)
        App.downloads.observe(this) { state -> if (!destroyed) backBridge.publishDownloadState(state) }
        WindowCompat.setDecorFitsSystemWindows(window, false)

        val gv = GeckoView(this)
        geckoView = gv
        gv.setBackgroundColor(Color.parseColor(BG_COLOR))
        gv.coverUntilFirstPaint(Color.parseColor(BG_COLOR))

        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor(BG_COLOR))
            addView(gv, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        }
        contentRoot = root
        setContentView(root)

        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val statusBar = insets.getInsets(WindowInsetsCompat.Type.statusBars())
            view.setPadding(0, statusBar.top, 0, 0)
            nativeBottomInset = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom
            geckoView?.let { display ->
                (display.layoutParams as? FrameLayout.LayoutParams)?.let { params ->
                    val margin=if (offlineSession!=null) nativeBottomInset else 0
                    if (params.bottomMargin != margin) { params.bottomMargin = margin; display.layoutParams = params }
                }
            }
            insets
        }

        val s = GeckoSession()
        s.compositorController.setClearColor(Color.parseColor(BG_COLOR))
        session = s

        s.navigationDelegate = object : GeckoSession.NavigationDelegate {
            override fun onLoadError(session: GeckoSession, uri: String?, error: WebRequestError): GeckoResult<String>? {
                if (ownsSession(session) && uri != null &&
                    (isFicbookUrl(uri) || (inAuthFlow && UrlPolicy.httpUri(uri) != null))) {
                    Log.w("FicbookRecovery", "Page load failed; category=${error.category}, code=${error.code}")
                    sessionUrls[session] = uri
                    if (session === this@MainActivity.session) currentUrl = uri
                    if (session === this@MainActivity.session) { siteNeedsNetworkReload = true; preparingSite = false }
                    if (siteCheck?.main===session) finishSiteCheck(if (hasNetworkTransport()) "Сайт временно недоступен. Попробуйте позже" else "Нет подключения к интернету. Скачанное доступно без сети")
                    splashDone = true
                    recovery.pageStopped(session, false)
                    if (session === this@MainActivity.session && offlineSession == null && !hasNetwork() && installedExtension != null) {
                        handler.post { if (!destroyed && offlineSession == null && !hasNetwork()) openOffline() }
                    }
                }
                return null
            }
            override fun onCanGoBack(session: GeckoSession, canGoBack: Boolean) {
                if (!ownsSession(session)) return
                sessionBack[session] = canGoBack
                if (session === this@MainActivity.session) this@MainActivity.canGoBack = canGoBack
            }
            override fun onLocationChange(
                session: GeckoSession,
                url: String?,
                perms: List<GeckoSession.PermissionDelegate.ContentPermission>,
                hasUserGesture: Boolean
            ) {
                if (!ownsSession(session)) return
                url?.let {
                    sessionUrls[session] = it
                    if (session !== this@MainActivity.session) return@let
                    currentUrl = it
                    backBridge.send(session, JSONObject().put("type", "page-state-request"))
                    val path = try { Uri.parse(it).path ?: "" } catch (_: Exception) { "" }
                    if (isFicbookUrl(it)) {
                        if (path.startsWith("/social_login/")) {
                            // Начало OAuth — разрешаем внешние домены
                            beginAuthFlow()
                        } else if (inAuthFlow) {
                            // Вернулись на ficbook.net — OAuth завершён
                            inAuthFlow = false
                            handler.removeCallbacks(authFlowTimeout)
                        }
                    }
                }
            }
            override fun onLoadRequest(
                session: GeckoSession,
                request: GeckoSession.NavigationDelegate.LoadRequest
            ): GeckoResult<AllowOrDeny> {
                if (!ownsSession(session)) return GeckoResult.fromValue(AllowOrDeny.DENY)
                val uri = request.uri
                // A hidden preloaded page must not launch an external browser or OAuth UI.
                if (session !== displayedSession() && uri != "about:blank" && !isFicbookUrl(uri)) {
                    siteNeedsNetworkReload = true; preparingSite = false
                    if (siteCheck?.main===session) finishSiteCheck("Не удалось открыть главную страницу сайта")
                    return GeckoResult.fromValue(AllowOrDeny.DENY)
                }
                if (UrlPolicy.httpUri(uri) == null) {
                    if (UrlPolicy.externalIntentScheme(uri)) {
                        if (request.hasUserGesture || inAuthFlow) openExternally(uri)
                        return GeckoResult.fromValue(AllowOrDeny.DENY)
                    }
                    return GeckoResult.fromValue(if (uri == "about:blank") AllowOrDeny.ALLOW else AllowOrDeny.DENY)
                }
                if (isFicbookUrl(uri)) {
                    val path = try { Uri.parse(uri).path ?: "" } catch (_: Exception) { "" }
                    if (path.startsWith("/social_login/")) {
                        beginAuthFlow()
                    }
                    return GeckoResult.fromValue(AllowOrDeny.ALLOW)
                }
                if (inAuthFlow) {
                    return GeckoResult.fromValue(AllowOrDeny.ALLOW)
                }
                openExternally(uri)
                return GeckoResult.fromValue(AllowOrDeny.DENY)
            }
            override fun onNewSession(
                session: GeckoSession,
                uri: String
            ): GeckoResult<GeckoSession>? {
                if (destroyed || session !== this@MainActivity.session || parentSessions.size >= 4 || offlineSession != null) return null
                if (UrlPolicy.httpUri(uri) == null && uri != "about:blank") return null
                if (uri != "about:blank" && !isFicbookUrl(uri) && !inAuthFlow) {
                    openExternally(uri)
                    return null
                }
                // Gecko opens and loads the returned new session. Do not call loadUri here.
                val popup = GeckoSession()
                popup.compositorController.setClearColor(Color.parseColor(BG_COLOR))
                popup.navigationDelegate = session.navigationDelegate
                popup.progressDelegate = session.progressDelegate
                popup.contentDelegate = session.contentDelegate
                popup.promptDelegate = prompts
                installedExtension?.let { backBridge.attach(it, popup) }
                backBridge.cancelPending()
                session.setActive(false)
                parentSessions.addLast(session)
                geckoView?.releaseSession()
                this@MainActivity.session = popup
                canGoBack = false
                currentUrl = uri
                sessionUrls[popup] = uri
                geckoView?.setSession(popup)
                popup.setActive(started)
                recovery.pageStarted(popup)
                recovery.select()
                return GeckoResult.fromValue(popup)
            }
        }

        // Fallback: снимаем Splash Screen через 5 секунд если onPageStop не пришёл
        handler.postDelayed({ if (!destroyed) splashDone = true }, 5000)

        s.progressDelegate = object : GeckoSession.ProgressDelegate {
            private var updateChecked = false
            override fun onPageStart(session: GeckoSession, url: String) {
                if (ownsSession(session)) {
                    // Reject late UI state from the outgoing document before location commits.
                    sessionUrls[session] = url
                    if (session === offlineSession && isLocalPage(url)) offlineUrl = url
                    if (session === this@MainActivity.session) {
                        currentUrl = url
                        siteNeedsNetworkReload = false
                        readySite=null; siteCheck?.takeIf { it.main===session }?.let { it.stopped=false }
                        siteLoadedAt=0; siteLoadedNetwork=null
                    }
                    if (session === displayedSession()) {
                        backBridge.cancelPending()
                        // Keep the current compositor frame during ordinary navigation.
                        // A solid first-paint cover would hide both app menus on every page.
                    }
                    recovery.pageStarted(session)
                }
            }
            override fun onPageStop(session: GeckoSession, success: Boolean) {
                handler.post {
                    if (ownsSession(session)) {
                        if (session === this@MainActivity.session) {
                            siteNeedsNetworkReload = siteNeedsNetworkReload || !success
                            preparingSite = false
                            if (success) { siteLoadedAt=android.os.SystemClock.elapsedRealtime(); siteLoadedNetwork=getSystemService(ConnectivityManager::class.java).activeNetwork }
                            backBridge.send(session, JSONObject().put("type", "page-state-request"))
                            siteCheck?.takeIf { it.main===session }?.let { check ->
                                check.stopped=true
                                if (!success) finishSiteCheck(if (hasNetworkTransport()) "Сайт временно недоступен. Попробуйте позже" else "Нет подключения к интернету. Скачанное доступно без сети")
                                else { handler.removeCallbacks(siteCheckPoll); pollSiteCheck() }
                            }
                        }
                        recovery.pageStopped(session, success)
                        splashDone = true
                        if (!updateChecked && session === this@MainActivity.session) {
                            updateChecked = true
                            handler.postDelayed({
                                if (!destroyed && offlineSession == null && hasNetwork()) UpdateChecker.check(this@MainActivity)
                            }, 3000)
                        }
                    }
                }
            }
            override fun onSessionStateChange(session: GeckoSession, state: GeckoSession.SessionState) {
                if (!ownsSession(session)) return
                state.toString()?.takeIf { it.length <= MAX_STATE_SIZE }?.let { sessionStates[session] = it }
            }
        }

        s.contentDelegate = object : GeckoSession.ContentDelegate {
            override fun onCrash(session: GeckoSession) {
                handler.post {
                    if (ownsSession(session)) {
                        if (session.isOpen) return@post
                        Log.w("FicbookRecovery", "Content process crashed")
                        if (session === this@MainActivity.session) { preparingSite = false; siteNeedsNetworkReload = true }
                        if (siteCheck?.main===session) finishSiteCheck("Сайт временно недоступен. Попробуйте позже")
                        recovery.crashed(session)
                        backBridge.detach(session)
                    }
                }
            }
            override fun onKill(session: GeckoSession) {
                handler.post {
                    if (ownsSession(session)) {
                        if (session.isOpen) return@post
                        Log.w("FicbookRecovery", "Content process killed")
                        if (session === this@MainActivity.session) { preparingSite = false; siteNeedsNetworkReload = true }
                        if (siteCheck?.main===session) finishSiteCheck("Сайт временно недоступен. Попробуйте позже")
                        recovery.crashed(session)
                        backBridge.detach(session)
                    }
                }
            }
            override fun onPaintStatusReset(session: GeckoSession) {
                if (ownsSession(session)) recovery.paintReset(session)
            }
            override fun onFirstComposite(session: GeckoSession) {
                if (ownsSession(session)) recovery.painted(session)
            }
            override fun onFirstContentfulPaint(session: GeckoSession) {
                if (ownsSession(session)) recovery.contentPainted(session)
            }
            override fun onCloseRequest(session: GeckoSession) {
                if (session === offlineSession) closeOffline() else if (ownsSession(session)) closePopup(session)
            }
        }

        s.promptDelegate = prompts

        val remainingAuth = (savedInstanceState?.getLong("authDeadline", 0L) ?: 0L) - System.currentTimeMillis()
        if (savedInstanceState?.getBoolean("auth", false) == true && remainingAuth in 1..AUTH_FLOW_TIMEOUT_MS) {
            inAuthFlow = true
            authFlowDeadline = System.currentTimeMillis() + remainingAuth
            handler.postDelayed(authFlowTimeout, remainingAuth)
        }
        val restoredUrl = savedInstanceState?.getString("url")?.takeIf {
            isFicbookUrl(it) || (inAuthFlow && UrlPolicy.httpUri(it) != null)
        }
        val startUrl = restoredUrl
            ?: intent?.data?.toString()?.takeIf { isFicbookUrl(it) }
            ?: HOME_URL
        pendingOffline = intent?.action == ACTION_DOWNLOADS || savedInstanceState?.getBoolean("offline", false) == true || !hasNetwork()
        offlineUrl = savedInstanceState?.getString("offlineUrl")
        currentUrl = startUrl
        pendingStartUrl = startUrl
        sessionUrls[s] = startUrl
        pendingRestoreState = parseState(savedInstanceState?.getString("geckoState"), startUrl)
        val restoreReader = savedInstanceState?.getBoolean("reader",false)==true
        if (restoreReader) { readerUrls[s] = startUrl; pendingReaderRestores[s] = startUrl }

        App.runtime.webExtensionController.setAddonManagerDelegate(
            object : WebExtensionController.AddonManagerDelegate {}
        )

        s.open(App.runtime)
        gv.setSession(s)

        // ensureBuiltIn compares only the extension version. An APK update with
        // the same app/extension version must still refresh packaged resources.
        val extensionPrefs=getSharedPreferences("built_in_extension",MODE_PRIVATE)
        val apkUpdated=runCatching { packageManager.getPackageInfo(packageName,0).lastUpdateTime }.getOrDefault(0)
        val controller=App.runtime.webExtensionController
        val extensionInstall=if (apkUpdated<=0 || extensionPrefs.getLong("apk_updated",-1)!=apkUpdated)
            controller.installBuiltIn(EXTENSION_PATH) else controller.ensureBuiltIn(EXTENSION_PATH,EXTENSION_ID)
        extensionInstall.accept(
                { extension ->
                    runOnUiThread {
                        if (destroyed || session !== s) return@runOnUiThread
                        extensionReady = true
                        installedExtension = extension
                        if (extension!=null && apkUpdated>0) extensionPrefs.edit().putLong("apk_updated",apkUpdated).apply()
                        extension?.let { App.downloads.attach(it); backBridge.attach(it, s) }
                        if (pendingOffline || !hasNetwork()) {
                            pendingOffline = false
                            val saved = offlineUrl?.takeIf { OfflinePolicy.local(it, extension?.metaData?.baseUrl) }?.let(Uri::parse)
                            openOffline(saved?.getQueryParameter("ficId") ?: "", saved?.getQueryParameter("partId") ?: "",saved?.getQueryParameter("view")=="card"); splashDone = true
                        }
                        else if (s.isOpen) loadInitial(s) else recovery.crashed(s)
                        updateVisibility()
                    }
                },
                { e ->
                    android.util.Log.e("Ficbook", "Extension failed: ${e?.message}")
                    runOnUiThread {
                        if (destroyed || session !== s) return@runOnUiThread
                        extensionReady = true
                        messages.show("Не удалось включить читалку. Открыт исходный сайт", long = true)
                        if (s.isOpen) loadInitial(s) else recovery.crashed(s)
                        updateVisibility()
                    }
                }
            )

        observeNetwork()
        onBackPressedDispatcher.addCallback(this, backCallback)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.action == ACTION_DOWNLOADS) { openOffline(); return }
        val deepLink=intent.data?.toString()?.takeIf { isFicbookUrl(it) }
        val launcher=intent.action==Intent.ACTION_MAIN && intent.hasCategory(Intent.CATEGORY_LAUNCHER) && deepLink==null
        if (launcher && !hasNetwork()) { openOffline(); return }
        val target = if (launcher) HOME_URL else deepLink ?: return
        closeOffline(false); pendingOffline = false
        backBridge.cancelPending()
        while (parentSessions.isNotEmpty()) {
            val popup = session ?: break
            closePopup(popup)
        }
        hideRecoveryNotice()
        session?.let { current ->
            sessionUrls[current] = target
            sessionStates.remove(current)
            readerUrls.remove(current); pendingReaderRestores.remove(current)
            currentUrl = target
            recovery.forget(current)
        }
        if (initialLoadPending) {
            pendingStartUrl = target
            currentUrl = target
            pendingRestoreState = null
        } else session?.let { if (it.isOpen) it.loadUri(target) else recovery.crashed(it) }
    }

    override fun onPause() {
        resumed = false
        backBridge.cancelPending()
        updateVisibility()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        resumed = true
        backCallback.isEnabled = true
        updateVisibility()
        geckoView?.post { updateVisibility(); prepareOnlineSite() }
    }

    override fun onStart() {
        super.onStart()
        started = true
        updateVisibility()
    }

    override fun onStop() {
        started = false
        finishSiteCheck("Переход отменён"); readySite=null
        updateVisibility()
        backBridge.cancelPending()
        super.onStop()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        updateVisibility()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString("url", currentUrl)
        session?.let { sessionStates[it] }?.let { outState.putString("geckoState", it) }
        outState.putBoolean("reader", session?.let { readerUrls[it] == currentUrl || pendingReaderRestores[it] == currentUrl } == true)
        outState.putBoolean("auth", inAuthFlow)
        outState.putLong("authDeadline", authFlowDeadline)
        outState.putBoolean("offline", offlineSession != null)
        outState.putString("offlineUrl", offlineUrl)
    }

    override fun onDestroy() {
        destroyed = true
        App.downloads.forget(this)
        clearOfflineFrame()
        finishSiteCheck("Переход отменён"); readySite=null
        if (networkRegistered) runCatching { getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(networkCallback) }
        recovery.close()
        inAuthFlow = false
        UpdateChecker.cancel(this)
        backBridge.close()
        downloadLeases.keys.toList().forEach(::interruptDownload)
        prompts.close()
        handler.removeCallbacksAndMessages(null)
        geckoView?.releaseSession()
        offlineSession?.let { if (it.isOpen) it.close() }
        offlineSession = null
        (listOfNotNull(session) + parentSessions.toList()).distinct().forEach { if (it.isOpen) it.close() }
        parentSessions.clear(); sessionUrls.clear(); sessionBack.clear(); sessionStates.clear()
        readerUrls.clear(); pendingReaderRestores.clear()
        session = null
        geckoView = null
        contentRoot = null
        recoveryNotice = null
        super.onDestroy()
    }
}
