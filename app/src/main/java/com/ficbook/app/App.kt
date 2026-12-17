package com.ficbook.app

import android.app.Application
import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.os.Process
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings

class App : Application() {

    companion object {
        private lateinit var uiPreferences: android.content.SharedPreferences
        internal fun uiScaleState(): org.json.JSONObject = org.json.JSONObject()
            .put("value", if (uiPreferences.contains("percent")) uiPreferences.getInt("percent",100) / 100.0 else org.json.JSONObject.NULL)
            .put("revision",uiPreferences.getLong("revision",0))
        internal fun saveUiScale(value: Double, migrate: Boolean): org.json.JSONObject {
            require(value.isFinite() && value in 0.5..2.0)
            val percent = kotlin.math.round(value * 100).toInt()
            if ((!migrate || !uiPreferences.contains("percent")) && (!uiPreferences.contains("percent") || uiPreferences.getInt("percent",100) != percent)) {
                check(uiPreferences.edit().putInt("percent",percent).putLong("revision",uiPreferences.getLong("revision",0)+1).commit())
            }
            return uiScaleState()
        }
        internal fun uiScale(): Float = uiPreferences.getInt("percent",100) / 100f
        internal lateinit var downloads: BackgroundDownloads
            private set
        internal lateinit var offlineStore: OfflineStore
            private set
        lateinit var runtime: GeckoRuntime
            private set
    }

    override fun onCreate() {
        super.onCreate()
        if (!isMainProcess()) return
        uiPreferences = getSharedPreferences("interface_scale",Context.MODE_PRIVATE)
        offlineStore = OfflineStore(this)
        downloads = BackgroundDownloads(this)
        runtime = GeckoRuntime.create(
            this,
            GeckoRuntimeSettings.Builder()
                .javaScriptEnabled(true)
                .remoteDebuggingEnabled(false)
                .consoleOutput((applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0)
                .preferredColorScheme(GeckoRuntimeSettings.COLOR_SCHEME_DARK)
                .inputAutoZoomEnabled(false)
                .doubleTapZoomingEnabled(false)
                .loginAutofillEnabled(false)
                .translationsOfferPopup(false)
                .lowMemoryDetection(true)
                .appZygoteProcessEnabled(true)
                .build()
        )
    }

    private fun isMainProcess(): Boolean {
        // На Android 9+ читаем имя процесса напрямую — надёжно на всех версиях
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return getProcessName() == packageName
        }
        // До Android 9 — через /proc/self/cmdline
        return try {
            val cmdline = java.io.File("/proc/self/cmdline").readBytes()
            val name = String(cmdline).trimEnd('\u0000')
            name == packageName
        } catch (e: Exception) {
            // Fallback — ActivityManager (ненадёжен на 11+, но мы уже выше обработали)
            val pid = Process.myPid()
            val manager = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            manager.runningAppProcesses
                ?.firstOrNull { it.pid == pid }
                ?.processName == packageName
        }
    }
}
