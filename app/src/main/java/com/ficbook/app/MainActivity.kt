package com.ficbook.app

import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.Toast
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
import java.util.ArrayDeque

class MainActivity : ComponentActivity() {

    private var session: GeckoSession? = null
    private var geckoView: GeckoView? = null
    private var canGoBack = false
    @Volatile private var currentUrl: String = HOME_URL
    private val handler = Handler(Looper.getMainLooper())
    private var destroyed = false
    private var splashDone = false
    private val prompts = BrowserPrompts(this)
    private val parentSessions = ArrayDeque<GeckoSession>()
    private val sessionUrls = mutableMapOf<GeckoSession, String>()
    private val sessionBack = mutableMapOf<GeckoSession, Boolean>()
    private val sessionStates = mutableMapOf<GeckoSession, String>()
    private var installedExtension: WebExtension? = null
    private var initialLoadPending = true
    private var pendingStartUrl = HOME_URL
    private var pendingRestoreState: GeckoSession.SessionState? = null
    private val backBridge = WebBackBridge({ session }, { navigateBack() })
    private val backCallback = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() { backBridge.request() }
    }
    @Volatile private var inAuthFlow = false
    private var authFlowDeadline = 0L
    private val authFlowTimeout = Runnable { inAuthFlow = false; authFlowDeadline = 0L }

    companion object {
        private const val EXTENSION_ID = "ficbook-reader@app"
        private const val EXTENSION_PATH = "resource://android/assets/ficbook_extension/"
        private const val HOME_URL = "https://ficbook.net"
        private const val AUTH_FLOW_TIMEOUT_MS = 5 * 60 * 1000L
        private const val BG_COLOR = "#141414"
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
            Toast.makeText(this, "Нет приложения для открытия ссылки", Toast.LENGTH_SHORT).show()
            false
        } catch (_: Exception) {
            Toast.makeText(this, "Не удалось открыть ссылку", Toast.LENGTH_SHORT).show()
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
        val current = session ?: return
        if (canGoBack) current.goBack()
        else if (parentSessions.isNotEmpty()) closePopup(current)
        else {
            backCallback.isEnabled = false
            onBackPressedDispatcher.onBackPressed()
        }
    }

    private fun ownsSession(target: GeckoSession): Boolean =
        !destroyed && (target === session || parentSessions.contains(target))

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
            parent.setActive(true)
            currentUrl = sessionUrls[parent] ?: HOME_URL
            canGoBack = sessionBack[parent] ?: false
        }
        sessionUrls.remove(target); sessionBack.remove(target); sessionStates.remove(target)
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
        WindowCompat.setDecorFitsSystemWindows(window, false)

        val gv = GeckoView(this)
        geckoView = gv
        gv.coverUntilFirstPaint(Color.parseColor(BG_COLOR))

        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor(BG_COLOR))
            addView(gv, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        }
        setContentView(root)

        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val statusBar = insets.getInsets(WindowInsetsCompat.Type.statusBars())
            view.setPadding(0, statusBar.top, 0, 0)
            insets
        }

        val s = GeckoSession()
        session = s

        s.navigationDelegate = object : GeckoSession.NavigationDelegate {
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
                if (destroyed || session !== this@MainActivity.session || parentSessions.size >= 4) return null
                if (UrlPolicy.httpUri(uri) == null && uri != "about:blank") return null
                if (uri != "about:blank" && !isFicbookUrl(uri) && !inAuthFlow) {
                    openExternally(uri)
                    return null
                }
                // Gecko opens and loads the returned new session. Do not call loadUri here.
                val popup = GeckoSession()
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
                popup.setActive(true)
                return GeckoResult.fromValue(popup)
            }
        }

        // Fallback: снимаем Splash Screen через 5 секунд если onPageStop не пришёл
        handler.postDelayed({ if (!destroyed) splashDone = true }, 5000)

        s.progressDelegate = object : GeckoSession.ProgressDelegate {
            private var updateChecked = false
            override fun onPageStop(session: GeckoSession, success: Boolean) {
                handler.post {
                    if (ownsSession(session)) {
                        splashDone = true
                        if (!updateChecked && session === this@MainActivity.session) {
                            updateChecked = true
                            handler.postDelayed({
                                if (!destroyed) UpdateChecker.check(this@MainActivity)
                            }, 3000)
                        }
                    }
                }
            }
            override fun onSessionStateChange(session: GeckoSession, state: GeckoSession.SessionState) {
                if (!ownsSession(session)) return
                state.toString()?.takeIf { it.length <= 200_000 }?.let { sessionStates[session] = it }
            }
        }

        s.contentDelegate = object : GeckoSession.ContentDelegate {
            override fun onCrash(session: GeckoSession) {
                handler.post {
                    if (ownsSession(session)) {
                        if (!session.isOpen) session.open(App.runtime)
                        session.loadUri(sessionUrls[session] ?: HOME_URL)
                    }
                }
            }
            override fun onKill(session: GeckoSession) {
                handler.post {
                    if (ownsSession(session)) {
                        if (!session.isOpen) session.open(App.runtime)
                        session.loadUri(sessionUrls[session] ?: HOME_URL)
                    }
                }
            }
            override fun onCloseRequest(session: GeckoSession) {
                if (ownsSession(session)) closePopup(session)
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
        currentUrl = startUrl
        pendingStartUrl = startUrl
        sessionUrls[s] = startUrl
        pendingRestoreState = savedInstanceState?.getString("geckoState")?.let { GeckoSession.SessionState.fromString(it) }?.takeIf { state ->
            try { state[state.currentIndex].uri == startUrl } catch (_: Exception) { false }
        }

        App.runtime.webExtensionController.setAddonManagerDelegate(
            object : WebExtensionController.AddonManagerDelegate {}
        )

        s.open(App.runtime)
        gv.setSession(s)

        App.runtime.webExtensionController
            .ensureBuiltIn(EXTENSION_PATH, EXTENSION_ID)
            .accept(
                { extension ->
                    runOnUiThread {
                        if (destroyed || session !== s || !s.isOpen) return@runOnUiThread
                        installedExtension = extension
                        extension?.let { backBridge.attach(it, s) }
                        loadInitial(s)
                    }
                },
                { e ->
                    android.util.Log.e("Ficbook", "Extension failed: ${e?.message}")
                    runOnUiThread {
                        if (destroyed || session !== s || !s.isOpen) return@runOnUiThread
                        Toast.makeText(this, "Не удалось включить читалку. Открыт исходный сайт", Toast.LENGTH_LONG).show()
                        loadInitial(s)
                    }
                }
            )

        onBackPressedDispatcher.addCallback(this, backCallback)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val target = intent.data?.toString()?.takeIf { isFicbookUrl(it) } ?: return
        backBridge.cancelPending()
        while (parentSessions.isNotEmpty()) {
            val popup = session ?: break
            closePopup(popup)
        }
        if (initialLoadPending) {
            pendingStartUrl = target
            currentUrl = target
            pendingRestoreState = null
        } else session?.loadUri(target)
    }

    override fun onPause() {
        super.onPause()
        session?.setActive(false)
    }

    override fun onResume() {
        super.onResume()
        backCallback.isEnabled = true
        session?.setActive(true)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString("url", currentUrl)
        session?.let { sessionStates[it] }?.let { outState.putString("geckoState", it) }
        outState.putBoolean("auth", inAuthFlow)
        outState.putLong("authDeadline", authFlowDeadline)
    }

    override fun onDestroy() {
        destroyed = true
        inAuthFlow = false
        UpdateChecker.cancel(this)
        backBridge.close()
        prompts.close()
        handler.removeCallbacksAndMessages(null)
        geckoView?.releaseSession()
        (listOfNotNull(session) + parentSessions.toList()).distinct().forEach { if (it.isOpen) it.close() }
        parentSessions.clear(); sessionUrls.clear(); sessionBack.clear(); sessionStates.clear()
        session = null
        geckoView = null
        super.onDestroy()
    }
}
