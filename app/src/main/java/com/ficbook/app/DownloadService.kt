package com.ficbook.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import org.json.JSONObject

/** Keeps the existing Gecko worker alive while the user leaves the application. */
class DownloadService: Service() {
    private var lock: PowerManager.WakeLock? = null
    private var finishing=false
    private var latestStartId=0
    override fun onBind(intent: Intent?): IBinder? = null
    override fun onCreate() {
        super.onCreate()
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL,"Скачивание работ",NotificationManager.IMPORTANCE_LOW))
        lock=getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"ficbook:downloads").apply { setReferenceCounted(false) }
    }
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        latestStartId=startId; finishing=false
        val state=App.downloads.snapshot()
        if (!state.optBoolean("busy") && state.optString("work").isEmpty()) { stopSelfResult(startId); return START_NOT_STICKY }
        try {
            val notification=notification(state)
            if (Build.VERSION.SDK_INT>=Build.VERSION_CODES.Q) startForeground(ID,notification,ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(ID,notification)
            App.downloads.observe(this,::paint)
        } catch (_: Exception) { finishing=true; App.downloads.fail("Не удалось запустить фоновую загрузку"); stopSelfResult(startId) }
        return START_NOT_STICKY
    }
    private fun notification(state: JSONObject): Notification {
        val work=state.optString("work")
        val open=Intent(this,MainActivity::class.java).setAction(Intent.ACTION_VIEW).setData(Uri.parse("https://ficbook.net/readfic/"+work))
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val pending=PendingIntent.getActivity(this,0,open,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        // Android requires a notification for a foreground service. Progress stays in the application.
        return Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(applicationInfo.loadLabel(packageManager)).setContentText("Скачивание фанфика")
            .setContentIntent(pending).setOnlyAlertOnce(true).setOngoing(true).build()
    }
    private fun paint(state: JSONObject) {
        if (finishing) return
        if (state.optBoolean("busy")) {
            lock?.acquire(10*60*1000L)
        } else {
            finishing=true; lock?.let { if (it.isHeld) it.release() }
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelfResult(latestStartId)
        }
    }
    override fun onTimeout(startId: Int, fgsType: Int) { App.downloads.fail("Фоновая загрузка остановлена системой. Продолжите её вручную"); stopSelfResult(startId) }
    override fun onDestroy() {
        App.downloads.forget(this)
        lock?.let { if (it.isHeld) it.release() }; lock=null
        if (!finishing && App.downloads.snapshot().optBoolean("busy")) App.downloads.fail("Фоновая загрузка прервана")
        super.onDestroy()
    }
    companion object { private const val CHANNEL="ficbook_downloads"; private const val ID=104 }
}
