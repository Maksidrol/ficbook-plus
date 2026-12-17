package com.ficbook.app

import android.animation.ObjectAnimator
import android.app.Activity
import android.app.Dialog
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.*
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.lang.ref.WeakReference
import android.content.pm.PackageManager
import android.os.Build
import java.security.MessageDigest
import java.util.UUID
import java.util.zip.ZipFile

object UpdateChecker {

    private const val GITHUB_API = "https://api.github.com/repos/Maksidrol/ficbook-plus/releases/latest"
    private const val PREF_NAME = "update_prefs"
    private const val PREF_SKIPPED = "skipped_version"
    private const val PREF_LATER_TIMESTAMP = "later_timestamp"
    private const val LATER_THROTTLE_MS = 24 * 60 * 60 * 1000L
    private const val MAX_RELEASE_NOTES_CHARS = 300

    // M3 цвета диалога (соответствуют токенам в CSS читалки)
    private const val COLOR_PRIMARY       = "#D0BCFF"
    private const val COLOR_ON_PRIMARY    = "#121212"
    private const val COLOR_SURFACE_CARD  = "#242424"
    private const val COLOR_ON_SURFACE_VAR = "#9E9E9E"
    private const val COLOR_TRACK_BG      = "#3D3D3D"
    private const val COLOR_ERROR         = "#FFB4AB"
    private const val COLOR_SCRIM         = "#B3000000"
    private val checkExecutor = Executors.newSingleThreadExecutor()
    private val downloadExecutor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())

    // Allow release growth while bounding downloads to 1 GiB.
    private const val MAX_APK_BYTES = 1024 * 1024 * 1024L
    private data class Release(val version: String, val notes: String, val url: String, val size: Long, val digest: String?)
    private class Job(activity: Activity) {
        val owner = WeakReference(activity)
        val cancelled = AtomicBoolean(false)
        @Volatile var connection: HttpURLConnection? = null
        var dialog: Dialog? = null
        var progress: ((Float) -> Unit)? = null
        var failed: (() -> Unit)? = null
        fun stop() {
            cancelled.set(true)
            connection?.disconnect()
            connection = null
            progress = null; failed = null
            val activeDialog = dialog
            dialog = null
            activeDialog?.dismiss()
        }
    }
    private val jobs = mutableListOf<Job>() // Accessed only on the main thread.

    fun cancel(activity: Activity) {
        jobs.filter { it.owner.get() === activity }.toList().forEach { job ->
            jobs.remove(job); job.stop()
        }
    }

    private fun post(job: Job, onUnavailable: () -> Unit = {}, action: (Activity) -> Unit) {
        mainHandler.post {
            val activity = job.owner.get()
            if (!job.cancelled.get() && activity != null && !activity.isFinishing && !activity.isDestroyed) {
                try { action(activity) }
                catch (_: Exception) { onUnavailable(); jobs.remove(job); job.stop() }
            } else onUnavailable()
        }
    }

    private fun connection(job: Job, address: String): HttpURLConnection {
        var url = URL(address)
        repeat(6) {
            val host = url.host.lowercase(java.util.Locale.ROOT)
            require(url.protocol == "https" && url.userInfo == null &&
                (host == "api.github.com" || host == "github.com" || host == "objects.githubusercontent.com" ||
                    host == "release-assets.githubusercontent.com" || host.endsWith(".githubusercontent.com")))
            check(!job.cancelled.get())
            val conn = url.openConnection() as HttpURLConnection
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 15000; conn.readTimeout = 15000
            conn.setRequestProperty("Accept", "application/octet-stream, application/vnd.github+json")
            job.connection = conn
            try {
                check(!job.cancelled.get())
                val status = conn.responseCode
                if (status in setOf(301, 302, 303, 307, 308)) {
                    val next = conn.getHeaderField("Location") ?: error("Missing redirect")
                    url = URL(url, next); conn.disconnect()
                } else {
                    require(status == 200)
                    return conn
                }
            } catch (error: Exception) { conn.disconnect(); throw error }
        }
        error("Too many redirects")
    }

    fun check(context: Context) {
        val activity = context as? Activity ?: return
        if (activity.packageName.endsWith(".debug") || activity.isFinishing || activity.isDestroyed ||
            jobs.any { it.owner.get() === activity && !it.cancelled.get() }) return
        val app = activity.applicationContext
        val job = Job(activity); jobs.add(job)
        checkExecutor.execute {
            try {
                val conn = connection(job, GITHUB_API)
                val json = try { conn.inputStream.use { input ->
                    val output = java.io.ByteArrayOutputStream()
                    val buffer = ByteArray(8192)
                    while (true) {
                        check(!job.cancelled.get())
                        val count = input.read(buffer); if (count == -1) break
                        require(output.size() + count <= 1_000_000)
                        output.write(buffer, 0, count)
                    }
                    output.toString("UTF-8")
                } } finally { conn.disconnect(); job.connection = null }
                val obj = JSONObject(json)
                require(!obj.optBoolean("prerelease") && !obj.optBoolean("draft"))
                val version = obj.getString("tag_name").removePrefix("v")
                val current = app.packageManager.getPackageInfo(app.packageName, 0).versionName ?: error("Missing version")
                if (!isNewer(version, current)) { post(job) { cancel(it) }; return@execute }
                val assets = obj.getJSONArray("assets")
                val apks = (0 until assets.length()).map { assets.getJSONObject(it) }
                    .filter { it.optString("name").endsWith(".apk") }
                // Do not guess between architecture-specific or otherwise ambiguous releases.
                val asset = apks.singleOrNull() ?: error("Ambiguous release")
                val size = asset.optLong("size", -1)
                require(size in 1..MAX_APK_BYTES)
                val release = Release(version, obj.optString("body"), asset.getString("browser_download_url"),
                    size, asset.optString("digest").takeIf { it.matches(Regex("sha256:[0-9a-fA-F]{64}")) })
                val prefs = app.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
                val later = prefs.getLong(PREF_LATER_TIMESTAMP, 0L)
                if (prefs.getString(PREF_SKIPPED, null) == version ||
                    (System.currentTimeMillis() - later in 0 until LATER_THROTTLE_MS)) {
                    post(job) { cancel(it) }; return@execute
                }
                post(job) { showDialog(it, release, prefs, job) }
            } catch (_: Exception) { post(job) { cancel(it) } }
        }
    }

    private fun isNewer(remote: String, current: String): Boolean {
        val pattern = Regex("[0-9]+(?:\\.[0-9]+){0,3}")
        if (!pattern.matches(remote) || !pattern.matches(current)) return false
        val r = remote.split('.').map { it.toLongOrNull() ?: return false }
        val c = current.split('.').map { it.toLongOrNull() ?: return false }
        for (i in 0 until maxOf(r.size, c.size)) {
            val rv = r.getOrElse(i) { 0L }; val cv = c.getOrElse(i) { 0L }
            if (rv != cv) return rv > cv
        }
        return false
    }

    private fun showDialog(
        context: Context,
        release: Release,
        prefs: android.content.SharedPreferences,
        job: Job
    ) {
        val version = release.version
        val notes = release.notes
        val dialog = Dialog(context, android.R.style.Theme_Black_NoTitleBar)
        job.dialog = dialog
        dialog.setOnCancelListener { job.stop() }
        dialog.setOnDismissListener { jobs.remove(job); job.stop() }
        dialog.window?.apply {
            setBackgroundDrawableResource(android.R.color.transparent)
            setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        }

        val dp = { v: Int ->
            TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), context.resources.displayMetrics).toInt()
        }

        val scrim = FrameLayout(context).apply {
            setBackgroundColor(Color.parseColor(COLOR_SCRIM))
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        }

        val card = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(24), dp(24), dp(20))
            background = GradientDrawable().apply {
                setColor(Color.parseColor(COLOR_SURFACE_CARD))
                cornerRadius = dp(28).toFloat()
            }
        }

        val cardParams = FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply {
            gravity = Gravity.CENTER
            setMargins(dp(32), 0, dp(32), 0)
        }

        card.addView(TextView(context).apply {
            text = "Доступно обновление"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f * App.uiScale())
            setTypeface(null, android.graphics.Typeface.BOLD)
        })

        card.addView(View(context).apply { layoutParams = LinearLayout.LayoutParams(1, dp(6)) })

        card.addView(TextView(context).apply {
            text = "Версия $version"
            setTextColor(Color.parseColor(COLOR_PRIMARY))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f * App.uiScale())
        })

        if (notes.isNotBlank()) {
            card.addView(View(context).apply { layoutParams = LinearLayout.LayoutParams(1, dp(10)) })
            card.addView(TextView(context).apply {
                text = notes.take(MAX_RELEASE_NOTES_CHARS)
                setTextColor(Color.parseColor(COLOR_ON_SURFACE_VAR))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f * App.uiScale())
                setLineSpacing(0f, 1.4f)
            })
        }

        card.addView(View(context).apply { layoutParams = LinearLayout.LayoutParams(1, dp(20)) })

        // ── M3 прогресс-блок (скрыт до начала загрузки) ──
        val progressBlock = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
        }

        val progressLabel = TextView(context).apply {
            text = "Загрузка..."
            setTextColor(Color.parseColor(COLOR_ON_SURFACE_VAR))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f * App.uiScale())
            gravity = Gravity.CENTER
        }

        // Трек прогресс-бара
        val trackHeight = dp(6)
        val trackBg = FrameLayout(context).apply {
            background = GradientDrawable().apply {
                setColor(Color.parseColor(COLOR_TRACK_BG))
                cornerRadius = trackHeight / 2f
            }
            clipToOutline = true
        }
        val progressFill = View(context).apply {
            background = GradientDrawable().apply {
                setColor(Color.parseColor(COLOR_PRIMARY))
                cornerRadius = trackHeight / 2f
            }
            layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            scaleX = 0f
            pivotX = 0f
        }
        trackBg.addView(progressFill)
        var progressAnimator: ObjectAnimator? = null
        dialog.setOnDismissListener { progressAnimator?.cancel(); jobs.remove(job); job.stop() }

        progressBlock.addView(progressLabel, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = dp(10)
        })
        progressBlock.addView(trackBg, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, trackHeight).apply {
            bottomMargin = dp(16)
        })

        card.addView(progressBlock, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = dp(8)
        })

        // ── Кнопки ──
        val btnUpdate = TextView(context).apply {
            text = "Обновить"
            setTextColor(Color.parseColor(COLOR_ON_PRIMARY))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f * App.uiScale())
            setTypeface(null, android.graphics.Typeface.BOLD)
            gravity = Gravity.CENTER
            setPadding(dp(16), dp(12), dp(16), dp(12))
            background = GradientDrawable().apply {
                cornerRadius = dp(24).toFloat()
                setColor(Color.parseColor(COLOR_PRIMARY))
            }
            isClickable = true
            isFocusable = true
        }

        val secondaryRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }

        fun makeSecondaryBtn(label: String) = TextView(context).apply {
            text = label
            setTextColor(Color.parseColor(COLOR_ON_SURFACE_VAR))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f * App.uiScale())
            setTypeface(null, android.graphics.Typeface.BOLD)
            gravity = Gravity.CENTER
            setPadding(dp(8), dp(8), dp(8), dp(8))
            background = GradientDrawable().apply {
                cornerRadius = dp(20).toFloat()
                setColor(Color.TRANSPARENT)
            }
            isClickable = true
            isFocusable = true
        }

        val btnSkip = makeSecondaryBtn("Пропустить")
        val btnLater = makeSecondaryBtn("Позже")

        btnSkip.setOnClickListener {
            prefs.edit().putString(PREF_SKIPPED, version).apply()
            dialog.dismiss()
        }
        val btnClose = makeSecondaryBtn("Закрыть").apply {
            visibility = View.GONE
            setTextColor(Color.parseColor(COLOR_PRIMARY))
            setOnClickListener {
                job.stop()
                dialog.dismiss()
            }
        }
        progressBlock.addView(btnClose, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        btnLater.setOnClickListener {
            prefs.edit().putLong(PREF_LATER_TIMESTAMP, System.currentTimeMillis()).apply()
            dialog.dismiss()
        }
        btnUpdate.setOnClickListener {
            btnUpdate.visibility = View.GONE
            secondaryRow.visibility = View.GONE
            progressBlock.visibility = View.VISIBLE
            btnClose.visibility = View.VISIBLE
            job.progress = { scale ->
                progressAnimator?.cancel()
                progressAnimator = ObjectAnimator.ofFloat(progressFill, "scaleX", progressFill.scaleX, scale).apply {
                    duration = 120; start()
                }
                progressLabel.text = "Загрузка... " + (scale * 100).toInt() + "%"
            }
            job.failed = {
                progressLabel.text = "Не удалось проверить или установить обновление. Повторите попытку."
                progressLabel.setTextColor(Color.parseColor(COLOR_ERROR))
                btnUpdate.text = "Повторить"; btnUpdate.visibility = View.VISIBLE
                secondaryRow.visibility = View.VISIBLE
            }
            downloadAndInstall(context.applicationContext, release, job)
        }

        secondaryRow.addView(btnSkip, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        secondaryRow.addView(btnLater, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))

        card.addView(btnUpdate, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        card.addView(View(context).apply { layoutParams = LinearLayout.LayoutParams(1, dp(4)) })
        card.addView(secondaryRow)

        scrim.addView(card, cardParams)
        dialog.setContentView(scrim)
        dialog.setCanceledOnTouchOutside(false)
        dialog.show()
    }

    @Suppress("DEPRECATION")
    private fun validateApk(context: Context, file: File) {
        val pm = context.packageManager
        val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
        val installed = pm.getPackageInfo(context.packageName, flags)
        val archive = pm.getPackageArchiveInfo(file.absolutePath, flags) ?: error("Invalid APK")
        require(archive.packageName == context.packageName)
        val archiveCode = if (Build.VERSION.SDK_INT >= 28) archive.longVersionCode else archive.versionCode.toLong()
        val currentCode = if (Build.VERSION.SDK_INT >= 28) installed.longVersionCode else installed.versionCode.toLong()
        require(archiveCode > currentCode)
        fun signatures(info: android.content.pm.PackageInfo): Set<String> {
            val values = if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures
            return values.orEmpty().map { signature ->
                MessageDigest.getInstance("SHA-256").digest(signature.toByteArray()).joinToString("") { "%02x".format(it) }
            }.toSet()
        }
        val expected = signatures(installed)
        require(expected.isNotEmpty() && signatures(archive) == expected)
        ZipFile(file).use { zip ->
            val abis = zip.entries().asSequence().map { it.name }.filter { it.startsWith("lib/") && it.endsWith(".so") }
                .map { it.split('/')[1] }.toSet()
            require(abis.isEmpty() || Build.SUPPORTED_ABIS.any { it in abis })
        }
    }

    private fun downloadAndInstall(context: Context, release: Release, job: Job) {
        downloadExecutor.execute {
            val dir = File(context.cacheDir, "updates")
            val partial = File(dir, UUID.randomUUID().toString() + ".part")
            var ready: File? = null
            try {
                check(dir.isDirectory || dir.mkdirs())
                // Never overwrite an APK that an installer may still be reading.
                dir.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > LATER_THROTTLE_MS }
                    ?.forEach { it.delete() }
                val conn = connection(job, release.url)
                val hash = MessageDigest.getInstance("SHA-256")
                try {
                    val length = conn.contentLengthLong
                    require(length <= MAX_APK_BYTES && (length < 0 || length == release.size))
                    conn.inputStream.use { input -> partial.outputStream().use { output ->
                        val buffer = ByteArray(32768)
                        var downloaded = 0L; var lastUpdate = 0L
                        while (true) {
                            check(!job.cancelled.get())
                            val n = input.read(buffer); if (n == -1) break
                            downloaded += n; require(downloaded <= release.size && downloaded <= MAX_APK_BYTES)
                            output.write(buffer, 0, n); hash.update(buffer, 0, n)
                            val now = System.currentTimeMillis()
                            if (now - lastUpdate >= 100) {
                                lastUpdate = now
                                val scale = downloaded.toFloat() / release.size
                                post(job) { job.progress?.invoke(scale) }
                            }
                        }
                        require(downloaded == release.size)
                    } }
                } finally { conn.disconnect(); job.connection = null }
                release.digest?.let { expected ->
                    val actual = hash.digest().joinToString("") { "%02x".format(it) }
                    require(actual.equals(expected.removePrefix("sha256:"), ignoreCase = true))
                }
                validateApk(context, partial)
                require(context.packageManager.getPackageArchiveInfo(partial.absolutePath, 0)?.versionName == release.version)
                check(!job.cancelled.get())
                val apk = File(dir, partial.name.removeSuffix(".part") + ".apk")
                check(partial.renameTo(apk)); ready = apk
                // Ownership transfers to the UI callback. Worker cleanup must not race the installer.
                post(job, onUnavailable = { apk.delete() }) { activity ->
                    // Dismiss happens before its listener is dispatched; don't launch in that gap.
                    if (job.dialog?.isShowing != true) {
                        apk.delete(); jobs.remove(job); job.stop(); return@post
                    }
                    try {
                        // Keep the dialog for retry after granting the installer permission.
                        if (Build.VERSION.SDK_INT >= 26 && !context.packageManager.canRequestPackageInstalls()) {
                            activity.startActivity(Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                android.net.Uri.parse("package:" + context.packageName)))
                            apk.delete(); job.failed?.invoke()
                        } else {
                            val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", apk)
                            activity.startActivity(Intent(Intent.ACTION_VIEW).apply {
                                setDataAndType(uri, "application/vnd.android.package-archive")
                                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                            })
                            // Installer reads asynchronously; retain the validated file.
                            job.dialog?.dismiss()
                        }
                    } catch (_: Exception) { apk.delete(); job.failed?.invoke() }
                }
            } catch (_: Exception) {
                ready?.delete()
                post(job) { job.failed?.invoke() }
            } finally {
                partial.delete()
            }
        }
    }
}
